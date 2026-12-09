/** What view settings can name: the title, the star, done and the dataset's properties (4.8). */
import { computed } from 'vue'
import { i18n } from '@/i18n'
import type { DatasetData } from '@/composables/useDataset'

export interface Ref {
  id: string
  name: string
  type: string
}

export function useRefs(data: DatasetData) {
  const title = computed<Ref>(() => ({
    id: 'title',
    name: data.dataset.value?.title_name || i18n.global.t('properties.titleName'),
    type: 'title',
  }))
  const properties = computed<Ref[]>(() =>
    data.properties.value.map((p) => ({ id: p.id, name: p.name, type: p.type })),
  )
  const hasDone = computed(() =>
    data.properties.value.some((p) => p.id === data.dataset.value?.done_property_id),
  )
  /** For filters: the title, the star, done when the dataset has the role, then the properties. */
  const filterable = computed<Ref[]>(() => [
    title.value,
    { id: 'star', name: i18n.global.t('items.star'), type: 'checkbox' },
    ...(hasDone.value ? [{ id: 'done', name: i18n.global.t('items.done'), type: 'checkbox' }] : []),
    ...properties.value,
  ])
  /** For sorts: the title, the star and the properties. */
  const sortable = computed<Ref[]>(() => [
    title.value,
    { id: 'star', name: i18n.global.t('items.star'), type: 'checkbox' },
    ...properties.value,
  ])
  const byId = computed(() => new Map(filterable.value.map((r) => [r.id, r])))
  return { title, properties, filterable, sortable, byId, hasDone }
}

/** A deep copy without Vue's proxies, which IndexedDB and structuredClone cannot take. */
export function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
