import { describe, expect, it } from 'vitest'
import { countTo, daysFigure, occurrence, unitFigures } from './countdown'

const PRAGUE = 'Europe/Prague'
// 23:30 on 2 January in Prague, already the next day further east.
const now = new Date('2027-01-02T22:30:00Z')

describe('countTo', () => {
  it('compares calendar days in the zone of the profile', () => {
    expect(countTo('2027-01-03', 'days', now, PRAGUE)).toMatchObject({ passed: false, days: 1 })
    expect(countTo('2027-01-03', 'days', now, 'Asia/Tokyo')).toMatchObject({ days: 0 })
    expect(countTo('2026-12-31T23:59', 'days', now, PRAGUE)).toMatchObject({
      passed: true,
      days: 2,
    })
  })

  it('counts to the minute and reaches zero at the time itself', () => {
    const at = (time: string) => countTo('2027-01-04T12:45', 'minutes', new Date(time), PRAGUE)
    expect(at('2027-01-02T22:30:00Z')).toEqual({
      passed: false,
      days: 1,
      hours: 13,
      minutes: 15,
      seconds: 0,
    })
    expect(at('2027-01-04T11:44:30Z')).toMatchObject({ passed: false, minutes: 1 })
    expect(at('2027-01-04T11:45:00Z')).toMatchObject({ passed: false, minutes: 0 })
    expect(at('2027-01-04T11:46:30Z')).toMatchObject({ passed: true, minutes: 1 })
  })

  it('counts seconds, and whole days across a change of the clocks', () => {
    expect(countTo('2027-01-03', 'seconds', now, PRAGUE)).toMatchObject({ hours: 0, minutes: 30 })
    const before = new Date('2027-03-27T11:00:00Z')
    expect(countTo('2027-03-29T12:00', 'seconds', before, PRAGUE)).toEqual({
      passed: false,
      days: 2,
      hours: 0,
      minutes: 0,
      seconds: 0,
    })
  })
})

describe('occurrence', () => {
  it('keeps a date that does not repeat, or is still ahead', () => {
    expect(occurrence('2020-05-01', false, now, PRAGUE)).toBe('2020-05-01')
    expect(occurrence('2030-01-01', true, now, PRAGUE)).toBe('2030-01-01')
  })

  it('moves a yearly one on the day after', () => {
    expect(occurrence('1990-01-02T08:00', true, now, PRAGUE)).toBe('2027-01-02T08:00')
    expect(occurrence('1990-01-01', true, now, PRAGUE)).toBe('2028-01-01')
  })

  it('keeps 29 February in February', () => {
    expect(occurrence('2024-02-29', true, now, PRAGUE)).toBe('2027-02-28')
    expect(occurrence('2024-02-29', true, new Date('2027-06-01T00:00Z'), PRAGUE)).toBe('2028-02-29')
  })
})

describe('figures', () => {
  const days = (n: number, passed = false) => ({
    passed,
    days: n,
    hours: 3,
    minutes: 5,
    seconds: 7,
  })

  it('splits the number from the words of the language', () => {
    expect(daysFigure(days(42), 'en')).toEqual({ before: '', number: '42', after: 'days' })
    expect(daysFigure(days(12, true), 'en')).toEqual({
      before: '',
      number: '12',
      after: 'days ago',
    })
    expect(daysFigure(days(12, true), 'cs')).toEqual({ before: 'před', number: '12', after: 'dny' })
    expect(daysFigure(days(1234), 'en').number).toBe('1,234')
  })

  it('takes a word for a number where the language has one', () => {
    expect(daysFigure(days(2), 'ar').number).toBeNull()
    expect(daysFigure(days(2, true), 'he')).toEqual({
      before: 'לפני יומיים',
      number: null,
      after: '',
    })
  })

  it('has one figure per unit', () => {
    expect(unitFigures(days(2), 'minutes', 'en').map((f) => f.number)).toEqual(['2', '3', '5'])
    expect(unitFigures(days(2), 'seconds', 'en').map((f) => f.after)).toEqual([
      'days',
      'hr',
      'min',
      'sec',
    ])
  })
})
