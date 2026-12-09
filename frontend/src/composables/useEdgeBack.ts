import { iosHomeScreenApp } from '@/pwa'
import { fromStartEdge, inlineEnd, useSwipe } from './useSwipe'

// As wide as the system's own back gesture on an iPhone.
const EDGE_PX = 24
const DISTANCE_PX = 80

/**
 * In the iOS Home Screen app, which has no system back gesture, a swipe from the edge where lines
 * start goes back as the page's own back arrow does (SPEC 9, Other behaviour). Not while a sheet,
 * a dialog or the image viewer is open over the page: those close first, with their own controls.
 */
export function useEdgeBack(enabled: () => boolean, back: () => void): void {
  useSwipe({
    start: (x) =>
      enabled() &&
      iosHomeScreenApp() &&
      fromStartEdge(x) <= EDGE_PX &&
      !document.querySelector(
        '.ui-sheet, [role="alertdialog"], [role="dialog"]:not([data-testid="editor"])',
      ),
    direction: inlineEnd,
    threshold: () => DISTANCE_PX,
    end: (commit) => {
      if (commit) back()
    },
  })
}
