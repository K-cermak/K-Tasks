<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { Archive, LayoutGrid, ListChecks, Sheet, SquareKanban, Trash2 } from '@lucide/vue'
import { useDataset } from '@/composables/useDataset'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { viewOf } from '@/composables/useView'
import { update } from '@/db/repo'
import type { LocalBlock } from '@/db/schema'
import UiButton from '@/components/ui/UiButton.vue'
import DatasetIcon from '@/components/datasets/DatasetIcon.vue'
import PropertiesDialog from '@/components/datasets/PropertiesDialog.vue'
import ViewBody from '@/components/layouts/ViewBody.vue'
import ViewTools from '@/components/views/ViewTools.vue'

/**
 * A dataset shown on a page with the block's own view settings (SPEC 7.3). A trashed dataset shows
 * its name with Restore, an archived one says so with a link.
 */
const props = defineProps<{ block: LocalBlock; height: number; stretch: boolean }>()

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const phone = useMediaQuery('(max-width: 639px)')
const data = useDataset(() => props.block.dataset_id ?? undefined)
const dataset = computed(() => data.dataset.value)
const view = computed(() => viewOf(props.block))
const body = ref<HTMLElement | null>(null)
const editingProperties = ref(false)
const editingProperty = ref<string | null>(null)

const LAYOUT_ICONS = { list: ListChecks, table: Sheet, board: SquareKanban, gallery: LayoutGrid }
/** The view in a few words, in muted text beside the name: layout, filter and grouping. */
const summary = computed(() => {
  const parts = [t(`views.layouts.${view.value.layout}`)]
  const filters = view.value.filter?.items.length ?? 0
  if (filters) parts.push(t('pages.filtered', { count: filters }, filters))
  const group = data.properties.value.find((p) => p.id === view.value.group?.prop)
  if (group && view.value.layout !== 'board') parts.push(t('pages.groupedBy', { name: group.name }))
  return parts.join(' · ')
})

function updateView(fields: Record<string, unknown>): void {
  void update('block', props.block.id, fields)
}

function open(id: string): void {
  void router.push({ query: { ...route.query, item: id } })
}

function editProperty(id: string | null): void {
  editingProperty.value = id
  editingProperties.value = true
}

defineExpose({ dataset })
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col" :data-drop-dataset="dataset?.id">
    <div class="flex h-11 shrink-0 items-center gap-2 border-b border-line pe-1">
      <slot name="grip" />
      <template v-if="dataset">
        <DatasetIcon :icon="dataset.icon" :color="dataset.color" :size="16" />
        <RouterLink
          :to="{ name: 'dataset', params: { id: dataset.id } }"
          class="min-w-12 truncate font-medium hover:underline"
          data-testid="block-dataset-name"
        >
          {{ dataset.name }}
        </RouterLink>
        <span
          class="ui-meta hidden min-w-0 items-center gap-1 truncate sm:flex [@media(hover:hover)]:group-focus-within/block:hidden [@media(hover:hover)]:group-hover/block:hidden"
        >
          <component :is="LAYOUT_ICONS[view.layout]" :size="13" class="shrink-0" />{{ summary }}
        </span>
        <div
          v-if="dataset.trashed_at === null"
          class="ms-auto flex shrink-0 items-center [@media(hover:hover)]:hidden [@media(hover:hover)]:group-focus-within/block:flex [@media(hover:hover)]:group-hover/block:flex"
        >
          <ViewTools
            :data="data"
            :view="view"
            with-layout
            compact
            @update="updateView"
            @edit-properties="editProperty(null)"
          />
        </div>
      </template>
      <span v-else class="ui-meta">{{ $t('pages.missingTarget') }}</span>
      <div :class="!dataset || dataset.trashed_at !== null ? 'ms-auto' : ''">
        <slot name="menu" />
      </div>
    </div>
    <div
      v-if="dataset && dataset.trashed_at !== null"
      class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center"
    >
      <Trash2 :size="28" class="text-faint" />
      <p class="text-muted">{{ $t('pages.inTrash', { name: dataset.name }) }}</p>
      <UiButton size="sm" @click="update('dataset', dataset.id, { trashed_at: null })">
        {{ $t('trash.restore') }}
      </UiButton>
    </div>
    <div
      v-else-if="dataset && dataset.archived"
      class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center"
    >
      <Archive :size="28" class="text-faint" />
      <p class="text-muted">{{ $t('pages.archived', { name: dataset.name }) }}</p>
      <RouterLink
        :to="{ name: 'dataset', params: { id: dataset.id } }"
        class="text-accent underline"
      >
        {{ $t('pages.openDataset') }}
      </RouterLink>
    </div>
    <div
      v-else-if="dataset"
      ref="body"
      class="min-h-0 px-3 pt-2"
      :class="[
        view.layout === 'table' ? 'overflow-hidden px-0 pt-0' : 'overflow-auto overscroll-contain',
        // Room for the drag handle, which sits before each row.
        view.layout === 'list' && 'ps-8',
        stretch && !phone ? 'flex-1' : 'shrink-0',
      ]"
      :style="
        phone
          ? { maxHeight: `${height}px` }
          : stretch
            ? { minHeight: `${height}px` }
            : { height: `${height}px` }
      "
    >
      <ViewBody
        :data="data"
        :view="view"
        :view-key="`block:${block.id}`"
        :open-id="(route.query.item as string | undefined) ?? null"
        :height="height"
        :scroller="body"
        @open="open"
        @update="updateView"
        @edit-property="editProperty"
      />
    </div>
    <PropertiesDialog
      v-if="dataset"
      v-model:open="editingProperties"
      v-model:editing="editingProperty"
      :data="data"
    />
  </div>
</template>
