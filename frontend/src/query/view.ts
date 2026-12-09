import { calculateAll, type Calc, type CalcResult } from './calc'
import type { QueryContext, QueryItem } from './context'
import { passes, type Filter } from './filter'
import { group, type Bucket, type Grouping } from './group'
import { comparator, type Sort } from './sort'

/** The view settings that decide which items show and how (SPEC 6.1). */
export interface ViewQuery {
  filter: Filter | null
  sorts: Sort[]
  group: Grouping | null
  calcs: Record<string, Calc>
  show_done: boolean
  done_last: boolean
}

export interface EvaluatedGroup<T extends QueryItem> extends Bucket<T> {
  calcs: Record<string, CalcResult>
}

export interface Evaluated<T extends QueryItem> {
  /** The top-level items in order. */
  items: T[]
  groups: EvaluatedGroup<T>[]
  calcs: Record<string, CalcResult>
  /** The subtasks of each shown item, in manual order. */
  subtasks: Map<string, T[]>
}

/**
 * Evaluates a view over the items of one dataset (SPEC 6.6): the top-level items not in the trash,
 * done ones dropped unless shown, filtered, sorted, grouped and counted. Subtasks follow their
 * parent in manual order and are never filtered, sorted, grouped or counted on their own.
 */
export function evaluate<T extends QueryItem>(
  items: T[],
  view: ViewQuery,
  ctx: QueryContext,
): Evaluated<T> {
  const top: T[] = []
  const subtasks = new Map<string, T[]>()
  for (const item of items) {
    if (item.trashed_at !== null || (!view.show_done && item.done === 1)) continue
    if (item.parent_id === null) {
      if (passes(item, view.filter, ctx)) top.push(item)
      continue
    }
    let list = subtasks.get(item.parent_id)
    if (!list) subtasks.set(item.parent_id, (list = []))
    list.push(item)
  }
  top.sort(comparator(view.sorts, view.done_last, ctx))
  const manual = comparator([], false, ctx)
  for (const list of subtasks.values()) list.sort(manual)
  const groups = group(top, view.group, ctx).map((bucket) => ({
    ...bucket,
    calcs: view.group ? calculateAll(bucket.items, view.calcs, ctx) : {},
  }))
  return { items: top, groups, calcs: calculateAll(top, view.calcs, ctx), subtasks }
}
