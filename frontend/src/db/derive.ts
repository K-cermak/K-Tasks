import { fold } from './search'
import { plainText, type RichNode } from './richtext'
import type {
  AppDatabase,
  ItemDerived,
  LocalDataset,
  LocalItem,
  LocalOption,
  LocalProperty,
} from './schema'

/** What deriving an item's local fields needs to know about its dataset. */
export interface DatasetContext {
  dataset: LocalDataset | undefined
  properties: Map<string, LocalProperty>
  options: Map<string, LocalOption>
}

const TEXTUAL = new Set(['text', 'url', 'email', 'phone'])

export function isDone(item: Pick<LocalItem, 'values'>, ctx: DatasetContext): boolean {
  const role = ctx.dataset?.done_property_id
  const prop = role ? ctx.properties.get(role) : undefined
  if (!prop) return false
  const value = item.values[prop.id]
  if (prop.type === 'checkbox') return value === true
  return typeof value === 'string' && ctx.options.get(value)?.group === 'done'
}

/** The derived fields of SPEC 5.8: done, the due date, the search text and the star. */
export function derive(item: LocalItem, ctx: DatasetContext): ItemDerived {
  const due = ctx.dataset?.due_property_id
  const dueValue = due && ctx.properties.has(due) ? item.values[due] : undefined
  const start = (dueValue as { start?: unknown } | undefined)?.start
  const parts = [item.title, plainText(item.body as unknown as RichNode)]
  for (const [id, value] of Object.entries(item.values)) {
    const prop = ctx.properties.get(id)
    if (!prop) continue
    if (TEXTUAL.has(prop.type) && typeof value === 'string') parts.push(value)
    const ids = typeof value === 'string' ? [value] : Array.isArray(value) ? value : []
    if (prop.type === 'select' || prop.type === 'status' || prop.type === 'multi') {
      for (const optionId of ids) parts.push(ctx.options.get(optionId as string)?.name ?? '')
    }
  }
  return {
    done: isDone(item, ctx) ? 1 : 0,
    dueDate: typeof start === 'string' ? start.slice(0, 10) : '',
    searchText: fold(parts.join('\n')),
    star: item.starred ? 1 : 0,
  }
}

/** The tables a write that may change derived fields must include in its transaction. */
export function deriveTables(db: AppDatabase) {
  return [db.items, db.datasets, db.properties, db.options]
}

export async function datasetContext(db: AppDatabase, datasetId: string): Promise<DatasetContext> {
  const properties = await db.properties.where('dataset_id').equals(datasetId).toArray()
  const options = await db.options
    .where('property_id')
    .anyOf(properties.map((p) => p.id))
    .toArray()
  return {
    dataset: await db.datasets.get(datasetId),
    properties: new Map(properties.map((p) => [p.id, p])),
    options: new Map(options.map((o) => [o.id, o])),
  }
}

/**
 * Recomputes the derived fields of the given items, or of every item of the given datasets.
 * Must run inside a transaction that includes deriveTables().
 */
export async function refreshDerived(
  db: AppDatabase,
  { items = [], datasets = [] }: { items?: Iterable<string>; datasets?: Iterable<string> },
): Promise<void> {
  const rows = new Map<string, LocalItem>()
  for (const id of new Set(datasets)) {
    for (const row of await db.items.where('dataset_id').equals(id).toArray()) rows.set(row.id, row)
  }
  for (const row of await db.items.bulkGet([...new Set(items)].filter((id) => !rows.has(id)))) {
    if (row) rows.set(row.id, row)
  }
  const contexts = new Map<string, DatasetContext>()
  for (const row of rows.values()) {
    let ctx = contexts.get(row.dataset_id)
    if (!ctx) contexts.set(row.dataset_id, (ctx = await datasetContext(db, row.dataset_id)))
    const next = derive(row, ctx)
    if (
      next.done !== row.done ||
      next.dueDate !== row.dueDate ||
      next.searchText !== row.searchText ||
      next.star !== row.star
    ) {
      await db.items.update(row.id, next as Partial<LocalItem>)
    }
  }
}
