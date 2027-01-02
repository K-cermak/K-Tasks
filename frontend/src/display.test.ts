import { describe, expect, it } from 'vitest'
import { dueState, formatCalc, formatDate, formatNumber, numberColor, numberShare } from './display'

describe('value display', () => {
  it('formats numbers by their property settings', () => {
    expect(formatNumber(1250.5, {}, 'en')).toBe('1,250.5')
    expect(formatNumber(1999, { grouping: false }, 'en')).toBe('1999')
    expect(formatNumber(50, { format: 'percent' }, 'en')).toBe('50%')
    expect(formatNumber(12, { unit: 'min' }, 'en')).toBe('12 min')
    expect(formatNumber(3, { decimals: 2 }, 'en')).toBe('3.00')
    expect(formatNumber(1250, { format: 'currency', currency: 'CZK' }, 'cs')).toMatch(
      /1\s250,00\sKč/,
    )
    expect(formatNumber(5, { format: 'currency', currency: 'nope' }, 'en')).toBe('5')
  })

  it('colours numbers by a palette colour or a scale of five steps', () => {
    const scale = { color: 'green_red', max: 5 }
    expect([0, 1, 2, 3, 4, 5, 9].map((n) => numberColor(n, scale))).toEqual([
      'green',
      'green',
      'lime',
      'amber',
      'orange',
      'red',
      'red',
    ])
    expect(numberColor(-1, { color: 'red_green' })).toBe('red')
    expect(numberColor(100, { color: 'red_green' })).toBe('green')
    expect(numberColor(3, { color: 'teal' })).toBe('teal')
    // A property saved before numbers had a colour.
    expect(numberColor(3, {})).toBe('graphite')
  })

  it('fills a bar up to the maximum and no further', () => {
    expect([-5, 0, 25, 50, 70].map((n) => numberShare(n, { max: 50 }))).toEqual([0, 0, 0.5, 1, 1])
    expect(numberShare(42, {})).toBe(0.42)
  })

  it('reads dates relative to today, with the year only when it differs', () => {
    expect(formatDate('2026-12-09', '2026-12-09')).toBe('Today')
    expect(formatDate('2026-12-10', '2026-12-09')).toBe('Tomorrow')
    expect(formatDate('2026-12-08', '2026-12-09')).toBe('Yesterday')
    expect(formatDate('2026-12-24', '2026-12-09')).toBe('Thu, Dec 24')
    expect(formatDate('2027-01-04', '2026-12-09')).toBe('Mon, Jan 4, 2027')
    expect(formatDate('2026-12-09T18:30', '2026-12-09')).toBe('Today 18:30')
  })

  it('marks a due date past, once its time has passed, or today', () => {
    const now = new Date(2026, 11, 9, 11, 0)
    expect(dueState({ start: '2026-12-08' }, now)).toBe('past')
    expect(dueState({ start: '2026-12-09' }, now)).toBe('today')
    expect(dueState({ start: '2026-12-09T10:59' }, now)).toBe('past')
    expect(dueState({ start: '2026-12-09T11:30' }, now)).toBe('today')
    expect(dueState({ start: '2026-12-10' }, now)).toBeNull()
    // A range lasts until its end.
    expect(dueState({ start: '2026-12-07', end: '2026-12-08' }, now)).toBe('past')
    expect(dueState({ start: '2026-12-07', end: '2026-12-09' }, now)).toBe('today')
    expect(dueState({ start: '2026-12-07T08:00', end: '2026-12-09T10:59' }, now)).toBe('past')
    expect(dueState({ start: '2026-12-09T08:00', end: '2026-12-09T11:30' }, now)).toBe('today')
    expect(dueState({ start: '2026-12-09T08:00', end: '2026-12-10T08:00' }, now)).toBe('today')
  })

  it('formats calculation results by kind', () => {
    const pages = { type: 'number', config: {} }
    expect(formatCalc(712, 'sum', pages)).toBe('712')
    expect(formatCalc(2.5, 'average', { type: 'rating', config: {} })).toBe('2.5')
    expect(formatCalc(1234.567, 'average', pages)).toBe('1,234.57')
    expect(formatCalc(50, 'percent_done', undefined)).toBe('50%')
    expect(formatCalc(3, 'date_range', undefined)).toBe('3 days')
    expect(formatCalc('2026-12-24', 'earliest', undefined)).toContain('Dec 24')
    expect(formatCalc(null, 'sum', pages)).toBe('')
  })
})
