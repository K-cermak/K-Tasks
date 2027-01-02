<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { Archive, LayoutGrid, ListChecks, Sheet, SquareKanban, Trash2 } from '@lucide/vue'
import { useDataset } from '@/composables/useDataset'
import { useOpenItem } from '@/composables/useOpenItem'
import { viewOf } from '@/composables/useView'
import { update } from '@/db/repo'
import type { LocalBlock } from '@/db/schema'
import UiButton from '@/components/ui/UiButton.vue'
import DatasetIcon from '@/components/datasets/DatasetIcon.vue'
import PropertiesDialog from '@/components/datasets/PropertiesDialog.vue'
import ViewBody from '@/components/layouts/ViewBody.vue'
import ViewTools from '@/components/views/ViewTools.vue'
import BlockTitle from './BlockTitle.vue'

/**
 * A dataset shown on a page with the block's own view settings (SPEC 7.3). A trashed dataset shows
 * its name with Restore, an archived one says so with a link. The view tools change the block, so
 * they show only while the page is edited; otherwise the header summarises the view.
 */
const props = defineProps<{
  block: LocalBlock
  height: number
  stretch: boolean
  editing: boolean
  header: boolean
}>()

const { t } = useI18n()
const route = useRoute()
const data = useDataset(() => props.block.dataset_id ?? undefined)
const dataset = computed(() => data.dataset.value)
const view = computed(() => viewOf(props.block))
const body = ref<HTMLElement | null>(null)
const root = ref<HTMLElement | null>(null)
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

const open = useOpenItem()

function editProperty(id: string | null): void {
  editingProperty.value = id
  editingProperties.value = true
}

// Below this width the tools, with the counts they may show, would push the block's menu out.
const TOOLS_WIDTH = 400
const narrow = ref(false)
const resize = new ResizeObserver(([entry]) => {
  if (entry) narrow.value = entry.contentRect.width < TOOLS_WIDTH
})
onMounted(() => resize.observe(root.value!))
onBeforeUnmount(() => resize.disconnect())

defineExpose({ dataset })
</script>

<template>
  <div ref="root" class="flex min-h-0 flex-1 flex-col" :data-drop-dataset="dataset?.id">
    <!-- Without its dataset the block has nothing but the header to show. -->
    <div
      v-if="header || !dataset"
      class="flex h-11 shrink-0 items-center gap-2 border-b border-line pe-1"
    >
      <slot name="grip" />
      <template v-if="dataset">
        <BlockTitle :block="block">
          <DatasetIcon :icon="dataset.icon" :color="dataset.color" :size="16" />
          <RouterLink
            :to="{ name: 'dataset', params: { id: dataset.id } }"
            class="min-w-12 truncate font-medium hover:underline"
            data-testid="block-dataset-name"
          >
            {{ dataset.name }}
          </RouterLink>
        </BlockTitle>
        <span v-if="!editing" class="ui-meta hidden min-w-0 items-center gap-1 truncate sm:flex">
          <component :is="LAYOUT_ICONS[view.layout]" :size="13" class="shrink-0" />{{ summary }}
        </span>
        <div
          v-if="editing && dataset.trashed_at === null"
          class="ms-auto flex shrink-0 items-center"
        >
          <ViewTools
            :data="data"
            :view="view"
            with-layout
            compact
            :narrow="narrow"
            @update="updateView"
            @edit-properties="editProperty(null)"
          />
        </div>
      </template>
      <span v-else class="ui-meta">{{ $t('pages.missingTarget') }}</span>
      <div :class="!editing || !dataset || dataset.trashed_at !== null ? 'ms-auto' : ''">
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
        view.layout === 'table'
          ? 'overflow-hidden px-0 pt-0'
          : stretch
            ? 'overflow-x-clip'
            : 'overflow-auto overscroll-x-contain',
        // Room for the drag handle, which sits before each row; touch has none.
        view.layout === 'list' && 'ps-8 pointer-coarse:ps-3',
        stretch ? 'flex-1' : 'shrink-0',
      ]"
      :style="stretch ? { minHeight: `${height}px` } : { height: `${height}px` }"
    >
      <ViewBody
        :data="data"
        :view="view"
        :view-key="`block:${block.id}`"
        :open-id="(route.query.item as string | undefined) ?? null"
        :height="height"
        :fixed-calcs="!editing"
        :scroller="stretch ? null : body"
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
