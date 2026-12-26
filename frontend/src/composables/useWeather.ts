import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'
import { api, call, isFailure } from '@/api/client'
import type { components } from '@/api/schema'
import { db } from '@/db/schema'
import { getMeta, setMeta } from '@/db/meta'
import { useInstanceStore } from '@/stores/instance'

export type Weather = components['schemas']['Weather']
export interface Place {
  name: string
  lat: number
  lon: number
}

const REFRESH_MS = 30 * 60 * 1000

/**
 * The weather at a place (SPEC 7.11): asked from the server every 30 minutes while shown, and the
 * last answer kept in the local database so that offline, or when the service fails, the block
 * still has something to show with the time it was fetched.
 */
export function useWeather(place: Ref<Place | null>) {
  const instance = useInstanceStore()
  const enabled = computed(() => instance.config?.weather_blocks_enabled ?? true)
  const weather = ref<Weather | null>(null)
  const failed = ref(false)
  const loading = ref(false)
  const key = computed(() =>
    place.value ? `weather:${place.value.lat.toFixed(2)},${place.value.lon.toFixed(2)}` : null,
  )

  async function refresh(): Promise<void> {
    const current = place.value
    const storeKey = key.value
    if (!current || !storeKey || !enabled.value) return
    loading.value = true
    try {
      const fresh = await call(() =>
        api.GET('/api/v1/weather', { params: { query: { lat: current.lat, lon: current.lon } } }),
      )
      if (storeKey !== key.value) return
      weather.value = fresh
      failed.value = false
      await setMeta(db, storeKey, fresh)
    } catch (e) {
      if (!isFailure(e)) throw e
      failed.value = true
    } finally {
      loading.value = false
    }
  }

  watch(
    key,
    async (value) => {
      weather.value = value ? ((await getMeta<Weather>(db, value)) ?? null) : null
      failed.value = false
      await refresh()
    },
    { immediate: true },
  )

  const timer = setInterval(() => void refresh(), REFRESH_MS)
  const onOnline = () => void refresh()
  // Timers sleep with a hidden page; coming back after a while asks again.
  const onVisible = () => {
    if (
      document.visibilityState === 'visible' &&
      weather.value &&
      Date.now() - weather.value.fetched_at > REFRESH_MS
    )
      void refresh()
  }
  window.addEventListener('online', onOnline)
  document.addEventListener('visibilitychange', onVisible)
  onScopeDispose(() => {
    clearInterval(timer)
    window.removeEventListener('online', onOnline)
    document.removeEventListener('visibilitychange', onVisible)
  })

  return { weather, failed, loading, enabled, refresh }
}
