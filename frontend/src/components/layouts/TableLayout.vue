<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useVirtualizer } from '@tanstack/vue-virtual'
import { VueDraggable } from 'vue-draggable-plus'
import { DropdownMenuItem, DropdownMenuSeparator } from 'reka-ui'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  EyeOff,
  Plus,
  Settings2,
  Star,
} from '@lucide/vue'
import { useCollapsed } from '@/composables/useCollapsed'
import type { DatasetData } from '@/composables/useDataset'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { useEvaluated, type ViewSettings } from '@/composables/useView'
import { formatCalc } from '@/display'
import { addItem, setDone } from '@/db/items'
import { update } from '@/db/repo'
import type { LocalItem, LocalProperty } from '@/db/schema'
import { numberText } from '@/db/values'
import type { CalcResult } from '@/query/calc'
import { useSelectionStore } from '@/stores/selection'
import { useSyncStore } from '@/stores/sync'
import UiCheckbox from '@/components/ui/UiCheckbox.vue'
import UiMenu from '@/components/ui/UiMenu.vue'
import { menuItem } from '@/components/ui/menu'
import { TYPE_ICONS } from '@/components/datasets/propertyTypes'
import OptionChip from '@/components/items/OptionChip.vue'
import CalcMenu from './CalcMenu.vue'
import TableCell from './TableCell.vue'
import { groupLabel, groupValues } from './groups'
import { clickSelects, placeCaret } from './shared'

/**
 * The table layout of SPEC 6.3: the header and the title column stay in place, columns resize and
 * move, cells are edited in place with the keys of a spreadsheet, groups end in a New row, a footer
 * shows the calculations, and only the rows near the screen are rendered.
 */
const props = defineProps<{
  data: DatasetData
  view: ViewSettings
  viewKey: string
  openId?: string | null
  /** The height to scroll within; by default down to the bottom of the window. */
  height?: number
  /** Only the chosen calculations, without the menus to change them. */
  fixedCalcs?: boolean
}>()
const emit = defineEmits<{
  open: [id: string]
  update: [fields: Record<string, unknown>]
  editProperty: [id: string]
}>()

const sync = useSyncStore()
const phone = useMediaQuery('(max-width: 639px)')
const selection = useSelectionStore()
const { evaluated, today } = useEvaluated(props.data, () => props.view)
const collapsed = useCollapsed(props.viewKey)

const ROW = 38
const GROUP = 40
const dataset = computed(() => props.data.dataset.value)
const doneProperty = computed(() =>
  props.data.properties.value.find((p) => p.id === dataset.value?.done_property_id),
)
const doneBox = computed(() => doneProperty.value?.type === 'checkbox')
const dueId = computed(() => dataset.value?.due_property_id ?? null)

// Widths dragged on this device before they are written.
const dragging = ref<Record<string, number>>({})
const DEFAULT_WIDTH: Record<string, number> = {
  title: 280,
  checkbox: 110,
  rating: 170,
  number: 120,
}

interface Column {
  id: string
  property?: LocalProperty
  width: number
}

/** The title column stays over the others while they scroll, unless the view turns that off. */
const frozen = computed(() => props.view.freeze_title !== false)
const titleCell = computed(() => (frozen.value ? 'sticky start-0 z-[1]' : 'relative'))

const columns = computed<Column[]>(() => {
  const byId = new Map(props.data.properties.value.map((p) => [p.id, p]))
  const width = (id: string, saved: number | null | undefined, type: string) =>
    dragging.value[id] ?? saved ?? DEFAULT_WIDTH[type] ?? 180
  const title = props.view.props.find((p) => p.id === 'title')
  // On a phone a frozen title column leaves room for the others to scroll past (SPEC 6.3).
  const titleWidth = width('title', title?.width, 'title')
  const list: Column[] = [
    { id: 'title', width: phone.value && frozen.value ? Math.min(titleWidth, 160) : titleWidth },
  ]
  for (const entry of props.view.props) {
    const property = byId.get(entry.id)
    if (!property || (doneBox.value && property.id === doneProperty.value?.id)) continue
    list.push({ id: entry.id, property, width: width(entry.id, entry.width, property.type) })
  }
  return list
})
const propColumns = computed(() => columns.value.slice(1))
const totalWidth = computed(() => columns.value.reduce((sum, c) => sum + c.width, 0))

