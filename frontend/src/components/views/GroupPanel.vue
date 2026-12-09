<script setup lang="ts">
import { computed } from 'vue'
import type { DatasetData } from '@/composables/useDataset'
import { useToday } from '@/composables/useDataset'
import type { ViewSettings } from '@/composables/useView'
import { BOARD_TYPES, groupingsFor } from '@/query/catalog'
import type { Grouping } from '@/query/group'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import { groupLabel } from '@/components/layouts/groups'
import { useRefs } from './refs'

/**
 * How a view groups (SPEC 6.1): by which property and bucket, whether empty groups hide, and which
 * groups are left out; on a board the groups are its columns.
 */
const props = defineProps<{ data: DatasetData; view: ViewSettings }>()
const emit = defineEmits<{ update: [fields: Record<string, unknown>] }>()

const today = useToday()
const refs = useRefs(props.data)
const board = computed(() => props.view.layout === 'board')
const dueId = computed(() => props.data.dataset.value?.due_property_id)
const groupable = computed(() =>
  refs.properties.value.filter((p) =>
    board.value ? BOARD_TYPES.has(p.type) : groupingsFor(p.type, p.id === dueId.value).length > 0,
  ),
)
const grouping = computed(() => props.view.group)
const property = computed(() =>
  props.data.properties.value.find((p) => p.id === grouping.value?.prop),
)
const modes = computed(() =>
  property.value ? groupingsFor(property.value.type, property.value.id === dueId.value) : [],
)

function write(next: Grouping | null): void {
  emit('update', { group: next })
}

function setProp(id: string): void {
  if (!id) return write(null)
  const p = props.data.properties.value.find((x) => x.id === id)!
  const by = groupingsFor(p.type, p.id === dueId.value)[0] ?? 'option'
  write({
    prop: id,
    by: p.id === dueId.value && p.type === 'date' ? 'due' : by,
    hide_empty: false,
    hidden: [],
  })
}

/** The groups that can be shown or left out: the fixed ones of options, statuses and checkboxes. */
const keys = computed(() => {
  const p = property.value
  const g = grouping.value
  if (!p || !g) return []
  if (p.type === 'checkbox') return ['unchecked', 'checked', 'none'].slice(0, 2)
  if (p.type === 'status' && g.by === 'status_group') return ['todo', 'progress', 'done']
  if (['select', 'status', 'multi'].includes(p.type)) {
    return [...(props.data.optionsOf.value.get(p.id) ?? []).map((o) => o.id), 'none']
  }
  return []
})

function toggleHidden(key: string): void {
  const g = grouping.value
  if (!g) return
  const hidden = g.hidden ?? []
  write({ ...g, hidden: hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key] })
}

const control = 'ui-select h-8 min-h-8 py-0 text-label pointer-coarse:h-11'
</script>

<template>
  <div class="flex flex-col gap-2" data-testid="group-panel">
    <div class="text-label font-medium text-muted">
      {{ $t(board ? 'views.group.columns' : 'views.group.title') }}
    </div>
    <div class="flex flex-wrap gap-1.5">
      <select
        :class="[control, 'min-w-40 flex-1']"
        :value="grouping?.prop ?? ''"
        :aria-label="$t('views.group.property')"
        data-testid="group-property"
        @change="setProp(($event.target as HTMLSelectElement).value)"
      >
        <option v-if="!board" value="">{{ $t('views.group.none') }}</option>
        <option v-for="p in groupable" :key="p.id" :value="p.id">{{ p.name }}</option>
      </select>
      <select
        v-if="grouping && modes.length > 1"
        :class="control"
        :value="grouping.by"
        :aria-label="$t('views.group.by')"
        @change="
          write({
            ...grouping,
            by: ($event.target as HTMLSelectElement).value as Grouping['by'],
            hidden: [],
          })
        "
      >
        <option v-for="mode in modes" :key="mode" :value="mode">
          {{ $t(`views.group.modes.${mode}`) }}
        </option>
      </select>
    </div>
    <label v-if="grouping" class="flex min-h-9 cursor-pointer items-center gap-3">
      <UiCheckbox
        :model-value="grouping.hide_empty === true"
        @update:model-value="(value) => write({ ...grouping!, hide_empty: value === true })"
      />
      {{ $t('views.group.hideEmpty') }}
    </label>
    <template v-if="keys.length">
      <div class="text-label text-muted">{{ $t('views.group.shown') }}</div>
      <label v-for="key in keys" :key="key" class="flex min-h-8 cursor-pointer items-center gap-3">
        <UiCheckbox
          :model-value="!(grouping?.hidden ?? []).includes(key)"
          @update:model-value="toggleHidden(key)"
        />
        {{ groupLabel(key, grouping!, property, data.optionById.value, today).name }}
      </label>
    </template>
    <p
      v-if="!grouping || ['date', 'created', 'edited', 'completed'].includes(property?.type ?? '')"
      class="ui-hint"
    >
      {{ $t('views.group.hint') }}
    </p>
  </div>
</template>
