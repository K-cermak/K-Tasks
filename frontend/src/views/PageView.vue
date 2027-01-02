<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { DropdownMenuItem, DropdownMenuSeparator } from 'reka-ui'
import {
  Archive,
  ArchiveRestore,
  Check,
  Ellipsis,
  House,
  GripVertical,
  Palette,
  Pencil,
  SquarePen,
  Plus,
  Trash2,
} from '@lucide/vue'
import { confirmRemoveText, confirmTrash, trashPage, withUndo } from '@/actions'
import { plainText, type RichNode } from '@/db/richtext'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { usePage } from '@/composables/usePage'
import { useTitle } from '@/composables/useTitle'
import { applyLayout } from '@/db/pages'
import { update } from '@/db/repo'
import { db, type LocalBlock, type LocalDataset, type LocalItem } from '@/db/schema'
import {
  addBlock,
  commandTarget,
  dragGap,
  dropTarget,
  moveBlock,
  ratio,
  removeBlock,
  type DropTarget,
  type PageGeometry,
  type Rect,
} from '@/layout/page'
import { useInstanceStore } from '@/stores/instance'
import { useLibraryStore } from '@/stores/library'
import { usePromptStore } from '@/stores/prompt'
import { useSessionStore } from '@/stores/session'
import UiMenu from '@/components/ui/UiMenu.vue'
import { iconButton, menuItem } from '@/components/ui/menu'
import IconColorPicker from '@/components/datasets/IconColorPicker.vue'
import AddItemSheet from '@/components/items/AddItemSheet.vue'
import MoveDialog from '@/components/items/MoveDialog.vue'
import AddBlockDialog from '@/components/pages/AddBlockDialog.vue'
import BlockMenu from '@/components/pages/BlockMenu.vue'
import DatasetBlock from '@/components/pages/DatasetBlock.vue'
import CrossBlock from '@/components/pages/CrossBlock.vue'
import { screens } from '@/screens'
import ImageBlock from '@/components/pages/ImageBlock.vue'
import LinkBlock from '@/components/pages/LinkBlock.vue'
import TextBlock from '@/components/pages/TextBlock.vue'
import WebBlock from '@/components/pages/WebBlock.vue'
import ClockBlock from '@/components/pages/ClockBlock.vue'
import CountdownBlock from '@/components/pages/CountdownBlock.vue'
import CalendarBlock from '@/components/pages/CalendarBlock.vue'
import { calendarTitle, type CalendarSource } from '@/widgets/calendar'
import WeatherBlock from '@/components/pages/WeatherBlock.vue'

/**
 * A page (SPEC 7): rows of up to four columns, each a stack of blocks, rearranged by dragging the
 * grip of a block or the gap between columns, or with the Move commands of the block menu. Below
 * 1024 px the columns stack, and only the commands are offered. The layout tools show only in
 * editing mode; viewing leaves the data in the blocks to work with.
 */
const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const instance = useInstanceStore()
const library = useLibraryStore()
const session = useSessionStore()
const wide = useMediaQuery('(min-width: 1024px)')
const phone = useMediaQuery('(max-width: 639px)')
const addingItem = ref(false)

const id = computed(() => String(route.params.id))
const { page, model, blocks } = usePage(() => id.value)
useTitle(() => page.value?.name)
/** The live datasets the page shows, for adding items on a phone. */
const pageDatasets = computed(() => {
  const ids = new Set(
    [...blocks.value.values()].flatMap((b) =>
      b.kind === 'dataset' && b.dataset_id ? [b.dataset_id] : [],
    ),
  )
  return library.active.filter((d) => ids.has(d.id))
})
const isHome = computed(() => session.user?.home_page_id === id.value)

// Name, icon and colour change from the page menu, as a dataset's do.
const prompt = usePromptStore()
async function rename(): Promise<void> {
  if (!page.value) return
  const name = await prompt.ask({
    title: t('pages.renameTitle'),
    label: t('pages.name'),
    value: page.value.name,
    confirmLabel: t('common.save'),
  })
  if (name) await update('page', page.value.id, { name })
}
const icon = computed({
  get: () => page.value?.icon ?? 'layout-dashboard',
  set: (value) => {
    if (page.value) void update('page', page.value.id, { icon: value })
  },
})
const color = computed({
  get: () => page.value?.color ?? 'graphite',
  set: (value) => {
    if (page.value) void update('page', page.value.id, { color: value })
  },
})
const picking = ref(false)
// The menu closes and gives focus back to its button first; the picker opens after that.
function pickIcon(): void {
  setTimeout(() => (picking.value = true))
}

const adding = ref(false)
const editingLink = ref<LocalBlock | null>(null)
const editingOpen = ref(false)

// Viewing unless asked to edit; an empty page has nothing to view, so it opens in editing mode.
const editing = ref(false)
watch(
  () => page.value?.id,
  (pageId) => {
    if (pageId) editing.value = model.value.rows.length === 0
  },
  { immediate: true },
)
function startAdding(): void {
  editing.value = true
  adding.value = true
}
function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !editing.value) return
  if ((event.target as HTMLElement).closest('input, textarea, [contenteditable]')) return
  if (document.querySelector('[role=dialog], [role=menu]')) return
  editing.value = false
}
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