type Entry =
  | { kind: 'group'; key: string; count: number; calcs: Record<string, CalcResult> }
  | { kind: 'row'; item: LocalItem; sub: boolean }
  | { kind: 'new'; key: string }

const groupProperty = computed(() =>
  props.data.properties.value.find((p) => p.id === props.view.group?.prop),
)
const grouped = computed(() => !!props.view.group && evaluated.value?.groups[0]?.key !== '')

const entries = computed<Entry[]>(() => {
  const result = evaluated.value
  if (!result) return []
  const rows = (items: LocalItem[]) =>
    items.flatMap((item) => [
      { kind: 'row' as const, item, sub: false },
      ...(result.subtasks.get(item.id) ?? []).map((sub) => ({
        kind: 'row' as const,
        item: sub,
        sub: true,
      })),
    ])
  if (!grouped.value) return [...rows(result.items), { kind: 'new', key: '' }]
  return result.groups.flatMap((g) => [
    { kind: 'group' as const, key: g.key, count: g.items.length, calcs: g.calcs },
    ...(collapsed.has(g.key) ? [] : [...rows(g.items), { kind: 'new' as const, key: g.key }]),
  ])
})
const rowIds = computed(() => entries.value.flatMap((e) => (e.kind === 'row' ? [e.item.id] : [])))

const scroller = ref<HTMLElement | null>(null)
const virtualizer = useVirtualizer(
  computed(() => ({
    count: entries.value.length,
    getScrollElement: () => scroller.value,
    estimateSize: (index: number) => (entries.value[index]?.kind === 'group' ? GROUP : ROW),
    getItemKey: (index: number) => {
      const e = entries.value[index]!
      return e.kind === 'row' ? e.item.id : `${e.kind}:${e.key}`
    },
    overscan: 12,
  })),
)

const shown = computed(() =>
  virtualizer.value.getVirtualItems().map((v) => ({
    key: String(v.key),
    start: v.start,
    size: v.size,
    entry: entries.value[v.index]!,
  })),
)

// Down to the bottom of the window, unless the place it is shown in gives a height.
const fitted = ref(480)
function fit(): void {
  const top = scroller.value?.getBoundingClientRect().top ?? 0
  fitted.value = Math.max(320, window.innerHeight - Math.max(0, top + window.scrollY) - 16)
}
onMounted(() => {
  fit()
  window.addEventListener('resize', fit)
})
onBeforeUnmount(() => window.removeEventListener('resize', fit))

// The cell with the keyboard focus, and the one being typed into.
const active = ref<{ row: string; col: number } | null>(null)
// `caret` is where typing starts, as a click in the text placed it; null puts it at the end.
const editing = ref<{ row: string; col: number; text: string; caret: number | null } | null>(null)
const cells = new Map<string, { activate: () => void; kind: string }>()
const cellKey = (row: string, col: number) => `${row}:${col}`
function track(row: string, col: number, cell: unknown): void {
  if (cell) cells.set(cellKey(row, col), cell as { activate: () => void; kind: string })
  else cells.delete(cellKey(row, col))
}

function focusTable(): void {
  scroller.value?.focus({ preventScroll: true })
}

function select(row: string, col: number): void {
  active.value = { row, col }
  const index = entries.value.findIndex((e) => e.kind === 'row' && e.item.id === row)
  if (index >= 0) virtualizer.value.scrollToIndex(index, { align: 'auto' })
}

function move(dr: number, dc: number): void {
  const current = active.value
  if (!current) {
    if (rowIds.value[0]) select(rowIds.value[0], 0)
    return
  }
  const r = rowIds.value.indexOf(current.row) + dr
  const c = Math.max(0, Math.min(columns.value.length - 1, current.col + dc))
  const row = rowIds.value[Math.max(0, Math.min(rowIds.value.length - 1, r))]
  if (row) select(row, c)
}

function itemOf(id: string): LocalItem | undefined {
  const e = entries.value.find((x) => x.kind === 'row' && x.item.id === id)
  return e?.kind === 'row' ? e.item : undefined
}

