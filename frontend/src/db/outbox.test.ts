import { describe, expect, it } from 'vitest'
import { applyChange, enqueuePurge, enqueueUpsert, mergeValue } from './outbox'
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

  it('keeps a move apart from values written before it, but merges values written after it', async () => {
    const db = testDatabase()
    await upsert(db, { 'value:a': 'old dataset' }, 3)
    await upsert(db, { dataset_id: 'other' }, 3)
    await upsert(db, { 'value:b': 'new dataset' }, 3)
    const entries = await db.outbox.orderBy('seq').toArray()
    expect(entries.map((e) => e.fields)).toEqual([
      { 'value:a': 'old dataset' },
      { dataset_id: 'other', 'value:b': 'new dataset' },
    ])
  })

  it("does not merge into an op older than another row's op", async () => {
    const db = testDatabase()
    await upsert(db, { name: 'Books' })
    await db.transaction('rw', db.outbox, () =>
      enqueueUpsert(db, 'property', 'p', { dataset_id: 'one' }, 0),
    )
    await upsert(db, { done_property_id: 'p' })
    const entries = await db.outbox.orderBy('seq').toArray()
    expect(entries.map((e) => [e.entityId, e.fields])).toEqual([
      ['one', { name: 'Books' }],
      ['p', { dataset_id: 'one' }],
      ['one', { done_property_id: 'p' }],
    ])
  })

  it('keeps the create of a row the server never saw ahead of its purge', async () => {
    const db = testDatabase()
    await upsert(db, { title: 'Oops' })
    await purge(db, 0)
    const entries = await db.outbox.orderBy('seq').toArray()
    expect(entries.map((e) => e.kind)).toEqual(['upsert', 'purge'])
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

describe('multi-select changes', () => {
  it('combine as SPEC 5.2 says', () => {
    expect(mergeValue({ add: ['a', 'b'], remove: ['c'] }, { add: ['c'], remove: ['a'] })).toEqual({
      add: ['c', 'b'],
      remove: ['a'],
    })
    expect(mergeValue(['x', 'y'], { add: ['z'], remove: ['x'] })).toEqual(['y', 'z'])
    expect(mergeValue({ add: ['a'], remove: [] }, ['b'])).toEqual(['b'])
    expect(applyChange(['a', 'b'], { add: ['b', 'c'], remove: ['a'] })).toEqual(['b', 'c'])
  })

  it('merge into the unsent op field by field', async () => {
    const db = testDatabase()
    await upsert(db, { 'value:t': { add: ['a'], remove: [] }, title: 'x' }, 2)
    await upsert(db, { 'value:t': { add: ['b'], remove: ['a'] } }, 2)
    const [entry] = await db.outbox.toArray()
    expect(entry!.fields).toEqual({ 'value:t': { add: ['b'], remove: ['a'] }, title: 'x' })
  })
})
