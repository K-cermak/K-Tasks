import { DATE_TYPES, isEmpty, typeOf, valueOf } from './context'
import type { QueryContext, QueryItem } from './context'

export interface Sort {
  prop: string
  dir: 'asc' | 'desc'
}

type Key = string | number | [string, number]

function manual(a: QueryItem, b: QueryItem): number {
  return a.position < b.position
    ? -1
    : a.position > b.position
      ? 1
      : a.id < b.id
        ? -1
        : a.id > b.id
          ? 1
          : 0
}

/** The sort key of a value, or undefined for an empty one. */
function keyOf(type: string, value: unknown, ctx: QueryContext): Key | undefined {
  if (type === 'checkbox') return value === true ? 1 : 0
  if (isEmpty(value)) return undefined
  if (DATE_TYPES.has(type)) {
    if (typeof value === 'number') return value
    return (value as { start: string }).start
  }
  if (type === 'select' || type === 'status') return ctx.options.get(value as string)?.position
  if (type === 'multi') {
    const positions = (value as string[])
      .flatMap((id) => ctx.options.get(id)?.position ?? [])
      .sort()
    return positions.length ? [positions[0]!, positions.length] : undefined
  }
  if (typeof value === 'number') return value
  return String(value)
}

function compareKeys(a: Key, b: Key, ctx: QueryContext): number {
  if (Array.isArray(a) && Array.isArray(b)) {
    return compareKeys(a[0], b[0], ctx) || a[1] - b[1]
  }
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return ctx.collator.compare(String(a), String(b))
}

/**
 * The comparison a view sorts by (SPEC 6.6): done items last when asked, then the sorts in turn
 * with empty values last in either direction, then manual order.
 */
export function comparator(
  sorts: Sort[],
  doneLast: boolean,
  ctx: QueryContext,
): (a: QueryItem, b: QueryItem) => number {
  const known = sorts.flatMap((s) => {
    const type = typeOf(s.prop, ctx)
    return type ? [{ ...s, type }] : []
  })
  return (a, b) => {
    if (doneLast && a.done !== b.done) return a.done - b.done
    for (const { prop, dir, type } of known) {
      const ka = keyOf(type, valueOf(a, prop, ctx), ctx)
      const kb = keyOf(type, valueOf(b, prop, ctx), ctx)
      if (ka === undefined || kb === undefined) {
        if (ka !== kb) return ka === undefined ? 1 : -1
        continue
      }
      const order = compareKeys(ka, kb, ctx)
      if (order) return dir === 'asc' ? order : -order
    }
    return manual(a, b)
  }
}
