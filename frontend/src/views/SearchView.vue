<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { Search } from '@lucide/vue'
import { useLiveQuery } from '@/composables/useLiveQuery'
import { useTitle } from '@/composables/useTitle'
import { db, type LocalItem } from '@/db/schema'
import { fold, matches } from '@/db/search'
import { useLibraryStore } from '@/stores/library'
import EmptyState from '@/components/EmptyState.vue'
import DatasetIcon from '@/components/datasets/DatasetIcon.vue'

/**
 * Search across everything on this device (SPEC 12): item titles, text values, option names and
 * notes, and dataset and page names, ignoring case and diacritics. Results group by dataset,
 * archived ones apart; the trash is left out.
 */
const route = useRoute()
const router = useRouter()
const library = useLibraryStore()
const { t } = useI18n()
useTitle(() => t('search.title'))
const query = computed(() => String(route.query.q ?? '').trim())
const LIMIT = 50

const result = useLiveQuery(
  async () => {
    const q = query.value
    if (!fold(q).trim()) return { items: [] as LocalItem[], parents: new Map<string, LocalItem>() }
    const items = await db.items
      .filter((i) => i.trashed_at === null && matches(i.searchText, q))
      .toArray()
    const ids = [...new Set(items.flatMap((i) => (i.parent_id ? [i.parent_id] : [])))]
    const parents = new Map(
      (await db.items.bulkGet(ids)).flatMap((p) => (p ? [[p.id, p] as const] : [])),
    )
    return { items, parents }
  },
  { items: [] as LocalItem[], parents: new Map<string, LocalItem>() },
  query,
)
// Subtasks of a trashed parent are in the trash with it.
const found = computed(() =>
  result.value.items.filter(
    (i) => !i.parent_id || result.value.parents.get(i.parent_id)?.trashed_at === null,
  ),
)
const parents = computed(() => result.value.parents)

const groups = computed(() => {
  const byDataset = new Map<string, LocalItem[]>()
  for (const item of found.value) {
    let list = byDataset.get(item.dataset_id)
    if (!list) byDataset.set(item.dataset_id, (list = []))
    list.push(item)
  }
  return library.datasets
    .filter((d) => byDataset.has(d.id))
    .map((dataset) => ({ dataset, items: byDataset.get(dataset.id)! }))
    .sort((a, b) => Number(a.dataset.archived) - Number(b.dataset.archived))
})
const datasets = computed(() => library.datasets.filter((d) => matches(fold(d.name), query.value)))
const pages = computed(() => library.pages.filter((p) => matches(fold(p.name), query.value)))
const empty = computed(() => !groups.value.length && !datasets.value.length && !pages.value.length)

function open(item: LocalItem): void {
  void router.push({ name: 'dataset', params: { id: item.dataset_id }, query: { item: item.id } })
}
</script>

<template>
  <div class="mx-auto flex w-full max-w-[760px] flex-col gap-5" data-testid="search-results">
    <h1 class="sr-only">{{ $t('search.title') }}</h1>
    <EmptyState v-if="!query" :icon="Search" :text="$t('search.prompt')" />
    <EmptyState v-else-if="empty" :icon="Search" :text="$t('search.nothing', { query })" />
    <section v-if="datasets.length || pages.length">
      <h2 class="mb-1 text-meta font-medium tracking-[0.06em] text-muted uppercase">
        {{ $t('search.places') }}
      </h2>
      <RouterLink
        v-for="dataset in datasets"
        :key="dataset.id"
        :to="{ name: 'dataset', params: { id: dataset.id } }"
        class="flex min-h-11 items-center gap-3 border-b border-line px-2"
      >
        <DatasetIcon :icon="dataset.icon" :color="dataset.color" :size="16" />{{ dataset.name }}
        <span v-if="dataset.archived" class="ui-badge ms-auto">{{
          $t('datasets.archivedBadge')
        }}</span>
      </RouterLink>
      <RouterLink
        v-for="page in pages"
        :key="page.id"
        :to="`/page/${page.id}`"
        class="flex min-h-11 items-center gap-3 border-b border-line px-2"
      >
        <DatasetIcon
          :icon="page.icon"
          :color="page.color"
          fallback="layout-dashboard"
          :size="16"
        />{{ page.name }}
      </RouterLink>
    </section>
    <section
      v-for="group in groups"
      :key="group.dataset.id"
      :data-testid="`search-group-${group.dataset.name}`"
    >
      <h2
        class="mb-1 flex items-center gap-2 text-meta font-medium tracking-[0.06em] text-muted uppercase"
      >
        <DatasetIcon :icon="group.dataset.icon" :color="group.dataset.color" :size="14" />
        {{ group.dataset.name }}
        <span class="tracking-normal tabular-nums">{{ group.items.length }}</span>
        <span v-if="group.dataset.archived" class="ui-badge tracking-normal normal-case">
          {{ $t('datasets.archivedBadge') }}
        </span>
      </h2>
      <button
        v-for="item in group.items.slice(0, LIMIT)"
        :key="item.id"
        type="button"
        class="flex min-h-11 w-full cursor-pointer items-center gap-2 border-b border-line px-2 text-start"
        :class="item.done === 1 && 'text-muted line-through'"
        @click="open(item)"
      >
        <span class="min-w-0 truncate" :class="!item.title && 'text-faint'">{{
          item.title || $t('items.untitled')
        }}</span>
        <span v-if="item.parent_id && parents.get(item.parent_id)" class="ui-meta truncate">
          · {{ parents.get(item.parent_id)!.title }}
        </span>
      </button>
      <p v-if="group.items.length > LIMIT" class="ui-meta px-2 pt-2">
        {{ $t('search.more', { count: group.items.length - LIMIT }) }}
      </p>
    </section>
  </div>
</template>
