/**
 * Item actions of SPEC 8.4 built on the repository functions: adding in place, done, subtasks,
 * duplicating, the trash and moving to another dataset.
 */
import { insertKeys } from './positions'
import { foldName } from './names'
import { create, update } from './repo'
import { db as defaultDb, type AppDatabase, type LocalItem } from './schema'

const byPosition = (a: { position: string; id: string }, b: { position: string; id: string }) =>
  a.position < b.position ? -1 : a.position > b.position ? 1 : a.id < b.id ? -1 : 1

/** The top-level items of a dataset, or the subtasks of an item, in manual order. */
export async function siblings(
  datasetId: string,
  parentId: string | null,
  db: AppDatabase = defaultDb,
): Promise<LocalItem[]> {
  const rows =
    parentId === null
      ? await db.items
          .where('dataset_id')
          .equals(datasetId)
          .filter((i) => !i.parent_id)
          .toArray()
      : await db.items.where('parent_id').equals(parentId).toArray()
  return rows.sort(byPosition)
}

/** A position among siblings: after the one given, at the start for null, at the end otherwise. */
async function positionAt(
  datasetId: string,
  parentId: string | null,
  after: string | null | undefined,
  db: AppDatabase,
): Promise<string> {
  const list = await siblings(datasetId, parentId, db)
  const positions = list.map((i) => i.position)
  const index =
    after === undefined
      ? list.length
      : after === null
        ? 0
        : list.findIndex((i) => i.id === after) + 1
  return insertKeys(positions, index)[0]!
}

/** Each status property's first option of the to-do group, which a new item starts in (4.3). */
async function todoValues(datasetId: string, db: AppDatabase): Promise<Record<string, string>> {
  const result: Record<string, string> = {}
  const statuses = await db.properties
    .where('dataset_id')
    .equals(datasetId)
    .filter((p) => p.type === 'status')
    .toArray()
  for (const status of statuses) {
    const first = (await db.options.where('property_id').equals(status.id).toArray())
      .filter((o) => o.group === 'todo')
      .sort(byPosition)[0]
    if (first) result[status.id] = first.id
  }
  return result
}

export interface NewItem {
  title?: string
  /** Property ID to value. */
  values?: Record<string, unknown>
  parentId?: string | null
  /** The sibling it goes after; null puts it first, undefined last. */
  after?: string | null
  starred?: boolean
}

export async function addItem(
  datasetId: string,
  { title = '', values = {}, parentId = null, after, starred }: NewItem = {},
  db: AppDatabase = defaultDb,
): Promise<string> {
  const fields: Record<string, unknown> = {
    dataset_id: datasetId,
    title,
    parent_id: parentId,
    position: await positionAt(datasetId, parentId, after, db),
  }
  if (starred) fields.starred = true
  for (const [id, value] of Object.entries({ ...(await todoValues(datasetId, db)), ...values })) {
    fields[`value:${id}`] = value
  }
  return create('item', fields, db)
}

/** The value write that makes an item done or not done, or null when the dataset cannot (4.4). */
export async function doneFields(
  item: Pick<LocalItem, 'dataset_id'>,
  done: boolean,
  db: AppDatabase = defaultDb,
): Promise<Record<string, unknown> | null> {
  const dataset = await db.datasets.get(item.dataset_id)
  const prop = dataset?.done_property_id && (await db.properties.get(dataset.done_property_id))
  if (!prop) return null
  if (prop.type === 'checkbox') return { [`value:${prop.id}`]: done ? true : null }
  const group = done ? 'done' : 'todo'
  const option = (await db.options.where('property_id').equals(prop.id).toArray())
    .filter((o) => o.group === group)
    .sort(byPosition)[0]
  return option ? { [`value:${prop.id}`]: option.id } : null
}

export async function setDone(
  item: LocalItem,
  done: boolean,
  db: AppDatabase = defaultDb,
): Promise<void> {
  const fields = await doneFields(item, done, db)
  if (fields) await update('item', item.id, fields, db)
}

