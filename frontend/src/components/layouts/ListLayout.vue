<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { VueDraggable } from 'vue-draggable-plus'
import { ChevronDown, Plus } from '@lucide/vue'
import { useMediaQuery } from '@/composables/useMediaQuery'
import type { DatasetData } from '@/composables/useDataset'
import { useEvaluated, type ViewSettings } from '@/composables/useView'
import { addItem, liftSubtask, makeSubtask, setDone } from '@/db/items'
import { insertKeys } from '@/db/positions'
import { purge, update } from '@/db/repo'
import type { LocalItem } from '@/db/schema'
import { trashItems } from '@/actions'
import { NO_VALUE } from '@/query/group'
import { useSyncStore } from '@/stores/sync'
import OptionChip from '@/components/items/OptionChip.vue'
import ListRow from './ListRow.vue'

/**
 * The list layout of SPEC 6.2: rows with subtasks under their parent, done items in a Done section
 * that is open or closed per device, an Add row on top, keyboard editing and, without sorts,
 * dragging to reorder and to make subtasks.
 */
const props = defineProps<{
  data: DatasetData
  view: ViewSettings
  /** Where the open state of the Done section is kept on this device. */
  viewKey: string
  openId?: string | null
}>()
const emit = defineEmits<{ open: [id: string] }>()

const { t } = useI18n()
const sync = useSyncStore()
const fine = useMediaQuery('(pointer: fine)')
const { evaluated, today } = useEvaluated(props.data, () => props.view)

const dataset = computed(() => props.data.dataset.value)
const doneProperty = computed(() =>
  props.data.properties.value.find((p) => p.id === dataset.value?.done_property_id),
)
const checkable = computed(() => !!doneProperty.value)
const dueId = computed(() => dataset.value?.due_property_id ?? null)
const visible = computed(() => {
  const byId = new Map(props.data.properties.value.map((p) => [p.id, p]))
  return props.view.props.flatMap((p) => {
    const property = byId.get(p.id)
    if (!property || property.id === doneProperty.value?.id) return []
    if (props.view.group?.prop === property.id) return []
    return [property]
  })
})
const draggable = computed(() => props.view.sorts.length === 0 && fine.value)

interface Row {
  item: LocalItem
  sub: boolean
}

function rowsOf(items: LocalItem[]): Row[] {
  const subtasks = evaluated.value?.subtasks
  return items.flatMap((item) => [
    { item, sub: false },
    ...(subtasks?.get(item.id) ?? []).map((sub) => ({ item: sub, sub: true })),
  ])
}

const isDone = (item: LocalItem) => checkable.value && item.done === 1

interface Section {
  key: string
  label?: { name: string; color?: string }
  count: number
  rows: Row[]
}

const sections = computed<Section[]>(() => {
  const result = evaluated.value
  if (!result) return []
  const optionName = (key: string) => props.data.optionById.value.get(key)
  // A grouping by a property that is gone groups nothing (SPEC 4.8).
  if (!props.view.group || result.groups[0]?.key === '') {
    const items = result.items.filter((i) => !isDone(i))
    return [{ key: 'all', count: items.length, rows: rowsOf(items) }]
  }
  return result.groups.flatMap((group) => {
    const items = group.items.filter((i) => !isDone(i))
    if (!items.length && props.view.group?.hide_empty) return []
    const option = optionName(group.key)
    const label =
      group.key === NO_VALUE
        ? { name: t('views.noValue') }
        : option
          ? { name: option.name, color: option.color }
          : { name: groupLabel(group.key) }
    return [{ key: group.key, label, count: items.length, rows: rowsOf(items) }]
  })
})

function groupLabel(key: string): string {
  if (['todo', 'progress', 'done'].includes(key)) return t(`views.statusGroups.${key}`)
  if (key === 'true') return t('views.checked')
  if (key === 'false') return t('views.unchecked')
  return key
}

const doneItems = computed(() => (evaluated.value?.items ?? []).filter(isDone))
const doneRows = computed(() => rowsOf(doneItems.value))

