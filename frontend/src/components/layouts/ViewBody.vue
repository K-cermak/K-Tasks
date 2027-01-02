<script setup lang="ts">
import type { DatasetData } from '@/composables/useDataset'
import type { ViewSettings } from '@/composables/useView'
import BoardLayout from './BoardLayout.vue'
import GalleryLayout from './GalleryLayout.vue'
import ListLayout from './ListLayout.vue'
import TableLayout from './TableLayout.vue'

/** A dataset shown in the layout its view asks for (SPEC 6), on its screen or in a block. */
defineProps<{
  data: DatasetData
  view: ViewSettings
  viewKey: string
  openId?: string | null
  /** The height a table scrolls within, as a block gives it. */
  height?: number
  /** Shows the calculations of a table without the menus that change them. */
  fixedCalcs?: boolean
  /** The element the other layouts scroll in, as a block on a page. */
  scroller?: HTMLElement | null
}>()
const emit = defineEmits<{
  open: [id: string]
  update: [fields: Record<string, unknown>]
  editProperty: [id: string | null]
}>()

const list = defineModel<{ focusAdd: () => void } | null>('list', { default: null })
</script>

<template>
  <TableLayout
    v-if="view.layout === 'table'"
    :data="data"
    :view="view"
    :view-key="viewKey"
    :open-id="openId"
    :height="height"
    :fixed-calcs="fixedCalcs"
    @open="(id) => emit('open', id)"
    @update="(fields) => emit('update', fields)"
    @edit-property="(id) => emit('editProperty', id)"
  />
  <BoardLayout
    v-else-if="view.layout === 'board'"
    :data="data"
    :view="view"
    :open-id="openId"
    @open="(id) => emit('open', id)"
    @update="(fields) => emit('update', fields)"
    @edit-properties="emit('editProperty', null)"
  />
  <GalleryLayout
    v-else-if="view.layout === 'gallery'"
    :data="data"
    :view="view"
    :open-id="openId"
    :scroller="scroller"
    @open="(id) => emit('open', id)"
  />
  <ListLayout
    v-else
    :key="data.dataset.value?.id"
    :ref="(el) => (list = el as typeof list)"
    :data="data"
    :view="view"
    :view-key="viewKey"
    :open-id="openId"
    :scroller="scroller"
    @open="(id) => emit('open', id)"
  />
</template>
