<script setup lang="ts">
import { ref, watch } from 'vue'
import { VueDraggable } from 'vue-draggable-plus'
import { GripVertical, Plus, X } from '@lucide/vue'
import type { DatasetData } from '@/composables/useDataset'
import type { ViewSettings } from '@/composables/useView'
import type { Sort } from '@/query/sort'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import { plain, useRefs } from './refs'

/** The sorts of a view, applied in order, and whether done items go last (SPEC 6.1). */
const props = defineProps<{ data: DatasetData; view: ViewSettings }>()
const emit = defineEmits<{ update: [fields: Record<string, unknown>] }>()

const refs = useRefs(props.data)
const sorts = ref<Sort[]>(plain(props.view.sorts))
watch(
  () => props.view.sorts,
  (value) => (sorts.value = plain(value)),
)

function write(next: Sort[]): void {
  sorts.value = next
  emit('update', { sorts: plain(next) })
}

function add(): void {
  const used = new Set(sorts.value.map((s) => s.prop))
  const free = refs.sortable.value.find((r) => !used.has(r.id))
  if (free) write([...sorts.value, { prop: free.id, dir: 'asc' }])
}

const control = 'ui-select h-8 min-h-8 py-0 text-label pointer-coarse:h-11'
</script>

<template>
  <div class="flex flex-col gap-2" data-testid="sort-panel">
    <div class="text-label font-medium text-muted">{{ $t('views.sort.title') }}</div>
    <VueDraggable
      :model-value="sorts"
      handle=".drag-handle"
      :animation="150"
      :force-fallback="true"
      class="flex flex-col gap-1.5"
      @update:model-value="(value: Sort[]) => write(value)"
    >
      <div v-for="(sort, index) in sorts" :key="sort.prop" class="flex items-center gap-1.5">
        <span
          class="drag-handle grid h-8 w-5 cursor-grab place-items-center text-faint"
          aria-hidden="true"
        >
          <GripVertical :size="16" />
        </span>
        <select
          :class="[control, 'min-w-0 flex-1']"
          :value="sort.prop"
          :aria-label="$t('views.sort.property')"
          @change="
            write(
              sorts.map((s, i) =>
                i === index ? { ...s, prop: ($event.target as HTMLSelectElement).value } : s,
              ),
            )
          "
        >
          <option
            v-for="r in refs.sortable.value"
            :key="r.id"
            :value="r.id"
            :disabled="r.id !== sort.prop && sorts.some((s) => s.prop === r.id)"
          >
            {{ r.name }}
          </option>
        </select>
        <select
          :class="control"
          :value="sort.dir"
          :aria-label="$t('views.sort.direction')"
          @change="
            write(
              sorts.map((s, i) =>
                i === index
                  ? { ...s, dir: ($event.target as HTMLSelectElement).value as Sort['dir'] }
                  : s,
              ),
            )
          "
        >
          <option value="asc">{{ $t('views.sort.asc') }}</option>
          <option value="desc">{{ $t('views.sort.desc') }}</option>
        </select>
        <button
          type="button"
          class="ui-icon-button size-8"
          :aria-label="$t('views.sort.remove')"
          :title="$t('views.sort.remove')"
          @click="write(sorts.filter((_, i) => i !== index))"
        >
          <X :size="15" />
        </button>
      </div>
    </VueDraggable>
    <button
      v-if="sorts.length < 10"
      type="button"
      class="flex min-h-8 cursor-pointer items-center gap-1.5 self-start text-label text-muted hover:text-ink"
      data-testid="add-sort"
      @click="add"
    >
      <Plus :size="14" />{{ $t('views.sort.add') }}
    </button>
    <label class="flex min-h-9 cursor-pointer items-center gap-3">
      <UiCheckbox
        :model-value="view.done_last"
        @update:model-value="(value) => emit('update', { done_last: value === true })"
      />
      {{ $t('views.sort.doneLast') }}
    </label>
    <p class="ui-hint">{{ $t('views.sort.hint') }}</p>
  </div>
</template>