const DONE_KEY = `done-open:${props.viewKey}`
function storedOpen(): boolean {
  try {
    return localStorage.getItem(DONE_KEY) === '1'
  } catch {
    return false
  }
}
const doneOpen = ref(storedOpen())
function toggleDone(): void {
  doneOpen.value = !doneOpen.value
  try {
    localStorage.setItem(DONE_KEY, doneOpen.value ? '1' : '0')
  } catch {
    // Unavailable storage only means the choice is not remembered.
  }
}

// Local copies for the drag lists, which reorder them while dragging; refreshed whenever no drag
// is under way.
const lists = ref<Row[][]>([])
let dragging = false
watch(
  sections,
  (value) => {
    if (!dragging) lists.value = value.map((s) => [...s.rows])
  },
  { immediate: true },
)

/** Every row on screen in order, for the arrow keys. */
const order = computed(() => [
  ...sections.value.flatMap((s) => s.rows),
  ...(doneOpen.value ? doneRows.value : []),
])

type RowHandle = { focus: (caret?: 'start' | 'end', typed?: string) => Promise<void> }
const rows = new Map<string, RowHandle>()
function track(id: string, row: unknown): void {
  if (row) rows.set(id, row as RowHandle)
  else rows.delete(id)
}

// A new item shows up through the live query a moment after it is written; it gets the focus then.
// Meanwhile a hidden field takes what is typed, so no keystroke lands in the row before.
const focusNext = ref<{ id: string; caret: 'start' | 'end' } | null>(null)
const catcher = ref<HTMLInputElement | null>(null)
function catchTyping(): void {
  if (!catcher.value) return
  catcher.value.value = ''
  catcher.value.focus()
}
watch(
  order,
  async () => {
    const wanted = focusNext.value
    if (!wanted || !rows.has(wanted.id)) return
    focusNext.value = null
    await nextTick()
    const typed = document.activeElement === catcher.value ? (catcher.value?.value ?? '') : ''
    await rows.get(wanted.id)?.focus(typed ? 'end' : wanted.caret, typed)
    // After the render, which is when the new row has registered itself.
  },
  { flush: 'post' },
)

/** Subtasks done and all, per parent, counted once for the whole list. */
const subtaskCounts = computed(() => {
  const counts = new Map<string, { done: number; all: number }>()
  for (const item of props.data.items.value) {
    if (!item.parent_id || item.trashed_at !== null) continue
    let count = counts.get(item.parent_id)
    if (!count) counts.set(item.parent_id, (count = { done: 0, all: 0 }))
    count.all += 1
    if (item.done === 1) count.done += 1
  }
  return counts
})
const subtaskCount = (item: LocalItem) => subtaskCounts.value.get(item.id)

/** Values a new item in a group gets, so it lands in that group. */
function groupValues(key: string): Record<string, unknown> {
  const grouping = props.view.group
  if (!grouping || key === NO_VALUE || key === 'all') return {}
  const property = props.data.properties.value.find((p) => p.id === grouping.prop)
  if (!property) return {}
  if (property.type === 'select' || property.type === 'status') return { [property.id]: key }
  if (property.type === 'multi') return { [property.id]: [key] }
  if (property.type === 'checkbox') return { [property.id]: key === 'true' }
  return {}
}

const adding = ref('')
let lastAdded: string | null = null
async function addFromRow(): Promise<void> {
  const title = adding.value.trim()
  if (!title || !dataset.value || !sync.hasRoom()) return
  adding.value = ''
  lastAdded = await addItem(dataset.value.id, { title, after: lastAdded })
}

async function onEnter(row: Row, section: string, caretAtStart: boolean): Promise<void> {
  if (!dataset.value || !sync.hasRoom()) return
  const { item } = row
  // At the start of a title, the new row goes above, as a new line would.
  const siblings = order.value.filter((r) => r.item.parent_id === item.parent_id)
  const index = siblings.findIndex((r) => r.item.id === item.id)
  const after = caretAtStart ? (siblings[index - 1]?.item.id ?? null) : item.id
  catchTyping()
  const id = await addItem(dataset.value.id, {
    parentId: item.parent_id,
    after,
    values: item.parent_id ? {} : groupValues(section),
  })
  focusNext.value = { id, caret: 'start' }
}

