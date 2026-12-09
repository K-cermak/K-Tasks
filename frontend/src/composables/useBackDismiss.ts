import { onScopeDispose, watch } from 'vue'
import { closeLayer, openLayer } from '@/history'
import { useMediaQuery } from './useMediaQuery'

/**
 * Lets the system Back close a transient layer while it is open, on touch screens (SPEC 9, Other
 * behaviour). Layers opened later sit on top and close first. A mouse and keyboard have Escape and
 * a click outside, and a desktop's Back keeps going through the pages.
 */
export function useBackDismiss(open: () => boolean, close: () => void): void {
  const touch = useMediaQuery('(pointer: coarse)')
  const layer = { close }
  watch(
    () => touch.value && open(),
    (now) => (now ? openLayer(layer) : closeLayer(layer)),
    { immediate: true },
  )
  onScopeDispose(() => closeLayer(layer))
}
