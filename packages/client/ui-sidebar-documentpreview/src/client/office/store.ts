/** Loaded Office previews and native-rendering outcomes survive body remounts until reload or view closure. */
import { defineStore, type EngineStoreHandle } from '@deepseek-ai/dsh-client-store'
import { blankRecord } from '../document/blank-record.ts'
import type { OfficeFileBytes } from './cache.ts'
import type { DocumentFileBytes } from '../rpc.ts'

/** One requested source revision and its settled preview. */
export interface OfficeView {
  readonly revision: number
  readonly file?: OfficeFileBytes | DocumentFileBytes
  readonly failure?: { readonly code: string; readonly message: string }
}

/** Office-owned content, isolated by view identity. */
export interface OfficeState {
  byView: Record<string, OfficeView>
  /** Content revision whose native rendering became unavailable; another revision attempts native rendering again. */
  nativeUnavailable: Record<string, number>
}

type OfficeActions = {
  loading: (state: OfficeState, viewKey: string, revision: number) => void
  complete: (state: OfficeState, viewKey: string, revision: number, file: OfficeFileBytes | DocumentFileBytes) => void
  failed: (state: OfficeState, viewKey: string, revision: number, failure: NonNullable<OfficeView['failure']>) => void
  nativeUnavailable: (state: OfficeState, viewKey: string, revision: number) => void
  forget: (state: OfficeState, viewKey: string) => void
}

/**
 * Retain Office contents across body remounts within a Session.
 * @returns the view-content store declaration.
 */
export function createOfficeStore(): EngineStoreHandle<OfficeState, OfficeActions> {
  return defineStore({
    init: (): OfficeState => ({ byView: blankRecord(), nativeUnavailable: blankRecord() }),
    actions: {
      /** @param state - draft. @param viewKey - owning view. @param revision - new content revision. */
      loading(state, viewKey: string, revision: number) { state.byView[viewKey] = { revision } },
      /**
       * @param state - draft. @param viewKey - owning view. @param revision - completed revision.
       * @param file - borrowed fallback bytes.
       */
      complete(state, viewKey: string, revision: number, file: OfficeFileBytes | DocumentFileBytes) {
        state.byView[viewKey] = { revision, file }
      },
      /** @param state - draft. @param viewKey - owning view. @param revision - failed revision. @param failure - displayable failure. */
      failed(state, viewKey: string, revision: number, failure: NonNullable<OfficeView['failure']>) {
        state.byView[viewKey] = { revision, failure }
      },
      /**
       * Content revisions only increase within a view, so a report from a superseded revision cannot replace a newer one.
       * @param state - draft. @param viewKey - owning view. @param revision - content revision whose native rendering failed.
       */
      nativeUnavailable(state, viewKey: string, revision: number) {
        const recorded = state.nativeUnavailable[viewKey]
        if (recorded === undefined || recorded < revision) state.nativeUnavailable[viewKey] = revision
      },
      /** @param state - draft. @param viewKey - ended view. */
      forget(state, viewKey: string) {
        const views = blankRecord<OfficeView>()
        for (const [key, view] of Object.entries(state.byView)) {
          if (key !== viewKey) views[key] = view
        }
        const unavailable = blankRecord<number>()
        for (const [key, revision] of Object.entries(state.nativeUnavailable)) {
          if (key !== viewKey) unavailable[key] = revision
        }
        state.byView = views
        state.nativeUnavailable = unavailable
      },
    },
  })
}

/** Store declaration used by the Office body. */
export type OfficeStore = ReturnType<typeof createOfficeStore>
