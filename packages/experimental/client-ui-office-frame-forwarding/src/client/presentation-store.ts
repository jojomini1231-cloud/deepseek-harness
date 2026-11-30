/** Mounted presentation controls shared with the owning document header. */
import { defineStore, type EngineStoreHandle } from '@deepseek-ai/dsh-client-store'

/** One mounted presentation's playback command and availability. */
export interface PresentationAction {
  readonly disabled: boolean
  /** Start playback of the current slide. */
  readonly play: () => void
}

type PresentationState = { byView: Record<string, PresentationAction> }
type PresentationActions = {
  present: (state: PresentationState, viewKey: string, action: PresentationAction) => void
  retire: (state: PresentationState, viewKey: string, play: PresentationAction['play']) => void
}

/** Declare view-owned presentation controls without retaining a closed view.
 * @returns the shared header/body store declaration.
 */
export function createPresentationStore(): EngineStoreHandle<PresentationState, PresentationActions> {
  return defineStore({
    init: (): PresentationState => ({ byView: {} }),
    actions: {
      /** @param state - draft. @param viewKey - owning view. @param action - current playback controls. */
      present(state, viewKey: string, action: PresentationAction) { state.byView[viewKey] = action },
      /** @param state - draft. @param viewKey - retired view. @param play - retired playback callback. */
      retire(state, viewKey: string, play: PresentationAction['play']) {
        if (state.byView[viewKey]?.play !== play) return
        const { [viewKey]: _retired, ...remaining } = state.byView
        state.byView = remaining
      },
    },
  })
}

/** Header and body share the same Session-scoped declaration. */
export type PresentationStore = ReturnType<typeof createPresentationStore>
