import { computed, onScopeDispose, ref } from 'vue'
import { db, type LocalItem, type LocalOption, type LocalProperty } from '@/db/schema'
import { localDate } from '@/query/dates'
import { useLiveQuery } from './useLiveQuery'

export const byPosition = (
  a: { position: string; id: string },
  b: { position: string; id: string },
) => (a.position < b.position ? -1 : a.position > b.position ? 1 : a.id < b.id ? -1 : 1)

/** A dataset with its properties and options in order, and all its items, kept up to date. */
export function useDataset(id: () => string | undefined) {
  const structure = useLiveQuery(
    async () => {
      const datasetId = id()
      if (!datasetId) return null
      const dataset = await db.datasets.get(datasetId)
      if (!dataset) return null
      const properties = (await db.properties.where('dataset_id').equals(datasetId).toArray()).sort(
        byPosition,
      )
      const options = (
        await db.options
          .where('property_id')
          .anyOf(properties.map((p) => p.id))
          .toArray()
      ).sort(byPosition)
      return { dataset, properties, options }
    },
    null,
    id,
  )
  const allItems = useLiveQuery(
    () => {
      const datasetId = id()
      return datasetId ? db.items.where('dataset_id').equals(datasetId).toArray() : []
    },
    [] as LocalItem[],
    id,
  )
  const items = computed(() => allItems.value.filter((i) => i.dataset_id === id()))
  // Until the queries of a newly chosen dataset answer, the last one's rows must not show as its.
  const current = computed(() =>
    structure.value && structure.value.dataset.id === id() ? structure.value : null,
  )
  const dataset = computed(() => current.value?.dataset)
  const properties = computed<LocalProperty[]>(() => current.value?.properties ?? [])
  const options = computed<LocalOption[]>(() => current.value?.options ?? [])
  const optionsOf = computed(() => {
    const map = new Map<string, LocalOption[]>()
    for (const o of options.value) {
      let list = map.get(o.property_id)
      if (!list) map.set(o.property_id, (list = []))
      list.push(o)
    }
    return map
  })
  const optionById = computed(() => new Map(options.value.map((o) => [o.id, o])))
  return { dataset, properties, options, optionsOf, optionById, items }
}

export type DatasetData = ReturnType<typeof useDataset>

/** The device's local date, moving on at midnight. */
export function useToday() {
  const today = ref(localDate(Date.now()))
  const timer = setInterval(() => (today.value = localDate(Date.now())), 60_000)
  onScopeDispose(() => clearInterval(timer))
  return today
}
