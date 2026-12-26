<script setup lang="ts">
import { computed } from 'vue'
import { VueDraggable } from 'vue-draggable-plus'
import { Eye, EyeOff, GripVertical, Settings2 } from '@lucide/vue'
import type { DatasetData } from '@/composables/useDataset'
import type { ViewSettings } from '@/composables/useView'
import { TYPE_ICONS } from '@/components/datasets/propertyTypes'
import { useRefs } from './refs'

/**
 * Which properties a view shows and in what order (SPEC 6.1); the title always shows, and a
 * table keeps its width in the same list.
 */
const props = defineProps<{ data: DatasetData; view: ViewSettings }>()
const emit = defineEmits<{ update: [fields: Record<string, unknown>]; edit: [] }>()

const refs = useRefs(props.data)
type Entry = ViewSettings['props'][number]
const title = computed(() => props.view.props.find((p) => p.id === 'title'))
const shown = computed(() =>
  props.view.props.filter((p) => props.data.properties.value.some((x) => x.id === p.id)),
)
const hidden = computed(() =>
  refs.properties.value.filter((p) => !props.view.props.some((x) => x.id === p.id)),
)
const nameOf = (id: string) => refs.properties.value.find((p) => p.id === id)
// The done checkbox is the checkbox in front of every item, not a property to show.
const isDoneBox = (id: string) =>
  id === props.data.dataset.value?.done_property_id && nameOf(id)?.type === 'checkbox'

function write(list: Entry[]): void {
  emit('update', { props: [...(title.value ? [title.value] : []), ...list] })
}
</script>

<template>
  <div class="flex flex-col" data-testid="props-panel">
    <div class="mb-1 text-label font-medium text-muted">{{ $t('views.props.title') }}</div>
    <div class="flex min-h-9 items-center gap-2 text-muted">
      <span class="w-5" />
      <component :is="TYPE_ICONS.title" :size="15" />
      <span class="flex-1 text-ink">{{ refs.title.value.name }}</span>
      <span class="ui-meta">{{ $t('properties.always') }}</span>
    </div>
    <VueDraggable
      :model-value="shown"
      handle=".drag-handle"
      :animation="150"
      :force-fallback="true"
      :fallback-tolerance="5"
      @update:model-value="(list: Entry[]) => write(list)"
    >
      <div
        v-for="entry in shown"
        v-show="!isDoneBox(entry.id)"
        :key="entry.id"
        class="flex min-h-9 items-center gap-2"
      >
        <span
          class="drag-handle grid h-8 w-5 cursor-grab place-items-center text-faint"
          aria-hidden="true"
        >
          <GripVertical :size="16" />
        </span>
        <component :is="TYPE_ICONS[nameOf(entry.id)!.type]" :size="15" class="text-muted" />
        <span class="min-w-0 flex-1 truncate">{{ nameOf(entry.id)!.name }}</span>
        <button
          type="button"
          class="ui-icon-button size-8"
          :aria-label="$t('views.props.hide', { name: nameOf(entry.id)!.name })"
          :title="$t('views.props.hide', { name: nameOf(entry.id)!.name })"
          @click="write(shown.filter((p) => p.id !== entry.id))"
        >
          <Eye :size="16" />
        </button>
      </div>
    </VueDraggable>
    <div
      v-for="p in hidden"
      v-show="!isDoneBox(p.id)"
      :key="p.id"
      class="flex min-h-9 items-center gap-2 text-muted"
    >
      <span class="w-5" />
      <component :is="TYPE_ICONS[p.type]" :size="15" />
      <span class="min-w-0 flex-1 truncate">{{ p.name }}</span>
      <button
        type="button"
        class="ui-icon-button size-8"
        :aria-label="$t('views.props.show', { name: p.name })"
        :title="$t('views.props.show', { name: p.name })"
        :data-testid="`show-${p.name}`"
        @click="write([...shown, { id: p.id, width: null }])"
      >
        <EyeOff :size="16" />
      </button>
    </div>
    <button
      type="button"
      class="mt-1 flex min-h-9 cursor-pointer items-center gap-2 self-start text-label text-muted hover:text-ink"
      @click="emit('edit')"
    >
      <Settings2 :size="15" />{{ $t('views.props.edit') }}
    </button>
  </div>
</template>
