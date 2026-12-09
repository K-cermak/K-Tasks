/**
 * What the view settings offer for each property type (SPEC 6.1): the filter conditions, the
 * calculations and the ways to group. Pure lists, for the interface to build its menus from.
 */
import type { Calc } from './calc'
import type { Grouping } from './group'

const TEXT = [
  'contains',
  'not_contains',
  'is',
  'is_not',
  'starts_with',
  'ends_with',
  'empty',
  'not_empty',
]
const NUMBER = ['eq', 'ne', 'lt', 'le', 'gt', 'ge', 'empty', 'not_empty']
const DATE = [
  'is',
  'before',
  'after',
  'on_or_before',
  'on_or_after',
  'within',
  'empty',
  'not_empty',
]
const CHECK = ['checked', 'unchecked']
const SELECT = ['any_of', 'none_of', 'empty', 'not_empty']

/** The filter conditions of a type: a property's, or `title`, `star` or `done`. */
export function conditionsFor(type: string): string[] {
  switch (type) {
    case 'title':
    case 'text':
    case 'url':
    case 'email':
    case 'phone':
      return TEXT
    case 'number':
    case 'rating':
      return NUMBER
    case 'date':
    case 'created':
    case 'edited':
    case 'completed':
      return DATE
    case 'checkbox':
      return CHECK
    case 'select':
      return SELECT
    case 'status':
      return [...SELECT.slice(0, 2), 'group_any_of', ...SELECT.slice(2)]
    case 'multi':
      return ['any_of', 'all_of', 'none_of', 'empty', 'not_empty']
    default:
      return []
  }
}

/** What a condition compares with: nothing, text, a number, a date or a list of options. */
export function valueKind(
  cond: string,
  type: string,
): 'none' | 'text' | 'number' | 'date' | 'options' | 'groups' {
  if (['empty', 'not_empty', 'checked', 'unchecked'].includes(cond)) return 'none'
  if (cond === 'group_any_of') return 'groups'
  if (['any_of', 'all_of', 'none_of'].includes(cond)) return 'options'
  if (['date', 'created', 'edited', 'completed'].includes(type)) return 'date'
  if (type === 'number' || type === 'rating') return 'number'
  return 'text'
}

const COUNTS: Calc[] = [
  'count_all',
  'count_values',
  'count_empty',
  'count_unique',
  'percent_empty',
  'percent_not_empty',
]

/** The calculations a column can show (SPEC 6.1); percent done needs a done role. */
export function calcsFor(type: string, hasDone: boolean): Calc[] {
  const done: Calc[] = hasDone ? ['percent_done'] : []
  if (type === 'number' || type === 'rating') {
    return [...COUNTS, 'sum', 'average', 'median', 'min', 'max', 'range', ...done]
  }
  if (['date', 'created', 'edited', 'completed'].includes(type)) {
    return [...COUNTS, 'earliest', 'latest', 'date_range', ...done]
  }
  if (type === 'checkbox') return ['count_all', 'checked', 'unchecked', 'percent_checked', ...done]
  return [...COUNTS, ...done]
}

/** Types a view can group by, and how (SPEC 6.1); `due` only for the dataset's due date. */
export function groupingsFor(type: string, isDue: boolean): Grouping['by'][] {
  if (type === 'select' || type === 'multi' || type === 'checkbox' || type === 'rating')
    return ['option']
  if (type === 'status') return ['option', 'status_group']
  if (type === 'date') return ['day', 'week', 'month', 'year', ...(isDue ? (['due'] as const) : [])]
  if (['created', 'edited', 'completed'].includes(type)) return ['day', 'week', 'month', 'year']
  return []
}

/** Types a board can lay out as columns (SPEC 6.4). */
export const BOARD_TYPES: ReadonlySet<string> = new Set(['select', 'status', 'checkbox'])
