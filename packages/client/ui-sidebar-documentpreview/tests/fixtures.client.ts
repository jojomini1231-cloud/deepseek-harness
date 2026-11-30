/**
 * Shared harness for the body specs: a real store instance, a real face over a
 * scripted paged read, a scripted `useResource`, and the props the text tab
 * hands the reusable preview.
 *
 * The framework's standard kit is replaced by the few members these components
 * read, behind one documented cast, so the specs exercise the components and
 * not the slot runtime. The hosting tab's members and the menu hook stay typed.
 */
import { contextMenuHook } from '@deepseek-ai/dsh-client-test-runtime'
import { onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { ResourceRegistry } from '../../resources/src/client/resources.ts'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { Mock } from 'vitest'
import { act } from '@testing-library/react'
import { createElement, useSyncExternalStore } from 'react'
import type { RemoteFailure, RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type { ResourceSnapshot } from '@deepseek-ai/dsh-client-resources/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { PaneId, TabId } from '@deepseek-ai/dsh-client-ui-dockkit/client'
import type { SidebarRightTabInfo, UseSidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { WorkspaceFileStat, WorkspaceFileText } from '@deepseek-ai/dsh-api-workspace-files/types'
import type { DocumentPreviewFactoryProps } from '../src/client/DocumentPreview.tsx'
import { textFace } from '../src/client/face.ts'
import type { TextInjected } from '../src/client/face.ts'
import type { DocumentFileBytes, ReadDocumentBytes, ReadWorkspaceFilePage, SessionFile } from '../src/client/rpc.ts'
import { createTextStore } from '../src/client/store.ts'
import type { TextStore } from '../src/client/store.ts'
import type { DocumentPreviewProps } from '../src/client/document/contract.ts'
import { TextBody } from '../src/client/text/TextBody.tsx'
import { textBodyDefinition } from '../src/client/text/index.ts'

type BodySlot = PropsRenderSlots<'sidebar.right.tab.document'>['renderSlot']

export function createResources(): ResourceRegistry {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  return new ResourceRegistry(ctx)
}

/** Preserve the body-slot callback used by component fixtures. */
export function documentSlots(body: BodySlot): DocumentPreviewFactoryProps['renderSlot'] {
  return (name: string, owner: unknown, options?: unknown) => name === 'sidebar.right.tab.document'
    ? body(name, owner as Parameters<BodySlot>[1], options as Parameters<BodySlot>[2])
    : null
}

export const TAB_ID = 'tab-1'
export const SESSION = 's-1' as SessionId
/** The path relative to the session's workspace root, as the Host receives it. */
export const PATH = 'work/notes.md'
export const ABSOLUTE_PATH = '/host/project/work/notes.md'
/** The tab's address: the file under this session's scope. */
export const ADDRESS = 'dsh-resource://file/session/s-1/work/notes.md'
/** What the address names, as the face receives it. */
export const FILE: SessionFile = { sessionId: SESSION, path: PATH }
/** The pane holding the text tab that hosts the preview. */
const PANE_ID = 'pane-1' as PaneId

/** The preview's props as the text tab hands them over: its pane and its information hook are always present. */
export type HostedPreviewProps = DocumentPreviewFactoryProps & {
  readonly paneId: PaneId
  readonly useTabInfo: UseSidebarRightTabInfo
}

/** One page the Host would return: the lines joined without a terminator, and their count. */
export function page(offset: number, lines: readonly string[], eof: boolean, version = 'v1'): RemoteResult<WorkspaceFileText> {
  return { ok: true, value: { absolutePath: ABSOLUTE_PATH, version, offset, text: lines.join('\n'), lines: lines.length, eof, bytes: 100 } }
}

/** One failed page read. */
export function failure(code: string, details: Record<string, unknown> = {}): RemoteResult<WorkspaceFileText> {
  return { ok: false, error: { code, message: 'boom', details } as unknown as RemoteFailure }
}

/** The `file` resource's metadata: live, or failed beside the last live value. */
function meta(
  version: string | undefined, failure: RemoteFailure | undefined,
): ResourceSnapshot<WorkspaceFileStat> {
  const value = version === undefined ? undefined : { absolutePath: ABSOLUTE_PATH, version, bytes: 100 }
  return failure === undefined
    ? { status: version === undefined ? 'loading' : 'live', value, failure: undefined }
    : { status: 'failed', value, failure }
}

/** Test-local selector hook over a framework-neutral store instance. */
function hookOf<T>(inst: { subscribe: (fn: () => void) => () => void; getSnapshot: () => T }) {
  return function useSelector<S>(sel: (s: T) => S): S {
    return sel(useSyncExternalStore(inst.subscribe, inst.getSnapshot))
  }
}

/** Key-echoing translate that also shows its parameters. */
export function t(key: string, params?: Record<string, unknown>): string {
  return params === undefined ? key : `${key}(${Object.entries(params).map(([k, v]) => `${k}=${String(v)}`).join(',')})`
}

/** Flush page reads that resolved since the last render, then React's work. */
export async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

/** What one tab record's harness hands a spec. Named so the helper's declaration stays portable. */
export interface Harness {
  /** The live store instance both components read. */
  instance: ReturnType<TextStore['create']>
  /** The face bound to the scripted read. */
  face: TextInjected
  /** The scripted paged read. */
  read: Mock<ReadWorkspaceFilePage>
  /** The complete byte reader. */
  bytes: Mock<ReadDocumentBytes>
  /** The tab record's lifetime. */
  controller: AbortController
  /** Current file metadata. */
  readonly file: WorkspaceFileStat | undefined
  /** The scripted `useResource`. */
  useResource: Mock<() => ResourceSnapshot<WorkspaceFileStat>>
  /** Composed props for one navigation state, as the text tab in pane `pane-1` hosts the preview. */
  props: (navigation?: { params?: unknown; revision: number }) => HostedPreviewProps
  /** Script what one offset resolves to from now on. */
  script(offset: number, result: RemoteResult<WorkspaceFileText>): void
  /** Publish another metadata version without acknowledging any tab's content. */
  setVersion(version: string | undefined): void
  /** Script the next render's `useResource` as failed with `failure`, or live again with `undefined`. */
  setFailure(failure: RemoteFailure | undefined): void
}

/**
 * One tab record's harness.
 * @param script - the page each offset resolves to; an unscripted offset fails `not-found`.
 * @param tabId - owning tab record.
 * @returns the store, the scripted faces, and a props builder.
 */
export function harness(script: Record<number, RemoteResult<WorkspaceFileText>> = {}, tabId = TAB_ID): Harness {
  const instance = createTextStore().create()
  const pages: Record<number, RemoteResult<WorkspaceFileText>> = { ...script }
  const read = vi.fn<ReadWorkspaceFilePage>((_session, _path, offset) =>
    Promise.resolve(pages[offset] ?? failure('workspace-file/not-found', { path: PATH })))
  const bytes = vi.fn<ReadDocumentBytes>()
  const face = textFace(read, bytes, createResources())(SESSION, instance.actions)
  const current = { version: 'v1' as string | undefined, failure: undefined as RemoteFailure | undefined, snapshot: meta('v1', undefined) }
  const refresh = (): void => { current.snapshot = meta(current.version, current.failure) }
  const useResource = vi.fn<() => ResourceSnapshot<WorkspaceFileStat>>(() => current.snapshot)
  const controller = new AbortController()
  onTestFinished(() => { controller.abort() })
  const tabActions = { bindCommands: vi.fn(() => vi.fn()), openResource: vi.fn(), openTab: vi.fn(), close: vi.fn(), replace: vi.fn() }
  const definitions = [textBodyDefinition(() => t('viewer.text'))]
  // The document seat renders the plain body; the file-handoff seats render a
  // marker carrying what the owner handed them.
  const renderSlot: DocumentPreviewFactoryProps['renderSlot'] = (key: string, owner: unknown, opts?: { hookContext?: unknown }) =>
    key === 'sidebar.right.tab.document'
      ? createElement(TextBody, {
        ...owner as object, useDocumentView: opts?.hookContext, sessionId: SESSION, useResource,
      } as unknown as DocumentPreviewProps)
      : key === 'sidebar.right.tab.document.action' ? null : createElement('div', {
        'data-slot': key,
        'data-slot-path': (owner as { absolutePath: string }).absolutePath,
      })
  // Any host's view input and the standard kit, before the hosting tab's members.
  const viewProps = (navigation: { params?: unknown; revision: number }) => ({
    address: ADDRESS,
    viewKey: tabId,
    navigation: { address: ADDRESS, params: navigation.params, revision: navigation.revision },
    signal: controller.signal,
    visible: true,
    bindRefresh: tabActions.bindCommands,
    refreshShortcut: undefined,
    sessionId: SESSION,
    useResource,
    useStore: hookOf(instance),
    actions: instance.actions,
    loadPage: face.loadPage,
    reloadPages: face.reloadPages,
    prepareRenderer: face.prepareRenderer, loadAll: face.loadAll,
    reloadAll: face.reloadAll,
    addResource: face.addResource, setResources: face.setResources,
    useDocumentPreviews: () => definitions,
    renderSlot,
    renderFactorySlot: () => null,
    useFactorySlot: (_name: string, fallback: unknown) => fallback,
    t,
  }) as unknown as DocumentPreviewFactoryProps
  const props = (navigation: { params?: unknown; revision: number } = { revision: 1 }): HostedPreviewProps => {
    const view = viewProps(navigation)
    const info: SidebarRightTabInfo = {
      sidebar: { expanded: true, fullscreen: false },
      panel: { id: PANE_ID, isFloating: false },
      tab: {
        id: tabId as TabId, kind: 'text', contentId: ADDRESS, title: 'notes.md', visible: true,
        navigation: view.navigation, signal: controller.signal, actions: tabActions,
      },
    }
    return {
      ...view,
      paneId: PANE_ID,
      useTabInfo: () => info,
      useContextMenu: contextMenuHook(),
      // Each Factory position renders a marker naming itself.
      renderFactorySlot: (key: string) => createElement('div', { 'data-navigator-factory': key }),
    }
  }
  return {
    instance,
    face,
    read,
    bytes,
    controller,
    get file() { return current.snapshot.value },
    useResource,
    props,
    script(offset, result) { pages[offset] = result },
    setVersion(version) { current.version = version; refresh() },
    setFailure(failure) { current.failure = failure; refresh() },
  }
}

/** Native byte result returned by the generated workspace Remote. */
export function byteResult(data = new Uint8Array([0, 1, 255])): RemoteResult<DocumentFileBytes> {
  return { ok: true, value: { absolutePath: '/host/notes', version: 'v1', offset: 0, eof: true, bytes: data.byteLength, data } }
}