/** The kinds with a header that can be hidden (SPEC 7.2). */
const HEADED = new Set(['dataset', 'web', 'screen', 'clock', 'weather', 'countdown', 'calendar'])

let added: string | undefined
async function add(fields: Record<string, unknown>): Promise<void> {
  const header = HEADED.has(String(fields.kind))
    ? { show_header: session.user?.new_block_header ?? true }
    : {}
  const changes = addBlock(model.value, { ...header, ...fields })
  added = changes.find((c) => c.entity === 'block' && c.kind === 'create')?.id
  await applyLayout(id.value, changes)
}

/** Puts the focus in the block just added, so a heading or text can be typed straight away. */
async function focusAdded(): Promise<void> {
  const blockId = added
  added = undefined
  // The block shows once the local database has answered, which may take a frame or two more.
  for (let frame = 0; frame < 30 && blockId; frame++) {
    await new Promise(requestAnimationFrame)
    // Whatever took the focus from the closing dialog, such as the new heading's icon picker,
    // keeps it.
    const active = document.activeElement
    if (active && active !== document.body && !active.closest('.app-sheet')) return
    const el = document.querySelector<HTMLElement>(`[data-block="${blockId}"]`)
    if (el) {
      const target = el.querySelector<HTMLElement>(
        'input[data-testid="heading-block"], [contenteditable="true"], [data-testid="block-menu"]',
      )
      target?.focus()
      return
    }
  }
}

async function changeLink(fields: Record<string, unknown>): Promise<void> {
  if (editingLink.value) await update('block', editingLink.value.id, fields)
}

async function command(blockId: string, which: 'up' | 'down' | 'newRow'): Promise<void> {
  const target = commandTarget(model.value, blockId, which)
  if (target) await applyLayout(id.value, moveBlock(model.value, blockId, target))
}

async function remove(block: LocalBlock): Promise<void> {
  const body = block.kind === 'text' && (block.body as unknown as RichNode | null)
  const written = !!body && plainText(body).trim() !== ''
  if (written && !(await confirmRemoveText())) return
  const changes = removeBlock(model.value, block.id)
  await withUndo(t('pages.removed'), () => applyLayout(id.value, changes))
}

async function duplicate(block: LocalBlock): Promise<void> {
  const {
    id: _id,
    serverSeq: _seq,
    page_id: _page,
    column_id: _column,
    position: _position,
    ...fields
  } = block
  await add(fields)
}

// Block heights: dragged at the bottom edge, 160 to 1200 px in steps of 8 (SPEC 7.1).
const DEFAULT_HEIGHT: Record<string, number> = {
  dataset: 420,
  image: 220,
  web: 400,
  screen: 420,
  clock: 220,
  countdown: 220,
  weather: 160,
  calendar: 320,
}
// The forecast needs room for a row of days under the current weather (SPEC 7.11).
const defaultHeight = (block: LocalBlock) =>
  block.kind === 'weather' && block.forecast ? 240 : (DEFAULT_HEIGHT[block.kind] ?? 420)
const resizing = ref<{ id: string; height: number } | null>(null)
function heightOf(block: LocalBlock): number {
  if (resizing.value?.id === block.id) return resizing.value.height
  return block.height ?? defaultHeight(block)
}
let resizeStart = { y: 0, height: 0 }
function onResizeDown(event: PointerEvent, block: LocalBlock): void {
  event.preventDefault()
  resizeStart = { y: event.clientY, height: heightOf(block) }
  resizing.value = { id: block.id, height: resizeStart.height }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}
function onResizeMove(event: PointerEvent): void {
  if (!resizing.value) return
  const raw = resizeStart.height + event.clientY - resizeStart.y
  resizing.value = {
    ...resizing.value,
    height: Math.max(160, Math.min(1200, Math.round(raw / 8) * 8)),
  }
}
// The sizes of the block menu, as shares of the kind's default height.
const SIZE_SCALE = { small: 0.6, medium: 1, large: 1.5 } as const
type Size = keyof typeof SIZE_SCALE
function sizedHeight(block: LocalBlock, size: Size): number | null {
  if (size === 'medium') return null
  const raw = defaultHeight(block) * SIZE_SCALE[size]
  return Math.max(160, Math.round(raw / 8) * 8)
}
function sizeOf(block: LocalBlock): Size | 'custom' {
  const sizes = Object.keys(SIZE_SCALE) as Size[]
  return sizes.find((s) => sizedHeight(block, s) === (block.height ?? null)) ?? 'custom'
}
async function setSize(block: LocalBlock, size: Size): Promise<void> {
  await update('block', block.id, { height: sizedHeight(block, size) })
}

async function onResizeUp(): Promise<void> {
  const current = resizing.value
  resizing.value = null
  if (current) await update('block', current.id, { height: current.height })
}

const blocksOf = (list: { id: string }[]) =>
  list.flatMap((b) => {
    const block = blocks.value.get(b.id)
    return block ? [block] : []
  })

