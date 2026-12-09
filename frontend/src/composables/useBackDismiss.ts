import { onScopeDispose, watch } from 'vue'
import { closeLayer, openLayer } from '@/history'
import { useMediaQuery } from './useMediaQuery'

/**
 * Lets the system Back close a transient layer while it is open, on touch screens (SPEC 11,
 * Interactions). Layers opened later sit on top and close first. A mouse and keyboard have Escape
 * and a click outside, and a desktop's Back keeps going through the pages.
 *
 * `close` may return false when the layer stays open, such as an editor that asks about its
 * changes first; the layer then keeps its place under whatever the question opens.
 */
export function useBackDismiss(open: () => boolean, close: () => boolean | void): void {
  const touch = useMediaQuery('(pointer: coarse)')
  const layer = {
    close: () => {
      if (close() === false) openLayer(layer)
    },
  }
  watch(
    () => touch.value && open(),
    (now) => (now ? openLayer(layer) : closeLayer(layer)),
    { immediate: true },
  )
  onScopeDispose(() => closeLayer(layer))
}
