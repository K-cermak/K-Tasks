import { describe, expect, it } from 'vitest'
import { addToPage } from './pages'
import { create } from './repo'
import { testDatabase } from './testing'

describe('adding a dataset to a page', () => {
  it('puts a dataset block with the view in a new row at the end', async () => {
    const db = testDatabase()
    const ds = await create('dataset', { name: 'Books', position: 'a0' }, db)
    const page = await create('page', { name: 'Home', position: 'a0' }, db)
    const row = await create('row', { page_id: page, position: 'a0' }, db)
    const column = await create('column', { row_id: row, width: 12, position: 'a0' }, db)
    await create('block', { page_id: page, column_id: column, kind: 'divider', position: 'a0' }, db)
    await addToPage(page, ds, { layout: 'table' }, db)
    const rows = await db.rows.where('page_id').equals(page).sortBy('position')
    expect(rows).toHaveLength(2)
    const [newColumn] = await db.columns.where('row_id').equals(rows[1]!.id).toArray()
    const [block] = await db.blocks.where('column_id').equals(newColumn!.id).toArray()
    expect(newColumn!.width).toBe(12)
    expect(block).toMatchObject({ page_id: page, kind: 'dataset', dataset_id: ds, layout: 'table' })
    const order = (await db.outbox.orderBy('seq').toArray()).slice(-3).map((e) => e.entity)
    expect(order).toEqual(['row', 'column', 'block'])
  })
})