// The last block of a column stretches to the row's height, unless it would only be an empty box.
const STRETCH = new Set([...HEADED, 'image'])
// With web blocks turned off by an admin, a web block is a link tile (SPEC 7.7).
const webBlocks = computed(() => instance.config?.web_blocks_enabled ?? true)
const framed = (block: LocalBlock) => block.kind !== 'web' || webBlocks.value
// With weather blocks turned off, a weather block is only its header (SPEC 7.11).
const weatherBlocks = computed(() => instance.config?.weather_blocks_enabled ?? true)
// The same goes for calendar blocks (SPEC 7.13).
const calendarBlocks = computed(() => instance.config?.calendar_blocks_enabled ?? true)
const stretches = (block: LocalBlock) =>
  STRETCH.has(block.kind) &&
  framed(block) &&
  (block.kind !== 'weather' || weatherBlocks.value) &&
  (block.kind !== 'calendar' || calendarBlocks.value)

// Blocks synced before the setting existed do not have the field and keep their header (SPEC 7.2).
const showsHeader = (block: LocalBlock) => block.show_header !== false

// Dragging the gap between two columns changes their ratio in twelfths (SPEC 7.2).
const gap = ref<{ row: string; left: string; right: string; widths: [number, number] } | null>(null)
let gapStart = { x: 0, unit: 1, left: 0, right: 0 }
function onGapDown(event: PointerEvent, rowId: string, index: number): void {
  const row = model.value.rows.find((r) => r.id === rowId)!
  const left = row.columns[index - 1]!
  const right = row.columns[index]!
  const rowEl = (event.currentTarget as HTMLElement).closest('[data-row]')!
  const total = row.columns.reduce((sum, c) => sum + c.width, 0)
  gapStart = {
    x: event.clientX,
    unit: rowEl.getBoundingClientRect().width / total,
    left: left.width,
    right: right.width,
  }
  gap.value = { row: rowId, left: left.id, right: right.id, widths: [left.width, right.width] }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}
function onGapMove(event: PointerEvent): void {
  if (!gap.value) return
  const rtl = document.documentElement.dir === 'rtl' ? -1 : 1
  const delta = Math.round(((event.clientX - gapStart.x) * rtl) / gapStart.unit)
  gap.value = { ...gap.value, widths: dragGap(gapStart.left, gapStart.right, delta) }
}
async function onGapUp(): Promise<void> {
  const current = gap.value
  gap.value = null
  if (!current || (current.widths[0] === gapStart.left && current.widths[1] === gapStart.right))
    return
  await applyLayout(id.value, [
    { entity: 'column', id: current.left, kind: 'update', fields: { width: current.widths[0] } },
    { entity: 'column', id: current.right, kind: 'update', fields: { width: current.widths[1] } },
  ])
}
function widthOf(columnId: string, width: number): number {
  if (gap.value?.left === columnId) return gap.value.widths[0]
  if (gap.value?.right === columnId) return gap.value.widths[1]
  return width
}

// Moving a block by its grip: an accent line shows where it would land (SPEC 7.2).
const pageEl = ref<HTMLElement | null>(null)
const dragging = ref<{ id: string; x: number; y: number; target: DropTarget | null } | null>(null)
let pending: {
  id: string
  x: number
  y: number
  timer: ReturnType<typeof setTimeout> | null
} | null = null
const GAP = 16

function rectOf(el: Element): Rect {
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
}

function geometry(): PageGeometry {
  const root = pageEl.value!
  return {
    rows: [...root.querySelectorAll<HTMLElement>('[data-row]')].map((rowEl) => ({
      id: rowEl.dataset.row!,
      rect: rectOf(rowEl),
      columns: [...rowEl.querySelectorAll<HTMLElement>(':scope > [data-column]')].map((colEl) => ({
        id: colEl.dataset.column!,
        rect: rectOf(colEl),
        blocks: [...colEl.querySelectorAll<HTMLElement>(':scope > [data-block]')].map((b) => ({
          id: b.dataset.block!,
          rect: rectOf(b),
        })),
      })),
    })),
  }
}

const line = computed(() => {
  const target = dragging.value?.target
  if (!target || !pageEl.value) return null
  const g = geometry()
  const rows = g.rows
  if (!rows.length) return null
  const left = Math.min(...rows.map((r) => r.rect.left))
  const right = Math.max(...rows.map((r) => r.rect.right))
  if (target.kind === 'row') {
    const row = rows.find((r) => r.id === target.before)
    const y = row ? row.rect.top - GAP / 2 : rows.at(-1)!.rect.bottom + GAP / 2
    return { left, top: y - 1, width: right - left, height: 2 }
  }
  if (target.kind === 'column') {
    const row = rows.find((r) => r.id === target.row)!
    const anchorIndex = row.columns.findIndex((c) => c.id === target.anchor)
    const anchor = row.columns[anchorIndex]!.rect
    const x = target.index <= anchorIndex ? anchor.left - GAP / 2 : anchor.right + GAP / 2
    return { left: x - 1, top: row.rect.top, width: 2, height: row.rect.bottom - row.rect.top }
  }
  const column = rows.flatMap((r) => r.columns).find((c) => c.id === target.column)!
  const block = column.blocks[target.index]
  const y = block
    ? block.rect.top - GAP / 2
    : (column.blocks.at(-1)?.rect.bottom ?? column.rect.top) + GAP / 2
  return {
    left: column.rect.left,
    top: y - 1,
    width: column.rect.right - column.rect.left,
    height: 2,
  }
})

