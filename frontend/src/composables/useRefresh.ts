import { onScopeDispose } from 'vue'

const REFRESH_MS = 30 * 60 * 1000

/**
 * Asks again every half an hour while the block is shown, when the connection comes back, and when
 * the page is opened again with an old answer, because timers sleep with a hidden page.
 */
export function useRefresh(
  refresh: () => Promise<void>,
  fetchedAt: () => number | undefined,
): void {
  const run = () => void refresh()
  const timer = setInterval(run, REFRESH_MS)
  const onVisible = () => {
    const at = fetchedAt()
    if (document.visibilityState === 'visible' && at && Date.now() - at > REFRESH_MS) run()
  }
  window.addEventListener('online', run)
  document.addEventListener('visibilitychange', onVisible)
  onScopeDispose(() => {
    clearInterval(timer)
    window.removeEventListener('online', run)
    document.removeEventListener('visibilitychange', onVisible)
  })
}
