/** A retired Office view cannot remove the replacement header command or another view's action. */
import { expect, test } from 'vitest'
import { createPresentationStore } from '../src/client/presentation-store.ts'

test('header commands remain scoped to the current mounted view of each tab', () => {
  const store = createPresentationStore().create()
  const first = 'first', second = 'second'
  const old = { disabled: false, play: () => {} }, current = { disabled: true, play: () => {} }
  store.actions.present(first, old)
  store.actions.present(second, old)
  store.actions.present(first, current)
  store.actions.retire(first, old.play)
  expect(store.getSnapshot().byView[first]).toEqual(current)
  store.actions.retire(second, old.play)
  expect(store.getSnapshot().byView[second]).toBeUndefined()
  store.actions.retire(first, current.play)
  expect(store.getSnapshot().byView).toEqual({})
})
