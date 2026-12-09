import { describe, expect, it } from 'vitest'
import { passes, type Condition, type Filter } from './filter'
import { ctx, item } from './testing'

const c = ctx()
const one = (it: ReturnType<typeof item>, condition: Condition) =>
  passes(it, { op: 'and', items: [condition] }, c)

describe('filter conditions', () => {
  it('compares text ignoring case and diacritics', () => {
    const it = item({ title: 'Pan Černý', values: { text: 'Žluťoučký kůň' } })
    expect(one(it, { prop: 'title', cond: 'contains', value: 'cerny' })).toBe(true)
    expect(one(it, { prop: 'title', cond: 'not_contains', value: 'CERN' })).toBe(false)
    expect(one(it, { prop: 'title', cond: 'is', value: 'pan cerny' })).toBe(true)
    expect(one(it, { prop: 'title', cond: 'is_not', value: 'pan' })).toBe(true)
    expect(one(it, { prop: 'text', cond: 'starts_with', value: 'zlutou' })).toBe(true)
    expect(one(it, { prop: 'text', cond: 'ends_with', value: 'KUN' })).toBe(true)
    expect(one(it, { prop: 'text', cond: 'empty' })).toBe(false)
    expect(one(item({ values: { text: '  ' } }), { prop: 'text', cond: 'empty' })).toBe(true)
    expect(one(item(), { prop: 'text', cond: 'not_empty' })).toBe(false)
    expect(one(item(), { prop: 'text', cond: 'is_not', value: 'x' })).toBe(true)
  })

  it('compares numbers, never matching an empty value except with ne', () => {
    const five = item({ values: { num: 5, stars: 3 } })
    const empty = item()
    for (const [cond, value, expected] of [
      ['eq', 5, true],
      ['ne', 5, false],
      ['lt', 6, true],
      ['le', 5, true],
      ['gt', 5, false],
      ['ge', 5, true],
    ] as const) {
      expect(one(five, { prop: 'num', cond, value })).toBe(expected)
      expect(one(empty, { prop: 'num', cond, value })).toBe(cond === 'ne')
    }
    expect(one(five, { prop: 'stars', cond: 'gt', value: 2 })).toBe(true)
    expect(one(empty, { prop: 'num', cond: 'empty' })).toBe(true)
  })

  it('treats a missing checkbox, star or done as unchecked', () => {
    expect(one(item(), { prop: 'check', cond: 'unchecked' })).toBe(true)
    expect(one(item({ values: { check: true } }), { prop: 'check', cond: 'checked' })).toBe(true)
    expect(one(item({ starred: true }), { prop: 'star', cond: 'checked' })).toBe(true)
    expect(one(item({ done: 1 }), { prop: 'done', cond: 'unchecked' })).toBe(false)
    expect(one(item(), { prop: 'check', cond: 'empty' })).toBe(true)
  })

  it('compares dates by day, with absolute and relative values', () => {
    const due = (start: string) => item({ values: { due: { start } } })
    const tomorrow = due('2026-01-01T09:30')
    expect(one(tomorrow, { prop: 'due', cond: 'is', value: { rel: 'tomorrow' } })).toBe(true)
    expect(one(tomorrow, { prop: 'due', cond: 'within', value: { rel: 'this_week' } })).toBe(true)
    expect(one(tomorrow, { prop: 'due', cond: 'is', value: { date: '2026-01-01' } })).toBe(true)
    expect(one(tomorrow, { prop: 'due', cond: 'before', value: { rel: 'next_week' } })).toBe(true)
    expect(one(tomorrow, { prop: 'due', cond: 'after', value: { rel: 'today' } })).toBe(true)
    expect(one(tomorrow, { prop: 'due', cond: 'after', value: { rel: 'this_week' } })).toBe(false)
    expect(one(tomorrow, { prop: 'due', cond: 'on_or_before', value: { rel: 'this_week' } })).toBe(
      true,
    )
    expect(one(tomorrow, { prop: 'due', cond: 'on_or_after', value: { date: '2026-01-02' } })).toBe(
      false,
    )
    expect(
      one(due('2025-12-29'), { prop: 'due', cond: 'within', value: { rel: 'past_days', n: 2 } }),
    ).toBe(true)
    expect(
      one(due('2025-12-28'), { prop: 'due', cond: 'within', value: { rel: 'past_days', n: 2 } }),
    ).toBe(false)
    expect(one(item(), { prop: 'due', cond: 'before', value: { rel: 'today' } })).toBe(false)
    expect(one(item(), { prop: 'due', cond: 'empty' })).toBe(true)
    const made = item({ created_at: new Date(2025, 11, 31, 23, 30).getTime() })
    expect(one(made, { prop: 'made', cond: 'is', value: { rel: 'today' } })).toBe(true)
  })

  it('matches options, status groups and multi-select sets', () => {
    const red = item({ values: { pick: 'red', state: 'doing', tags: ['home', 'work'] } })
    const empty = item()
    expect(one(red, { prop: 'pick', cond: 'any_of', value: ['red', 'blue'] })).toBe(true)
    expect(one(red, { prop: 'pick', cond: 'none_of', value: ['red'] })).toBe(false)
    expect(one(empty, { prop: 'pick', cond: 'none_of', value: ['red'] })).toBe(true)
    expect(one(empty, { prop: 'pick', cond: 'any_of', value: ['red'] })).toBe(false)
    expect(one(red, { prop: 'state', cond: 'group_any_of', value: ['progress'] })).toBe(true)
    expect(one(red, { prop: 'state', cond: 'group_any_of', value: ['done'] })).toBe(false)
    expect(one(red, { prop: 'tags', cond: 'any_of', value: ['work'] })).toBe(true)
    expect(one(red, { prop: 'tags', cond: 'all_of', value: ['work', 'home'] })).toBe(true)
    expect(
      one(item({ values: { tags: ['work'] } }), {
        prop: 'tags',
        cond: 'all_of',
        value: ['work', 'home'],
      }),
    ).toBe(false)
    expect(one(red, { prop: 'tags', cond: 'none_of', value: ['work'] })).toBe(false)
    expect(one(empty, { prop: 'tags', cond: 'all_of', value: ['work'] })).toBe(false)
    expect(one(empty, { prop: 'tags', cond: 'empty' })).toBe(true)
  })

  it('joins conditions with and, or and one level of groups, ignoring unknown properties', () => {
    const it = item({ title: 'Milk', values: { num: 2 } })
    const filter: Filter = {
      op: 'and',
      items: [
        { prop: 'title', cond: 'contains', value: 'mil' },
        {
          op: 'or',
          items: [
            { prop: 'num', cond: 'gt', value: 5 },
            { prop: 'num', cond: 'eq', value: 2 },
          ],
        },
        { prop: 'deleted-property', cond: 'is', value: 'x' },
        { op: 'or', items: [] },
      ],
    }
    expect(passes(it, filter, c)).toBe(true)
    expect(passes(it, { op: 'or', items: [{ prop: 'num', cond: 'gt', value: 5 }] }, c)).toBe(false)
    expect(passes(it, { op: 'or', items: [] }, c)).toBe(true)
    expect(passes(it, null, c)).toBe(true)
  })

  it('leaves out conditions still waiting for their value', () => {
    const waitingFilter = {
      op: 'and' as const,
      items: [
        { prop: 'title', cond: 'contains', value: '  ' },
        { op: 'or' as const, items: [{ prop: 'title', cond: 'is', value: '' }] },
      ],
    }
    const it = item({ title: 'Anything' })
    expect(passes(it, waitingFilter, c)).toBe(true)
    expect(one(it, { prop: 'sel', cond: 'any_of', value: [] })).toBe(true)
    expect(one(it, { prop: 'num', cond: 'eq', value: null })).toBe(true)
  })
})
