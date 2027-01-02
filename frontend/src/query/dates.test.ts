import { describe, expect, it } from 'vitest'
import { addDays, daysBetween, dueBucket, dueDay, relativeRange, startOfWeek } from './dates'

describe('dates', () => {
  it('starts weeks on the profile week start, across a year end', () => {
    expect(startOfWeek('2026-01-01', 'monday')).toBe('2025-12-29')
    expect(startOfWeek('2026-01-01', 'sunday')).toBe('2025-12-28')
    expect(startOfWeek('2025-12-28', 'sunday')).toBe('2025-12-28')
    expect(startOfWeek('2025-12-28', 'monday')).toBe('2025-12-22')
  })

  it('turns relative values into ranges of days', () => {
    const today = '2025-12-31'
    expect(relativeRange('today', null, today, 'monday')).toEqual([today, today])
    expect(relativeRange('tomorrow', null, today, 'monday')).toEqual(['2026-01-01', '2026-01-01'])
    expect(relativeRange('yesterday', null, today, 'monday')).toEqual(['2025-12-30', '2025-12-30'])
    expect(relativeRange('this_week', null, today, 'monday')).toEqual(['2025-12-29', '2026-01-04'])
    expect(relativeRange('this_week', null, today, 'sunday')).toEqual(['2025-12-28', '2026-01-03'])
    expect(relativeRange('last_week', null, today, 'monday')).toEqual(['2025-12-22', '2025-12-28'])
    expect(relativeRange('next_week', null, today, 'monday')).toEqual(['2026-01-05', '2026-01-11'])
    expect(relativeRange('this_month', null, today, 'monday')).toEqual(['2025-12-01', '2025-12-31'])
    expect(relativeRange('next_month', null, today, 'monday')).toEqual(['2026-01-01', '2026-01-31'])
    expect(relativeRange('last_month', null, '2026-03-15', 'monday')).toEqual([
      '2026-02-01',
      '2026-02-28',
    ])
    expect(relativeRange('this_year', null, today, 'monday')).toEqual(['2025-01-01', '2025-12-31'])
    expect(relativeRange('next_year', null, today, 'monday')).toEqual(['2026-01-01', '2026-12-31'])
    expect(relativeRange('last_year', null, today, 'monday')).toEqual(['2024-01-01', '2024-12-31'])
    expect(relativeRange('past_days', 3, today, 'monday')).toEqual(['2025-12-28', today])
    expect(relativeRange('next_days', 3, today, 'monday')).toEqual([today, '2026-01-03'])
  })

  it('sorts due dates into buckets', () => {
    const t = '2025-12-31'
    expect(
      ['2025-12-30', t, '2026-01-01', '2026-01-03', '2026-01-04', '2026-01-05'].map((d) =>
        dueBucket(d, t, 'monday'),
      ),
    ).toEqual(['overdue', 'today', 'tomorrow', 'this_week', 'this_week', 'later'])
    expect(dueBucket('2026-01-04', t, 'sunday')).toBe('later')
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29')
    expect(daysBetween('2025-12-30', '2026-01-02')).toBe(3)
  })
})

describe('the day a due value counts for', () => {
  const day = (start: string, end?: string) => dueDay({ start, end }, '2026-01-07')
  it('is its start, but today while its range is under way', () => {
    expect(day('2026-01-05')).toBe('2026-01-05')
    expect(day('2026-01-05', '2026-01-06')).toBe('2026-01-05')
    expect(day('2026-01-05', '2026-01-07')).toBe('2026-01-07')
    expect(day('2026-01-05T09:00', '2026-01-09T17:00')).toBe('2026-01-07')
    expect(day('2026-01-07', '2026-01-09')).toBe('2026-01-07')
    expect(day('2026-01-08', '2026-01-09')).toBe('2026-01-08')
  })
})
