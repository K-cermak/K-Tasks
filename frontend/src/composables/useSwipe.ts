import { onBeforeUnmount, onMounted, toValue, watch, type MaybeRefOrGetter } from 'vue'

// A finger that has moved less than this has not yet shown which way it is going.
export const SLOP_PX = 10
// A quick flick counts even when it is short.
export const FLICK_PX_PER_MS = 0.5
export const FLICK_MIN_PX = 24

export interface SwipeOptions {
  /** The element listened on; the whole window when left out. */
  target?: MaybeRefOrGetter<HTMLElement | null | undefined>
  /** Whether a touch starting at this point may become the swipe. */
  start: (x: number, y: number, target: EventTarget | null) => boolean
  /** Asked again on every move: something else, such as a card picked up, can take the touch. */
  allowed?: () => boolean
  /** The way the swipe goes on screen: 1 to the right, -1 to the left. */
  direction: () => 1 | -1
  /** How far the finger has to travel, in px, for the swipe to count. */
  threshold: () => number
  /** While the finger moves, how far it has gone the swipe's way (never below 0). */
  move?: (distance: number) => void
  /** When the finger lifts or the touch is taken away, whether the swipe counts. */
  end: (commit: boolean) => void
}

/**
 * A horizontal swipe on a touch screen, such as opening the drawer from the screen's edge. The
 * swipe only takes a touch that moves mostly sideways and its way, and it keeps the page from
 * scrolling once it has; anything else is left to the page: scrolling, a long-press, pulling to sync.
 */
export function useSwipe(options: SwipeOptions): void {
  let start: { x: number; y: number; at: number } | null = null
  let claimed = false
  let distance = 0

  function element(): EventTarget {
    return (options.target ? toValue(options.target) : null) ?? window
  }

  function onStart(event: TouchEvent): void {
    if (start) {
      // A second finger: a pinch or a scroll, not a swipe.
      reset(true)
      return
    }
    const touch = event.touches[0]
    if (event.touches.length !== 1 || !touch) return
    if (!options.start(touch.clientX, touch.clientY, event.target)) return
    start = { x: touch.clientX, y: touch.clientY, at: event.timeStamp }
    claimed = false
    distance = 0
    // Only a listener that is not passive can keep the page from scrolling under the swipe, and it
    // costs scrolling smoothness, so it is there only while a swipe may be on its way.
    window.addEventListener('touchmove', onMove, { passive: false })
  }

  function onMove(event: TouchEvent): void {
    const touch = event.touches[0]
    if (!start || !touch || event.touches.length !== 1) return
    if (options.allowed && !options.allowed()) {
      reset(true)
      return
    }
    const dx = (touch.clientX - start.x) * options.direction()
    const dy = touch.clientY - start.y
    if (!claimed) {
      if (Math.abs(dx) < SLOP_PX && Math.abs(dy) < SLOP_PX) return
      if (dx <= Math.abs(dy) * 1.2) {
        reset(false)
        return
      }
      claimed = true
    }
    if (event.cancelable) event.preventDefault()
    distance = Math.max(0, dx)
    options.move?.(distance)
  }

  function onEnd(event: TouchEvent): void {
    if (!start) return
    const flick =
      distance > FLICK_MIN_PX &&
      distance / Math.max(1, event.timeStamp - start.at) > FLICK_PX_PER_MS
    reset(claimed, distance > options.threshold() || flick)
  }

  function reset(notify: boolean, commit = false): void {
    window.removeEventListener('touchmove', onMove)
    const wasClaimed = claimed
    start = null
    claimed = false
    if (notify && wasClaimed) options.end(commit)
  }

  const onCancel = () => reset(true)
  let bound: EventTarget | null = null
  function bind(): void {
    unbind()
    bound = element()
    bound.addEventListener('touchstart', onStart as EventListener, { passive: true })
    bound.addEventListener('touchend', onEnd as EventListener, { passive: true })
    bound.addEventListener('touchcancel', onCancel, { passive: true })
  }
  function unbind(): void {
    if (!bound) return
    bound.removeEventListener('touchstart', onStart as EventListener)
    bound.removeEventListener('touchend', onEnd as EventListener)
    bound.removeEventListener('touchcancel', onCancel)
    bound = null
  }

  onMounted(bind)
  if (options.target) watch(() => toValue(options.target), bind)
  onBeforeUnmount(() => {
    reset(false)
    unbind()
  })
}

/** How far a point is from the edge where lines start: the left one, or the right in RTL. */
export function fromStartEdge(x: number): number {
  return inlineEnd() === 1 ? x : window.innerWidth - x
}

/** 1 when the inline end of the page is on the right, -1 for right-to-left languages. */
export function inlineEnd(): 1 | -1 {
  return document.documentElement.dir === 'rtl' ? -1 : 1
}

export function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