async function onIndent(row: Row): Promise<void> {
  if (row.sub) return
  const index = order.value.findIndex((r) => r.item.id === row.item.id)
  const above = order.value
    .slice(0, index)
    .reverse()
    .find((r) => !r.sub)
  if (!above) return
  if (await makeSubtask(row.item, above.item.id))
    focusNext.value = { id: row.item.id, caret: 'end' }
}

async function onOutdent(row: Row): Promise<void> {
  if (!row.sub) return
  await liftSubtask(row.item)
  focusNext.value = { id: row.item.id, caret: 'end' }
}

async function onRemoveEmpty(row: Row): Promise<void> {
  const index = order.value.findIndex((r) => r.item.id === row.item.id)
  const previous = order.value[index - 1]
  const { item } = row
  const empty =
    Object.keys(item.values).length === 0 &&
    !props.data.items.value.some((i) => i.parent_id === item.id)
  if (empty) await purge('item', item.id)
  else await trashItems([item.id])
  if (previous) await rows.get(previous.item.id)?.focus('end')
}

function onMove(row: Row, direction: -1 | 1): void {
  const index = order.value.findIndex((r) => r.item.id === row.item.id)
  const target = order.value[index + direction]
  if (target) void rows.get(target.item.id)?.focus('end')
}

// Dragging: the pointer's sideways travel decides whether the row becomes a subtask (6.2).
const INDENT_PX = 32
let startX = 0
function pointerX(event: unknown): number {
  const e = event as { originalEvent?: { clientX?: number; touches?: { clientX: number }[] } }
  return e.originalEvent?.clientX ?? e.originalEvent?.touches?.[0]?.clientX ?? 0
}
function onDragStart(event: unknown): void {
  dragging = true
  startX = pointerX(event)
}

async function onDragEnd(list: Row[], event: { oldIndex?: number; newIndex?: number }) {
  dragging = false
  const { oldIndex, newIndex } = event
  const moved = newIndex === undefined ? undefined : list[newIndex]
  const indent = pointerX(event) - startX >= INDENT_PX
  if (!moved || newIndex === undefined || (oldIndex === newIndex && !indent)) {
    lists.value = sections.value.map((s) => [...s.rows])
    return
  }
  const item = moved.item
  const prev = list[newIndex - 1]?.item
  const next = list[newIndex + 1]?.item
  const hasSubtasks = props.data.items.value.some((i) => i.parent_id === item.id)
  const parentId = hasSubtasks
    ? null
    : indent && prev
      ? (prev.parent_id ?? prev.id)
      : (next?.parent_id ?? null)
  if (parentId && parentId !== item.id) {
    const subs = list
      .filter((r) => r.item.parent_id === parentId && r.item.id !== item.id)
      .map((r) => r.item)
    const index = prev?.parent_id === parentId ? subs.findIndex((s) => s.id === prev.id) + 1 : 0
    const position = insertKeys(
      subs.map((s) => s.position),
      index,
    )[0]!
    await update('item', item.id, { parent_id: parentId, position })
    return
  }
  const tops = list.filter((r) => !r.sub && r.item.id !== item.id).map((r) => r.item)
  const anchor = prev ? (prev.parent_id ?? prev.id) : null
  const index = anchor ? tops.findIndex((i) => i.id === anchor) + 1 : 0
  const position = insertKeys(
    tops.map((i) => i.position),
    index,
  )[0]!
  await update('item', item.id, item.parent_id ? { parent_id: null, position } : { position })
}

function done(item: LocalItem, value: boolean): void {
  void setDone(item, value)
}