function startEditing(text?: string, caret: number | null = null): void {
  const current = active.value
  if (!current) return
  if (editing.value?.row === current.row && editing.value.col === current.col) return
  const column = columns.value[current.col]
  const item = itemOf(current.row)
  if (!column || !item) return
  if (column.id === 'title') {
    editing.value = { ...current, text: text ?? item.title, caret }
    return
  }
  const cell = cells.get(cellKey(current.row, current.col))
  if (cell?.kind === 'inline') {
    const v = item.values[column.id]
    editing.value = {
      ...current,
      text: text ?? (typeof v === 'number' ? numberText(v) : typeof v === 'string' ? v : ''),
      caret,
    }
  } else if (text === undefined) cell?.activate()
}

/** The offset in the cell's text under a click, where the browser can tell. */
function caretAt(event: MouseEvent): number | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
    caretRangeFromPoint?: (x: number, y: number) => Range | null
  }
  const position = doc.caretPositionFromPoint?.(event.clientX, event.clientY)
  if (position) return position.offsetNode.nodeType === Node.TEXT_NODE ? position.offset : null
  const range = doc.caretRangeFromPoint?.(event.clientX, event.clientY)
  return range?.startContainer.nodeType === Node.TEXT_NODE ? range.startOffset : null
}

function onKeydown(event: KeyboardEvent): void {
  if (editing.value || event.defaultPrevented) return
  if (event.target !== scroller.value) return
  const keys: Record<string, [number, number]> = {
    ArrowUp: [-1, 0],
    ArrowDown: [1, 0],
    ArrowLeft: [0, -1],
    ArrowRight: [0, 1],
  }
  const step = keys[event.key]
  if (step) {
    event.preventDefault()
    const rtl = document.documentElement.dir === 'rtl' && step[1] !== 0
    move(step[0], rtl ? -step[1] : step[1])
  } else if (event.key === 'Tab' && active.value) {
    event.preventDefault()
    move(0, event.shiftKey ? -1 : 1)
  } else if (event.key === 'Enter' && active.value) {
    event.preventDefault()
    startEditing()
  } else if (event.key === ' ' && active.value) {
    event.preventDefault()
    const column = columns.value[active.value.col]
    if (column?.property?.type === 'checkbox')
      cells.get(cellKey(active.value.row, active.value.col))?.activate()
    else if (column?.id === 'title' && doneBox.value) {
      const item = itemOf(active.value.row)
      if (item) void setDone(item, item.done !== 1)
    }
  } else if (event.key === 'Escape') {
    active.value = null
  } else if (
    active.value &&
    event.key.length === 1 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey
  ) {
    event.preventDefault()
    startEditing(event.key)
  }
}

async function finishTitle(
  item: LocalItem,
  text: string,
  moveTo: 'down' | 'right' | 'none',
): Promise<void> {
  if (text !== item.title) await update('item', item.id, { title: text.slice(0, 1000) })
  doneEditing(moveTo, { row: item.id, col: 0 })
}

/**
 * Ends typing in a cell. A save can finish after a click has already started typing in another
 * cell, which then stays as it is.
 */
function doneEditing(moveTo: 'down' | 'right' | 'none', cell: { row: string; col: number }): void {
  if (editing.value && (editing.value.row !== cell.row || editing.value.col !== cell.col)) return
  editing.value = null
  if (moveTo === 'down') move(1, 0)
  if (moveTo === 'right') move(0, 1)
  focusTable()
}

function onTitleKeydown(event: KeyboardEvent, item: LocalItem): void {
  if (event.isComposing) return
  event.stopPropagation()
  const text = (event.target as HTMLInputElement).value
  if (event.key === 'Enter') {
    event.preventDefault()
    void finishTitle(item, text, 'down')
  } else if (event.key === 'Tab') {
    event.preventDefault()
    void finishTitle(item, text, 'right')
  } else if (event.key === 'Escape') {
    event.preventDefault()
    doneEditing('none', { row: item.id, col: 0 })
  }
}

