import { queryContext, type QueryContext, type QueryItem } from './context'

export const PROPS = [
  { id: 'text', type: 'text' },
  { id: 'num', type: 'number' },
  { id: 'check', type: 'checkbox' },
  { id: 'due', type: 'date' },
  { id: 'pick', type: 'select' },
  { id: 'state', type: 'status' },
  { id: 'tags', type: 'multi' },
  { id: 'stars', type: 'rating' },
  { id: 'made', type: 'created' },
]

export const OPTIONS = [
  { id: 'red', property_id: 'pick', position: 'a0', group: null },
  { id: 'blue', property_id: 'pick', position: 'a1', group: null },
  { id: 'todo', property_id: 'state', position: 'a0', group: 'todo' },
  { id: 'doing', property_id: 'state', position: 'a1', group: 'progress' },
  { id: 'over', property_id: 'state', position: 'a2', group: 'done' },
  { id: 'home', property_id: 'tags', position: 'a0', group: null },
  { id: 'work', property_id: 'tags', position: 'a1', group: null },
]

/** Wednesday 31 December 2025: a week that spans a year end. */
export const TODAY = '2025-12-31'

export function ctx(weekStart: 'monday' | 'sunday' = 'monday'): QueryContext {
  return queryContext(PROPS, OPTIONS, { today: TODAY, weekStart, locale: 'cs' })
}

let counter = 0

export function item(
  fields: Partial<QueryItem> & { values?: Record<string, unknown> } = {},
): QueryItem {
  counter += 1
  return {
    id: `i${String(counter).padStart(5, '0')}`,
    parent_id: null,
    title: '',
    starred: false,
    values: {},
    position: 'a0',
    trashed_at: null,
    created_at: Date.UTC(2025, 11, 1, 12),
    updated_at: Date.UTC(2025, 11, 1, 12),
    completed_at: null,
    done: 0,
    ...fields,
  }
}