/** Makes an item a subtask of another, at the end of its subtasks; false when one level forbids it. */
export async function makeSubtask(
  item: LocalItem,
  parentId: string,
  db: AppDatabase = defaultDb,
): Promise<boolean> {
  const parent = await db.items.get(parentId)
  if (!parent || parent.parent_id || parent.id === item.id) return false
  if (await db.items.where('parent_id').equals(item.id).count()) return false
  await update(
    'item',
    item.id,
    { parent_id: parentId, position: await positionAt(item.dataset_id, parentId, undefined, db) },
    db,
  )
  return true
}

/** Makes a subtask a top-level item again, right after its parent. */
export async function liftSubtask(item: LocalItem, db: AppDatabase = defaultDb): Promise<void> {
  if (!item.parent_id) return
  await update(
    'item',
    item.id,
    { parent_id: null, position: await positionAt(item.dataset_id, null, item.parent_id, db) },
    db,
  )
}

/** Copies an item with its values, notes, subtasks and attachment references, right after it. */
export async function duplicateItem(id: string, db: AppDatabase = defaultDb): Promise<string> {
  return db.transaction('rw', [...db.syncedTables, db.outbox], async () => {
    const original = (await db.items.get(id))!
    const copy = async (row: LocalItem, parentId: string | null, after: string | undefined) => {
      const fields: Record<string, unknown> = {
        dataset_id: row.dataset_id,
        parent_id: parentId,
        title: row.title,
        body: row.body,
        starred: row.starred,
        completed_at: row.completed_at,
        reminders: row.reminders,
        position: await positionAt(row.dataset_id, parentId, after, db),
      }
      // A plain list replaces the set of a multi-select (SPEC 5.2).
      for (const [prop, value] of Object.entries(row.values)) fields[`value:${prop}`] = value
      const newId = await create('item', fields, db)
      for (const attachment of await db.attachments.where('item_id').equals(row.id).toArray()) {
        const { id: _id, serverSeq: _seq, ...rest } = attachment
        await create('attachment', { ...rest, item_id: newId }, db)
      }
      return newId
    }
    const newId = await copy(original, original.parent_id, original.id)
    for (const sub of await siblings(original.dataset_id, original.id, db)) {
      if (sub.trashed_at === null) await copy(sub, newId, undefined)
    }
    return newId
  })
}

export async function trashItem(id: string, db: AppDatabase = defaultDb): Promise<void> {
  await update('item', id, { trashed_at: Date.now() }, db)
}

export async function restoreItem(id: string, db: AppDatabase = defaultDb): Promise<void> {
  await update('item', id, { trashed_at: null }, db)
}

/**
 * The names of the properties whose values would be dropped by moving an item, with its subtasks,
 * to another dataset: those without a property of the same name and type there (SPEC 5.5).
 */
export async function moveLoss(
  id: string,
  targetId: string,
  db: AppDatabase = defaultDb,
): Promise<string[]> {
  const item = await db.items.get(id)
  if (!item) return []
  const source = await db.properties.where('dataset_id').equals(item.dataset_id).toArray()
  const target = await db.properties.where('dataset_id').equals(targetId).toArray()
  const kept = new Set(target.map((p) => `${foldName(p.name)}\u0000${p.type}`))
  const rows = [item, ...(await db.items.where('parent_id').equals(id).toArray())]
  const lost = new Set<string>()
  for (const prop of source.sort(byPosition)) {
    if (kept.has(`${foldName(prop.name)}\u0000${prop.type}`)) continue
    if (rows.some((row) => prop.id in row.values)) lost.add(prop.name)
  }
  return [...lost]
}

/** Moves an item, with its subtasks, to the end of another dataset. */
export async function moveItem(
  id: string,
  targetId: string,
  db: AppDatabase = defaultDb,
): Promise<void> {
  await update(
    'item',
    id,
    { dataset_id: targetId, position: await positionAt(targetId, null, undefined, db) },
    db,
  )
}