// Several lines pasted into the title column become items (SPEC 6.3).
async function onPaste(event: ClipboardEvent): Promise<void> {
  if (editing.value || !active.value || active.value.col !== 0 || !dataset.value) return
  const lines = (event.clipboardData?.getData('text/plain') ?? '')
    .split(/\r?\n|\r/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (!lines.length) return
  event.preventDefault()
  const item = itemOf(active.value.row)
  if (!item) return
  if (lines.length === 1) {
    await update('item', item.id, { title: lines[0]!.slice(0, 1000) })
    return
  }
  if (!sync.hasRoom()) return
  let after: string = item.id
  for (const line of lines) {
    after = await addItem(dataset.value.id, {
      title: line.slice(0, 1000),
      parentId: item.parent_id,
      after,
    })
  }
}

// A new item from a group's New row, typed into straight away.
const pendingEdit = ref<string | null>(null)
async function addInGroup(key: string): Promise<void> {
  if (!dataset.value || !sync.hasRoom()) return
  const id = await addItem(dataset.value.id, {
    values: groupValues(key, props.view.group, groupProperty.value, props.data.options.value),
  })
  pendingEdit.value = id
}
watch(rowIds, async (ids) => {
  const id = pendingEdit.value
  if (!id || !ids.includes(id)) return
  pendingEdit.value = null
  select(id, 0)
  await nextTick()
  editing.value = { row: id, col: 0, text: '', caret: null }
})

function onRowClick(event: MouseEvent, item: LocalItem, col: number): void {
  if (clickSelects(event, item.id, rowIds.value, selection)) return
  active.value = { row: item.id, col }
  // A click that opened a cell's popover leaves the focus to it: taken back here, it would count as
  // focus moving outside and close the popover again, depending on which comes first.
  const target = event.target as HTMLElement
  if (target.closest('[aria-haspopup]')) return
  // Text is typed into at the first click, as in the item detail; controls in a cell keep theirs.
  const typed = col === 0 || cells.get(cellKey(item.id, col))?.kind === 'inline'
  if (typed && !target.closest('button, input, a, [role=checkbox], [role=radio]')) {
    startEditing(undefined, item.title || col !== 0 ? caretAt(event) : null)
    return
  }
  focusTable()
}

// The marked cell goes once the focus leaves the table for anything but a cell's own popover.
function onFocusOut(): void {
  setTimeout(() => {
    const focused = document.activeElement
    if (
      focused instanceof HTMLElement &&
      (scroller.value?.contains(focused) ||
        focused.closest('[data-reka-popper-content-wrapper], [role=dialog]'))
    )
      return
    if (!editing.value) active.value = null
  })
}

// Resizing a column by its header's edge; the width is written when the pointer lets go.
let resizing: { id: string; x: number; width: number } | null = null
function onResizeStart(event: PointerEvent, column: Column): void {
  event.preventDefault()
  event.stopPropagation()
  resizing = { id: column.id, x: event.clientX, width: column.width }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}
function onResizeMove(event: PointerEvent): void {
  if (!resizing) return
  const rtl = document.documentElement.dir === 'rtl' ? -1 : 1
  const width = Math.max(
    80,
    Math.min(800, Math.round(resizing.width + (event.clientX - resizing.x) * rtl)),
  )
  dragging.value = { ...dragging.value, [resizing.id]: width }
}
function onResizeEnd(): void {
  if (!resizing) return
  const { id } = resizing
  resizing = null
  const width = dragging.value[id]
  if (width === undefined) return
  const list = props.view.props.some((p) => p.id === id)
    ? props.view.props.map((p) => (p.id === id ? { ...p, width } : p))
    : [{ id, width }, ...props.view.props]
  emit('update', { props: list })
  dragging.value = {}
}

// Moving a column by dragging its header writes the new order of `props`.
const headerList = ref<Column[]>([])
watch(propColumns, (value) => (headerList.value = [...value]), { immediate: true })
function onReorder(): void {
  const order = headerList.value.map((c) => c.id)
  const kept = props.view.props.filter((p) => !order.includes(p.id))
  const byId = new Map(props.view.props.map((p) => [p.id, p]))
  emit('update', { props: [...kept, ...order.map((id) => byId.get(id)!)] })
}

function sortBy(id: string, dir: 'asc' | 'desc'): void {
  emit('update', { sorts: [{ prop: id, dir }, ...props.view.sorts.filter((s) => s.prop !== id)] })
}
function hide(id: string): void {
  emit('update', { props: props.view.props.filter((p) => p.id !== id) })
}
function setCalc(id: string, calc: string | null): void {
  const calcs = { ...props.view.calcs } as Record<string, string>
  if (calc) calcs[id] = calc
  else delete calcs[id]
  emit('update', { calcs })
}

const label = (key: string) =>
  groupLabel(key, props.view.group!, groupProperty.value, props.data.optionById.value, today.value)
const propertyOf = (id: string) => props.data.properties.value.find((p) => p.id === id)
const hasDone = computed(() => !!doneProperty.value)
const calcResults = computed(() => evaluated.value?.calcs ?? {})
// Without a calculation the footer draws no column lines, which would make it look like an empty row.
const footerLines = computed(() => Object.values(props.view.calcs).some(Boolean))
const cell = 'shrink-0 border-e border-line'
</script>

<template>
  <div
    ref="scroller"
    class="relative overflow-auto overscroll-x-contain border-y border-line outline-none focus-visible:ring-1 focus-visible:ring-ring"
    :style="{ height: `${height ?? fitted}px` }"
    tabindex="0"
    role="grid"
    :aria-label="dataset?.name"
    :aria-rowcount="rowIds.length"
    data-testid="table-layout"
    @keydown="onKeydown"
    @focusout="onFocusOut"
    @paste="onPaste"
  >
    <div class="relative min-w-full" :style="{ width: `${totalWidth + 48}px` }">
      <!-- Header -->
      <div
        class="sticky top-0 z-[3] flex h-[38px] border-b border-line bg-bg text-label text-muted"
        role="row"
      >
        <div
          class="flex items-center gap-2 bg-bg px-2.5"
          :class="[cell, titleCell]"
          :style="{ width: `${columns[0]!.width}px` }"
          role="columnheader"
        >
          <component :is="TYPE_ICONS.title" :size="14" />
          <span class="truncate">{{ dataset?.title_name || $t('properties.titleName') }}</span>
          <span
            class="absolute inset-y-0 -end-1 z-[2] w-2 cursor-col-resize"
            aria-hidden="true"
            @pointerdown="(e) => onResizeStart(e, columns[0]!)"
            @pointermove="onResizeMove"
            @pointerup="onResizeEnd"
          />
        </div>
        <VueDraggable
          v-model="headerList"
          class="flex"
          :animation="150"
          :force-fallback="true"
          :fallback-tolerance="5"
          filter=".no-drag"
          ghost-class="opacity-30"
          @end="onReorder"
        >
          <div
            v-for="column in headerList"
            :key="column.id"
            class="relative flex cursor-grab items-center"
            :class="cell"
            :style="{ width: `${column.width}px` }"
            role="columnheader"
            :data-testid="`column-${column.property!.name}`"
          >
            <UiMenu
              :label="$t('views.table.columnMenu', { name: column.property!.name })"
              trigger-class="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 px-2.5 hover:text-ink"
              :class="column.property!.type === 'number' && 'justify-end'"
            >
              <template #trigger>
                <component :is="TYPE_ICONS[column.property!.type]" :size="14" class="shrink-0" />
                <span class="truncate">{{ column.property!.name }}</span>
              </template>
              <DropdownMenuItem :class="menuItem" @select="emit('editProperty', column.id)">
                <Settings2 :size="16" />{{ $t('views.table.editProperty') }}
              </DropdownMenuItem>
              <DropdownMenuItem :class="menuItem" @select="sortBy(column.id, 'asc')">
                <ArrowUp :size="16" />{{ $t('views.table.sortAsc') }}
              </DropdownMenuItem>
              <DropdownMenuItem :class="menuItem" @select="sortBy(column.id, 'desc')">
                <ArrowDown :size="16" />{{ $t('views.table.sortDesc') }}
              </DropdownMenuItem>
              <DropdownMenuSeparator class="ui-menu-separator" />
              <DropdownMenuItem :class="menuItem" @select="hide(column.id)">
                <EyeOff :size="16" />{{ $t('views.table.hide') }}
              </DropdownMenuItem>
            </UiMenu>
            <span
              class="no-drag absolute inset-y-0 -end-1 z-[2] w-2 cursor-col-resize"
              aria-hidden="true"
              @pointerdown="(e) => onResizeStart(e, column)"
              @pointermove="onResizeMove"
              @pointerup="onResizeEnd"
            />
          </div>
        </VueDraggable>
      </div>

      <!-- Rows: only those near the screen are in the page. -->
      <div class="relative" :style="{ height: `${virtualizer.getTotalSize()}px` }">
        <template v-for="row in shown" :key="row.key">
          <div
            class="absolute start-0 flex w-full"
            :class="row.entry.kind !== 'row' && 'border-b border-line'"
            :role="row.entry.kind === 'row' ? undefined : 'row'"
            :style="{ transform: `translateY(${row.start}px)`, height: `${row.size}px` }"
          >
            <template v-if="row.entry.kind === 'group'">
              <div
                class="sticky start-0 flex items-center gap-2 bg-bg px-2 text-meta font-medium tracking-[0.06em] text-muted uppercase"
                role="gridcell"
                :data-testid="`group-${row.entry.key}`"
              >
                <button
                  type="button"
                  class="ui-disclosure ui-hit"
                  :aria-expanded="!collapsed.has(row.entry.key)"
                  :aria-label="$t('views.group.toggle')"
                  @click="collapsed.toggle(row.entry.key)"
                >
                  <ChevronDown class="ui-disclosure__icon" />
                </button>
                <OptionChip
                  v-if="label(row.entry.key).color"
                  :name="label(row.entry.key).name"
                  :color="label(row.entry.key).color!"
                  class="tracking-normal normal-case"
                />
                <span v-else>{{ label(row.entry.key).name }}</span>
                <span class="tracking-normal tabular-nums">{{ row.entry.count }}</span>
                <template v-for="(result, id) in row.entry.calcs" :key="id">
                  <span v-if="result !== null" class="ms-2 tracking-normal normal-case">
                    {{ id === 'title' ? '' : propertyOf(String(id))?.name }}
                    {{ $t(`views.calcs.${view.calcs[id]}`) }}
                    <b class="font-medium text-ink">{{
                      formatCalc(result, view.calcs[id]!, propertyOf(String(id)))
                    }}</b>
                  </span>
                </template>
              </div>
            </template>
            <template v-else-if="row.entry.kind === 'new'">
              <div class="h-full" :class="frozen && 'sticky start-0'" role="gridcell">
                <button
                  type="button"
                  class="flex h-full cursor-pointer items-center gap-1.5 bg-bg px-2.5 text-label text-muted hover:text-ink"
                  :style="{ width: `${columns[0]!.width}px` }"
                  data-testid="table-new"
                  @click="addInGroup(row.entry.key)"
                >
                  <Plus :size="14" />{{ $t('views.table.new') }}
                </button>
              </div>
            </template>
            <template v-else-if="row.entry.kind === 'row'">
              <div
                v-for="entry in [row.entry]"
                :key="entry.item.id"
                class="group/row flex border-b border-line"
                :class="[
                  // Never transparent: the title cell inherits it and covers the scrolled columns.
                  openId === entry.item.id || selection.has(entry.item.id)
                    ? 'bg-[color-mix(in_srgb,var(--ink)_5%,var(--bg))]'
                    : 'bg-bg',
                  selection.has(entry.item.id) &&
                    'outline outline-1 -outline-offset-1 outline-accent',
                ]"
                role="row"
                :data-item="entry.item.id"
                :data-title="entry.item.title"
              >
                <div
                  class="flex items-center gap-2 bg-inherit pe-1"
                  :class="[
                    cell,
                    titleCell,
                    entry.sub ? 'ps-8' : 'ps-2.5',
                    active?.row === entry.item.id &&
                      active.col === 0 &&
                      'outline-2 -outline-offset-2 outline-accent',
                  ]"
                  :style="{ width: `${columns[0]!.width}px` }"
                  role="gridcell"
                  @click="(e) => onRowClick(e, entry.item, 0)"
                  @dblclick="startEditing()"
                >
                  <UiCheckbox
                    v-if="doneBox"
                    class="shrink-0"
                    :model-value="entry.item.done === 1"
                    :aria-label="$t('items.done')"
                    @click.stop
                    @update:model-value="(value) => setDone(entry.item, value === true)"
                  />
                  <input
                    v-if="editing?.row === entry.item.id && editing.col === 0"
                    class="h-full min-w-0 flex-1 bg-transparent outline-none"
                    :value="editing.text"
                    :aria-label="$t('items.title')"
                    maxlength="1000"
                    data-testid="table-title-input"
                    @vue:mounted="
                      ({ el }: { el: HTMLInputElement }) => placeCaret(el, editing?.caret ?? null)
                    "
                    @keydown="(e) => onTitleKeydown(e, entry.item)"
                    @blur="
                      (e) =>
                        editing &&
                        finishTitle(entry.item, (e.target as HTMLInputElement).value, 'none')
                    "
                  />
                  <span
                    v-else
                    class="min-w-0 flex-1 truncate"
                    :class="[
                      !entry.item.title && 'text-faint',
                      doneBox && entry.item.done === 1 && 'text-muted line-through',
                    ]"
                  >
                    {{ entry.item.title || $t('items.untitled') }}
                  </span>
                  <Star
                    v-if="entry.item.starred"
                    :size="13"
                    class="shrink-0 fill-current text-muted"
                  />
                  <!-- A word with a pointer; on touch, where it always shows, a chevron that leaves the
                       narrow title column its room. -->
                  <button
                    type="button"
                    class="ui-hit grid h-6 shrink-0 cursor-pointer place-items-center border border-line px-1.5 text-meta text-muted opacity-0 group-hover/row:opacity-100 hover:border-line-hover hover:text-ink focus-visible:opacity-100 pointer-coarse:border-0 pointer-coarse:px-0 pointer-coarse:opacity-100"
                    :aria-label="$t('items.open')"
                    data-testid="row-open"
                    @click.stop="emit('open', entry.item.id)"
                  >
                    <span class="pointer-coarse:hidden" aria-hidden="true">{{
                      $t('items.open')
                    }}</span>
                    <ChevronRight
                      :size="16"
                      class="hidden pointer-coarse:block"
                      aria-hidden="true"
                    />
                  </button>
                </div>
                <div
                  v-for="(column, index) in propColumns"
                  :key="column.id"
                  :class="[
                    cell,
                    active?.row === entry.item.id &&
                      active.col === index + 1 &&
                      'outline-2 -outline-offset-2 outline-accent',
                  ]"
                  :style="{ width: `${column.width}px` }"
                  role="gridcell"
                  @click="(e) => onRowClick(e, entry.item, index + 1)"
                  @dblclick="startEditing()"
                >
                  <TableCell
                    :ref="(c) => track(entry.item.id, index + 1, c)"
                    :property="column.property!"
                    :item="entry.item"
                    :options="data.optionsOf.value.get(column.id) ?? []"
                    :option-by-id="data.optionById.value"
                    :due="column.id === dueId && entry.item.done !== 1"
                    :today="today"
                    :editing="
                      editing?.row === entry.item.id && editing.col === index + 1
                        ? editing.text
                        : null
                    "
                    :caret="editing?.caret ?? null"
                    @done="(m) => doneEditing(m, { row: entry.item.id, col: index + 1 })"
                  />
                </div>
              </div>
            </template>
          </div>
        </template>
      </div>

      <!-- Footer with the calculations. -->
      <div
        v-if="footerLines || !fixedCalcs"
        class="group/footer sticky bottom-0 z-[3] flex h-9 border-t border-line bg-bg"
        role="row"
      >
        <div
          class="bg-bg"
          :class="[cell, titleCell, !footerLines && 'border-e-transparent']"
          :style="{ width: `${columns[0]!.width}px` }"
          role="gridcell"
        >
          <CalcMenu
            :property="undefined"
            ref-id="title"
            :calc="view.calcs.title"
            :result="calcResults.title"
            :has-done="hasDone"
            :fixed="fixedCalcs"
            @set="(calc) => setCalc('title', calc)"
          />
        </div>
        <div
          v-for="column in propColumns"
          :key="column.id"
          :class="[cell, !footerLines && 'border-e-transparent']"
          :style="{ width: `${column.width}px` }"
          role="gridcell"
        >
          <CalcMenu
            :property="column.property"
            :ref-id="column.id"
            :calc="view.calcs[column.id]"
            :result="calcResults[column.id]"
            :has-done="hasDone"
            :fixed="fixedCalcs"
            @set="(calc) => setCalc(column.id, calc)"
          />
        </div>
      </div>
    </div>
  </div>
</template>
