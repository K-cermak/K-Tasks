<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { VueDraggable } from 'vue-draggable-plus'
import { ArrowLeft, ChevronRight, GripVertical, Plus } from '@lucide/vue'
import { useDebouncedSave } from '@/composables/useDebouncedSave'
import type { DatasetData } from '@/composables/useDataset'
import { addProperty } from '@/db/datasets'
import { insertKeys } from '@/db/positions'
import { update } from '@/db/repo'
import type { LocalProperty } from '@/db/schema'
import UiSheet from '@/components/ui/UiSheet.vue'
import PropertyEditor from './PropertyEditor.vue'
import { TYPE_ICONS } from './propertyTypes'

/**
 * The Properties action of a dataset (SPEC 8.3): its properties in order, dragged to reorder, the
 * label of the title, and the editor of one property. `editing` opens a property straight away.
 */
const props = defineProps<{ data: DatasetData }>()
const open = defineModel<boolean>('open', { required: true })
const editing = defineModel<string | null>('editing', { default: null })

const { t } = useI18n()
const dataset = computed(() => props.data.dataset.value)
const current = computed(() => props.data.properties.value.find((p) => p.id === editing.value))
watch(open, (value) => {
  if (!value) editing.value = null
})

const list = ref<LocalProperty[]>([])
let dragging = false
watch(
  () => props.data.properties.value,
  (value) => {
    if (!dragging) list.value = [...value]
  },
  { immediate: true },
)

async function onDragEnd(event: { oldIndex?: number; newIndex?: number }): Promise<void> {
  dragging = false
  const { oldIndex, newIndex } = event
  const moved = newIndex === undefined ? undefined : list.value[newIndex]
  if (!moved || oldIndex === newIndex || newIndex === undefined) return
  const others = list.value.filter((p) => p.id !== moved.id).map((p) => p.position)
  await update('property', moved.id, { position: insertKeys(others, newIndex)[0] })
}

const titleName = ref(dataset.value?.title_name ?? '')
const titleSave = useDebouncedSave(async () => {
  if (dataset.value && titleName.value !== dataset.value.title_name) {
    await update('dataset', dataset.value.id, { title_name: titleName.value.trim() })
  }
})
watch(
  () => dataset.value?.title_name,
  (value) => {
    if (!titleSave.pending()) titleName.value = value ?? ''
  },
)

const roleOf = (property: LocalProperty) =>
  dataset.value?.done_property_id === property.id
    ? t('properties.roles.done')
    : dataset.value?.due_property_id === property.id
      ? t('properties.roles.due')
      : ''

async function add(): Promise<void> {
  if (!dataset.value) return
  editing.value = await addProperty(
    dataset.value.id,
    { name: t('properties.newProperty'), type: 'text' },
    [
      t('properties.status.notStarted'),
      t('properties.status.inProgress'),
      t('properties.status.done'),
    ],
  )
}
</script>

<template>
  <UiSheet
    v-model:open="open"
    :title="
      current
        ? $t('properties.editTitle', { name: dataset?.name })
        : $t('properties.listTitle', { name: dataset?.name })
    "
  >
    <div v-if="current">
      <button
        type="button"
        class="ui-button ui-button--ghost ui-button--sm -ms-2 mb-3"
        data-testid="properties-back"
        @click="editing = null"
      >
        <ArrowLeft :size="16" />{{ $t('properties.all') }}
      </button>
      <PropertyEditor
        :key="current.id"
        :property="current"
        :data="data"
        @deleted="editing = null"
      />
    </div>
    <div v-else class="flex flex-col" data-testid="properties-list">
      <label class="flex min-h-11 items-center gap-2 border-b border-line">
        <span class="grid h-8 w-5 place-items-center" />
        <component :is="TYPE_ICONS.title" :size="15" class="text-muted" />
        <input
          v-model="titleName"
          class="min-w-0 flex-1 bg-transparent outline-none"
          :placeholder="$t('properties.titleName')"
          :aria-label="$t('properties.titleLabel')"
          maxlength="100"
          @input="titleSave.schedule"
          @blur="titleSave.flush"
        />
        <span class="ui-meta">{{ $t('properties.always') }}</span>
      </label>
      <VueDraggable
        v-model="list"
        handle=".drag-handle"
        :animation="150"
        :force-fallback="true"
        :fallback-tolerance="5"
        ghost-class="opacity-30"
        @start="dragging = true"
        @end="onDragEnd"
      >
        <div
          v-for="property in list"
          :key="property.id"
          class="flex min-h-11 items-center gap-2 border-b border-line"
        >
          <span class="drag-handle grid h-8 w-5 cursor-grab place-items-center text-faint">
            <GripVertical :size="16" />
          </span>
          <button
            type="button"
            class="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 text-start"
            :data-testid="`property-${property.name}`"
            @click="editing = property.id"
          >
            <component :is="TYPE_ICONS[property.type]" :size="15" class="shrink-0 text-muted" />
            <span class="min-w-0 flex-1 truncate">{{ property.name }}</span>
            <span v-if="roleOf(property)" class="ui-badge">{{ roleOf(property) }}</span>
            <span class="ui-meta">{{ $t(`properties.types.${property.type}`) }}</span>
            <ChevronRight :size="16" class="text-faint" />
          </button>
        </div>
      </VueDraggable>
      <button
        type="button"
        class="flex min-h-11 cursor-pointer items-center gap-2 ps-1 text-muted hover:text-ink"
        data-testid="add-property"
        @click="add"
      >
        <Plus :size="16" />{{ $t('properties.add') }}
      </button>
    </div>
  </UiSheet>
</template>
