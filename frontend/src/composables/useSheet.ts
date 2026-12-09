import type { Ref } from 'vue'
import { useBackDismiss } from './useBackDismiss'
import { useMediaQuery } from './useMediaQuery'

/**
 * Whether a menu or picker shows as a bottom sheet, as it does on phones (SPEC 9, Visual design);
 * from 640 px it stays a popover beside its button. Back closes it while it is open.
 */
export function useSheet(open: Ref<boolean>): Ref<boolean> {
  const sheet = useMediaQuery('(max-width: 639px)')
  useBackDismiss(
    () => open.value,
    () => (open.value = false),
  )
  return sheet
}
