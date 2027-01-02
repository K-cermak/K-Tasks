import { DATE_TYPES, dateOf, isEmpty, valueOf } from './context'
import type { QueryContext, QueryItem } from './context'
import { DUE_BUCKETS, bucketOf, dueBucket, dueDay } from './dates'

export interface Grouping {
  prop: string
  by: 'option' | 'status_group' | 'day' | 'week' | 'month' | 'year' | 'due'
  hide_empty?: boolean
  hidden?: string[]
}

export const NO_VALUE = 'none'
const STATUS_GROUPS = ['todo', 'progress', 'done']

export interface Bucket<T extends QueryItem = QueryItem> {
  /** An option ID, a status group, `checked`/`unchecked`, a rating, a date bucket, or `none`. */
  key: string
  items: T[]
}

function byPosition(a: { position: string; id: string }, b: { position: string; id: string }) {
  return a.position < b.position ? -1 : a.position > b.position ? 1 : a.id < b.id ? -1 : 1
}

/** The groups an item falls in; a multi-select item can be in several (SPEC 6.1). */
function keysOf(item: QueryItem, grouping: Grouping, type: string, ctx: QueryContext): string[] {
  const value = valueOf(item, grouping.prop, ctx)
  if (type === 'checkbox') return [value === true ? 'checked' : 'unchecked']
  if (isEmpty(value)) return [NO_VALUE]
  if (type === 'multi') return (value as string[]).filter((id) => ctx.options.has(id))
  if (type === 'select' || type === 'status') {
    const option = ctx.options.get(value as string)
    if (!option) return [NO_VALUE]
    return [
      type === 'status' && grouping.by === 'status_group' ? (option.group ?? 'todo') : option.id,
    ]
  }
  if (type === 'rating') return [String(value)]
  if (DATE_TYPES.has(type)) {
    const date = dateOf(value)
    if (!date) return [NO_VALUE]
    if (grouping.by === 'due') {
      const day = dueDay(value as { start: string; end?: string }, ctx.today)
      return [dueBucket(day, ctx.today, ctx.weekStart)]
    }
    const by = grouping.by === 'option' || grouping.by === 'status_group' ? 'day' : grouping.by
    return [bucketOf(date, by, ctx.weekStart)]
  }
  return [NO_VALUE]
}

/** The groups shown even with no items, in their order (SPEC 6.6). */
function fixedKeys(grouping: Grouping, type: string, ctx: QueryContext): string[] {
  if (type === 'checkbox') return ['unchecked', 'checked']
  if (type === 'status' && grouping.by === 'status_group') return STATUS_GROUPS
  if (type === 'select' || type === 'status' || type === 'multi') {
    return [...ctx.options.values()]
      .filter((o) => o.property_id === grouping.prop)
      .sort(byPosition)
      .map((o) => o.id)
  }
  if (DATE_TYPES.has(type) && grouping.by === 'due') return DUE_BUCKETS
  return []
}

/**
 * Splits ordered items into groups: fixed groups first in their order, then groups that only exist
 * with items (ratings, dates) in ascending order, and "No value" last. Items keep their order.
 */
export function group<T extends QueryItem>(
  items: T[],
  grouping: Grouping | null | undefined,
  ctx: QueryContext,
): Bucket<T>[] {
  const type = grouping && (ctx.properties.get(grouping.prop)?.type ?? undefined)
  if (!grouping || !type) return [{ key: '', items }]
  const buckets = new Map<string, T[]>()
  for (const item of items) {
    for (const key of keysOf(item, grouping, type, ctx)) {
      let list = buckets.get(key)
      if (!list) buckets.set(key, (list = []))
      list.push(item)
    }
  }
  const fixed = fixedKeys(grouping, type, ctx)
  const extra = [...buckets.keys()]
    .filter((k) => k !== NO_VALUE && !fixed.includes(k))
    .sort((a, b) => (type === 'rating' ? Number(a) - Number(b) : a < b ? -1 : a > b ? 1 : 0))
  const hidden = new Set(grouping.hidden ?? [])
  return [...fixed, ...extra, NO_VALUE]
    .filter((key) => !hidden.has(key))
    .map((key) => ({ key, items: buckets.get(key) ?? [] }))
    .filter((b) => b.items.length > 0 || (!grouping.hide_empty && fixed.includes(b.key)))
}
