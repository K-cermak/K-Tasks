/** Behaviour every layout shares: clicks that select, and groups collapsed on this device. */
import { reactive } from 'vue'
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
