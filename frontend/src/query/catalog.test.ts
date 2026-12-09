import { describe, expect, it } from 'vitest'
import { calcsFor, conditionsFor, groupingsFor, valueKind } from './catalog'

describe('view setting catalog', () => {
  it('offers the conditions of SPEC 6.1 per type', () => {
    expect(conditionsFor('title')).toContain('starts_with')
    expect(conditionsFor('rating')).toEqual([
      'eq',
      'ne',
      'lt',
      'le',
      'gt',
      'ge',
      'empty',
      'not_empty',
    ])
    expect(conditionsFor('status')).toContain('group_any_of')
    expect(conditionsFor('multi')).toContain('all_of')
    expect(conditionsFor('checkbox')).toEqual(['checked', 'unchecked'])
    expect(conditionsFor('edited')).toContain('within')
  })

  it('knows what a condition compares with', () => {
    expect(valueKind('empty', 'text')).toBe('none')
    expect(valueKind('is', 'date')).toBe('date')
    expect(valueKind('any_of', 'multi')).toBe('options')
    expect(valueKind('group_any_of', 'status')).toBe('groups')
    expect(valueKind('gt', 'number')).toBe('number')
  })

  it('offers calculations by type, percent done only with a done role', () => {
    expect(calcsFor('number', false)).toContain('median')
    expect(calcsFor('date', true)).toContain('date_range')
    expect(calcsFor('checkbox', false)).toContain('percent_checked')
    expect(calcsFor('text', false)).not.toContain('percent_done')
    expect(calcsFor('text', true)).toContain('percent_done')
  })

  it('groups dates by period, the due date also by due bucket', () => {
    expect(groupingsFor('date', false)).toEqual(['day', 'week', 'month', 'year'])
    expect(groupingsFor('date', true)).toContain('due')
    expect(groupingsFor('status', false)).toEqual(['option', 'status_group'])
    expect(groupingsFor('text', false)).toEqual([])
  })
})
