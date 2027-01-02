<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { VueDraggable } from 'vue-draggable-plus'
import { useVirtualizer, useWindowVirtualizer } from '@tanstack/vue-virtual'
import { ChevronDown, Plus } from '@lucide/vue'
import { useMediaQuery } from '@/composables/useMediaQuery'
import type { DatasetData } from '@/composables/useDataset'
import { useEvaluated, type ViewSettings } from '@/composables/useView'
import { addItem, liftSubtask, makeSubtask, setDone } from '@/db/items'
import { insertKeys } from '@/db/positions'
import { purge, update } from '@/db/repo'
import type { LocalItem } from '@/db/schema'
import { trashItems } from '@/actions'
import { useSelectionStore } from '@/stores/selection'
import { useSyncStore } from '@/stores/sync'
import OptionChip from '@/components/items/OptionChip.vue'
import { groupLabel, groupValues } from './groups'
import ListRow from './ListRow.vue'
import { clickSelects, droppedOnOtherDataset } from './shared'
import { longPress } from '@/composables/useLongPress'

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
  /** The element the list scrolls in, as a block on a page; the window otherwise. */
  scroller?: HTMLElement | null
}>()
const emit = defineEmits<{ open: [id: string] }>()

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
  // A grouping by a property that is gone groups nothing (SPEC 4.8).
  if (!props.view.group || result.groups[0]?.key === '') {
    const items = result.items.filter((i) => !isDone(i))
    return [{ key: 'all', count: items.length, rows: rowsOf(items) }]
  }
  const grouping = props.view.group
  const property = props.data.properties.value.find((p) => p.id === grouping.prop)
  return result.groups.flatMap((group) => {
    const items = group.items.filter((i) => !isDone(i))
    if (!items.length && grouping.hide_empty) return []
    const label = groupLabel(
      group.key,
      grouping,
      property,
      props.data.optionById.value,
      today.value,
    )
    return [{ key: group.key, label, count: items.length, rows: rowsOf(items) }]
  })
})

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
function valuesFor(key: string): Record<string, unknown> {
  const property = props.data.properties.value.find((p) => p.id === props.view.group?.prop)
  return groupValues(key, props.view.group, property, props.data.options.value)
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
    values: item.parent_id ? {} : valuesFor(section),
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

async function onDragEnd(
  list: Row[],
  event: { oldIndex?: number; newIndex?: number; item?: HTMLElement },
) {
  dragging = false
  const { oldIndex, newIndex } = event
  const moved = newIndex === undefined ? undefined : list[newIndex]
  if (moved && droppedOnOtherDataset(event, moved.item.id, moved.item.dataset_id)) {
    lists.value = sections.value.map((s) => [...s.rows])
    return
  }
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

const selection = useSelectionStore()

/** Everything a row needs, with its events, so the row is written once for all three places. */
function bind(row: Row, section: string, canDrag: boolean) {
  const item = row.item
  return {
    item,
    sub: row.sub,
    checkable: checkable.value,
    visible: visible.value,
    options: props.data.optionById.value,
    dueId: dueId.value,
    subtasks: row.sub ? undefined : subtaskCount(item),
    draggable: canDrag,
    current: props.openId === item.id,
    selected: selection.has(item.id),
    today: today.value,
    onOpen: () => emit('open', item.id),
    onDone: (value: boolean) => done(item, value),
    onEnter: (start: boolean) => onEnter(row, section, start),
    onIndent: () => onIndent(row),
    onOutdent: () => onOutdent(row),
    onRemoveEmpty: () => onRemoveEmpty(row),
    onMove: (direction: -1 | 1) => onMove(row, direction),
    onTrash: () => void trashItems([item.id]),
    ...longPress(() => selection.toggle(item.id)),
    // Ctrl, Cmd and Shift select rather than open or edit (SPEC 8.4).
    onClickCapture: (event: MouseEvent) => {
      if (
        !clickSelects(
          event,
          item.id,
          order.value.map((r) => r.item.id),
          selection,
        )
      )
        return
      event.preventDefault()
      event.stopPropagation()
    },
  }
}

const headClass = computed(() => [
  'sticky z-[2] flex h-10 items-center gap-2 border-b border-line bg-bg px-2 text-meta font-medium tracking-[0.06em] text-muted uppercase',
  props.scroller ? 'top-0' : 'top-[calc(64px+env(safe-area-inset-top))]',
])

// Lists longer than this render only the rows near the screen (SPEC 14).
const VIRTUAL_FROM = 200
type Flat =
  | { kind: 'head'; key: string; section: Section }
  | { kind: 'row'; key: string; row: Row; sectionKey: string }
  | { kind: 'done'; key: string }
const flat = computed<Flat[]>(() => [
  ...sections.value.flatMap((section) => [
    ...(section.label ? [{ kind: 'head' as const, key: `head:${section.key}`, section }] : []),
    ...section.rows.map((row) => ({
      kind: 'row' as const,
      key: `${section.key}:${row.item.id}`,
      row,
      sectionKey: section.key,
    })),
  ]),
  ...(checkable.value && doneItems.value.length ? [{ kind: 'done' as const, key: 'done' }] : []),
  ...(doneOpen.value
    ? doneRows.value.map((row) => ({
        kind: 'row' as const,
        key: `done:${row.item.id}`,
        row,
        sectionKey: 'all',
      }))
    : []),
])
const virtual = computed(() => flat.value.length > VIRTUAL_FROM)
const virtualBox = ref<HTMLElement | null>(null)
const scrollMargin = ref(0)
const options = (inBlock: boolean) =>
  computed(() => ({
    count: virtual.value && !!props.scroller === inBlock ? flat.value.length : 0,
    estimateSize: () => 45,
    overscan: 10,
    scrollMargin: scrollMargin.value,
    getItemKey: (index: number) => flat.value[index]?.key ?? index,
  }))
const inWindow = useWindowVirtualizer(options(false))
const inBlock = useVirtualizer(
  computed(() => ({ ...options(true).value, getScrollElement: () => props.scroller ?? null })),
)
const virtualizer = () => (props.scroller ? inBlock.value : inWindow.value)
// Scrolling changes the virtualizer in place, so a computed holding the virtualizer itself would
// never count as changed; what is read from it does.
const virtualRows = computed(() => virtualizer().getVirtualItems())
const virtualSize = computed(() => virtualizer().getTotalSize())
function measureMargin(): void {
  if (!virtualBox.value) return
  const box = virtualBox.value.getBoundingClientRect().top
  scrollMargin.value = props.scroller
    ? box - props.scroller.getBoundingClientRect().top + props.scroller.scrollTop
    : box + window.scrollY
}
watch([virtualBox, () => props.scroller], measureMargin, { flush: 'post' })
// On a page, the blocks above can change their height at any time and push the list down.
onMounted(() => window.addEventListener('scroll', measureMargin, { passive: true }))
onBeforeUnmount(() => window.removeEventListener('scroll', measureMargin))
function measure(el: unknown): void {
  if (el instanceof Element) virtualizer().measureElement(el)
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
    <template v-if="!virtual">
      <section
        v-for="(section, index) in sections"
        :key="section.key"
        :class="section.label && 'mb-[18px]'"
        :data-testid="`group-${section.key}`"
      >
        <h3 v-if="section.label" :class="headClass">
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
          :fallback-tolerance="5"
          ghost-class="opacity-30"
          @start="onDragStart"
          @end="(event) => onDragEnd(lists[index]!, event)"
        >
          <ListRow
            v-for="row in lists[index]"
            :key="row.item.id"
            :ref="(r) => track(row.item.id, r)"
            v-bind="bind(row, section.key, draggable)"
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
            v-bind="bind(row, 'all', false)"
          />
        </template>
      </template>
    </template>
    <!-- A long list: only the rows near the screen are in the page, and dragging is off. -->
    <div v-else ref="virtualBox" class="relative" :style="{ height: `${virtualSize}px` }">
      <div
        v-for="v in virtualRows"
        :key="String(v.key)"
        :ref="(el) => measure(el)"
        :data-index="v.index"
        class="absolute inset-x-0 top-0"
        :style="{ transform: `translateY(${v.start - scrollMargin}px)` }"
      >
        <template v-for="entry in [flat[v.index]!]" :key="entry.key">
          <h3
            v-if="entry.kind === 'head'"
            :class="headClass"
            :data-testid="`group-${entry.section.key}`"
          >
            <OptionChip
              v-if="entry.section.label!.color"
              :name="entry.section.label!.name"
              :color="entry.section.label!.color"
              class="tracking-normal normal-case"
            />
            <span v-else>{{ entry.section.label!.name }}</span>
            <span class="tracking-normal tabular-nums">{{ entry.section.count }}</span>
          </h3>
          <div v-else-if="entry.kind === 'done'" class="flex h-11 items-center px-2">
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
          <ListRow
            v-else
            :ref="(r) => track(entry.row.item.id, r)"
            v-bind="bind(entry.row, entry.sectionKey, false)"
          />
        </template>
      </div>
    </div>
  </div>
</template>
