import type { components } from '@/api/schema'
import { setMeta } from './meta'
import { dropPending } from './outbox'
import type { AppDatabase, Entity } from './schema'

type Changes = components['schemas']['Changes']

/**
 * Writes one page of pulled changes and the new cursor in one transaction (SPEC 5).
 *
 * No entity is synced yet, so only the cursor moves.
 */
export async function applyChanges(
  db: AppDatabase,
  _changes: Changes,
  cursor: number,
): Promise<void> {
  await setMeta(db, 'cursor', cursor)
}

/**
 * Removes a row the server has deleted, with its pending ops. Must run inside a transaction that
 * includes the outbox.
 */
export async function removeLocal(db: AppDatabase, entity: Entity, id: string): Promise<void> {
  await dropPending(db, entity, id)
}

/** Forgets every synced row and the cursor, keeping only rows that still have pending ops. */
export async function resetSyncedData(db: AppDatabase): Promise<void> {
  await setMeta(db, 'cursor', 0)
}
