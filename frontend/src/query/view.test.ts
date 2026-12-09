import { describe, expect, it } from 'vitest'
import { calculate } from './calc'
import { ctx, item } from './testing'
import { group } from './group'
import { comparator } from './sort'
import { evaluate, type ViewQuery } from './view'

const c = ctx()
const titles = (items: { title: string }[]) => items.map((i) => i.title)

const VIEW: ViewQuery = {
  filter: null,
  sorts: [],
  group: null,
  calcs: {},
  show_done: true,
  done_last: true,
}

describe('sorting', () => {
  it('puts done items last, then follows the sorts with empty values last both ways', () => {
    const items = [
      item({ title: 'b', values: { num: 2 } }),
      item({ title: 'done', done: 1, values: { num: 1 } }),
      item({ title: 'empty' }),
      item({ title: 'a', values: { num: 3 } }),
    ]
    const asc = [...items].sort(comparator([{ prop: 'num', dir: 'asc' }], true, c))
    expect(titles(asc)).toEqual(['b', 'a', 'empty', 'done'])
    const desc = [...items].sort(comparator([{ prop: 'num', dir: 'desc' }], false, c))
    expect(titles(desc)).toEqual(['a', 'b', 'done', 'empty'])
  })

  it('orders text in the interface language with numbers in numeric order', () => {
    const items = ['Č', 'item 10', 'D', 'item 9', 'C'].map((title) => item({ title }))
    expect(titles([...items].sort(comparator([{ prop: 'title', dir: 'asc' }], false, c)))).toEqual([
      'C',
      'Č',
      'D',
      'item 9',
      'item 10',
    ])
  })

  it('orders options by position, multi-selects by first option then count, ties manually', () => {
    const items = [
      item({ title: 'blue', values: { pick: 'blue', tags: ['work'] }, position: 'a1' }),
      item({ title: 'red', values: { pick: 'red', tags: ['home', 'work'] }, position: 'a2' }),
      item({ title: 'red too', values: { pick: 'red', tags: ['home'] }, position: 'a0' }),
    ]
    expect(titles([...items].sort(comparator([{ prop: 'pick', dir: 'asc' }], false, c)))).toEqual([
      'red too',
      'red',
      'blue',
    ])
    expect(titles([...items].sort(comparator([{ prop: 'tags', dir: 'asc' }], false, c)))).toEqual([
      'red too',
      'red',
      'blue',
    ])
    expect(titles([...items].sort(comparator([{ prop: 'star', dir: 'asc' }], false, c)))).toEqual([
      'red too',
      'blue',
      'red',
    ])
    expect(titles([...items].sort(comparator([{ prop: 'gone', dir: 'asc' }], false, c)))).toEqual([
      'red too',
      'blue',
      'red',
    ])
  })

  it('puts a date before a date-time on the same day', () => {
    const items = [
      item({ title: 'timed', values: { due: { start: '2026-01-01T08:00' } } }),
      item({ title: 'day', values: { due: { start: '2026-01-01' } } }),
    ]
    expect(titles([...items].sort(comparator([{ prop: 'due', dir: 'asc' }], false, c)))).toEqual([
      'day',
      'timed',
    ])
  })
})

