/**
 * The reusable document preview: a file's content, or the reason it is not showing.
 *
 * Two sources meet here. The standard `useResource` hook gives the file's
 * metadata — its version — and this preview's own store holds the content it
 * read through its face. Metadata changes reload the current preview while
 * automatic refresh is enabled. A failed metadata frame — the file gone, its
 * workspace unknown — takes the same bar's place over the pages already loaded,
 * with the same reload. Its controls, viewer choice, wrap, and reload sit at the
 * end of the path row; the host supplies the address, the view identity, and the
 * view's lifetime, and knows none of this.
 *
 * Every state renders inside `PreviewFrame`. For a host that passes its
 * right-Sidebar tab, the frame places the workspace navigator and its header
 * toggle from the files Factories, in docked and floating panes; both render
 * empty when unregistered and stay mounted across loading states. A document
 * layer handling Escape calls `preventDefault()` to keep the navigator from
 * also closing.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import clsx from 'clsx'
import type { FactoryComponentPropsOf } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  FileTypeIcon, IconNowrapFillRegular, IconPauseOutlineRegular, IconPlayOutlineRegular,
  IconRefreshOutlineRegular, IconSearchOutlineRegular, IconWrapFillRegular, Menu, Tooltip, classifyFileType,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { pathPartsOf } from '@deepseek-ai/dsh-util-workspace-path'
import { emptyFailureRecourse, failureLine } from './failure-line.ts'
import { FindBar } from './FindBar.tsx'
import { clearFind, currentMatch, findInPages, paintFind, revealMatch, steppedMatch } from './find.ts'
import { LoadingIndicator } from './LoadingIndicator.tsx'
import { PreviewFrame } from './PreviewFrame.tsx'
import { hostFileOf } from './rpc.ts'
import type { DocumentContent, DocumentView } from './document/contract.ts'
import { binaryDocumentPath, matchingDocumentPreviews } from './document/registry.ts'
import { unviewableBinaryPath } from './document/unviewable.ts'
import { PLAIN_BODY_ID } from './text/index.ts'
import { clearLineMark, loadedPages, lastLineLoaded, markLine, scrollToLine } from './text/lines.ts'
import css from './TextPreview.module.css'

/** The preview Factory's complete props: the host's view input plus the framework's shares. */
export type DocumentPreviewFactoryProps = FactoryComponentPropsOf<'sidebar.document.preview'>

/**
 * One document view: the file's content with the shared toolbar, or the reason
 * it is not showing.
 * @param props - the host's view input and the framework's shares.
 * @returns the content read so far with its controls, or a progress line.
 */
