import { describe, expect, it } from 'vitest'
import { addProperty, createDataset } from './datasets'
import {
  addItem,
  duplicateItem,
  liftSubtask,
  makeSubtask,
  moveLoss,
  setDone,
  siblings,
} from './items'
import { create, update } from './repo'
import type { AppDatabase } from './schema'
import { testDatabase } from './testing'

const STATUS: [string, string, string] = ['Not started', 'In progress', 'Done']

async function tasks(db: AppDatabase, doneType: 'checkbox' | 'status' = 'checkbox') {
  const ds = await createDataset(
    { name: 'Tasks', icon: 'list-checks', color: 'blue' },
    { properties: [], view: {} },
    db,
  )
  const done = await addProperty(ds, { name: 'Done', type: doneType }, STATUS, db)
  await update('dataset', ds, { done_property_id: done }, db)
  return { ds, done }
}

const titles = async (db: AppDatabase, ds: string, parent: string | null = null) =>
  (await siblings(ds, parent, db)).map((i) => i.title)

describe('item actions', () => {
  it('adds items first, last and after another', async () => {
    const db = testDatabase()
    const { ds } = await tasks(db)
    const b = await addItem(ds, { title: 'B' }, db)
    await addItem(ds, { title: 'D' }, db)
    await addItem(ds, { title: 'A', after: null }, db)
    await addItem(ds, { title: 'C', after: b }, db)
    expect(await titles(db, ds)).toEqual(['A', 'B', 'C', 'D'])
  })

  it('checks a checkbox and writes when the item became done', async () => {
    const db = testDatabase()
    const { ds, done } = await tasks(db)
    const id = await addItem(ds, { title: 'Milk' }, db)
    await setDone((await db.items.get(id))!, true, db)
    const row = (await db.items.get(id))!
    expect(row).toMatchObject({ done: 1, values: { [done]: true } })
    expect(row.completed_at).toBeGreaterThan(0)
    const op = (await db.outbox.filter((o) => o.entityId === id).toArray()).at(-1)!
    expect(op.fields.completed_at).toBe(row.completed_at)
    await setDone(row, false, db)
    expect(await db.items.get(id)).toMatchObject({ done: 0, completed_at: null, values: {} })
  })

  it('sets the first option of the done or the todo group of a status', async () => {
    const db = testDatabase()
    const { ds, done } = await tasks(db, 'status')
    const options = await db.options.where('property_id').equals(done).sortBy('position')
    const id = await addItem(ds, { values: { [done]: options[1]!.id } }, db)
    await setDone((await db.items.get(id))!, true, db)
    expect((await db.items.get(id))!.values[done]).toBe(options[2]!.id)
    await setDone((await db.items.get(id))!, false, db)
    expect(await db.items.get(id)).toMatchObject({
      values: { [done]: options[0]!.id },
      completed_at: null,
    })
  })

  it('starts a new item in the first to-do option of each status, unless given another', async () => {
    const db = testDatabase()
    const { ds, done } = await tasks(db, 'status')
    const [todo, progress] = await db.options.where('property_id').equals(done).sortBy('position')
    const plain = await addItem(ds, {}, db)
    const given = await addItem(ds, { values: { [done]: progress!.id } }, db)
    expect((await db.items.get(plain))!.values).toEqual({ [done]: todo!.id })
    expect((await db.items.get(given))!.values).toEqual({ [done]: progress!.id })
  })

  it('makes subtasks one level deep and lifts them back after their parent', async () => {
    const db = testDatabase()
    const { ds } = await tasks(db)
    const a = await addItem(ds, { title: 'A' }, db)
    const b = await addItem(ds, { title: 'B' }, db)
    const c = await addItem(ds, { title: 'C' }, db)
    expect(await makeSubtask((await db.items.get(b))!, a, db)).toBe(true)
    expect(await makeSubtask((await db.items.get(c))!, b, db)).toBe(false)
    expect(await makeSubtask((await db.items.get(a))!, c, db)).toBe(false)
    expect(await titles(db, ds)).toEqual(['A', 'C'])
    expect(await titles(db, ds, a)).toEqual(['B'])
    await liftSubtask((await db.items.get(b))!, db)
    expect(await titles(db, ds)).toEqual(['A', 'B', 'C'])
  })

  it('duplicates an item right after it, with values, notes and subtasks', async () => {
    const db = testDatabase()
    const { ds } = await tasks(db)
    const tags = await addProperty(ds, { name: 'Tags', type: 'multi' }, STATUS, db)
    const home = await create('option', { property_id: tags, name: 'Home', position: 'a0' }, db)
    const a = await addItem(ds, { title: 'A', values: { [tags]: [home] } }, db)
    await addItem(ds, { title: 'Sub', parentId: a }, db)
    await addItem(ds, { title: 'B' }, db)
    const copy = await duplicateItem(a, db)
    expect(await titles(db, ds)).toEqual(['A', 'A', 'B'])
    expect((await db.items.get(copy))!.values).toEqual({ [tags]: [home] })
    expect(await titles(db, ds, copy)).toEqual(['Sub'])
  })

  it('names the values a move would drop, of the item and its subtasks', async () => {
    const db = testDatabase()
    const { ds } = await tasks(db)
    const due = await addProperty(ds, { name: 'Due', type: 'date' }, STATUS, db)
    const note = await addProperty(ds, { name: 'Note', type: 'text' }, STATUS, db)
    const where = await addProperty(ds, { name: 'Where', type: 'text' }, STATUS, db)
    const other = await tasks(db)
    await addProperty(other.ds, { name: 'due', type: 'date' }, STATUS, db)
    await addProperty(other.ds, { name: 'Note', type: 'number' }, STATUS, db)
    const a = await addItem(ds, { values: { [due]: { start: '2026-12-24' }, [note]: 'x' } }, db)
    await addItem(ds, { parentId: a, values: { [where]: 'home' } }, db)
    expect(await moveLoss(a, other.ds, db)).toEqual(['Note', 'Where'])
  })
})
