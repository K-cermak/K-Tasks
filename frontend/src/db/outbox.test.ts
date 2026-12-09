import { describe, expect, it } from 'vitest'
import { enqueuePurge, enqueueUpsert } from './outbox'
import type { AppDatabase } from './schema'
import { testDatabase } from './testing'

const upsert = (db: AppDatabase, fields: Record<string, unknown>, baseSeq = 0) =>
  db.transaction('rw', db.outbox, () => enqueueUpsert(db, 'item', 'one', fields, baseSeq))
const purge = (db: AppDatabase, serverSeq: number) =>
  db.transaction('rw', db.outbox, () => enqueuePurge(db, 'item', 'one', serverSeq))

describe('outbox coalescing', () => {
  it('merges edits into the unsent op and keeps its base_seq', async () => {
    const db = testDatabase()
    await upsert(db, { title: 'Two' }, 7)
    const [first] = await db.outbox.toArray()
    await upsert(db, { body: 'text', starred: true }, 9)
    await upsert(db, { title: 'Three' }, 9)

    const entries = await db.outbox.toArray()
    expect(entries).toHaveLength(1)
    expect(entries[0]!.baseSeq).toBe(7)
    expect(entries[0]!.fields).toEqual({ title: 'Three', body: 'text', starred: true })
    expect(entries[0]!.opId).not.toBe(first!.opId)
  })

  it('does not merge into an op that is being pushed', async () => {
    const db = testDatabase()
    await upsert(db, { title: '' })
    await db.outbox.toCollection().modify({ inFlight: 1 })
    await upsert(db, { title: 'Later' })
    const entries = await db.outbox.orderBy('seq').toArray()
    expect(entries.map((e) => [e.inFlight, e.fields.title])).toEqual([
      [1, ''],
      [0, 'Later'],
    ])
  })

  it('forgets a row that never reached the server', async () => {
    const db = testDatabase()
    await upsert(db, { title: 'Oops' })
    await purge(db, 0)
    expect(await db.outbox.count()).toBe(0)
  })

  it('replaces pending edits with a purge once the server has the row', async () => {
    const db = testDatabase()
    await upsert(db, { title: 'Edit' }, 3)
    await purge(db, 3)
    const entries = await db.outbox.toArray()
    expect(entries.map((e) => [e.kind, e.baseSeq])).toEqual([['purge', 3]])
  })

  it('sends a purge when the create is already in flight', async () => {
    const db = testDatabase()
    await upsert(db, {})
    await db.outbox.toCollection().modify({ inFlight: 1 })
    await purge(db, 0)
    expect((await db.outbox.toArray()).map((e) => e.kind)).toEqual(['upsert', 'purge'])
  })
})
