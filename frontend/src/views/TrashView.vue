<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { Trash2, Undo2 } from '@lucide/vue'
import { useLiveQuery } from '@/composables/useLiveQuery'
import { useTitle } from '@/composables/useTitle'
import { purge, update } from '@/db/repo'
import { db, type LocalItem } from '@/db/schema'
import { useConfirmStore } from '@/stores/confirm'
import { useInstanceStore } from '@/stores/instance'
import { useLibraryStore } from '@/stores/library'
import EmptyState from '@/components/EmptyState.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { iconButton } from '@/components/ui/menu'
import DatasetIcon from '@/components/datasets/DatasetIcon.vue'

/** Trashed items, datasets and pages, with Restore, Delete forever and Empty trash (SPEC 12). */
const { t } = useI18n()
useTitle(() => t('nav.trash'))
const route = useRoute()
const router = useRouter()
const confirm = useConfirmStore()
const instance = useInstanceStore()
const library = useLibraryStore()

const datasets = computed(() => library.all.filter((d) => d.trashed_at !== null))
const pages = computed(() => library.allPages.filter((p) => p.trashed_at !== null))
// Items whose dataset is trashed go with it; subtasks of a trashed parent go with the parent.
const items = useLiveQuery(async () => {
  const trashed = await db.items.filter((i) => i.trashed_at !== null).toArray()
  const live = new Set(
    (await db.datasets.toArray()).filter((d) => d.trashed_at === null).map((d) => d.id),
  )
  const parents = new Set(trashed.map((i) => i.id))
  return trashed
    .filter((i) => live.has(i.dataset_id) && !(i.parent_id && parents.has(i.parent_id)))
    .sort((a, b) => b.trashed_at! - a.trashed_at!)
}, [] as LocalItem[])
const datasetOf = (id: string) => library.all.find((d) => d.id === id)
const days = computed(() => instance.config?.trash_retention_days ?? 0)
const empty = computed(() => !datasets.value.length && !items.value.length && !pages.value.length)

async function forever(
  entity: 'item' | 'dataset' | 'page',
  id: string,
  name: string,
): Promise<void> {
  const yes = await confirm.ask({
    title: t('trash.deleteTitle', { name: name || t('items.untitled') }),
    message: t('trash.deleteMessage'),
    confirmLabel: t('trash.delete'),
    danger: true,
  })
  if (yes) await purge(entity, id)
}

async function emptyTrash(): Promise<void> {
  const yes = await confirm.ask({
    title: t('trash.emptyTitle'),
    message: t('trash.emptyMessage'),
    confirmLabel: t('trash.empty'),
    danger: true,
  })
  if (!yes) return
  for (const item of items.value) await purge('item', item.id)
  for (const dataset of datasets.value) await purge('dataset', dataset.id)
  for (const page of pages.value) await purge('page', page.id)
}

function open(item: LocalItem): void {
  void router.push({ query: { ...route.query, item: item.id } })
}
</script>

<template>
  <div class="mx-auto flex w-full max-w-[760px] flex-col gap-4" data-testid="trash">
    <div class="flex items-center gap-3">
      <h1
        class="flex-1 text-[calc(var(--type)*1.375)] font-semibold tracking-[-0.02em] max-sm:sr-only"
      >
        {{ $t('nav.trash') }}
      </h1>
      <UiButton
        v-if="!empty"
        size="sm"
        variant="danger"
        data-testid="empty-trash"
        @click="emptyTrash"
      >
        {{ $t('trash.empty') }}
      </UiButton>
    </div>
    <p class="ui-meta">
      {{ days ? $t('trash.period', { count: days }, days) : $t('trash.kept') }}
    </p>
    <EmptyState v-if="empty" :icon="Trash2" :text="$t('trash.nothing')" />
    <ul v-else class="border-t border-line">
      <li
        v-for="dataset in datasets"
        :key="dataset.id"
        class="flex min-h-11 items-center gap-3 border-b border-line ps-2"
        :data-testid="`trashed-${dataset.name}`"
      >
        <DatasetIcon :icon="dataset.icon" :color="dataset.color" :size="16" />
        <span class="min-w-0 flex-1 truncate">{{ dataset.name }}</span>
        <span class="ui-meta">{{ $t('trash.dataset') }}</span>
        <button
          type="button"
          :class="iconButton"
          :aria-label="$t('trash.restore')"
          :title="$t('trash.restore')"
          @click="update('dataset', dataset.id, { trashed_at: null })"
        >
          <Undo2 :size="16" />
        </button>
        <button
          type="button"
          :class="iconButton"
          :aria-label="$t('trash.delete')"
          :title="$t('trash.delete')"
          @click="forever('dataset', dataset.id, dataset.name)"
        >
          <Trash2 :size="16" />
        </button>
      </li>
      <li
        v-for="page in pages"
        :key="page.id"
        class="flex min-h-11 items-center gap-3 border-b border-line ps-2"
        :data-testid="`trashed-${page.name}`"
      >
        <DatasetIcon :icon="page.icon" :color="page.color" fallback="layout-dashboard" :size="16" />
        <span class="min-w-0 flex-1 truncate">{{ page.name }}</span>
        <span class="ui-meta">{{ $t('pages.kinds.page') }}</span>
        <button
          type="button"
          :class="iconButton"
          :aria-label="$t('trash.restore')"
          :title="$t('trash.restore')"
          @click="update('page', page.id, { trashed_at: null })"
        >
          <Undo2 :size="16" />
        </button>
        <button
          type="button"
          :class="iconButton"
          :aria-label="$t('trash.delete')"
          :title="$t('trash.delete')"
          @click="forever('page', page.id, page.name)"
        >
          <Trash2 :size="16" />
        </button>
      </li>
      <li
        v-for="item in items"
        :key="item.id"
        class="flex min-h-11 items-center gap-3 border-b border-line ps-2"
        :data-testid="`trashed-${item.title}`"
      >
        <button
          type="button"
          class="min-w-0 flex-1 cursor-pointer truncate text-start"
          :class="!item.title && 'text-faint'"
          @click="open(item)"
        >
          {{ item.title || $t('items.untitled') }}
        </button>
        <span v-if="datasetOf(item.dataset_id)" class="ui-meta flex items-center gap-1.5">
          <DatasetIcon
            :icon="datasetOf(item.dataset_id)!.icon"
            :color="datasetOf(item.dataset_id)!.color"
            :size="13"
          />
          {{ datasetOf(item.dataset_id)!.name }}
        </span>
        <button
          type="button"
          :class="iconButton"
          :aria-label="$t('trash.restore')"
          :title="$t('trash.restore')"
          data-testid="restore"
          @click="update('item', item.id, { trashed_at: null })"
        >
          <Undo2 :size="16" />
        </button>
        <button
          type="button"
          :class="iconButton"
          :aria-label="$t('trash.delete')"
          :title="$t('trash.delete')"
          @click="forever('item', item.id, item.title)"
        >
          <Trash2 :size="16" />
        </button>
      </li>
    </ul>
  </div>
</template>
