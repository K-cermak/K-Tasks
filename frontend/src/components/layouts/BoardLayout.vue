<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { VueDraggable } from 'vue-draggable-plus'
import { Plus, SquareKanban } from '@lucide/vue'
import type { DatasetData } from '@/composables/useDataset'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { useEvaluated, type ViewSettings } from '@/composables/useView'
import { formatCalc } from '@/display'
import { addItem } from '@/db/items'
import { insertKeys } from '@/db/positions'
import { update } from '@/db/repo'
import type { LocalItem } from '@/db/schema'
import { BOARD_TYPES } from '@/query/catalog'
import { NO_VALUE, type Grouping } from '@/query/group'
import { colorVar } from '@/palette'
import { useSelectionStore } from '@/stores/selection'
import { useSyncStore } from '@/stores/sync'
import EmptyState from '@/components/EmptyState.vue'
import ItemCard from './ItemCard.vue'
import { groupLabel, groupValues } from './groups'
import { clickSelects, droppedOnOtherDataset, subtaskCounts, useCovers } from './shared'

/**
 * The board layout of SPEC 6.4: a column per option of a select or status, or per state of a
 * checkbox, plus "No value"; dragging a card to another column sets the value, and within a column,
 * without sorts, its place. On phones the columns snap as they scroll sideways.
 */
const props = defineProps<{ data: DatasetData; view: ViewSettings; openId?: string | null }>()
const emit = defineEmits<{
  open: [id: string]
  update: [fields: Record<string, unknown>]
  editProperties: []
}>()

const sync = useSyncStore()
const selection = useSelectionStore()
const phone = useMediaQuery('(max-width: 639px)')

/** The board's columns are its grouping; without a fitting one, the first property that can. */
const grouping = computed<Grouping | null>(() => {
  const props_ = props.data.properties.value
  const current = props.view.group
  const chosen = current && props_.find((p) => p.id === current.prop && BOARD_TYPES.has(p.type))
  if (chosen) return { ...current, by: chosen.type === 'status' ? current.by : 'option' }
  const first = props_.find((p) => BOARD_TYPES.has(p.type))
  return first ? { prop: first.id, by: 'option', hide_empty: false, hidden: [] } : null
})
const property = computed(() =>
  props.data.properties.value.find((p) => p.id === grouping.value?.prop),
)
const { evaluated, today } = useEvaluated(props.data, () =>
  grouping.value ? { ...props.view, group: grouping.value } : undefined,
)
const counts = computed(() => subtaskCounts(props.data.items.value))
const covers = useCovers(props.data, () => props.view.card.cover)
const dueId = computed(() => props.data.dataset.value?.due_property_id ?? null)
const visible = computed(() => {
  const byId = new Map(props.data.properties.value.map((p) => [p.id, p]))
  return props.view.props.flatMap((p) => {
    const property_ = byId.get(p.id)
    return property_ && property_.id !== grouping.value?.prop ? [property_] : []
  })
})
const order = computed(() =>
  (evaluated.value?.groups ?? []).flatMap((g) => g.items.map((i) => i.id)),
)

// Local copies for the drag lists, refreshed whenever no drag is under way.
const columns = ref<{ key: string; items: LocalItem[] }[]>([])
let dragging = false
watch(
  evaluated,
  (value) => {
    if (!dragging)
      columns.value = (value?.groups ?? []).map((g) => ({ key: g.key, items: [...g.items] }))
  },
  { immediate: true },
)

function label(key: string) {
  return groupLabel(key, grouping.value!, property.value, props.data.optionById.value, today.value)
}

const colorOf = (key: string) => props.data.optionById.value.get(key)?.color

async function add(key: string): Promise<void> {
  const dataset = props.data.dataset.value
  if (!dataset || !sync.hasRoom()) return
  const id = await addItem(dataset.id, {
    values: groupValues(key, grouping.value, property.value, props.data.options.value),
  })
  emit('open', id)
}

/** The value a card gets when it is dropped into a column, from the column it left. */
function moveValue(from: string, to: string): unknown {
  const p = property.value!
  if (p.type === 'multi') {
    return {
      add: to === NO_VALUE ? [] : [to],
      remove: from === NO_VALUE ? [] : [from],
    }
  }
  const values = groupValues(to, grouping.value, p, props.data.options.value)
  return values[p.id] ?? null
}

