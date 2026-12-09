import { fold } from '@/db/search'
import { DATE_TYPES, TEXT_TYPES, dateOf, isEmpty, typeOf, valueOf } from './context'
import type { QueryContext, QueryItem } from './context'
import { relativeRange, type Relative } from './dates'

export interface Condition {
  prop: string
  cond: string
  value?: unknown
}

export interface ConditionGroup {
  op: 'and' | 'or'
  items: Condition[]
}

export interface Filter {
  op: 'and' | 'or'
  items: (Condition | ConditionGroup)[]
}

/** The first and last day a filter's date value stands for. */
function dateRange(value: unknown, ctx: QueryContext): [string, string] | null {
  const v = value as { date?: string; rel?: Relative; n?: number | null } | null | undefined
  if (v?.date) return [v.date, v.date]
  if (v?.rel) return relativeRange(v.rel, v.n, ctx.today, ctx.weekStart)
  return null
}

function textCondition(cond: string, value: unknown, wanted: unknown): boolean {
  const text = typeof value === 'string' ? fold(value) : ''
  const query = typeof wanted === 'string' ? fold(wanted) : ''
  switch (cond) {
    case 'contains':
      return text.includes(query)
    case 'not_contains':
      return !text.includes(query)
    case 'is':
      return text === query
    case 'is_not':
      return text !== query
    case 'starts_with':
      return text.startsWith(query)
    case 'ends_with':
      return text.endsWith(query)
    default:
      return true
  }
}

function numberCondition(cond: string, value: unknown, wanted: unknown): boolean {
  if (typeof wanted !== 'number') return true
  if (typeof value !== 'number') return cond === 'ne'
  switch (cond) {
    case 'eq':
      return value === wanted
    case 'ne':
      return value !== wanted
    case 'lt':
      return value < wanted
    case 'le':
      return value <= wanted
    case 'gt':
      return value > wanted
    case 'ge':
      return value >= wanted
    default:
      return true
  }
}

function dateCondition(cond: string, value: unknown, wanted: unknown, ctx: QueryContext): boolean {
  const range = dateRange(wanted, ctx)
  if (!range) return true
  const date = dateOf(value)
  if (!date) return false
  const [first, last] = range
  switch (cond) {
    case 'is':
    case 'within':
      return date >= first && date <= last
    case 'before':
      return date < first
    case 'after':
      return date > last
    case 'on_or_before':
      return date <= last
    case 'on_or_after':
      return date >= first
    default:
      return true
  }
}

function optionCondition(
  cond: string,
  value: unknown,
  wanted: unknown,
  ctx: QueryContext,
): boolean {
  const chosen = Array.isArray(value)
    ? (value as string[])
    : typeof value === 'string'
      ? [value]
      : []
  const list = Array.isArray(wanted) ? (wanted as string[]) : []
  switch (cond) {
    case 'any_of':
      return chosen.some((id) => list.includes(id))
    case 'all_of':
      return list.length > 0 && list.every((id) => chosen.includes(id))
    case 'none_of':
      return !chosen.some((id) => list.includes(id))
    case 'group_any_of':
      return chosen.some((id) => list.includes(ctx.options.get(id)?.group ?? ''))
    default:
      return true
  }
}

/** Whether an item meets one condition. A condition on something unknown is left out (SPEC 5.5). */
export function meets(item: QueryItem, condition: Condition, ctx: QueryContext): boolean {
  const type = typeOf(condition.prop, ctx)
  if (!type) return true
  const value = valueOf(item, condition.prop, ctx)
  const { cond } = condition
  if (cond === 'empty') return type === 'checkbox' ? !value : isEmpty(value)
  if (cond === 'not_empty') return type === 'checkbox' ? !!value : !isEmpty(value)
  if (cond === 'checked') return value === true
  if (cond === 'unchecked') return value !== true
  if (TEXT_TYPES.has(type)) return textCondition(cond, value, condition.value)
  if (type === 'number' || type === 'rating') return numberCondition(cond, value, condition.value)
  if (DATE_TYPES.has(type)) return dateCondition(cond, value, condition.value, ctx)
  if (type === 'select' || type === 'status' || type === 'multi') {
    return optionCondition(cond, value, condition.value, ctx)
  }
  return true
}

function isGroup(item: Condition | ConditionGroup): item is ConditionGroup {
  return 'op' in item
}

const NEEDS_NO_VALUE = new Set(['empty', 'not_empty', 'checked', 'unchecked'])

/** A condition still waiting for its value, as while it is being written (SPEC 6.6). */
function waiting(condition: Condition): boolean {
  if (NEEDS_NO_VALUE.has(condition.cond)) return false
  const v = condition.value as unknown
  if (v === undefined || v === null) return true
  if (typeof v === 'string') return v.trim() === ''
  if (Array.isArray(v)) return v.length === 0
  if (typeof v === 'object') {
    const date = v as { date?: string; rel?: string }
    return !date.date && !date.rel
  }
  return false
}

/**
 * Whether an item passes a filter. An empty filter, a condition waiting for its value and a group
 * left without conditions are left out.
 */
export function passes(
  item: QueryItem,
  filter: Filter | null | undefined,
  ctx: QueryContext,
): boolean {
  const entries = (filter?.items ?? []).flatMap((e): (Condition | ConditionGroup)[] => {
    if (!isGroup(e)) return waiting(e) ? [] : [e]
    const items = e.items.filter((c) => !waiting(c))
    return items.length ? [{ ...e, items }] : []
  })
  if (!filter || entries.length === 0) return true
  const test = (entry: Condition | ConditionGroup): boolean => {
    if (!isGroup(entry)) return meets(item, entry, ctx)
    return entry.op === 'and'
      ? entry.items.every((c) => meets(item, c, ctx))
      : entry.items.some((c) => meets(item, c, ctx))
  }
  return filter.op === 'and' ? entries.every(test) : entries.some(test)
}
