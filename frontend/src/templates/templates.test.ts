import { describe, expect, it } from 'vitest'
import { createDataset } from '@/db/datasets'
import { testDatabase } from '@/db/testing'
import { TEMPLATES, currencyFor, plan, type TemplateTexts } from './index'

const texts: TemplateTexts = {
  name: (key) => `name:${key}`,
  property: (key) => `prop:${key}`,
  option: (key) => `option:${key}`,
  minutes: 'min',
}

describe('templates', () => {
  it('match the table of SPEC 8.2', () => {
    const summary = Object.fromEntries(
      TEMPLATES.map((t) => [
        t.key,
        [t.layout, t.properties.map((p) => `${p.key}:${p.type}${p.role ? `:${p.role}` : ''}`)],
      ]),
    )
    expect(summary).toEqual({
      tasks: ['list', ['done:checkbox:done', 'due:date:due']],
      tasksPriority: [
        'list',
        ['done:checkbox:done', 'due:date:due', 'priority:select', 'tags:multi'],
      ],
      shopping: ['list', ['bought:checkbox:done', 'quantity:text', 'shop:select']],
      books: [
        'table',
        [
          'status:status:done',
          'author:text',
          'rating:rating',
          'finished:date',
          'genre:multi',
          'pages:number',
        ],
      ],
      films: [
        'gallery',
        ['status:status:done', 'type:select', 'rating:rating', 'year:number', 'genre:multi'],
      ],
      wishlist: ['table', ['bought:checkbox:done', 'price:number', 'link:url', 'for:select']],
      recipes: [
        'gallery',
        ['category:select', 'time:number', 'rating:rating', 'source:url', 'tags:multi'],
      ],
      project: ['board', ['status:status:done', 'due:date:due', 'priority:select']],
      blank: ['table', []],
    })
  })

  it('become a dataset with roles, options and a view that names the new properties', async () => {
    const db = testDatabase()
    for (const template of TEMPLATES) {
      const id = await createDataset(
        { name: texts.name(template.key), icon: template.icon, color: template.color },
        plan(template, texts, 'CZK'),
        db,
      )
      const dataset = (await db.datasets.get(id))!
      const props = await db.properties.where('dataset_id').equals(id).sortBy('position')
      const byKey = new Map(props.map((p) => [p.name.slice(5), p]))
      expect(props.map((p) => p.name)).toEqual(template.properties.map((p) => `prop:${p.key}`))
      expect(dataset.layout).toBe(template.layout)
      const roleOf = (role: string) => template.properties.find((p) => p.role === role)?.key
      expect(dataset.done_property_id).toBe(byKey.get(roleOf('done') ?? '')?.id ?? null)
      expect(dataset.due_property_id).toBe(byKey.get(roleOf('due') ?? '')?.id ?? null)
      expect(dataset.group?.prop ?? null).toBe(
        template.group ? byKey.get(template.group)!.id : null,
      )
      for (const ref of dataset.props as { id: string }[]) {
        expect(props.some((p) => p.id === ref.id)).toBe(true)
      }
      for (const key of Object.keys(dataset.calcs))
        expect(props.some((p) => p.id === key)).toBe(true)
    }
    const books = (await db.datasets.toArray()).find((d) => d.name === 'name:books')!
    const status = (await db.properties.get(books.done_property_id!))!
    const options = await db.options.where('property_id').equals(status.id).sortBy('position')
    expect(options.map((o) => [o.name, o.group])).toEqual([
      ['option:wantToRead', 'todo'],
      ['option:reading', 'progress'],
      ['option:read', 'done'],
    ])
    const wishlist = (await db.datasets.toArray()).find((d) => d.name === 'name:wishlist')!
    const price = (await db.properties.where('dataset_id').equals(wishlist.id).toArray()).find(
      (p) => p.name === 'prop:price',
    )!
    expect(price.config).toMatchObject({ format: 'currency', currency: 'CZK' })
    expect(wishlist.calcs).toEqual({ [price.id]: 'sum' })
  })

  it('take the currency of the device region, euros otherwise', () => {
    expect(currencyFor('cs-CZ')).toBe('CZK')
    expect(currencyFor('en-US')).toBe('USD')
    expect(currencyFor('de-DE')).toBe('EUR')
    expect(currencyFor('en')).toBe('USD')
    expect(currencyFor('not a locale')).toBe('EUR')
  })
})
