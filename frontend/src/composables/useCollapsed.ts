import { reactive } from 'vue'

/**
 * What is collapsed in one place, kept on this device: the groups of a view (SPEC 6.1) or the
 * sections of the drawer (SPEC 12).
 */
export function useCollapsed(place: string) {
  const key = `collapsed:${place}`
  let stored: string[] = []
  try {
    stored = JSON.parse(localStorage.getItem(key) ?? '[]') as string[]
  } catch {
    // Unreadable or unavailable storage: everything starts open.
  }
  const set = reactive(new Set<string>(stored))
  function save(): void {
    try {
      localStorage.setItem(key, JSON.stringify([...set]))
    } catch {
      // Only means the choice is not remembered.
    }
  }
  return {
    has: (part: string) => set.has(part),
    toggle(part: string): void {
      if (!set.delete(part)) set.add(part)
      save()
    },
    expand(part: string): void {
      if (set.delete(part)) save()
    },
  }
}
