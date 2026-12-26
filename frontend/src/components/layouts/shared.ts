/** Behaviour every layout shares: clicks that select, groups collapsed on this device, covers. */
import { reactive } from 'vue'
import { useLiveQuery } from '@/composables/useLiveQuery'
import type { DatasetData } from '@/composables/useDataset'
import { db, type LocalAttachment } from '@/db/schema'
import type { useSelectionStore } from '@/stores/selection'

/**
 * Ctrl or Cmd adds an item to the selection, Shift selects a range, and while a selection is under
 * way a plain click adds or removes too (SPEC 8.4). True when the click was taken for that.
 */
export function clickSelects(
  event: MouseEvent,
  id: string,
  order: string[],
  selection: ReturnType<typeof useSelectionStore>,
): boolean {
  if (event.shiftKey) {
    selection.extend(id, order)
    return true
  }
  if (event.metaKey || event.ctrlKey || selection.active) {
    selection.toggle(id)
    return true
  }
  return false
}

/** Focuses a cell's field with the cursor at `caret`, or at the end when it is null. */
export function placeCaret(field: HTMLInputElement, caret: number | null): void {
  field.focus()
  const at = Math.min(caret ?? field.value.length, field.value.length)
  try {
    field.setSelectionRange(at, at)
  } catch {
    // Some input types (number, e-mail) have no selection to place.
  }
}

/** The collapsed groups of one view, kept on this device (SPEC 6.1). */
export function useCollapsed(viewKey: string) {
  const key = `collapsed:${viewKey}`
  let stored: string[] = []
  try {
    stored = JSON.parse(localStorage.getItem(key) ?? '[]') as string[]
  } catch {
    // Unreadable or unavailable storage: every group starts open.
  }
  const set = reactive(new Set<string>(stored))
  return {
    has: (group: string) => set.has(group),
    toggle(group: string): void {
      if (set.has(group)) set.delete(group)
      else set.add(group)
      try {
        localStorage.setItem(key, JSON.stringify([...set]))
      } catch {
        // Only means the choice is not remembered.
      }
    },
  }
}

/** Subtasks done and all, per parent, counted once for a whole view. */
export function subtaskCounts(
  items: { parent_id: string | null; trashed_at: number | null; done: 0 | 1 }[],
) {
  const counts = new Map<string, { done: number; all: number }>()
  for (const item of items) {
    if (!item.parent_id || item.trashed_at !== null) continue
    let count = counts.get(item.parent_id)
    if (!count) counts.set(item.parent_id, (count = { done: 0, all: 0 }))
    count.all += 1
    if (item.done === 1) count.done += 1
  }
  return counts
}

/**
 * An item dropped onto a block of another dataset on a page asks to move there (SPEC 8.4): the
 * page hears it as an `item-drop` event and confirms. True when the drop was taken for that.
 */
export function droppedOnOtherDataset(event: unknown, itemId: string, datasetId: string): boolean {
  const original = (event as { originalEvent?: MouseEvent & TouchEvent }).originalEvent
  const touch = original?.changedTouches?.[0]
  const x = touch?.clientX ?? original?.clientX
  const y = touch?.clientY ?? original?.clientY
  if (x === undefined || y === undefined) return false
  const target = document
    .elementsFromPoint(x, y)
    .map((el) => el.closest<HTMLElement>('[data-drop-dataset]'))
    .find((el) => el && !el.closest('.sortable-fallback'))
  const to = target?.dataset.dropDataset
  if (!to || to === datasetId) return false
  window.dispatchEvent(new CustomEvent('item-drop', { detail: { itemId, datasetId: to } }))
  // SortableJS swallows the click after a drag, which a drop outside its list never gets, so the
  // next click of the user (Move in the confirmation) would be lost. This one takes its place.
  setTimeout(() => document.body.click())
  return true
}

/**
 * The cover of each item of a dataset: its first image attachment (SPEC 6.5). Empty while the
 * view's cards have covers turned off.
 */
export function useCovers(data: DatasetData, enabled: () => boolean) {
  return useLiveQuery(
    async () => {
      const covers = new Map<string, LocalAttachment>()
      if (!enabled()) return covers
      const ids = data.items.value.map((i) => i.id)
      const images = await db.attachments.where('item_id').anyOf(ids).toArray()
      for (const image of images) {
        if (image.kind !== 'image' || !image.width || !image.height) continue
        const first = covers.get(image.item_id)
        if (!first || image.position < first.position) covers.set(image.item_id, image)
      }
      return covers
    },
    new Map<string, LocalAttachment>(),
    () => [enabled(), data.items.value],
  )
}
