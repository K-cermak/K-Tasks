<script setup lang="ts">
import { ref } from 'vue'
import { Plus } from '@lucide/vue'
import type { DatasetData } from '@/composables/useDataset'
import type { ViewSettings } from '@/composables/useView'
import { useDebouncedSave } from '@/composables/useDebouncedSave'
import type { Condition, ConditionGroup, Filter } from '@/query/filter'
import ConditionRow from './ConditionRow.vue'
import { plain, useRefs } from './refs'

/**
 * The filter of a view (SPEC 6.1): conditions joined by and or or, with one level of groups. It
 * edits a copy and writes it as a whole on every change, typed values after a pause.
 */
const props = defineProps<{ data: DatasetData; view: ViewSettings }>()
const emit = defineEmits<{ update: [fields: Record<string, unknown>] }>()

const refs = useRefs(props.data)
const filter = ref(plain<Filter>(props.view.filter ?? { op: 'and', items: [] }))

function write(): void {
  emit('update', { filter: filter.value.items.length ? plain(filter.value) : null })
}
const typed = useDebouncedSave(() => Promise.resolve(write()), 400)

const isGroup = (e: Condition | ConditionGroup): e is ConditionGroup => 'op' in e

function set(condition: Condition, patch: Partial<Condition>, delayed = false): void {
  Object.assign(condition, patch)
  if (patch.value === undefined && 'value' in patch) delete condition.value
  if (delayed) typed.schedule()
  else write()
}

function remove(list: (Condition | ConditionGroup)[], index: number): void {
  list.splice(index, 1)
  // A group left with no conditions goes too.
  filter.value.items = filter.value.items.filter((e) => !isGroup(e) || e.items.length > 0)
  write()
}

function newCondition(): Condition {
  return { prop: 'title', cond: 'contains', value: '' }
}

function add(list: (Condition | ConditionGroup)[]): void {
  list.push(newCondition())
  write()
}

function addGroup(): void {
  filter.value.items.push({ op: 'and', items: [newCondition()] })
  write()
}

function setOp(target: { op: 'and' | 'or' }, event: Event): void {
  target.op = (event.target as HTMLSelectElement).value as 'and' | 'or'
  write()
}

const optionsOf = (c: Condition) => props.data.optionsOf.value.get(c.prop) ?? []
const control = 'ui-select h-8 min-h-8 w-full py-0 text-label pointer-coarse:h-11'
const link =
  'flex min-h-8 cursor-pointer items-center gap-1.5 self-start text-label text-muted hover:text-ink'
</script>

<template>
  <div class="flex flex-col gap-2" data-testid="filter-panel">
    <div class="text-label font-medium text-muted">{{ $t('views.filter.title') }}</div>
    <div v-for="(entry, index) in filter.items" :key="index" class="flex items-start gap-2">
      <div class="w-16 shrink-0 pt-1.5 text-label text-muted">
        <template v-if="index === 0">{{ $t('views.filter.where') }}</template>
        <select
          v-else-if="index === 1"
          :class="control"
          :value="filter.op"
          :aria-label="$t('views.filter.join')"
          @change="setOp(filter, $event)"
        >
          <option value="and">{{ $t('views.filter.and') }}</option>
          <option value="or">{{ $t('views.filter.or') }}</option>
        </select>
        <template v-else>{{ $t(`views.filter.${filter.op}`) }}</template>
      </div>
      <div
        v-if="isGroup(entry)"
        class="flex min-w-0 flex-1 flex-col gap-2 border border-line p-2"
        data-testid="filter-group"
      >
        <div v-for="(condition, n) in entry.items" :key="n" class="flex items-start gap-2">
          <div class="w-14 shrink-0 pt-1.5 text-label text-muted">
            <template v-if="n === 0">{{ $t('views.filter.where') }}</template>
            <select
              v-else-if="n === 1"
              :class="control"
              :value="entry.op"
              :aria-label="$t('views.filter.join')"
              @change="setOp(entry, $event)"
            >
              <option value="and">{{ $t('views.filter.and') }}</option>
              <option value="or">{{ $t('views.filter.or') }}</option>
            </select>
            <template v-else>{{ $t(`views.filter.${entry.op}`) }}</template>
          </div>
          <ConditionRow
            :condition="condition"
            :refs="refs.filterable.value"
            :options="optionsOf(condition)"
            @set="(patch, delayed) => set(condition, patch, delayed)"
            @remove="remove(entry.items, n)"
          />
        </div>
        <button type="button" :class="link" @click="add(entry.items)">
          <Plus :size="14" />{{ $t('views.filter.addCondition') }}
        </button>
      </div>
      <ConditionRow
        v-else
        :condition="entry"
        :refs="refs.filterable.value"
        :options="optionsOf(entry)"
        @set="(patch, delayed) => set(entry, patch, delayed)"
        @remove="remove(filter.items, index)"
      />
    </div>
    <div class="flex flex-wrap gap-x-4 gap-y-1 pt-1">
      <button type="button" :class="link" data-testid="add-condition" @click="add(filter.items)">
        <Plus :size="14" />{{ $t('views.filter.addCondition') }}
      </button>
      <button type="button" :class="link" @click="addGroup">
        <Plus :size="14" />{{ $t('views.filter.addGroup') }}
      </button>
    </div>
  </div>
</template>
