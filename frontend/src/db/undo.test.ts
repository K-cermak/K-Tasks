import type { Table } from 'dexie'
import { describe, expect, it } from 'vitest'
import { create, purge, update } from './repo'
import type { AppDatabase } from './schema'
import { testDatabase } from './testing'
import { undoable } from './undo'

/** Everything stored, for comparing before and after. */
async function snapshot(db: AppDatabase) {
  return Object.fromEntries(
    await Promise.all(
      [...db.syncedTables, db.outbox].map(async (t) => [t.name, await t.toArray()]),
    ),
  )
}

async function books(db: AppDatabase) {
  const ds = await create('dataset', { name: 'Books', position: 'a0' }, db)
  const genre = await create(
    'property',
    { dataset_id: ds, name: 'Genre', type: 'select', position: 'a0' },
    db,
  )
  const drama = await create('option', { property_id: genre, name: 'Drama', position: 'a0' }, db)
  const item = await create(
    'item',
    { dataset_id: ds, title: 'Dune', position: 'a0', [`value:${genre}`]: drama },
    db,
  )
  // As if everything had reached the server.
  for (const table of db.syncedTables) {
    await (table as Table<{ serverSeq: number }>).toCollection().modify({ serverSeq: 1 })
  }
  await db.outbox.clear()
  return { ds, genre, drama, item }
}

describe('undo', () => {
  it('puts back a purged property with its options and values and takes its op out', async () => {
    const db = testDatabase()
    const { genre, item } = await books(db)
    const before = await snapshot(db)
    const action = await undoable(() => purge('property', genre, db), db)
    expect(await db.properties.get(genre)).toBeUndefined()
    expect((await db.items.get(item))!.values).toEqual({})
    const [op] = await db.outbox.toArray()
    expect(op).toMatchObject({ kind: 'purge', entityId: genre })
    expect(op!.heldUntil).toBeGreaterThan(Date.now())

    expect(await action.undo()).toBe(true)
    expect(await snapshot(db)).toEqual(before)
  })

  it('cannot undo once the ops have been sent', async () => {
    const db = testDatabase()
    const { genre } = await books(db)
    const action = await undoable(() => purge('property', genre, db), db)
    await db.outbox.clear()
    expect(await action.undo()).toBe(false)
    expect(await db.properties.get(genre)).toBeUndefined()
  })

  it('keeps what changed after the action, as from a pull', async () => {
    const db = testDatabase()
    const { ds, item } = await books(db)
    const other = await create(
      'property',
      { dataset_id: ds, name: 'Notes', type: 'text', position: 'a1' },
      db,
    )
    await db.outbox.clear()
    const action = await undoable(() => update('item', item, { trashed_at: 5 }, db), db)
    await db.items.update(item, (row) => {
      row.title = 'Dune Messiah'
      row.values = { ...row.values, [other]: 'from elsewhere' }
    })
    expect(await action.undo()).toBe(true)
    const row = (await db.items.get(item))!
    expect(row).toMatchObject({ title: 'Dune Messiah', trashed_at: null })
    expect(row.values[other]).toBe('from elsewhere')
    expect(await db.outbox.count()).toBe(0)
  })

  it('brings back unsent edits the action replaced', async () => {
    const db = testDatabase()
    const { genre } = await books(db)
    await update('property', genre, { name: 'Kind' }, db)
    const action = await undoable(() => purge('property', genre, db), db)
    expect((await db.outbox.toArray()).map((e) => e.kind)).toEqual(['purge'])
    await action.undo()
    expect((await db.outbox.toArray()).map((e) => [e.kind, e.fields])).toEqual([
      ['upsert', { name: 'Kind' }],
    ])
  })
})