function onGripDown(event: PointerEvent, blockId: string): void {
  if (!wide.value || event.button !== 0) return
  event.preventDefault()
  pending = { id: blockId, x: event.clientX, y: event.clientY, timer: null }
  // On touch a long press picks the block up, so a swipe over the grip still scrolls.
  if (event.pointerType !== 'mouse') {
    pending.timer = setTimeout(() => start(event.clientX, event.clientY), 400)
  }
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', cancel)
}

function start(x: number, y: number): void {
  if (!pending) return
  navigator.vibrate?.(10)
  dragging.value = { id: pending.id, x, y, target: null }
  document.documentElement.dataset.dragging = ''
  pending = null
}

function onPointerMove(event: PointerEvent): void {
  if (pending && !dragging.value) {
    const moved = Math.hypot(event.clientX - pending.x, event.clientY - pending.y)
    if (event.pointerType === 'mouse' && moved > 4) start(event.clientX, event.clientY)
    else if (moved > 10) cancel()
    return
  }
  const drag = dragging.value
  if (!drag) return
  const target = dropTarget(model.value, geometry(), event.clientX, event.clientY, drag.id)
  dragging.value = { ...drag, x: event.clientX, y: event.clientY, target }
  // Near the top or bottom of the window the page scrolls along.
  if (event.clientY < 80) window.scrollBy(0, -12)
  else if (event.clientY > window.innerHeight - 60) window.scrollBy(0, 12)
}

function onPointerUp(): void {
  const drag = dragging.value
  cancel()
  if (drag?.target) void applyLayout(id.value, moveBlock(model.value, drag.id, drag.target))
}

function cancel(): void {
  if (pending?.timer) clearTimeout(pending.timer)
  pending = null
  dragging.value = null
  delete document.documentElement.dataset.dragging
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', cancel)
}
onBeforeUnmount(cancel)

// An item dragged out of a dataset block onto a block of another dataset moves there (SPEC 8.4).
const moving = ref<{ item: LocalItem; target: LocalDataset } | null>(null)
const moveOpen = ref(false)
function onItemDrop(event: Event): void {
  void dropItem(event)
}
async function dropItem(event: Event): Promise<void> {
  const { itemId, datasetId } = (event as CustomEvent<{ itemId: string; datasetId: string }>).detail
  const item = await db.items.get(itemId)
  const target = library.active.find((d) => d.id === datasetId)
  if (!item || !target || item.dataset_id === target.id) return
  moving.value = { item, target }
  moveOpen.value = true
}
onMounted(() => window.addEventListener('item-drop', onItemDrop))
onBeforeUnmount(() => window.removeEventListener('item-drop', onItemDrop))

async function setHome(): Promise<void> {
  await session.updateProfile({ home_page_id: id.value })
}
async function archive(value: boolean): Promise<void> {
  if (page.value) await update('page', page.value.id, { archived: value })
}
async function trash(): Promise<void> {
  const current = page.value
  if (!current || !(await confirmTrash('page', current.name))) return
  await router.replace({ name: 'today' })
  await trashPage(current)
}

const label = (block: LocalBlock) =>
  block.kind === 'dataset'
    ? (library.all.find((d) => d.id === block.dataset_id)?.name ?? t('pages.kinds.dataset'))
    : block.kind === 'screen'
      ? t(screens[block.screen ?? 'today']!.title)
      : block.kind === 'weather' && block.place
        ? (block.place as { name: string }).name
        : block.kind === 'countdown' && block.title
          ? block.title
          : block.kind === 'calendar'
            ? calendarTitle(block.calendars as CalendarSource[], t('pages.kinds.calendar'))
            : t(`pages.kinds.${block.kind}`)
</script>

