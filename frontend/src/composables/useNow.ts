import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'

/**
 * The current time for a block that shows it, renewed every second, or every minute when nothing
 * shows seconds. It wakes at the next whole one, so the time never lags.
 */
export function useNow(seconds: () => boolean): Ref<Date> {
  const now = ref(new Date())
  let timer: ReturnType<typeof setTimeout> | undefined
  function tick(): void {
    now.value = new Date()
    const step = seconds() ? 1000 : 60_000
    timer = setTimeout(tick, step - (now.value.getTime() % step) + 5)
  }
  function restart(): void {
    clearTimeout(timer)
    tick()
  }
  // Turning the seconds on must not wait for the minute the clock is asleep for.
  watch(seconds, restart)
  onMounted(() => {
    tick()
    document.addEventListener('visibilitychange', restart)
  })
  onBeforeUnmount(() => {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', restart)
  })
  return now
}
