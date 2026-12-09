import { describe, expect, it } from 'vitest'
import {
  addOption,
  addProperty,
  conversionPreview,
  createDataset,
  leastUsedColor,
  saveAsTemplate,
} from './datasets'
import { addItem } from './items'
import { create, update } from './repo'
import { testDatabase } from './testing'

const STATUS: [string, string, string] = ['Not started', 'In progress', 'Done']

describe('dataset actions', () => {
  it('saves a dataset as a template with its own copies of properties, options and view', async () => {
    const db = testDatabase()
    const ds = await createDataset(
      { name: 'Books', icon: 'book-open', color: 'violet' },
      { properties: [], view: {} },
      db,
    )
    const status = await addProperty(ds, { name: 'Status', type: 'status' }, STATUS, db)
    const [todo] = await db.options.where('property_id').equals(status).sortBy('position')
    await update(
      'dataset',
      ds,
      {
        done_property_id: status,
        layout: 'board',
        group: { prop: status, by: 'option', hide_empty: false, hidden: [todo!.id] },
        filter: { op: 'and', items: [{ prop: status, cond: 'any_of', value: [todo!.id] }] },
      },
      db,
    )
    await addItem(ds, { title: 'Dune' }, db)
    const template = await saveAsTemplate((await db.datasets.get(ds))!, 'Reading', db)
    const row = (await db.datasets.get(template))!
    const [copy] = await db.properties.where('dataset_id').equals(template).toArray()
    const copied = await db.options.where('property_id').equals(copy!.id).sortBy('position')
    expect(row).toMatchObject({
      kind: 'template',
      name: 'Reading',
      icon: 'book-open',
      layout: 'board',
    })
    expect(copy).toMatchObject({ name: 'Status', type: 'status' })
    expect(copy!.id).not.toBe(status)
    expect(copied.map((o) => [o.name, o.group])).toEqual([
      ['Not started', 'todo'],
      ['In progress', 'progress'],
      ['Done', 'done'],
    ])
    expect(row.done_property_id).toBe(copy!.id)
    expect(row.group).toEqual({
      prop: copy!.id,
      by: 'option',
      hide_empty: false,
      hidden: [copied[0]!.id],
    })
    expect(row.filter).toEqual({
      op: 'and',
      items: [{ prop: copy!.id, cond: 'any_of', value: [copied[0]!.id] }],
    })
    expect(await db.items.where('dataset_id').equals(template).count()).toBe(0)
  })

  it('gives a new option the least used hue and keeps status groups together', async () => {
    expect(leastUsedColor([])).toBe('red')
    expect(leastUsedColor(['red', 'orange'])).toBe('amber')
    const db = testDatabase()
    const ds = await createDataset(
      { name: 'P', icon: 'rocket', color: 'indigo' },
      { properties: [], view: {} },
      db,
    )
    const status = await addProperty(ds, { name: 'Status', type: 'status' }, STATUS, db)
    const prop = (await db.properties.get(status))!
    await addOption(prop, 'Blocked', 'todo', db)
    const names = (await db.options.where('property_id').equals(status).sortBy('position')).map(
      (o) => o.name,
    )
    expect(names).toEqual(['Not started', 'Blocked', 'In progress', 'Done'])
  })

  it('counts the values a type change would convert and drop', async () => {
    const db = testDatabase()
    const ds = await createDataset(
      { name: 'B', icon: 'book', color: 'blue' },
      { properties: [], view: {} },
      db,
    )
    const pages = await create(
      'property',
      { dataset_id: ds, name: 'Pages', type: 'text', position: 'a0' },
      db,
    )
    for (const value of ['412', '1,5', 'many'])
      await addItem(ds, { values: { [pages]: value } }, db)
    await addItem(ds, {}, db)
    const prop = (await db.properties.get(pages))!
    expect(await conversionPreview(prop, 'number', 'Yes', db)).toEqual({ converted: 2, dropped: 1 })
    expect(await conversionPreview(prop, 'select', 'Yes', db)).toEqual({ converted: 3, dropped: 0 })
    expect(await db.options.count()).toBe(0)
  })
})
