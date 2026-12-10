import type { Entity, AppDatabase, OutboxEntry } from './schema'

/** Wakes the sync engine shortly after any local write. */
export const localWrites = new EventTarget()

/** A change to a multi-select value: option IDs to add and to remove (SPEC 5.2). */
export interface MultiChange {
  add: string[]
  remove: string[]
}

export function isChange(value: unknown): value is MultiChange {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).every((k) => k === 'add' || k === 'remove')
  )
}

const without = (list: string[], drop: string[]) => list.filter((id) => !drop.includes(id))
const union = (a: string[], b: string[]) => [...new Set([...a, ...b])]

/** A set with a change applied, as the server applies it. */
export function applyChange(current: string[], change: MultiChange): string[] {
  const kept = without(current, change.remove ?? [])
  return union(kept, change.add ?? [])
}

/** The value an unsent op ends up with when a newer write of the same field is merged into it. */
export function mergeValue(older: unknown, newer: unknown): unknown {
  if (isChange(newer) && isChange(older)) {
    const add = newer.add ?? []
    const remove = newer.remove ?? []
    return {
      add: union(add, without(older.add ?? [], remove)),
      remove: union(remove, without(older.remove ?? [], add)),
    }
  }
  if (isChange(newer) && Array.isArray(older)) return applyChange(older as string[], newer)
  return newer
}

function entriesFor(db: AppDatabase, entity: Entity, entityId: string) {
  return db.outbox.where('[entity+entityId]').equals([entity, entityId])
}

/**
 * Records an upsert, merging it into an unsent op for the same row (SPEC 5.6).
 * Must run inside a transaction that includes the outbox.
 */
export async function enqueueUpsert(
  db: AppDatabase,
  entity: Entity,
  entityId: string,
  fields: Record<string, unknown>,
  baseSeq: number,
  derived = false,
): Promise<void> {
  const now = Date.now()
  const unsent = (await entriesFor(db, entity, entityId).toArray()).filter((e) => !e.inFlight)
  const last = unsent.at(-1)
  // Merged into an older op, the fields would reach the server ahead of the ops recorded since,
  // which they may depend on (a role naming a property created after the dataset).
  const newest = await db.outbox.orderBy('seq').last()
  // The server moves an item before it writes the values of the same op, so values written for
  // the old dataset must reach it in an op of their own, ahead of the move.
  const moveAfterValues =
    'dataset_id' in fields && Object.keys(last?.fields ?? {}).some((k) => k.startsWith('value:'))
  if (last?.kind === 'upsert' && newest?.seq === last.seq && !moveAfterValues) {
    // A new op_id: the old one may already have been applied, and a replay of it would be answered
    // from the server's record of that op without applying the fields merged in since.
    const merged = { ...last.fields }
    for (const [name, value] of Object.entries(fields))
      merged[name] = mergeValue(merged[name], value)
    await db.outbox.update(last.seq, {
      fields: merged,
      editedAt: now,
      opId: crypto.randomUUID(),
      derived: derived || last.derived ? 1 : 0,
    })
  } else {
    await db.outbox.add({
      opId: crypto.randomUUID(),
      entity,
      entityId,
      kind: 'upsert',
      fields,
      baseSeq,
      editedAt: now,
      inFlight: 0,
      derived: derived ? 1 : 0,
    })
  }
  localWrites.dispatchEvent(new Event('write'))
}

/**
 * Records a purge. Unsent edits of a row the server has go, as the purge supersedes them. A row
 * the server has never seen keeps its pending create ahead of the purge: other ops may still
 * refer to it, such as a block's create naming the column it was first put in.
 * Must run inside a transaction that includes the outbox.
 */
export async function enqueuePurge(
  db: AppDatabase,
  entity: Entity,
  entityId: string,
  serverSeq: number,
  derived = false,
): Promise<void> {
  if (serverSeq > 0) {
    const unsent = (await entriesFor(db, entity, entityId).toArray()).filter((e) => !e.inFlight)
    await db.outbox.bulkDelete(unsent.map((e) => e.seq!))
  }
  await db.outbox.add({
    opId: crypto.randomUUID(),
    entity,
    entityId,
    kind: 'purge',
    fields: {},
    baseSeq: serverSeq,
    editedAt: Date.now(),
    inFlight: 0,
    derived: derived ? 1 : 0,
  })
  localWrites.dispatchEvent(new Event('write'))
}

/** Drops ops for a row that no longer exists, such as a child of a purged item. */
export async function dropPending(
  db: AppDatabase,
  entity: Entity,
  entityId: string,
): Promise<void> {
  await entriesFor(db, entity, entityId).delete()
}

export async function pendingFor(
  db: AppDatabase,
  entity: Entity,
  entityId: string,
): Promise<OutboxEntry[]> {
  return entriesFor(db, entity, entityId).toArray()
}
