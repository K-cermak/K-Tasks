import type { WeekStart } from './dates'
import { localDate } from './dates'

/** What a view needs of an item; LocalItem has all of it. */
export interface QueryItem {
  id: string
  parent_id: string | null
  title: string
  starred: boolean
  values: Record<string, unknown>
  position: string
  trashed_at: number | null
  created_at: number
  updated_at: number
  completed_at: number | null
  done: 0 | 1
}

export interface QueryProperty {
  id: string
  type: string
}

export interface QueryOption {
  id: string
  property_id: string
  position: string
  group: string | null
}

/** Everything a view is evaluated against besides its items: no Vue, no Dexie (SPEC 2). */
export interface QueryContext {
  properties: Map<string, QueryProperty>
  options: Map<string, QueryOption>
  /** The device's local date, YYYY-MM-DD. */
  today: string
  weekStart: WeekStart
  /** Text order in the interface language, with numbers in numeric order (SPEC 6.6). */
  collator: Intl.Collator
}

export function queryContext(
  properties: QueryProperty[],
  options: QueryOption[],
  { today, weekStart, locale }: { today: string; weekStart: WeekStart; locale: string },
): QueryContext {
  return {
    properties: new Map(properties.map((p) => [p.id, p])),
    options: new Map(options.map((o) => [o.id, o])),
    today,
    weekStart,
    collator: new Intl.Collator(locale, { numeric: true }),
  }
}

/** The type a reference stands for: a property's type, or a built-in field's. */
export function typeOf(ref: string, ctx: QueryContext): string | undefined {
  if (ref === 'title') return 'title'
  if (ref === 'star' || ref === 'done') return 'checkbox'
  return ctx.properties.get(ref)?.type
}

const TIMES: Record<string, 'created_at' | 'updated_at' | 'completed_at'> = {
  created: 'created_at',
  edited: 'updated_at',
  completed: 'completed_at',
}

/** The value of a reference on an item; undefined when it has none. */
export function valueOf(item: QueryItem, ref: string, ctx: QueryContext): unknown {
  if (ref === 'title') return item.title
  if (ref === 'star') return item.starred
  if (ref === 'done') return item.done === 1
  const type = ctx.properties.get(ref)?.type
  const time = type && TIMES[type]
  if (time) return item[time] ?? undefined
  return item.values[ref]
}

/** The calendar date of a date value or of a created, edited or completed time. */
export function dateOf(value: unknown): string | undefined {
  if (typeof value === 'number') return localDate(value)
  const start = (value as { start?: unknown } | null | undefined)?.start
  return typeof start === 'string' ? start.slice(0, 10) : undefined
}

export function isEmpty(value: unknown): boolean {
  if (value === undefined || value === null) return true
  if (typeof value === 'string') return value.trim() === ''
  if (Array.isArray(value)) return value.length === 0
  return false
}

export const OPTION_TYPES: ReadonlySet<string> = new Set(['select', 'status', 'multi'])
export const DATE_TYPES: ReadonlySet<string> = new Set(['date', 'created', 'edited', 'completed'])
export const TEXT_TYPES: ReadonlySet<string> = new Set(['title', 'text', 'url', 'email', 'phone'])