defineExpose({
  /** Puts the cursor in the Add row (the n key). */
  focusAdd(): void {
    document.querySelector<HTMLInputElement>('[data-testid="add-row"]')?.focus()
  },
})
</script>

<template>
  <div class="max-w-[760px]" data-testid="list-layout">
    <input ref="catcher" class="sr-only" tabindex="-1" aria-hidden="true" />
    <label v-if="fine" class="flex h-11 items-center gap-3 border-b border-line px-2 text-accent">
      <Plus :size="18" />
      <input
        v-model="adding"
        class="flex-1 bg-transparent text-ink outline-none placeholder:text-accent"
        :placeholder="$t('items.add')"
        :aria-label="$t('items.add')"
        maxlength="1000"
        data-testid="add-row"
        @keydown.enter.prevent="addFromRow"
        @blur="lastAdded = null"
      />
    </label>
    <section
      v-for="(section, index) in sections"
      :key="section.key"
      :class="section.label && 'mb-[18px]'"
      :data-testid="`group-${section.key}`"
    >
      <h3
        v-if="section.label"
        class="sticky top-[calc(64px+env(safe-area-inset-top))] z-[2] flex h-10 items-center gap-2 border-b border-line bg-bg px-2 text-meta font-medium tracking-[0.06em] text-muted uppercase"
      >
        <OptionChip
          v-if="section.label.color"
          :name="section.label.name"
          :color="section.label.color"
          class="tracking-normal normal-case"
        />
        <span v-else>{{ section.label.name }}</span>
        <span class="tracking-normal tabular-nums">{{ section.count }}</span>
      </h3>
      <VueDraggable
        v-if="lists[index]"
        v-model="lists[index]"
        handle=".drag-handle"
        :animation="150"
        :disabled="!draggable"
        :force-fallback="true"
        ghost-class="opacity-30"
        @start="onDragStart"
        @end="(event) => onDragEnd(lists[index]!, event)"
      >
        <ListRow
          v-for="row in lists[index]"
          :key="row.item.id"
          :ref="(r) => track(row.item.id, r)"
          :item="row.item"
          :sub="row.sub"
          :checkable="checkable"
          :visible="visible"
          :options="data.optionById.value"
          :due-id="dueId"
          :subtasks="row.sub ? undefined : subtaskCount(row.item)"
          :draggable="draggable"
          :current="openId === row.item.id"
          :today="today"
          @open="emit('open', row.item.id)"
          @done="(value) => done(row.item, value)"
          @enter="(start) => onEnter(row, section.key, start)"
          @indent="onIndent(row)"
          @outdent="onOutdent(row)"
          @remove-empty="onRemoveEmpty(row)"
          @move="(direction) => onMove(row, direction)"
        />
      </VueDraggable>
    </section>
    <template v-if="checkable && doneItems.length">
      <div class="flex h-11 items-center px-2">
        <button
          type="button"
          class="ui-disclosure ui-hit"
          :aria-expanded="doneOpen"
          data-testid="done-toggle"
          @click="toggleDone"
        >
          <ChevronDown class="ui-disclosure__icon" />
          {{ $t('items.doneSection', { count: doneItems.length }) }}
        </button>
      </div>
      <template v-if="doneOpen">
        <ListRow
          v-for="row in doneRows"
          :key="row.item.id"
          :ref="(r) => track(row.item.id, r)"
          :item="row.item"
          :sub="row.sub"
          :checkable="checkable"
          :visible="visible"
          :options="data.optionById.value"
          :due-id="dueId"
          :subtasks="row.sub ? undefined : subtaskCount(row.item)"
          :draggable="false"
          :current="openId === row.item.id"
          :today="today"
          @open="emit('open', row.item.id)"
          @done="(value) => done(row.item, value)"
          @enter="(start) => onEnter(row, 'all', start)"
          @indent="onIndent(row)"
          @outdent="onOutdent(row)"
          @remove-empty="onRemoveEmpty(row)"
          @move="(direction) => onMove(row, direction)"
        />
      </template>
    </template>
  </div>
</template>