async function onEnd(event: {
  item: HTMLElement
  from: HTMLElement
  to: HTMLElement
}): Promise<void> {
  dragging = false
  const id = event.item.dataset.item
  const from = event.from.dataset.column
  const to = event.to.dataset.column
  const column = columns.value.find((c) => c.key === to)
  const card = column?.items.find((i) => i.id === id)
  if (!id || from === undefined || to === undefined || !column || !card) return
  if (droppedOnOtherDataset(event, id, card.dataset_id)) {
    columns.value = (evaluated.value?.groups ?? []).map((g) => ({
      key: g.key,
      items: [...g.items],
    }))
    return
  }
  const fields: Record<string, unknown> = {}
  if (from !== to) fields[`value:${property.value!.id}`] = moveValue(from, to)
  if (props.view.sorts.length === 0) {
    const others = column.items.filter((i) => i.id !== id)
    const index = column.items.indexOf(card)
    const prev = others[index - 1]?.position
    const next = others[index]?.position
    // Positions are kept among all items; only a card out of order among its neighbours moves.
    if ((prev && prev >= card.position) || (next && next <= card.position) || from !== to) {
      fields.position = insertKeys(
        others.map((i) => i.position),
        index,
      )[0]
    }
  }
  if (Object.keys(fields).length) await update('item', id, fields)
}

function onCardClick(event: MouseEvent, item: LocalItem): void {
  if (clickSelects(event, item.id, order.value, selection)) return
  emit('open', item.id)
}

const propertyOf = (id: string) => props.data.properties.value.find((p) => p.id === id)
const calcsOf = (key: string) => evaluated.value?.groups.find((g) => g.key === key)?.calcs ?? {}
const width = computed(() =>
  props.view.card.size === 'small' ? 220 : props.view.card.size === 'large' ? 340 : 272,
)
</script>

<template>
  <EmptyState
    v-if="!grouping"
    :icon="SquareKanban"
    :text="$t('views.board.needsProperty')"
    class="pt-8!"
  />
  <div
    v-else
    class="flex items-start gap-3 overflow-x-auto pb-4 max-sm:-mx-4 max-sm:snap-x max-sm:snap-mandatory max-sm:scroll-px-4 max-sm:px-4"
    data-testid="board-layout"
  >
    <section
      v-for="column in columns"
      :key="column.key"
      class="flex shrink-0 flex-col border border-line bg-[color-mix(in_srgb,var(--ink)_2%,var(--bg))] max-sm:snap-start"
      :style="{ width: phone ? '84%' : `${width}px` }"
      :data-testid="`board-column-${column.key}`"
    >
      <header class="flex h-11 items-center gap-2 border-b border-line px-3 text-label font-medium">
        <i
          v-if="colorOf(column.key)"
          class="size-2.5 shrink-0"
          :style="{ background: colorVar(colorOf(column.key)!) }"
        />
        <span class="min-w-0 truncate">{{ label(column.key).name }}</span>
        <span class="text-meta text-muted tabular-nums">{{ column.items.length }}</span>
        <button
          type="button"
          class="ui-icon-button ms-auto size-8"
          :aria-label="$t('views.board.addTo', { name: label(column.key).name })"
          :title="$t('views.board.addTo', { name: label(column.key).name })"
          @click="add(column.key)"
        >
          <Plus :size="16" />
        </button>
      </header>
      <VueDraggable
        v-model="column.items"
        class="flex min-h-16 flex-col gap-2 p-2"
        group="board"
        :animation="150"
        :force-fallback="true"
        :fallback-tolerance="5"
        :delay="phone ? 300 : 0"
        :delay-on-touch-only="true"
        ghost-class="opacity-30"
        :data-column="column.key"
        @start="dragging = true"
        @end="onEnd"
      >
        <ItemCard
          v-for="item in column.items"
          :key="item.id"
          class="[contain-intrinsic-size:auto_88px] [content-visibility:auto]"
          :item="item"
          :visible="visible"
          :options="data.optionById.value"
          :due-id="dueId"
          :subtasks="counts.get(item.id)"
          :cover="covers.get(item.id)"
          :cover-height="96"
          :size="view.card.size"
          :selected="selection.has(item.id)"
          :current="openId === item.id"
          :today="today"
          @click="(e: MouseEvent) => onCardClick(e, item)"
        />
      </VueDraggable>
      <button
        type="button"
        class="flex min-h-10 cursor-pointer items-center gap-1.5 px-3 text-label text-muted hover:text-ink"
        @click="add(column.key)"
      >
        <Plus :size="15" />{{ $t('views.table.new') }}
      </button>
      <footer
        v-if="Object.keys(view.calcs).length"
        class="flex flex-col gap-0.5 border-t border-line px-3 py-2 text-meta text-muted"
      >
        <template v-for="(result, id) in calcsOf(column.key)" :key="id">
          <span v-if="result !== null" class="flex justify-between gap-2">
            <span class="truncate">
              {{ propertyOf(String(id))?.name ?? $t('properties.titleName') }} ·
              {{ $t(`views.calcs.${view.calcs[id]}`) }}
            </span>
            <b class="font-medium text-ink tabular-nums">{{
              formatCalc(result, view.calcs[id]!, propertyOf(String(id)))
            }}</b>
          </span>
        </template>
      </footer>
    </section>
  </div>
</template>
