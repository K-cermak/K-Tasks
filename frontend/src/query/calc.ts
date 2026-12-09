import { DATE_TYPES, dateOf, isEmpty, typeOf, valueOf } from './context'
import type { QueryContext, QueryItem } from './context'
import { daysBetween } from './dates'

export type Calc =
  | 'count_all'
  | 'count_values'
  | 'count_empty'
  | 'count_unique'
  | 'percent_empty'
  | 'percent_not_empty'
  | 'sum'
  | 'average'
  | 'median'
  | 'min'
  | 'max'
  | 'range'
  | 'earliest'
  | 'latest'
  | 'date_range'
  | 'checked'
  | 'unchecked'
  | 'percent_checked'
  | 'percent_done'

/** A number (counts, percentages, sums, days) or a date; null when there is nothing to work on. */
export type CalcResult = number | string | null

const percent = (part: number, all: number) => (all === 0 ? 0 : (part / all) * 100)

/** One calculation over the items of a view or a group (SPEC 6.1, 6.6). */
export function calculate(
  items: QueryItem[],
  ref: string,
  calc: Calc,
  ctx: QueryContext,
): CalcResult {
  const type = typeOf(ref, ctx)
  if (!type) return null
  const all = items.length
  const values = items.map((item) => valueOf(item, ref, ctx))
  const present = values.filter((v) => (type === 'checkbox' ? v === true : !isEmpty(v)))
  switch (calc) {
    case 'count_all':
      return all
    case 'count_values':
      return present.length
    case 'count_empty':
      return all - present.length
    case 'count_unique': {
      const seen = new Set(
        present.flatMap((v) =>
          Array.isArray(v) ? v : [typeof v === 'object' ? JSON.stringify(v) : v],
        ),
      )
      return seen.size
    }
    case 'percent_empty':
      return percent(all - present.length, all)
    case 'percent_not_empty':
      return percent(present.length, all)
    case 'checked':
      return values.filter((v) => v === true).length
    case 'unchecked':
      return values.filter((v) => v !== true).length
    case 'percent_checked':
      return percent(values.filter((v) => v === true).length, all)
    case 'percent_done':
      return percent(items.filter((i) => i.done === 1).length, all)
  }
  if (DATE_TYPES.has(type)) {
    const dates = values.flatMap((v) => dateOf(v) ?? []).sort()
    if (!dates.length) return null
    if (calc === 'earliest') return dates[0]!
    if (calc === 'latest') return dates.at(-1)!
    if (calc === 'date_range') return daysBetween(dates[0]!, dates.at(-1)!)
    return null
  }
  const numbers = values.filter((v): v is number => typeof v === 'number').sort((a, b) => a - b)
  if (!numbers.length) return null
  switch (calc) {
    case 'sum':
      return numbers.reduce((a, b) => a + b, 0)
    case 'average':
      return numbers.reduce((a, b) => a + b, 0) / numbers.length
    case 'median': {
      const mid = numbers.length >> 1
      return numbers.length % 2 ? numbers[mid]! : (numbers[mid - 1]! + numbers[mid]!) / 2
    }
    case 'min':
      return numbers[0]!
    case 'max':
      return numbers.at(-1)!
    case 'range':
      return numbers.at(-1)! - numbers[0]!
    default:
      return null
  }
}

/** Every calculation a view asks for, keyed like its `calcs`. */
export function calculateAll(
  items: QueryItem[],
  calcs: Record<string, Calc>,
  ctx: QueryContext,
): Record<string, CalcResult> {
  return Object.fromEntries(
    Object.entries(calcs).map(([ref, calc]) => [ref, calculate(items, ref, calc, ctx)]),
  )
}