export function DocumentPreview({
  address, viewKey, navigation, signal, visible, bindRefresh, refreshShortcut, paneId, useTabInfo,
  useResource, useStore, actions, loadPage, reloadPages,
  loadAll, reloadAll, prepareRenderer, useDocumentPreviews, renderSlot, renderFactorySlot, t,
  addResource, setResources, useContextMenu, sessionId,
}: DocumentPreviewFactoryProps): ReactNode {
  const { getTriggerProps } = useContextMenu()
  const meta = useResource<'file'>(address)
  const canRead = meta.status !== 'none'
  const file = useMemo(() => hostFileOf(address), [address])
  const state = useStore(s => s.byView[viewKey])
  // The renderer slots read the view, not the host: one stable object per view.
  const view = useMemo((): DocumentView => ({ viewKey, navigation, signal, visible, bindRefresh }),
    [viewKey, navigation, signal, visible, bindRefresh])
  const useDocumentView = useCallback(() => view, [view])
  const definitions = useDocumentPreviews(value => value)
  const unviewable = useMemo(() => unviewableBinaryPath(file.path), [file.path])
  const candidates = useMemo(() => {
    const matched = matchingDocumentPreviews(definitions, file.path)
    if (matched.length > 0 && binaryDocumentPath(definitions, file.path)) return matched
    if (matched.length === 0 && unviewable) return matched
    const fallback = definitions.find(definition => definition.id === PLAIN_BODY_ID)
    return fallback === undefined ? matched : [...matched, fallback]
  }, [definitions, file.path, unviewable])
  const selected = candidates.find(candidate => candidate.id === state?.rendererId) ?? candidates[0]
  const mode = selected?.loading
  const contentRendererId = mode === 'renderer' ? selected?.id : undefined
  const current = (state?.mode ?? 'text-pages') === mode && state?.contentRendererId === contentRendererId ? state : undefined
  const add = useCallback((address: string) => {
    addResource(viewKey, address, signal)
  }, [addResource, viewKey, signal])
  const set = useCallback((addresses: readonly string[]) => {
    setResources(viewKey, [address, ...addresses], signal)
  }, [setResources, viewKey, address, signal])
  useEffect(() => {
    set([])
  }, [set, selected?.id])
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const scrollportRef = useRef<HTMLElement | null>(null)
  const storedScrollTopRef = useRef(0)
  // The view whose offset the scrollport last showed; another view restores its own offset exactly.
  const restoredViewRef = useRef<string | undefined>(undefined)
  const [menuOpen, setMenuOpen] = useState(false)
  const findInputRef = useRef<HTMLInputElement | null>(null)
  const findButtonRef = useRef<HTMLButtonElement | null>(null)
  const absolutePath = meta.value?.absolutePath ?? current?.complete?.absolutePath
  const displayPath = absolutePath ?? file.path
  // Contributions that hand the file to the Host wait for its Host path.
  const fileOwner = absolutePath === undefined ? undefined : { absolutePath }
  // Every tab of this type is a `file` resource address, so its params are the
  // `file` type's; the union is narrowed on the one field read, not validated.
  const line = navigation.params !== undefined && 'line' in navigation.params ? navigation.params.line : undefined
  const pages = current?.pages
  const loaded = useMemo(() => loadedPages(pages ?? {}), [pages])
  const loadedThrough = lastLineLoaded(loaded)
  const hasContent = mode === 'renderer' ? current?.version !== undefined : loaded.length > 0 || current?.complete !== undefined
  // Search reads the loaded source, so it belongs to renderers that draw one row
  // per source line; a renderer that reflows its text has no row to reveal. A
  // file the Host reports as empty has nothing to find either, and the store
  // still holds the page that said so.
  const findable = mode === 'text-pages' && selected?.sourceLines === true
    && loaded.some(page => page.lines > 0)
  const findOpen = findable && state?.findOpen === true
  const findQuery = state?.findQuery ?? ''
  const matches = useMemo(() => findable ? findInPages(loaded, findQuery) : [], [findable, loaded, findQuery])
  const findActive = currentMatch(state?.findActive ?? 0, matches.length)
  // A query the loaded pages do not answer is only "no results" once the rest of
  // the file has been read; before that the answer is merely unknown.
  const findSettled = current === undefined || current.eof || current.failure !== undefined
  storedScrollTopRef.current = state?.scrollTop ?? 0
  const bindBody = useCallback((body: HTMLDivElement | null): void => {
    const previous = bodyRef.current
    bodyRef.current = body
    if (scrollportRef.current === null || scrollportRef.current === previous) scrollportRef.current = body
  }, [])
  const bindScrollport = useCallback((scrollport: HTMLElement | null): void => {
    const next = scrollport ?? bodyRef.current
    scrollportRef.current = next
    if (next !== null) next.scrollTop = storedScrollTopRef.current
  }, [])

  // First mount reads the first page; a body coming back to a tab with content
  // reads nothing, because the store outlives the body.
  const started = current !== undefined
  useEffect(() => {
    if (started || !canRead || mode === undefined || selected === undefined) return
    if (mode === 'text-pages') loadPage(viewKey, file, 1, signal, meta.value?.version)
    else if (mode === 'bytes-complete') loadAll(viewKey, file, signal, meta.value?.version)
    else prepareRenderer(viewKey, signal, selected.id, meta.value?.version)
  }, [started, viewKey, file, signal, loadPage, loadAll, prepareRenderer, canRead, mode, selected, meta.value?.version])

  // Come back where the reader was once there is content to scroll: on a remount,
  // after a reload rebuilt the content, after the selected renderer changed,
  // after another text page arrived, or after the host switched the view a shared
  // body shows. Within one view the offset only moves down to the remembered one,
  // and the next page is read while the remembered offset lies past the loaded
  // pages; a switched view lands on its own offset exactly. A line navigation not
  // answered yet positions the body itself. Scroll writes preserve every identity
  // here, so they never re-land.
  useEffect(() => {
    const body = scrollportRef.current
    if (!hasContent || body === null || state === undefined) return
    if (mode === 'text-pages' && line !== undefined && current?.revision !== navigation.revision) return
    body.scrollTop = restoredViewRef.current === viewKey ? Math.max(body.scrollTop, state.scrollTop) : state.scrollTop
    restoredViewRef.current = viewKey
    if (mode === 'text-pages' && body.scrollTop + 1 < state.scrollTop && current !== undefined
      && !current.eof && !current.loading && current.failure === undefined && canRead) {
      loadPage(viewKey, file, loadedThrough + 1, signal, meta.value?.version)
    }
  }, [hasContent, viewKey, selected?.id, pages, current?.revision])
  // The viewer menu belongs to the view that opened it.
  useEffect(() => { setMenuOpen(false) }, [viewKey])

  // Answer a navigation once: a line the pages do not reach yet loads the next
  // page (again, until the pages cover it or the file ends); a line they hold
  // is scrolled to and marked with a fading band. A renderer without source-line
  // anchors answers it without moving. The store remembers the answer, so a
  // remount restores the reader's place instead.
  useEffect(() => {
    const body = scrollportRef.current
    if (current === undefined || body === null || current.revision === navigation.revision) return
    if (line === undefined || mode !== 'text-pages' || selected?.sourceLines !== true) {
      actions.navigated(viewKey, navigation.revision)
      return
    }
    if (line > loadedThrough && !current.eof) {
      if (!current.loading && current.failure === undefined && canRead) {
        loadPage(viewKey, file, loadedThrough + 1, signal, meta.value?.version)
      }
      return
    }
    const row = scrollToLine(body, line)
    if (row === undefined && line <= loadedThrough) return
    if (row !== undefined) markLine(body, row, line)
    actions.navigated(viewKey, navigation.revision)
    // Recorded here as well as by the scroll event, so the store holds the
    // landing before any later navigation reads it.
    actions.scrolled(viewKey, body.scrollTop)
  }, [
    navigation.revision, line, loadedThrough, current?.eof, current?.loading, current?.failure, started,
    selected?.id, mode, file, canRead, meta.value?.version,
  ])

  // Revealing happens once per match rather than on every render, so a page
  // arriving while the reader looks elsewhere does not pull the body back.
  const revealedFindRef = useRef('')
  // Content search. The bar opens over the body and closes with its query, so a
  // view that keeps its scroll keeps nothing else. Painting is a document-level
  // side effect outside React's tree; revealing the current match is the same
  // scroll the line navigator performs; neither writes store state.
  // Stepping always scrolls, even back to a match already visited: the reader
  // may have moved away from it since.
  const stepFind = useCallback((delta: 1 | -1): void => {
    revealedFindRef.current = ''
    actions.findMoved(viewKey, steppedMatch(findActive, delta, matches.length))
  }, [actions, viewKey, findActive, matches.length])
  useEffect(() => {
    const body = scrollportRef.current
    if (body === null) return
    paintFind(body, matches, findActive)
  }, [matches, findActive, state?.wrap, pages])
  // A query the loaded pages do not answer may sit in a page the body never
  // read, so it reads on until a match appears or the file ends — the same pages
  // a reader scrolling to the end would fetch, and only one page for a query the
  // file does answer. A match always lies inside the loaded pages, which is why
  // revealing needs no read of its own.
  useEffect(() => {
    if (!findOpen || findQuery === '' || matches.length > 0) return
    if (current === undefined || current.eof || current.loading || current.failure !== undefined || !canRead) return
    loadPage(viewKey, file, loadedThrough + 1, signal, meta.value?.version)
  }, [
    findOpen, findQuery, matches.length, loadedThrough, current?.eof, current?.loading, current?.failure,
    canRead, file, viewKey, signal, meta.value?.version,
  ])
  // Revealing the current match, once per match shown.
  useEffect(() => {
    const body = scrollportRef.current
    const match = matches[findActive]
    if (body === null || match === undefined) return
    const key = `${findQuery}\u0000${findActive}\u0000${match.line}`
    if (revealedFindRef.current === key) return
    revealedFindRef.current = key
    revealMatch(body, match)
    actions.scrolled(viewKey, body.scrollTop)
  }, [matches, findActive, findQuery, actions, viewKey])
  // The bar takes focus when it opens and hands it back to the control that
  // opened it when it closes, but not on mount: a preview that never searched
  // must not steal focus from the pane that just opened.
  const findWasOpenRef = useRef(false)
  useEffect(() => {
    if (findOpen) findInputRef.current?.focus()
    else if (findWasOpenRef.current) findButtonRef.current?.focus({ preventScroll: true })
    findWasOpenRef.current = findOpen
  }, [findOpen])
  // A closed bar paints nothing, and a body that stops drawing the document
  // leaves no range to paint.
  useEffect(() => {
    if (findOpen) return
    revealedFindRef.current = ''
    clearFind()
  }, [findOpen])
  useEffect(() => () => { clearFind() }, [])

  const rendererReload = useCallback((): void => {
    if (canRead && selected !== undefined) prepareRenderer(viewKey, signal, selected.id, meta.value?.version, true)
  }, [canRead, prepareRenderer, viewKey, signal, selected?.id, meta.value?.version])
  const observedVersion = meta.value?.version
  const changed = (current?.version !== undefined && observedVersion !== undefined
    && observedVersion !== current.version && observedVersion !== current.observedVersion)
    || state?.resourcesDirty === true
  const reload = useCallback((): void => {
    if (!canRead) return
    if (mode === 'text-pages') reloadPages(viewKey, file, signal, observedVersion)
    else if (mode === 'bytes-complete') reloadAll(viewKey, file, signal, observedVersion)
    else rendererReload()
  }, [canRead, mode, reloadPages, reloadAll, rendererReload, viewKey, file, signal, observedVersion])
  useEffect(() => bindRefresh?.({ refresh: reload }), [bindRefresh, reload])
  useEffect(() => {
    if (state?.autoRefresh && changed && current !== undefined && !current.loading && meta.status === 'live') reload()
  }, [state?.autoRefresh, changed, current?.loading, meta.status, reload])
  const content = useMemo((): DocumentContent | undefined => {
    if (mode === 'renderer') {
      if (current === undefined) return undefined
      const revision = current.loadRevision
      return { kind: 'renderer', revision, reload: rendererReload,
        failed: () => { actions.rendererFailed(viewKey, revision) },
        loaded: (version) => { actions.rendered(viewKey, revision, version) } }
    }
    if (mode === 'bytes-complete') {
      return current?.complete === undefined ? undefined : {
        kind: 'bytes', data: current.complete.data,
      }
    }
    if (current === undefined || loaded.length === 0) return undefined
    return { kind: 'text', pages: loaded, text: loaded.filter(page => page.lines > 0).map(page => page.text).join('\n'), eof: current.eof }
  }, [mode, loaded, current?.complete, current?.eof, current?.loadRevision, rendererReload, actions, viewKey])

  const frame = {
    path: displayPath,
    pathTrigger: getTriggerProps({ kind: 'file', value: {
      sessionId, path: displayPath, ...(paneId === undefined ? {} : { paneId }), ...(line === undefined ? {} : { line }),
    } }),
    useTabInfo,
    renderFactorySlot,
  }
  const handoff = fileOwner !== undefined && renderSlot('sidebar.right.tab.document.actions', fileOwner)

  // A known binary suffix with no matching renderer never reads: no plain-text
  // fallback, no viewer control, only the path, the unsupported line, and the
  // contributions that hand the file to the Host.
  if (selected === undefined && unviewable) {
    const { name: unsupportedName } = pathPartsOf(displayPath)
    return (
      <PreviewFrame {...frame} handoff={handoff} data-textpreview-state="unsupported" data-textpreview-url={address}>
        <div className={css.body} data-textpreview-body>
          <div className={css.empty} data-textpreview-unsupported>
            <FileTypeIcon kind={classifyFileType(unsupportedName)} size={36} className={css.emptyIcon} />
            <p className={css.emptyLine}>{t('unsupportedFile')}</p>
            {fileOwner !== undefined && renderSlot('sidebar.right.tab.document.unpreviewable', fileOwner)}
          </div>
        </div>
      </PreviewFrame>
    )
  }
  if (state === undefined || selected === undefined) {
    return (
      <PreviewFrame {...frame} handoff={handoff} data-textpreview-state="loading">
        <div className={css.status}>
          {meta.status === 'none'
            ? <p className={css.statusLine}>{t('resourceUnavailable')}</p>
            : <LoadingIndicator label={t('loading')} />}
        </div>
      </PreviewFrame>
    )
  }
  const next = loadedThrough + 1
  const { name } = pathPartsOf(displayPath)
  const loadNext = (): void => {
    if (!canRead || current?.loading || current?.eof) return
    loadPage(viewKey, file, next, signal, meta.value?.version)
  }
  return (
    <PreviewFrame
      {...frame}
      data-textpreview-state="text"
      data-textpreview-url={address}
      data-document-preview={selected.id}
      banner={meta.failure !== undefined && hasContent
        ? (
          // The file's metadata failed — gone, or its workspace unknown — which
          // outranks a pending change; the pages already read stay under it.
          // With nothing read the body's own failure already says it, so the
          // bar would only repeat the same line.
          <p className={css.changed} data-textpreview-meta-failed={meta.failure.code}>
            <span>{failureLine(t, meta.failure)}</span>
            <button
              type="button"
              className={css.action}
              data-textpreview-reload-now
              onClick={reload}
            >
              {t('reloadNow')}
            </button>
          </p>
        )
        : changed && (
          <p className={css.changed} data-textpreview-changed>
            <span>{t('changed')}</span>
            <button
              type="button"
              className={css.action}
              data-textpreview-reload-now
              onClick={reload}
            >
              {t('reloadNow')}
            </button>
          </p>
        )}
      tools={(
        <>
          {candidates.length > 1
            && (
              <Menu
                open={menuOpen}
                anchor={(
                  <button type="button" className={clsx(css.tool, css.viewerTool)} aria-label={t('openWith')} title={selected.title()} data-document-viewer-menu onClick={() => { setMenuOpen(value => !value) }}>
                    {selected.title()}
                  </button>
                )}
                items={candidates.map(candidate => ({ id: candidate.id, label: candidate.title() }))}
                selectedId={selected.id}
                onSelect={(id) => { actions.selected(viewKey, id); setMenuOpen(false) }}
                onClose={() => { setMenuOpen(false) }}
                align="end"
                portal
                dense
              />
            )}
          {findable && (
            <Tooltip label={t('find')} side="bottom" delayMs={500}>
              <button
                ref={findButtonRef}
                type="button"
                className={css.tool}
                aria-label={t('find')}
                aria-expanded={findOpen}
                data-textpreview-tool="find"
                onClick={() => { actions.findOpened(viewKey, !findOpen) }}
              >
                <IconSearchOutlineRegular />
              </button>
            </Tooltip>
          )}
          {selected.wrap === true && (
            // The tooltip names the action while the stable aria name and
            // `aria-pressed` expose the control and its current state.
            <Tooltip label={t(state.wrap ? 'wrap.disable' : 'wrap.enable')} side="bottom" delayMs={500}>
              <button
                type="button"
                className={css.tool}
                aria-pressed={state.wrap}
                aria-label={t('wrap.aria')}
                data-textpreview-tool="wrap"
                onClick={() => {
                  actions.toggledWrap(viewKey)
                  // Wrapping reflows the lines under a line mark without resizing its scrollport.
                  const body = scrollportRef.current
                  /* v8 ignore next -- callback refs bind the scrollport during commit, before user input. */
                  if (body !== null) clearLineMark(body)
                }}
              >
                {state.wrap ? <IconNowrapFillRegular /> : <IconWrapFillRegular />}
              </button>
            </Tooltip>
          )}
          {content !== undefined && renderSlot('sidebar.right.tab.document.action', { content }, { entryKey: selected.id, hookContext: useDocumentView })}
          <span hidden>
            <Tooltip label={t(state.autoRefresh ? 'autoRefresh.disable' : 'autoRefresh.enable')} side="bottom" delayMs={500}>
              <button type="button" className={css.tool} aria-label={t('autoRefresh')}
                aria-pressed={state.autoRefresh} data-textpreview-tool="auto-refresh"
                onClick={() => { actions.toggledAutoRefresh(viewKey) }}>
                {state.autoRefresh ? <IconPauseOutlineRegular /> : <IconPlayOutlineRegular />}
              </button>
            </Tooltip>
          </span>
          {/* Preview and file-tree refresh controls own different reload lifecycles and locale namespaces. */}
          {/* jscpd:ignore-start */}
          <Tooltip label={t('reload')} shortcutKeys={refreshShortcut?.keys} side="bottom" delayMs={500}>
            <button
              type="button"
              className={css.tool}
              aria-label={t('reload')}
              data-textpreview-tool="reload"
              aria-keyshortcuts={refreshShortcut?.aria}
              onClick={reload}
            >
              <IconRefreshOutlineRegular />
            </button>
          </Tooltip>
          {/* jscpd:ignore-end */}
        </>
      )}
      handoff={handoff}
      findBar={findOpen && (
        <FindBar
          query={findQuery}
          inputRef={findInputRef}
          noResults={findQuery !== '' && matches.length === 0 && findSettled}
          steppable={matches.length > 1}
          labels={{
            search: t('find.search'),
            previous: t('find.previous'),
            next: t('find.next'),
            close: t('find.close'),
            count: findQuery === ''
              ? ''
              : matches.length > 0
                ? t('find.count', { current: findActive + 1, total: matches.length })
                : findSettled ? t('find.noMatches') : '',
          }}
          onQuery={(query) => { actions.findQueryChanged(viewKey, query) }}
          onStep={stepFind}
          onClose={() => { actions.findOpened(viewKey, false) }}
        />
      )}
    >
      <div
        ref={bindBody}
        className={clsx(css.body, state.wrap && css.wrap)}
        data-textpreview-body
        data-textpreview-wrap={state.wrap ? '' : undefined}
        onScrollCapture={(event) => {
          const body = scrollportRef.current
          /* v8 ignore next -- callback refs bind the scrollport during commit, before user input. */
          if (body === null) return
          if (event.target !== body) return
          // Shorter or emptied content pins the body to its end below the remembered
          // offset; that clamp is layout, not the reader, so the offset survives it.
          const clamped = body.scrollTop >= body.scrollHeight - body.clientHeight - 1
            && body.scrollTop < state.scrollTop
          if (!clamped) actions.scrolled(viewKey, body.scrollTop)
          if (mode === 'text-pages' && current?.failure === undefined && body.clientHeight > 0
            && body.scrollTop + body.clientHeight >= body.scrollHeight - 1) loadNext()
        }}
      >
        {mode !== 'renderer' && !hasContent && current?.failure === undefined && (
          <LoadingIndicator label={t('loading')} />
        )}
        {content !== undefined && renderSlot('sidebar.right.tab.document', {
          resourceAddress: address, content, wrap: state.wrap, scrollportRef: bindScrollport,
          addResource: add, setResources: set,
        }, {
          entryKey: selected.id, hookContext: useDocumentView,
          fallback: <p className={css.statusLine}>{t('rendererUnavailable', { name: selected.title() })}</p>,
        })}
        {current?.failure !== undefined && (hasContent
          ? (
            <p className={css.statusLine} data-textpreview-failed={current.failure.code}>
              <span>{failureLine(t, current.failure)}</span>
              <button
                type="button"
                className={css.action}
                data-textpreview-retry
                onClick={loadNext}
              >
                {t('retry')}
              </button>
            </p>
          )
          : (
            // With no content, the failure names its recourse: retry the
            // selected renderer's read when a second read may resolve it, hand
            // a file this preview cannot render to the unpreviewable
            // contributions, and offer nothing for a path with nothing to show.
            // Metadata observation remains owned by the resource provider.
            <div className={css.empty} data-textpreview-failed={current.failure.code}>
              <FileTypeIcon kind={classifyFileType(name)} size={36} className={css.emptyIcon} />
              <p className={css.emptyLine}>{failureLine(t, current.failure)}</p>
              {emptyFailureRecourse(current.failure) === 'open' && fileOwner !== undefined
                && renderSlot('sidebar.right.tab.document.unpreviewable', fileOwner)}
              {emptyFailureRecourse(current.failure) === 'retry' && (
                <button
                  type="button"
                  className={css.retry}
                  data-textpreview-retry
                  onClick={reload}
                >
                  <IconRefreshOutlineRegular size={14} />
                  {t('retry')}
                </button>
              )}
            </div>
          ))}
        {mode === 'text-pages' && current !== undefined && loaded.length > 0 && !current.eof && current.failure === undefined && (
          <button
            type="button"
            className={css.more}
            disabled={current.loading}
            data-textpreview-more
            onClick={loadNext}
          >
            {current.loading ? <LoadingIndicator inline label={t('loading')} /> : t('loadMore')}
          </button>
        )}
      </div>
    </PreviewFrame>
  )
}
