import { describe, expect, it } from 'vitest'
import moves from '../../../shared/fixtures/moves.json'
import { optionColor, optionId } from './names'
import { create, purge, update } from './repo'
import type { AppDatabase } from './schema'
import { testDatabase } from './testing'

async function dataset(db: AppDatabase, name = 'Things', fields: Record<string, unknown> = {}) {
  return create('dataset', { name, position: 'a0', ...fields }, db)
}

async function prop(db: AppDatabase, datasetId: string, type: string, name: string, extra = {}) {
  return create('property', { dataset_id: datasetId, type, name, position: 'a0', ...extra }, db)
}

async function item(
  db: AppDatabase,
  datasetId: string,
  values: Record<string, unknown> = {},
  extra = {},
) {
  const fields: Record<string, unknown> = { dataset_id: datasetId, position: 'a0', ...extra }
  for (const [id, value] of Object.entries(values)) fields[`value:${id}`] = value
  return create('item', fields, db)
}

async function options(db: AppDatabase, propertyId: string) {
  return (await db.options.where('property_id').equals(propertyId).toArray()).sort((a, b) =>
    a.position < b.position ? -1 : 1,
  )
}

describe('repositories', () => {
  it('writes the row and its op in one go, with defaults and derived fields', async () => {
    const db = testDatabase()
    const ds = await dataset(db)
    const done = await prop(db, ds, 'checkbox', 'Done')
    const due = await prop(db, ds, 'date', 'Due')
    await update('dataset', ds, { done_property_id: done, due_property_id: due }, db)
    const id = await item(
      db,
      ds,
      { [done]: true, [due]: { start: '2026-12-24T18:00' } },
      { title: 'Česnek' },
    )
    const row = (await db.items.get(id))!
    expect(row).toMatchObject({
      done: 1,
      dueDate: '2026-12-24',
      star: 0,
      starred: false,
      parent_id: null,
    })
    expect(row.searchText).toBe('cesnek\n')
    const ops = await db.outbox.filter((o) => o.entityId === id).toArray()
    expect(ops).toEqual([
      expect.objectContaining({ entity: 'item', kind: 'upsert', baseSeq: 0, derived: 0 }),
    ])
    expect(ops[0]!.fields[`value:${done}`]).toBe(true)
  })

  it('applies multi-select changes locally and merges them into the unsent op', async () => {
    const db = testDatabase()
    const ds = await dataset(db)
    const tags = await prop(db, ds, 'multi', 'Tags')
    const [a, b, c] = await Promise.all(
      ['A', 'B', 'C'].map((n) =>
        create('option', { property_id: tags, name: n, position: 'a0' }, db),
      ),
    )
    const id = await item(db, ds, { [tags]: [c] })
    await db.items.update(id, { serverSeq: 3 })
    await db.outbox.clear()
    await update('item', id, { [`value:${tags}`]: { add: [a], remove: [c] } }, db)
    await update('item', id, { [`value:${tags}`]: { add: [b], remove: [a] } }, db)
    expect((await db.items.get(id))!.values[tags]).toEqual([b])
    const [op] = await db.outbox.toArray()
    expect(op!.fields[`value:${tags}`]).toEqual({ add: [b], remove: [a, c] })
  })

  it('converts a text property to select with the same options as the server', async () => {
    const db = testDatabase()
    const ds = await dataset(db)
    const genre = await prop(db, ds, 'text', 'Genre')
    const ids = [
      await item(db, ds, { [genre]: 'Drama' }),
      await item(db, ds, { [genre]: ' drama ' }),
      await item(db, ds, { [genre]: '' }),
    ]
    await update('property', genre, { type: 'select' }, db)
    const [drama] = await options(db, genre)
    expect(drama).toMatchObject({
      id: optionId(genre, 'drama'),
      color: optionColor('Drama'),
      group: null,
    })
    const values = await Promise.all(ids.map(async (id) => (await db.items.get(id))!.values[genre]))
    expect(values).toEqual([drama!.id, drama!.id, undefined])
    const op = (await db.outbox.filter((o) => o.entityId === genre).toArray()).at(-1)
    expect(op).toMatchObject({ fields: { type: 'select' }, derived: 1 })
    // Away from options and the options go; a role the new type cannot hold is cleared.
    await update('dataset', ds, { due_property_id: await prop(db, ds, 'date', 'Due') }, db)
    const due = (await db.datasets.get(ds))!.due_property_id!
    await update('property', due, { type: 'text' }, db)
    await update('property', genre, { type: 'text' }, db)
    expect(await options(db, genre)).toEqual([])
    expect((await db.datasets.get(ds))!.due_property_id).toBeNull()
    expect((await db.properties.get(due))!.config).toEqual({})
  })

  it('moves an item with its subtask as the shared vectors say', async () => {
    for (const c of moves.moves) {
      const db = testDatabase()
      type Spec = (typeof c.source)[number]
      const build = async (ds: string, specs: Spec[]) => {
        const props: Record<string, string> = {}
        const opts: Record<string, Record<string, string>> = {}
        for (const [n, p] of specs.entries()) {
          props[p.key] = await prop(db, ds, p.type, p.name, { position: `a${n}` })
          opts[p.key] = {}
          for (const [m, o] of (p.options ?? []).entries()) {
            const extra = 'group' in o ? { group: o.group } : {}
            opts[p.key]![o.name] = await create(
              'option',
              {
                property_id: props[p.key],
                name: o.name,
                color: o.color,
                position: `a${m}`,
                ...extra,
              },
              db,
            )
          }
        }
        return { props, opts }
      }
      const resolve = (raw: Record<string, unknown>, built: Awaited<ReturnType<typeof build>>) => {
        const one = (key: string, value: unknown): unknown => {
          if (Array.isArray(value)) return value.map((v) => one(key, v))
          if (typeof value === 'string' && value.startsWith('@')) {
            const name = value.slice(1)
            return built.opts[key]![name] ?? optionId(built.props[key]!, name)
          }
          return value
        }
        return Object.fromEntries(Object.entries(raw).map(([k, v]) => [built.props[k]!, one(k, v)]))
      }
      const source = await dataset(db, 'Source')
      const target = await dataset(db, 'Target')
      const src = await build(source, c.source)
      const tgt = await build(target, c.target)
      await update('dataset', source, { done_property_id: src.props[c.done.source] }, db)
      await update('dataset', target, { done_property_id: tgt.props[c.done.target] }, db)
      const book = await item(db, source, resolve(c.item, src), { completed_at: 5 })
      const part = await item(db, source, resolve(c.subtask, src), { parent_id: book })

      await update('item', book, { dataset_id: target, position: 'a9' }, db)
      const moved = (await db.items.get(book))!
      const movedPart = (await db.items.get(part))!
      expect(moved.values).toEqual(resolve(c.expect_item, tgt))
      expect(movedPart).toMatchObject({
        dataset_id: target,
        parent_id: book,
        values: resolve(c.expect_subtask, tgt),
      })
      expect(moved.completed_at !== null).toBe(c.expect_done)
      expect(moved.done).toBe(c.expect_done ? 1 : 0)
      for (const [key, created] of Object.entries(c.expect_created)) {
        const targets = c.target as { key: string; options?: { name: string }[] }[]
        const listed = new Set(
          (targets.find((p) => p.key === key)?.options ?? []).map((o) => o.name),
        )
        const rows = (await options(db, tgt.props[key]!)).filter((o) => !listed.has(o.name))
        expect(rows.map((o) => [o.name, o.group, o.color, o.id])).toEqual(
          created.map((e) => [
            e.name,
            e.group,
            e.color === 'fnv' ? optionColor(e.name) : e.color,
            optionId(tgt.props[key]!, e.name),
          ]),
        )
      }
      const op = (await db.outbox.filter((o) => o.entityId === book).toArray()).at(-1)
      expect(op).toMatchObject({ fields: { dataset_id: target }, derived: 1 })
    }
  })

  it('purges with everything that belongs to the row, keeping only the purge op', async () => {
    const db = testDatabase()
    const ds = await dataset(db)
    const pick = await prop(db, ds, 'select', 'Pick')
    const red = await create('option', { property_id: pick, name: 'Red', position: 'a0' }, db)
    const parent = await item(db, ds, { [pick]: red })
    const sub = await item(db, ds, {}, { parent_id: parent })
    const page = await create('page', { name: 'P', position: 'a0' }, db)
    const row = await create('row', { page_id: page, position: 'a0' }, db)
    const column = await create('column', { row_id: row, width: 12, position: 'a0' }, db)
    const block = await create(
      'block',
      { page_id: page, column_id: column, position: 'a0', kind: 'dataset', dataset_id: ds },
      db,
    )
    for (const entity of [
      'dataset',
      'property',
      'option',
      'item',
      'page',
      'row',
      'column',
      'block',
    ] as const) {
      await db.syncedTable(entity).toCollection().modify({ serverSeq: 1 })
    }
    await db.outbox.clear()

    await purge('option', red, db)
    expect((await db.items.get(parent))!.values).toEqual({})
    await purge('item', parent, db)
    expect(await db.items.get(sub)).toBeUndefined()
    await purge('dataset', ds, db)
    expect(await db.blocks.get(block)).toBeUndefined()
    expect(await db.columns.get(column)).toBeUndefined()
    expect(await db.rows.get(row)).toBeUndefined()
    expect(await db.properties.get(pick)).toBeUndefined()
    const ops = await db.outbox.toArray()
    expect(ops.map((o) => [o.entity, o.kind, o.derived])).toEqual([
      ['option', 'purge', 1],
      ['item', 'purge', 1],
      ['dataset', 'purge', 1],
    ])
  })

  it('sends the purge of a row the server never saw after its create', async () => {
    const db = testDatabase()
    const ds = await dataset(db)
    await purge('dataset', ds, db)
    const entries = await db.outbox.orderBy('seq').toArray()
    expect(entries.map((e) => [e.entity, e.kind])).toEqual([
      ['dataset', 'upsert'],
      ['dataset', 'purge'],
    ])
  })

  it("keeps a block's create naming the column it left, ahead of the column's purge", async () => {
    const db = testDatabase()
    const page = await create('page', { name: 'P', position: 'a0' }, db)
    const row = await create('row', { page_id: page, position: 'a0' }, db)
    const first = await create('column', { row_id: row, width: 6, position: 'a0' }, db)
    const second = await create('column', { row_id: row, width: 6, position: 'a1' }, db)
    const block = await create(
      'block',
      { page_id: page, column_id: first, position: 'a0', kind: 'divider' },
      db,
    )
    await create('row', { page_id: page, position: 'a1' }, db)
    await update('block', block, { column_id: second }, db)
    await purge('column', first, db)
    const entries = await db.outbox.orderBy('seq').toArray()
    expect(entries.filter((e) => e.entityId === first).map((e) => e.kind)).toEqual([
      'upsert',
      'purge',
    ])
  })

  it("gives an item the dataset's default reminders when it first gets a due date", async () => {
    const db = testDatabase()
    const ds = await dataset(db)
    const due = await prop(db, ds, 'date', 'Due')
    const defaults = [{ days: 0, at: '09:00' }, { before: 10 }]
    await update('dataset', ds, { due_property_id: due, default_reminders: defaults }, db)

    const later = await item(db, ds)
    await update('item', later, { [`value:${due}`]: { start: '2026-12-24' } }, db)
    expect((await db.items.get(later))?.reminders).toEqual(defaults)
    const [op] = await db.outbox
      .filter((o) => o.entityId === later && o.kind === 'upsert')
      .reverse()
      .toArray()
    expect(op?.fields.reminders).toEqual(defaults)

    // Created with a due date, it gets them at once; reminders of its own are kept.
    const dated = await item(db, ds, { [due]: { start: '2026-12-24T10:00' } })
    expect((await db.items.get(dated))?.reminders).toEqual(defaults)
    await update('item', dated, { reminders: [{ before: 30 }] }, db)
    await update('item', dated, { [`value:${due}`]: null }, db)
    await update('item', dated, { [`value:${due}`]: { start: '2026-12-25' } }, db)
    expect((await db.items.get(dated))?.reminders).toEqual([{ before: 30 }])
  })

  it('keeps property and option names unique as the server does', async () => {
    const db = testDatabase()
    const ds = await dataset(db)
    await prop(db, ds, 'text', 'Status')
    const second = await prop(db, ds, 'text', 'status')
    expect((await db.properties.get(second))!.name).toBe('status (2)')
  })
})
