import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { useCollapsed } from '@/composables/useCollapsed'
import { useLiveQuery } from '@/composables/useLiveQuery'
import { db, type LocalDataset } from '@/db/schema'

/** The datasets and pages of the drawer and the dialogs, with the count of open items (SPEC 8.1). */
export const useLibraryStore = defineStore('library', () => {
  const all = useLiveQuery(() => db.datasets.orderBy('position').toArray(), [])
  const pages = useLiveQuery(() => db.pages.orderBy('position').toArray(), [])
  /** Top-level items not done and not in the trash, per dataset. */
  const open = useLiveQuery(async () => {
    const counts = new Map<string, number>()
    await db.items.each((item) => {
      if (item.parent_id || item.trashed_at !== null || item.done) return
      counts.set(item.dataset_id, (counts.get(item.dataset_id) ?? 0) + 1)
    })
    return counts
  }, new Map<string, number>())

  const live = (d: LocalDataset) => d.trashed_at === null
  const datasets = computed(() => all.value.filter((d) => d.kind === 'dataset' && live(d)))
  const active = computed(() => datasets.value.filter((d) => !d.archived))
  const templates = computed(() => all.value.filter((d) => d.kind === 'template' && live(d)))
  const livePages = computed(() => pages.value.filter((p) => p.trashed_at === null))

  /** The New dataset dialog, opened from the drawer and elsewhere. */
  const creating = ref(false)
  /** The drawer's sections, `pages` and `datasets`; adding to one from anywhere expands it. */
  const sections = useCollapsed('drawer')

  return {
    all,
    datasets,
    active,
    templates,
    pages: livePages,
    allPages: pages,
    open,
    creating,
    sections,
  }
})
