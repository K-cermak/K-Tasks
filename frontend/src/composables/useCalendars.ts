import { computed, ref, shallowRef, watch, type Ref } from 'vue'
import { api, call, isFailure } from '@/api/client'
import { db } from '@/db/schema'
import { getMeta, setMeta } from '@/db/meta'
import { useInstanceStore } from '@/stores/instance'
import type { CalendarEvent, CalendarEvents, CalendarSource } from '@/widgets/calendar'
import { useRefresh } from './useRefresh'

interface Stored {
  zone: string
  answers: Record<string, CalendarEvents>
}

const keyOf = (blockId: string) => `calendar:${blockId}`

/** The events a calendar block last showed on this device. */
export async function storedEvents(blockId: string): Promise<CalendarEvent[]> {
  const stored = await getMeta<Stored>(db, keyOf(blockId))
  return Object.values(stored?.answers ?? {}).flatMap((answer) => answer.events)
}

/**
 * The events of a calendar block by the address of their calendar (SPEC 7.13). As with the weather,
 * the last answers stay in the local database for when there is no connection.
 */
export function useCalendars(blockId: string, sources: Ref<CalendarSource[]>, zone: Ref<string>) {
  const instance = useInstanceStore()
  const enabled = computed(() => instance.config?.calendar_blocks_enabled ?? true)
  const answers = shallowRef<Record<string, CalendarEvents>>({})
  /** The code of the failure, by address. */
  const errors = shallowRef<Record<string, string>>({})
  const loading = ref(false)
  const storeKey = keyOf(blockId)
  const urls = computed(() => [...new Set(sources.value.map((s) => s.url))])
  let run = 0

  async function refresh(): Promise<void> {
    if (!enabled.value) return
    const current = ++run
    loading.value = true
    await Promise.all(
      urls.value.map(async (url) => {
        try {
          const fresh = await call(() => api.POST('/api/v1/calendar/events', { body: { url } }))
          if (current !== run) return
          answers.value = { ...answers.value, [url]: fresh }
          const { [url]: _fixed, ...others } = errors.value
          errors.value = others
        } catch (e) {
          if (!isFailure(e)) throw e
          if (current === run) errors.value = { ...errors.value, [url]: e.code }
        }
      }),
    )
    if (current !== run) return
    loading.value = false
    const kept = urls.value.flatMap((url) =>
      answers.value[url] ? [[url, answers.value[url]]] : [],
    )
    await setMeta(db, storeKey, { zone: zone.value, answers: Object.fromEntries(kept) })
  }

  watch(
    () => [zone.value, ...urls.value].join('\n'),
    async () => {
      const current = ++run
      const stored = await getMeta<Stored>(db, storeKey)
      if (current !== run) return
      // The times of an answer are in the zone it was asked in.
      answers.value = stored?.zone === zone.value ? stored.answers : {}
      errors.value = {}
      await refresh()
    },
    { immediate: true },
  )

  /** When the oldest of the shown answers was fetched. */
  const fetchedAt = computed(() => {
    const times = urls.value.flatMap((url) => answers.value[url]?.fetched_at ?? [])
    return times.length ? Math.min(...times) : undefined
  })
  useRefresh(refresh, () => fetchedAt.value)

  return { answers, errors, loading, enabled, fetchedAt }
}