describe('grouping', () => {
  it('groups by option in option order, an item in each of its multi-select groups, No value last', () => {
    const items = [
      item({ title: 'both', values: { tags: ['work', 'home'] } }),
      item({ title: 'none' }),
      item({ title: 'work', values: { tags: ['work'] } }),
    ]
    const groups = group(items, { prop: 'tags', by: 'option' }, c)
    expect(groups.map((g) => [g.key, titles(g.items)])).toEqual([
      ['home', ['both']],
      ['work', ['both', 'work']],
      ['none', ['none']],
    ])
  })

  it('shows empty option groups unless asked not to, and leaves hidden groups out', () => {
    const items = [item({ values: { pick: 'red' } })]
    expect(group(items, { prop: 'pick', by: 'option' }, c).map((g) => g.key)).toEqual([
      'red',
      'blue',
    ])
    expect(
      group(items, { prop: 'pick', by: 'option', hide_empty: true }, c).map((g) => g.key),
    ).toEqual(['red'])
    expect(
      group(items, { prop: 'pick', by: 'option', hidden: ['blue'] }, c).map((g) => g.key),
    ).toEqual(['red'])
  })

  it('groups status by group, checkboxes unchecked first, ratings ascending', () => {
    const items = [
      item({ values: { state: 'over', stars: 5 } }),
      item({ values: { state: 'doing', check: true, stars: 2 } }),
    ]
    expect(group(items, { prop: 'state', by: 'status_group' }, c).map((g) => g.key)).toEqual([
      'todo',
      'progress',
      'done',
    ])
    expect(
      group(items, { prop: 'check', by: 'option' }, c).map((g) => [g.key, g.items.length]),
    ).toEqual([
      ['unchecked', 1],
      ['checked', 1],
    ])
    expect(group(items, { prop: 'stars', by: 'option' }, c).map((g) => g.key)).toEqual(['2', '5'])
  })

  it('groups dates by day, week, month and year, and due dates into buckets', () => {
    const items = ['2026-01-03', '2025-12-30', '2026-02-10T08:00', '2025-12-31'].map((start) =>
      item({ values: { due: { start } } }),
    )
    expect(
      group(items, { prop: 'due', by: 'week' }, c).map((g) => [g.key, g.items.length]),
    ).toEqual([
      ['2025-12-29', 3],
      ['2026-02-09', 1],
    ])
    expect(group(items, { prop: 'due', by: 'month' }, c).map((g) => g.key)).toEqual([
      '2025-12',
      '2026-01',
      '2026-02',
    ])
    expect(group(items, { prop: 'due', by: 'year' }, c).map((g) => g.key)).toEqual(['2025', '2026'])
    expect(group(items, { prop: 'due', by: 'day' }, c).map((g) => g.key)).toEqual([
      '2025-12-30',
      '2025-12-31',
      '2026-01-03',
      '2026-02-10',
    ])
    expect(
      group([...items, item()], { prop: 'due', by: 'due', hide_empty: true }, c).map((g) => [
        g.key,
        g.items.length,
      ]),
    ).toEqual([
      ['overdue', 1],
      ['today', 1],
      ['this_week', 1],
      ['later', 1],
      ['none', 1],
    ])
  })
})

describe('calculations', () => {
  const items = [
    item({
      title: 'a',
      done: 1,
      values: { num: 4, check: true, due: { start: '2026-01-05' }, tags: ['home'], text: 'x' },
    }),
    item({
      title: 'b',
      values: { num: 1, due: { start: '2025-12-30T10:00' }, tags: ['home', 'work'] },
    }),
    item({ title: 'c', values: { num: 10 } }),
    item({ title: 'd' }),
  ]
  const calc = (ref: string, name: Parameters<typeof calculate>[2]) =>
    calculate(items, ref, name, c)

  it('counts', () => {
    expect(calc('num', 'count_all')).toBe(4)
    expect(calc('num', 'count_values')).toBe(3)
    expect(calc('num', 'count_empty')).toBe(1)
    expect(calc('tags', 'count_unique')).toBe(2)
    expect(calc('text', 'percent_empty')).toBe(75)
    expect(calc('text', 'percent_not_empty')).toBe(25)
    expect(calculate([], 'num', 'percent_empty', c)).toBe(0)
  })

  it('works out numbers', () => {
    expect(calc('num', 'sum')).toBe(15)
    expect(calc('num', 'average')).toBe(5)
    expect(calc('num', 'median')).toBe(4)
    expect(calculate(items.slice(0, 2), 'num', 'median', c)).toBe(2.5)
    expect(calc('num', 'min')).toBe(1)
    expect(calc('num', 'max')).toBe(10)
    expect(calc('num', 'range')).toBe(9)
    expect(calc('stars', 'sum')).toBeNull()
  })

  it('works out dates, checkboxes and done', () => {
    expect(calc('due', 'earliest')).toBe('2025-12-30')
    expect(calc('due', 'latest')).toBe('2026-01-05')
    expect(calc('due', 'date_range')).toBe(6)
    expect(calc('check', 'checked')).toBe(1)
    expect(calc('check', 'unchecked')).toBe(3)
    expect(calc('check', 'percent_checked')).toBe(25)
    expect(calc('title', 'percent_done')).toBe(25)
    expect(calc('gone', 'count_all')).toBeNull()
  })
})

