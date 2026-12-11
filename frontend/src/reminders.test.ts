import { describe, expect, it } from 'vitest'
import {
  addReminder,
  describeReminder,
  forForm,
  fromUnit,
  toUnit,
  type Reminder,
} from './reminders'

const words = {
  t: (key: string, values?: Record<string, unknown>) =>
    `${key}${values ? JSON.stringify(values) : ''}`,
  time: (hhmm: string) => hhmm,
}

describe('reminders', () => {
  it('keeps one of each, in the order they fire', () => {
    let list: Reminder[] = []
    for (const r of [
      { before: 5 },
      { days: 0, at: '09:00' },
      { before: 60 },
      { before: 5 },
      { days: 1, at: '09:00' },
    ])
      list = addReminder(list, r)
    expect(list).toEqual([
      { days: 1, at: '09:00' },
      { before: 60 },
      { before: 5 },
      { days: 0, at: '09:00' },
    ])
  })

  it('applies only the kind that matches the due value', () => {
    const list: Reminder[] = [{ before: 10 }, { days: 0, at: '09:00' }]
    expect(forForm(list, true)).toEqual([{ before: 10 }])
    expect(forForm(list, false)).toEqual([{ days: 0, at: '09:00' }])
  })

  it('writes minutes in the largest even unit and caps them at four weeks', () => {
    expect(toUnit(120)).toEqual({ amount: 2, unit: 'hours' })
    expect(toUnit(90)).toEqual({ amount: 90, unit: 'minutes' })
    expect(toUnit(2880)).toEqual({ amount: 2, unit: 'days' })
    expect(fromUnit(5, 'weeks' as never)).toBe(5)
    expect(fromUnit(30, 'days')).toBe(40_320)
  })

  it('describes each kind', () => {
    expect(describeReminder({ before: 0 }, words)).toBe('reminders.atDue')
    expect(describeReminder({ before: 120 }, words)).toBe('reminders.before.hours{"n":2}')
    expect(describeReminder({ days: 0, at: '09:00' }, words)).toBe(
      'reminders.sameDay{"time":"09:00"}',
    )
    expect(describeReminder({ days: 3, at: '18:00' }, words)).toBe(
      'reminders.daysBefore{"n":3,"time":"18:00"}',
    )
  })
})
