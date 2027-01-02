import { computed } from 'vue'
import { db, type LocalDataset, type LocalItem, type LocalProperty } from '@/db/schema'
import { addDays, dueDay } from '@/query/dates'
import { useLibraryStore } from '@/stores/library'
import { useToday } from './useDataset'
import { useLiveQuery } from './useLiveQuery'

export type CrossKind = 'today' | 'upcoming' | 'starred'

export interface CrossItem {
  item: LocalItem
  dataset: LocalDataset
  due: LocalProperty | undefined
  /** The parent's title, for a subtask (SPEC 8.4). */
  parent?: string
}

/**
 * The items of Today, Upcoming or Starred across all datasets (SPEC 12): not done, not in the
 * trash, not under a trashed parent, and not from an archived or trashed dataset.
 */
export function useCross(kind: () => CrossKind) {
  const library = useLibraryStore()
  const today = useToday()
  const rows = useLiveQuery(
    async () => {
      const k = kind()
      const t = today.value
      const found =
        k === 'starred'
          ? await db.items.where('star').equals(1).toArray()
          : k === 'today'
            ? await db.items.where('dueDate').between('0000-01-01', t, true, true).toArray()
            : await db.items.where('dueDate').above(t).toArray()
      const live = found.filter((i) => i.trashed_at === null && i.done === 0)
      const parentIds = [...new Set(live.flatMap((i) => (i.parent_id ? [i.parent_id] : [])))]
      const parents = new Map(
        (await db.items.bulkGet(parentIds)).flatMap((p) => (p ? [[p.id, p] as const] : [])),
      )
      const dueIds = [
        ...new Set(library.datasets.flatMap((d) => (d.due_property_id ? [d.due_property_id] : []))),
      ]
      const dues = new Map(
        (await db.properties.bulkGet(dueIds)).flatMap((p) => (p ? [[p.id, p] as const] : [])),
      )
      return { live, parents, dues }
    },
    {
      live: [] as LocalItem[],
      parents: new Map<string, LocalItem>(),
      dues: new Map<string, LocalProperty>(),
    },
    () => [kind(), today.value, library.datasets],
  )
  const items = computed<CrossItem[]>(() => {
    const datasets = new Map(library.active.map((d) => [d.id, d]))
    const { live, parents, dues } = rows.value
    return live.flatMap((item) => {
      const dataset = datasets.get(item.dataset_id)
      const parent = item.parent_id ? parents.get(item.parent_id) : undefined
      if (!dataset || (item.parent_id && (!parent || parent.trashed_at !== null))) return []
      const due = dataset.due_property_id ? dues.get(dataset.due_property_id) : undefined
      return [{ item, dataset, due, parent: parent?.title }]
    })
  })
  return { items, today }
}

/** When an item is due, date and time, for ordering; empty without a due date. */
export function dueOf(entry: CrossItem): string {
  return dueValue(entry)?.start ?? ''
}

function dueValue(entry: CrossItem): { start: string; end?: string } | undefined {
  return entry.due
    ? (entry.item.values[entry.due.id] as { start: string; end?: string } | undefined)
    : undefined
}

/** Whether an item is past due: a range only once its end has passed. */
export function isOverdue(entry: CrossItem, today: string): boolean {
  const value = dueValue(entry)
  return !!value && dueDay(value, today) < today
}

export interface CrossGroup {
  key: string
  label: string
  danger?: boolean
  dataset?: LocalDataset
  items: CrossItem[]
}

/** Overdue and Today; Upcoming by day for a week, then by month; Starred by dataset (SPEC 12). */
export function crossGroups(
  kind: CrossKind,
  items: CrossItem[],
  today: string,
  labels: {
    overdue: string
    today: string
    day: (date: string) => string
    month: (key: string) => string
  },
  datasetOrder: string[],
): CrossGroup[] {
  const sorted = [...items].sort((a, b) => {
    const da = dueOf(a) || '9'
    const db_ = dueOf(b) || '9'
    return da < db_ ? -1 : da > db_ ? 1 : a.item.title.localeCompare(b.item.title)
  })
  const groups = new Map<string, CrossGroup>()
  const into = (key: string, make: () => Omit<CrossGroup, 'items'>, entry: CrossItem) => {
    let group = groups.get(key)
    if (!group) groups.set(key, (group = { ...make(), items: [] }))
    group.items.push(entry)
  }
  for (const entry of sorted) {
    const date = entry.item.dueDate
    if (kind === 'today') {
      if (isOverdue(entry, today))
        into('overdue', () => ({ key: 'overdue', label: labels.overdue, danger: true }), entry)
      else into('today', () => ({ key: 'today', label: labels.today }), entry)
    } else if (kind === 'upcoming') {
      if (date <= addDays(today, 7))
        into(date, () => ({ key: date, label: labels.day(date) }), entry)
      else {
        const month = date.slice(0, 7)
        into(month, () => ({ key: month, label: labels.month(month) }), entry)
      }
    } else {
      into(
        entry.dataset.id,
        () => ({ key: entry.dataset.id, label: entry.dataset.name, dataset: entry.dataset }),
        entry,
      )
    }
  }
  const list = [...groups.values()]
  if (kind === 'today')
    return list.sort((a, b) => (a.key === 'overdue' ? -1 : b.key === 'overdue' ? 1 : 0))
  if (kind === 'starred')
    return list.sort((a, b) => datasetOrder.indexOf(a.key) - datasetOrder.indexOf(b.key))
  return list
}