<template>
  <div v-if="page" class="mx-auto flex w-full max-w-[1400px] flex-col" data-testid="page-view">
    <header class="mb-3 flex items-center gap-2.5">
      <IconColorPicker
        v-model:icon="icon"
        v-model:color="color"
        v-model:open="picking"
        bare
        menu-only
      />
      <h1
        class="min-w-0 truncate text-[calc(var(--type)*1.375)] leading-[1.3] font-semibold tracking-[-0.02em]"
        data-testid="page-title"
      >
        {{ page.name }}
      </h1>
      <House
        v-if="isHome"
        :size="16"
        class="shrink-0 text-muted"
        role="img"
        :aria-label="$t('pages.home')"
        data-testid="home-mark"
      />
      <span class="flex-1" />
      <span v-if="page.archived" class="ui-badge shrink-0">{{ $t('datasets.archivedBadge') }}</span>
      <template v-if="editing">
        <button
          type="button"
          class="ui-button ui-button--sm shrink-0 max-sm:hidden"
          data-testid="add-block-button"
          @click="adding = true"
        >
          <Plus :size="16" />{{ $t('pages.addBlock') }}
        </button>
        <button
          type="button"
          class="ui-button ui-button--sm ui-button--primary shrink-0"
          data-testid="edit-done"
          @click="editing = false"
        >
          <Check :size="16" />{{ $t('common.done') }}
        </button>
      </template>
      <button
        v-else
        type="button"
        class="ui-button ui-button--sm shrink-0 max-sm:hidden"
        data-testid="edit-page"
        @click="editing = true"
      >
        <SquarePen :size="16" />{{ $t('pages.edit') }}
      </button>
      <UiMenu :label="$t('pages.menu')" :trigger-class="iconButton" testid="page-menu">
        <template #trigger><Ellipsis :size="20" /></template>
        <DropdownMenuItem v-if="editing" :class="[menuItem, 'sm:hidden']" @select="adding = true">
          <Plus :size="16" />{{ $t('pages.addBlock') }}
        </DropdownMenuItem>
        <DropdownMenuItem
          v-else
          :class="[menuItem, 'sm:hidden']"
          data-testid="edit-page-menu"
          @select="editing = true"
        >
          <SquarePen :size="16" />{{ $t('pages.edit') }}
        </DropdownMenuItem>
        <DropdownMenuItem :class="menuItem" data-testid="rename-page" @select="rename">
          <Pencil :size="16" />{{ $t('datasets.rename') }}
        </DropdownMenuItem>
        <DropdownMenuItem :class="menuItem" data-testid="page-icon" @select="pickIcon">
          <Palette :size="16" />{{ $t('datasets.iconAndColor') }}
        </DropdownMenuItem>
        <DropdownMenuSeparator class="ui-menu-separator" />
        <DropdownMenuItem
          :class="menuItem"
          :disabled="isHome"
          data-testid="set-home"
          @select="setHome"
        >
          <House :size="16" />{{ $t('pages.setHome') }}
        </DropdownMenuItem>
        <DropdownMenuItem :class="menuItem" @select="archive(!page.archived)">
          <ArchiveRestore v-if="page.archived" :size="16" />
          <Archive v-else :size="16" />
          {{ $t(page.archived ? 'datasets.unarchive' : 'datasets.archive') }}
        </DropdownMenuItem>
        <DropdownMenuSeparator class="ui-menu-separator" />
        <DropdownMenuItem
          :class="[menuItem, 'text-danger']"
          data-testid="trash-page"
          @select="trash"
        >
          <Trash2 :size="16" />{{ $t('datasets.moveToTrash') }}
        </DropdownMenuItem>
      </UiMenu>
    </header>

    <div ref="pageEl" class="flex flex-col gap-4" :class="!wide && 'mt-3'" data-testid="page-rows">
      <div
        v-for="row in model.rows"
        :key="row.id"
        class="flex"
        :class="wide ? 'items-stretch' : 'flex-col gap-4'"
        :data-row="row.id"
      >
        <template v-for="(column, ci) in row.columns" :key="column.id">
          <div
            v-if="wide && editing && ci > 0"
            class="group/gap relative w-4 shrink-0 cursor-col-resize touch-none"
            :aria-label="$t('pages.gap')"
            role="separator"
            aria-orientation="vertical"
            :data-testid="`gap-${row.id}-${ci}`"
            @pointerdown="(e) => onGapDown(e, row.id, ci)"
            @pointermove="onGapMove"
            @pointerup="onGapUp"
          >
            <span
              class="absolute inset-y-0 start-1/2 w-0.5 -translate-x-1/2"
              :class="gap?.right === column.id ? 'bg-accent' : 'bg-line group-hover/gap:bg-accent'"
            />
            <span
              v-if="gap?.right === column.id"
              class="absolute start-1/2 top-2 z-10 -translate-x-1/2 bg-accent px-1.5 py-0.5 text-meta whitespace-nowrap text-on-accent tabular-nums"
              data-testid="gap-ratio"
            >
              {{ ratio(gap.widths[0], gap.widths[1]) }}
            </span>
          </div>
          <div v-else-if="wide && ci > 0" class="w-4 shrink-0" />
          <div
            class="flex min-w-0 flex-col gap-4"
            :style="wide ? { flex: `${widthOf(column.id, column.width)} 1 0%` } : undefined"
            :data-column="column.id"
            :data-width="widthOf(column.id, column.width)"
          >
            <template v-for="(block, bi) in blocksOf(column.blocks)" :key="block.id">
              <section
                class="group/block relative flex min-w-0 flex-col"
                :class="[
                  STRETCH.has(block.kind) && framed(block) && 'border border-line bg-bg',
                  bi === column.blocks.length - 1 && stretches(block) && wide
                    ? 'flex-1'
                    : 'shrink-0',
                  dragging?.id === block.id && 'opacity-40',
                ]"
                :data-block="block.id"
                :data-kind="block.kind"
                :aria-label="showsHeader(block) ? undefined : label(block)"
              >
                <DatasetBlock
                  v-if="block.kind === 'dataset'"
                  :block="block"
                  :height="heightOf(block)"
                  :stretch="bi === column.blocks.length - 1 && wide"
                  :header="editing || showsHeader(block)"
                  :editing="editing"
                >
                  <template #grip>
                    <span
                      v-if="wide && editing"
                      class="ms-1 grid h-8 w-5 shrink-0 cursor-grab touch-none place-items-center text-faint"
                      aria-hidden="true"
                      data-testid="block-grip"
                      @pointerdown="(e) => onGripDown(e, block.id)"
                    >
                      <GripVertical :size="16" />
                    </span>
                    <span v-else class="w-2" />
                  </template>
                  <template #menu>
                    <BlockMenu
                      v-if="editing"
                      :label="$t('pages.blockMenu', { name: label(block) })"
                      :can-up="!!commandTarget(model, block.id, 'up')"
                      :can-down="!!commandTarget(model, block.id, 'down')"
                      :can-new-row="!!commandTarget(model, block.id, 'newRow')"
                      dataset
                      :height="sizeOf(block)"
                      :header="showsHeader(block)"
                      @height="(s) => setSize(block, s)"
                      @header="(show) => update('block', block.id, { show_header: show })"
                      @move="(c) => command(block.id, c)"
                      @remove="remove(block)"
                      @open="router.push({ name: 'dataset', params: { id: block.dataset_id } })"
                      @duplicate="duplicate(block)"
                    />
                  </template>
                </DatasetBlock>
                <ImageBlock
                  v-else-if="block.kind === 'image'"
                  :block="block"
                  :height="heightOf(block)"
                  :stretch="bi === column.blocks.length - 1 && wide"
                  :editing="editing"
                >
                  <template #grip>
                    <span
                      v-if="wide && editing"
                      class="grid h-8 w-5 cursor-grab touch-none place-items-center text-muted"
                      aria-hidden="true"
                      data-testid="block-grip"
                      @pointerdown="(e) => onGripDown(e, block.id)"
                    >
                      <GripVertical :size="16" />
                    </span>
                  </template>
                  <template #menu>
                    <BlockMenu
                      v-if="editing"
                      :label="$t('pages.blockMenu', { name: label(block) })"
                      :can-up="!!commandTarget(model, block.id, 'up')"
                      :can-down="!!commandTarget(model, block.id, 'down')"
                      :can-new-row="!!commandTarget(model, block.id, 'newRow')"
                      :height="sizeOf(block)"
                      @height="(s) => setSize(block, s)"
                      @move="(c) => command(block.id, c)"
                      @remove="remove(block)"
                    />
                  </template>
                </ImageBlock>
                <CrossBlock
                  v-else-if="block.kind === 'screen'"
                  :block="block"
                  :height="heightOf(block)"
                  :stretch="bi === column.blocks.length - 1 && wide"
                  :header="editing || showsHeader(block)"
                >
                  <template #grip>
                    <span
                      v-if="wide && editing"
                      class="ms-1 grid h-8 w-5 shrink-0 cursor-grab touch-none place-items-center text-faint"
                      aria-hidden="true"
                      data-testid="block-grip"
                      @pointerdown="(e) => onGripDown(e, block.id)"
                    >
                      <GripVertical :size="16" />
                    </span>
                    <span v-else class="w-2" />
                  </template>
                  <template #menu>
                    <BlockMenu
                      v-if="editing"
                      :label="$t('pages.blockMenu', { name: label(block) })"
                      :can-up="!!commandTarget(model, block.id, 'up')"
                      :can-down="!!commandTarget(model, block.id, 'down')"
                      :can-new-row="!!commandTarget(model, block.id, 'newRow')"
                      :edit-label="$t('pages.editList')"
                      :height="sizeOf(block)"
                      :header="showsHeader(block)"
                      @height="(s) => setSize(block, s)"
                      @header="(show) => update('block', block.id, { show_header: show })"
                      @move="(c) => command(block.id, c)"
                      @remove="remove(block)"
                      @edit="((editingLink = block), (editingOpen = true))"
                    />
                  </template>
                </CrossBlock>
                <WebBlock
                  v-else-if="block.kind === 'web' && webBlocks"
                  :block="block"
                  :height="heightOf(block)"
                  :stretch="bi === column.blocks.length - 1 && wide"
                  :header="editing || showsHeader(block)"
                >
                  <template #grip>
                    <span
                      v-if="wide && editing"
                      class="ms-1 grid h-8 w-5 shrink-0 cursor-grab touch-none place-items-center text-faint"
                      aria-hidden="true"
                      data-testid="block-grip"
                      @pointerdown="(e) => onGripDown(e, block.id)"
                    >
                      <GripVertical :size="16" />
                    </span>
                    <span v-else class="w-2" />
                  </template>
                  <template #menu>
                    <BlockMenu
                      v-if="editing"
                      :label="$t('pages.blockMenu', { name: label(block) })"
                      :can-up="!!commandTarget(model, block.id, 'up')"
                      :can-down="!!commandTarget(model, block.id, 'down')"
                      :can-new-row="!!commandTarget(model, block.id, 'newRow')"
                      :edit-label="$t('pages.editWeb')"
                      :height="sizeOf(block)"
                      :header="showsHeader(block)"
                      @height="(s) => setSize(block, s)"
                      @header="(show) => update('block', block.id, { show_header: show })"
                      @move="(c) => command(block.id, c)"
                      @remove="remove(block)"
                      @edit="((editingLink = block), (editingOpen = true))"
                    />
                  </template>
                </WebBlock>
                <ClockBlock
                  v-else-if="block.kind === 'clock'"
                  :block="block"
                  :height="heightOf(block)"
                  :stretch="bi === column.blocks.length - 1 && wide"
                  :header="editing || showsHeader(block)"
                >
                  <template #grip>
                    <span
                      v-if="wide && editing"
                      class="ms-1 grid h-8 w-5 shrink-0 cursor-grab touch-none place-items-center text-faint"
                      aria-hidden="true"
                      data-testid="block-grip"
                      @pointerdown="(e) => onGripDown(e, block.id)"
                    >
                      <GripVertical :size="16" />
                    </span>
                    <span v-else class="w-2" />
                  </template>
                  <template #menu>
                    <BlockMenu
                      v-if="editing"
                      :label="$t('pages.blockMenu', { name: label(block) })"
                      :can-up="!!commandTarget(model, block.id, 'up')"
                      :can-down="!!commandTarget(model, block.id, 'down')"
                      :can-new-row="!!commandTarget(model, block.id, 'newRow')"
                      :edit-label="$t('pages.editClock')"
                      :height="sizeOf(block)"
                      :header="showsHeader(block)"
                      @height="(s) => setSize(block, s)"
                      @header="(show) => update('block', block.id, { show_header: show })"
                      @move="(c) => command(block.id, c)"
                      @remove="remove(block)"
                      @edit="((editingLink = block), (editingOpen = true))"
                    />
                  </template>
                </ClockBlock>
                <CountdownBlock
                  v-else-if="block.kind === 'countdown'"
                  :block="block"
                  :height="heightOf(block)"
                  :stretch="bi === column.blocks.length - 1 && wide"
                  :header="editing || showsHeader(block)"
                >
                  <template #grip>
                    <span
                      v-if="wide && editing"
                      class="ms-1 grid h-8 w-5 shrink-0 cursor-grab touch-none place-items-center text-faint"
                      aria-hidden="true"
                      data-testid="block-grip"
                      @pointerdown="(e) => onGripDown(e, block.id)"
                    >
                      <GripVertical :size="16" />
                    </span>
                    <span v-else class="w-2" />
                  </template>
                  <template #menu>
                    <BlockMenu
                      v-if="editing"
                      :label="$t('pages.blockMenu', { name: label(block) })"
                      :can-up="!!commandTarget(model, block.id, 'up')"
                      :can-down="!!commandTarget(model, block.id, 'down')"
                      :can-new-row="!!commandTarget(model, block.id, 'newRow')"
                      :edit-label="$t('pages.editCountdown')"
                      :height="sizeOf(block)"
                      :header="showsHeader(block)"
                      @height="(s) => setSize(block, s)"
                      @header="(show) => update('block', block.id, { show_header: show })"
                      @move="(c) => command(block.id, c)"
                      @remove="remove(block)"
                      @edit="((editingLink = block), (editingOpen = true))"
                    />
                  </template>
                </CountdownBlock>
                <WeatherBlock
                  v-else-if="block.kind === 'weather'"
                  :block="block"
                  :height="heightOf(block)"
                  :stretch="bi === column.blocks.length - 1 && wide"
                  :header="editing || showsHeader(block)"
                >
                  <template #grip>
                    <span
                      v-if="wide && editing"
                      class="ms-1 grid h-8 w-5 shrink-0 cursor-grab touch-none place-items-center text-faint"
                      aria-hidden="true"
                      data-testid="block-grip"
                      @pointerdown="(e) => onGripDown(e, block.id)"
                    >
                      <GripVertical :size="16" />
                    </span>
                    <span v-else class="w-2" />
                  </template>
                  <template #menu>
                    <BlockMenu
                      v-if="editing"
                      :label="$t('pages.blockMenu', { name: label(block) })"
                      :can-up="!!commandTarget(model, block.id, 'up')"
                      :can-down="!!commandTarget(model, block.id, 'down')"
                      :can-new-row="!!commandTarget(model, block.id, 'newRow')"
                      :edit-label="$t('pages.editWeather')"
                      :height="sizeOf(block)"
                      :header="showsHeader(block)"
                      @height="(s) => setSize(block, s)"
                      @header="(show) => update('block', block.id, { show_header: show })"
                      @move="(c) => command(block.id, c)"
                      @remove="remove(block)"
                      @edit="((editingLink = block), (editingOpen = true))"
                    />
                  </template>
                </WeatherBlock>
                <CalendarBlock
                  v-else-if="block.kind === 'calendar'"
                  :block="block"
                  :height="heightOf(block)"
                  :stretch="bi === column.blocks.length - 1 && wide"
                  :header="editing || showsHeader(block)"
                >
                  <template #grip>
                    <span
                      v-if="wide && editing"
                      class="ms-1 grid h-8 w-5 shrink-0 cursor-grab touch-none place-items-center text-faint"
                      aria-hidden="true"
                      data-testid="block-grip"
                      @pointerdown="(e) => onGripDown(e, block.id)"
                    >
                      <GripVertical :size="16" />
                    </span>
                    <span v-else class="w-2" />
                  </template>
                  <template #menu>
                    <BlockMenu
                      v-if="editing"
                      :label="$t('pages.blockMenu', { name: label(block) })"
                      :can-up="!!commandTarget(model, block.id, 'up')"
                      :can-down="!!commandTarget(model, block.id, 'down')"
                      :can-new-row="!!commandTarget(model, block.id, 'newRow')"
                      :edit-label="$t('pages.editCalendar')"
                      :height="sizeOf(block)"
                      :header="showsHeader(block)"
                      @height="(s) => setSize(block, s)"
                      @header="(show) => update('block', block.id, { show_header: show })"
                      @move="(c) => command(block.id, c)"
                      @remove="remove(block)"
                      @edit="((editingLink = block), (editingOpen = true))"
                    />
                  </template>
                </CalendarBlock>
                <div
                  v-else
                  class="flex gap-1"
                  :class="block.kind === 'divider' ? 'items-center' : 'items-start'"
                >
                  <span
                    v-if="wide && editing"
                    class="grid h-8 w-5 shrink-0 cursor-grab touch-none place-items-center text-faint"
                    :class="block.kind !== 'divider' && 'mt-1'"
                    aria-hidden="true"
                    data-testid="block-grip"
                    @pointerdown="(e) => onGripDown(e, block.id)"
                  >
                    <GripVertical :size="16" />
                  </span>
                  <div class="flex min-w-0 flex-1 py-1">
                    <TextBlock
                      v-if="block.kind === 'heading' || block.kind === 'text'"
                      :block="block"
                      :editing="editing"
                    />
                    <LinkBlock
                      v-else-if="block.kind === 'link' || block.kind === 'web'"
                      :block="block"
                    />
                    <div
                      v-else-if="block.kind === 'divider'"
                      class="flex w-full items-center gap-3"
                      :class="[
                        block.style === 'space' ? 'min-h-8' : 'min-h-4',
                        editing &&
                          block.style === 'space' &&
                          'outline-1 outline-line outline-dashed',
                      ]"
                      data-testid="divider-block"
                    >
                      <hr v-if="block.style !== 'space'" class="flex-1 border-line" />
                      <span
                        v-if="block.text"
                        class="ui-meta shrink-0"
                        :class="block.style === 'space' && 'mx-auto'"
                        >{{ block.text }}</span
                      >
                      <hr v-if="block.style !== 'space' && block.text" class="flex-1 border-line" />
                    </div>
                    <span v-else class="ui-meta">{{ $t('pages.unsupported') }}</span>
                  </div>
                  <div v-if="editing" class="shrink-0">
                    <BlockMenu
                      :label="$t('pages.blockMenu', { name: label(block) })"
                      :can-up="!!commandTarget(model, block.id, 'up')"
                      :can-down="!!commandTarget(model, block.id, 'down')"
                      :can-new-row="!!commandTarget(model, block.id, 'newRow')"
                      :edit-label="
                        block.kind === 'link'
                          ? $t('pages.editLink')
                          : block.kind === 'web'
                            ? $t('pages.editWeb')
                            : block.kind === 'divider'
                              ? $t('pages.editDivider')
                              : block.kind === 'text'
                                ? $t('pages.editText')
                                : undefined
                      "
                      @move="(c) => command(block.id, c)"
                      @remove="remove(block)"
                      @edit="((editingLink = block), (editingOpen = true))"
                    />
                  </div>
                </div>
                <div
                  v-if="wide && editing && stretches(block)"
                  class="group/resize absolute inset-x-0 -bottom-1.5 z-[1] h-3 cursor-row-resize touch-none"
                  aria-hidden="true"
                  data-testid="block-resize"
                  @pointerdown="(e) => onResizeDown(e, block)"
                  @pointermove="onResizeMove"
                  @pointerup="onResizeUp"
                >
                  <span
                    class="absolute start-1/2 top-1/2 h-1 w-10 -translate-x-1/2 -translate-y-1/2 bg-line-hover group-hover/resize:bg-accent"
                    :class="resizing?.id === block.id && 'bg-accent'"
                  />
                </div>
              </section>
            </template>
          </div>
        </template>
      </div>
    </div>
    <button
      v-if="editing || !model.rows.length"
      type="button"
      class="mt-4 flex min-h-11 cursor-pointer items-center justify-center gap-2 border border-dashed border-line-hover text-muted hover:text-ink"
      data-testid="add-block-end"
      @click="startAdding"
    >
      <Plus :size="16" />{{ $t('pages.addBlock') }}
    </button>

    <div
      v-if="line"
      class="pointer-events-none fixed z-50 bg-accent"
      :style="{
        left: `${line.left}px`,
        top: `${line.top}px`,
        width: `${line.width}px`,
        height: `${line.height}px`,
      }"
      data-testid="drop-line"
    />
    <div
      v-if="dragging"
      class="pointer-events-none fixed z-50 border border-line bg-bg px-2.5 py-1 text-label shadow-float"
      :style="{ left: `${dragging.x + 12}px`, top: `${dragging.y + 12}px` }"
    >
      {{ label(blocks.get(dragging.id)!) }}
    </div>

    <template v-if="phone && pageDatasets.length">
      <button
        type="button"
        class="fixed end-4 bottom-[calc(16px+env(safe-area-inset-bottom))] z-30 grid size-14 cursor-pointer place-items-center bg-accent text-on-accent shadow-float"
        :aria-label="$t('items.new')"
        data-testid="fab"
        @click="addingItem = true"
      >
        <Plus :size="26" />
      </button>
      <AddItemSheet
        v-model:open="addingItem"
        :dataset-id="pageDatasets[0]!.id"
        :choices="pageDatasets"
      />
    </template>
    <AddBlockDialog v-model:open="adding" :page-name="page.name" @add="add" @settled="focusAdded" />
    <AddBlockDialog
      v-model:open="editingOpen"
      :page-name="page.name"
      :editing="editingLink"
      @change="changeLink"
    />
    <MoveDialog
      v-if="moving"
      v-model:open="moveOpen"
      :items="[moving.item]"
      :preset="moving.target"
    />
  </div>
</template>