describe('evaluating a view', () => {
  it('holds top-level items not in the trash; subtasks follow their parent unfiltered', () => {
    const parent = item({ title: 'Parent', position: 'a1' })
    const items = [
      parent,
      item({ title: 'Sub 2', parent_id: parent.id, position: 'a2' }),
      item({ title: 'Sub done', parent_id: parent.id, position: 'a1', done: 1 }),
      item({ title: 'Other', position: 'a0', values: { num: 1 } }),
      item({ title: 'Trashed', trashed_at: 5 }),
      item({ title: 'Done', done: 1 }),
    ]
    const view = {
      ...VIEW,
      filter: {
        op: 'and' as const,
        items: [{ prop: 'title', cond: 'not_contains', value: 'other' }],
      },
      calcs: { title: 'count_all' as const },
    }
    const result = evaluate(items, view, c)
    expect(titles(result.items)).toEqual(['Parent', 'Done'])
    expect(titles(result.subtasks.get(parent.id)!)).toEqual(['Sub done', 'Sub 2'])
    expect(result.calcs).toEqual({ title: 2 })
    const hidden = evaluate(items, { ...view, show_done: false }, c)
    expect(titles(hidden.items)).toEqual(['Parent'])
    expect(titles(hidden.subtasks.get(parent.id)!)).toEqual(['Sub 2'])
  })

  it('calculates per group', () => {
    const items = [
      item({ values: { pick: 'red', num: 2 } }),
      item({ values: { pick: 'red', num: 3 } }),
      item({ values: { num: 7 } }),
    ]
    const result = evaluate(
      items,
      { ...VIEW, group: { prop: 'pick', by: 'option' }, calcs: { num: 'sum' } },
      c,
    )
    expect(result.groups.map((g) => [g.key, g.calcs.num])).toEqual([
      ['red', 5],
      ['blue', null],
      ['none', 7],
    ])
    expect(result.calcs.num).toBe(12)
  })

  it('evaluates 10 000 items in well under 50 ms', () => {
    const options = ['red', 'blue']
    const items = Array.from({ length: 10_000 }, (_, n) =>
      item({
        title: `Item ${n}`,
        position: `a${String(n).padStart(5, '0')}`,
        done: n % 5 === 0 ? 1 : 0,
        values: {
          num: n % 97,
          pick: options[n % 2],
          tags: n % 3 ? ['home'] : ['home', 'work'],
          due: { start: `2026-0${(n % 9) + 1}-1${n % 9}` },
          text: `text ${n}`,
        },
      }),
    )
    const view: ViewQuery = {
      filter: {
        op: 'and',
        items: [
          { prop: 'text', cond: 'contains', value: '1' },
          {
            op: 'or',
            items: [
              { prop: 'num', cond: 'gt', value: 10 },
              { prop: 'tags', cond: 'any_of', value: ['work'] },
            ],
          },
        ],
      },
      sorts: [
        { prop: 'pick', dir: 'asc' },
        { prop: 'title', dir: 'desc' },
      ],
      group: { prop: 'due', by: 'month' },
      calcs: { num: 'average', due: 'earliest', title: 'percent_done' },
      show_done: true,
      done_last: true,
    }
    evaluate(items, view, c)
    const runs = Array.from({ length: 5 }, () => {
      const start = performance.now()
      evaluate(items, view, c)
      return performance.now() - start
    })
    expect(Math.min(...runs)).toBeLessThan(50)
  })
})
