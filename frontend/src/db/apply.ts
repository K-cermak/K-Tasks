import type { components } from '@/api/schema'
import { refreshDerived } from './derive'
import { setMeta } from './meta'
import { dropPending } from './outbox'
import type { AppDatabase, Entity, LocalItem } from './schema'

type Changes = components['schemas']['Changes']

const TABLES: [keyof Changes, Entity][] = [
  ['datasets', 'dataset'],
  ['properties', 'property'],
  ['options', 'option'],
  ['items', 'item'],
  ['attachments', 'attachment'],
  ['pages', 'page'],
  ['rows', 'row'],
  ['columns', 'column'],
  ['blocks', 'block'],
]

const VALUE = 'value:'

/** A pulled item has no derived fields yet; they are filled in before the transaction ends. */
const NOT_DERIVED = { searchText: '', done: 0, dueDate: '', star: 0 }

/**
 * Writes one page of pulled changes and the new cursor in one transaction (SPEC 5).
 *
 * Fields that unsent ops touch keep their local values: those ops will be pushed and settled by
 * the server. An item value is a field of its own here too. A tombstone removes the local row and
 * drops the ops still pending for it.
 */
export async function applyChanges(
  db: AppDatabase,
  changes: Changes,
  cursor: number,
): Promise<void> {
  await db.transaction('rw', [...db.syncedTables, db.outbox, db.meta], async () => {
    const datasets = new Set<string>()
    const items = new Set<string>()
    for (const [key, entity] of TABLES) {
      const table = db.syncedTable(entity)
      for (const row of changes[key]) {
        if (row.deleted) {
          await removeLocal(db, entity, row.id)
          continue
        }
        const pending = await db.outbox
          .where('[entity+entityId]')
          .equals([entity, row.id])
          .toArray()
        // A pending purge means the user deleted the row here; it stays deleted until the server agrees.
        if (pending.some((e) => e.kind === 'purge')) continue
        const { seq, deleted: _deleted, ...fields } = row
        const local = (await table.get(row.id)) as Record<string, unknown> | undefined
        const merged: Record<string, unknown> = {
          ...(entity === 'item' ? NOT_DERIVED : {}),
          ...fields,
          serverSeq: seq,
        }
        if (local) {
          for (const entry of pending) {
            for (const name of Object.keys(entry.fields)) {
              if (!name.startsWith(VALUE)) merged[name] = local[name]
              else keepValue(merged, local, name.slice(VALUE.length))
            }
          }
        }
        await table.put(merged as never)
        if (entity === 'item') items.add(row.id)
        else if (entity === 'dataset') datasets.add(row.id)
        else if (entity === 'property') datasets.add((row as { dataset_id: string }).dataset_id)
        else if (entity === 'option') {
          const prop = await db.properties.get((row as { property_id: string }).property_id)
          if (prop) datasets.add(prop.dataset_id)
        }
      }
    }
    await refreshDerived(db, { items, datasets })
    await setMeta(db, 'cursor', cursor)
  })
}

function keepValue(merged: Record<string, unknown>, local: Record<string, unknown>, id: string) {
  const values = { ...(merged.values as LocalItem['values']) }
  const mine = (local.values as LocalItem['values'])[id]
  if (mine === undefined) delete values[id]
  else values[id] = mine
  merged.values = values
}

/** What a row takes along when it goes, so rows made here that the server never saw go too. */
async function children(db: AppDatabase, entity: Entity, id: string): Promise<[Entity, string][]> {
  const ids = async (entity: Entity, rows: Promise<{ id: string }[]>) =>
    (await rows).map((r) => [entity, r.id] as [Entity, string])
  switch (entity) {
    case 'dataset':
      return [
        ...(await ids('item', db.items.where('dataset_id').equals(id).toArray())),
        ...(await ids('property', db.properties.where('dataset_id').equals(id).toArray())),
      ]
    case 'property':
      return ids('option', db.options.where('property_id').equals(id).toArray())
    case 'item':
      return [
        ...(await ids('item', db.items.where('parent_id').equals(id).toArray())),
        ...(await ids('attachment', db.attachments.where('item_id').equals(id).toArray())),
      ]
    case 'page':
      return [
        ...(await ids('row', db.rows.where('page_id').equals(id).toArray())),
        ...(await ids('block', db.blocks.where('page_id').equals(id).toArray())),
      ]
    case 'row':
      return ids('column', db.columns.where('row_id').equals(id).toArray())
    case 'column':
      return ids('block', db.blocks.where('column_id').equals(id).toArray())
    default:
      return []
  }
}

/**
 * Removes a row the server has deleted, with its pending ops and the rows that belong to it.
 * Must run inside a transaction that includes the synced tables and the outbox.
 */
export async function removeLocal(db: AppDatabase, entity: Entity, id: string): Promise<void> {
  for (const [childEntity, childId] of await children(db, entity, id)) {
    await removeLocal(db, childEntity, childId)
  }
  await db.syncedTable(entity).delete(id)
  await dropPending(db, entity, id)
}

/** Forgets every synced row and the cursor, keeping only rows that still have pending ops. */
export async function resetSyncedData(db: AppDatabase): Promise<void> {
  await db.transaction('rw', [...db.syncedTables, db.outbox, db.meta], async () => {
    const pending = new Set((await db.outbox.toArray()).map((e) => `${e.entity}:${e.entityId}`))
    for (const [, entity] of TABLES) {
      const table = db.syncedTable(entity)
      const ids: string[] = await table.toCollection().primaryKeys()
      await table.bulkDelete(ids.filter((id) => !pending.has(`${entity}:${id}`)))
    }
    await setMeta(db, 'cursor', 0)
  })
}
