import { onBeforeUnmount, onMounted, type Ref } from 'vue'
import { FLICK_MIN_PX, FLICK_PX_PER_MS, reducedMotion, SLOP_PX } from './useSwipe'

// How far up past its place the sheet gives at most, so it feels held rather than stuck.
const STRETCH_PX = 24
// The speed at release is taken over the last stretch of the movement, not the whole drag.
const VELOCITY_WINDOW_MS = 100

/** Whether something between the touched element and the sheet has been scrolled down. */
function scrolledAbove(target: EventTarget | null, sheet: HTMLElement): boolean {
  for (let el = target instanceof Element ? target : null; el; el = el.parentElement) {
    if (el.scrollTop > 0) return true
    if (el === sheet) break
  }
  return false
}

/** The backdrop of the sheet on top, which is the last one in the page. */
function backdrop(): HTMLElement | null {
  const all = document.querySelectorAll<HTMLElement>('.ui-sheet-backdrop')
  return all[all.length - 1] ?? null
}

/**
 * Drags a bottom sheet (.ui-sheet) down to close it, as on iOS: from anywhere on it, not only its
 * handle. A touch is taken only once it moves mostly downwards with nothing above it left to
 * scroll, so taps on its items and scrolling its list keep working. It closes past a quarter of its
 * height or on a quick flick, and otherwise settles back.
 */
export function useSheetDrag(handle: Ref<HTMLElement | null>, close: () => void): void {
  let sheet: HTMLElement | null = null
  let start: { x: number; y: number } | null = null
  let claimed = false
  let distance = 0
  let samples: { y: number; at: number }[] = []

  // With reduced motion the sheet does not follow the finger; the drag still closes it.
  function follow(): void {
    if (!sheet || reducedMotion()) return
    const shown = distance >= 0 ? distance : -STRETCH_PX * (1 - Math.exp(distance / STRETCH_PX))
    sheet.style.transform = `translateY(${shown}px)`
    // The backdrop's fade-in keeps its end at the element's own opacity, so this shows through it.
    const dim = backdrop()
    if (dim) dim.style.opacity = String(1 - Math.min(1, Math.max(0, distance) / sheet.offsetHeight))
  }

  function fadeBackdrop(opacity: string): void {
    const dim = backdrop()
    if (!dim) return
    dim.style.transition = 'opacity var(--motion-fast) var(--motion-ease)'
    dim.style.opacity = opacity
  }

  function onStart(event: TouchEvent): void {
    // The drawer's swipe and pulling to refresh listen on the window; a touch on a sheet is not theirs.
    event.stopPropagation()
    if (start) {
      // A second finger: a pinch, not a drag.
      onCancel()
      return
    }
    const touch = event.touches[0]
    if (event.touches.length !== 1 || !touch || !sheet || scrolledAbove(event.target, sheet)) return
    start = { x: touch.clientX, y: touch.clientY }
    samples = [{ y: touch.clientY, at: event.timeStamp }]
    distance = 0
  }

  function onMove(event: TouchEvent): void {
    const touch = event.touches[0]
    if (!start || !touch || !sheet) return
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (!claimed) {
      if (Math.abs(dx) < SLOP_PX && Math.abs(dy) < SLOP_PX) return
      if (dy <= 0 || Math.abs(dx) > dy) {
        start = null
        return
      }
      claimed = true
      sheet.style.transition = 'none'
    }
    if (event.cancelable) event.preventDefault()
    samples.push({ y: touch.clientY, at: event.timeStamp })
    while (samples.length > 2 && event.timeStamp - samples[0]!.at > VELOCITY_WINDOW_MS) {
      samples.shift()
    }
    distance = dy - SLOP_PX
    follow()
  }

  // A menu item selects itself when a finger lifts over it, even one that went down elsewhere. The
  // pointer event comes before the touch event, so the drag still holds the touch here.
  function onPointerUp(event: PointerEvent): void {
    if (claimed) event.stopPropagation()
  }

  function onEnd(): void {
    if (!claimed || !sheet) {
      reset()
      return
    }
    const first = samples[0]!
    const last = samples[samples.length - 1]!
    const speed = (last.y - first.y) / Math.max(1, last.at - first.at)
    const flick = distance > FLICK_MIN_PX && speed > FLICK_PX_PER_MS
    if (distance > sheet.offsetHeight / 4 || flick) {
      reset()
      fadeBackdrop('0')
      // The closing animation has no start of its own, so the sheet sinks on from where it is.
      close()
      // A sheet that asks first, such as an editor with changes, stays open and settles back.
      setTimeout(() => {
        if (sheet?.isConnected && sheet.dataset.state !== 'closed') settle()
      }, 50)
      return
    }
    onCancel()
  }

  function onCancel(): void {
    const wasClaimed = claimed
    reset()
    if (wasClaimed) settle()
  }

  function settle(): void {
    if (!sheet) return
    sheet.style.transition = 'transform var(--motion-fast) var(--motion-ease)'
    sheet.style.transform = ''
    fadeBackdrop('')
  }

  function reset(): void {
    start = null
    claimed = false
    samples = []
  }

  onMounted(() => {
    sheet = handle.value?.closest<HTMLElement>('.ui-sheet') ?? null
    if (!sheet) return
    sheet.addEventListener('touchstart', onStart, { passive: true })
    // Not passive: once the drag has the touch, the list under it must not scroll as well.
    sheet.addEventListener('touchmove', onMove, { passive: false })
    sheet.addEventListener('touchend', onEnd, { passive: true })
    sheet.addEventListener('touchcancel', onCancel, { passive: true })
    sheet.addEventListener('pointerup', onPointerUp, { capture: true })
  })

  onBeforeUnmount(() => {
    if (!sheet) return
    sheet.removeEventListener('touchstart', onStart)
    sheet.removeEventListener('touchmove', onMove)
    sheet.removeEventListener('touchend', onEnd)
    sheet.removeEventListener('touchcancel', onCancel)
    sheet.removeEventListener('pointerup', onPointerUp, { capture: true })
  })
}
