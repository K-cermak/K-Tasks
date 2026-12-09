const PRESS_MS = 500
const SLOP_PX = 10

/**
 * A long press with a finger, which starts selecting on touch screens (SPEC 8.4). Returns the
 * listeners to put on the element; a press that moves first is a scroll or a swipe instead.
 */
export function longPress(onPress: () => void) {
  let timer: ReturnType<typeof setTimeout> | null = null
  let start = { x: 0, y: 0 }
  const cancel = () => {
    if (timer) clearTimeout(timer)
    timer = null
  }
  return {
    onTouchstart(event: TouchEvent): void {
      const touch = event.touches[0]
      if (!touch || event.touches.length > 1) return cancel()
      start = { x: touch.clientX, y: touch.clientY }
      timer = setTimeout(() => {
        timer = null
        navigator.vibrate?.(10)
        onPress()
      }, PRESS_MS)
    },
    onTouchmove(event: TouchEvent): void {
      const touch = event.touches[0]
      if (touch && Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > SLOP_PX) cancel()
    },
    onTouchend: cancel,
    onTouchcancel: cancel,
    // The press menu of the browser would cover what is being selected.
    onContextmenu(event: Event): void {
      if (event instanceof PointerEvent && event.pointerType === 'mouse') return
      event.preventDefault()
    },
  }
}
