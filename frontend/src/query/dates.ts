/** Floating calendar dates as YYYY-MM-DD strings, which sort and compare as text (SPEC 4.3). */

export type WeekStart = 'monday' | 'sunday'

function parts(date: string): [number, number, number] {
  return date.split('-').map(Number) as [number, number, number]
}

function format(utc: Date): string {
  return utc.toISOString().slice(0, 10)
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = parts(date)
  return format(new Date(Date.UTC(y, m - 1, d + days)))
}

/** 0 for Monday to 6 for Sunday. */
function weekday(date: string): number {
  const [y, m, d] = parts(date)
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7
}

export function startOfWeek(date: string, weekStart: WeekStart): string {
  const offset = weekStart === 'monday' ? weekday(date) : (weekday(date) + 1) % 7
  return addDays(date, -offset)
}

function startOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`
}

function addMonths(date: string, months: number): string {
  const [y, m] = parts(date)
  return format(new Date(Date.UTC(y, m - 1 + months, 1)))
}

/** The device's local date of a moment, for created, edited and completed (SPEC 6.6). */
export function localDate(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export type Relative =
  | 'today'
  | 'tomorrow'
  | 'yesterday'
  | 'this_week'
  | 'last_week'
  | 'next_week'
  | 'this_month'
  | 'last_month'
  | 'next_month'
  | 'this_year'
  | 'last_year'
  | 'next_year'
  | 'past_days'
  | 'next_days'

/** The first and last day a relative value stands for, both included (SPEC 6.6). */
export function relativeRange(
  rel: Relative,
  n: number | null | undefined,
  today: string,
  weekStart: WeekStart,
): [string, string] {
  const week = (shift: number): [string, string] => {
    const start = addDays(startOfWeek(today, weekStart), 7 * shift)
    return [start, addDays(start, 6)]
  }
  const month = (shift: number): [string, string] => {
    const start = addMonths(startOfMonth(today), shift)
    return [start, addDays(addMonths(start, 1), -1)]
  }
  const year = (shift: number): [string, string] => {
    const y = Number(today.slice(0, 4)) + shift
    return [`${y}-01-01`, `${y}-12-31`]
  }
  switch (rel) {
    case 'today':
      return [today, today]
    case 'tomorrow':
      return [addDays(today, 1), addDays(today, 1)]
    case 'yesterday':
      return [addDays(today, -1), addDays(today, -1)]
    case 'this_week':
      return week(0)
    case 'last_week':
      return week(-1)
    case 'next_week':
      return week(1)
    case 'this_month':
      return month(0)
    case 'last_month':
      return month(-1)
    case 'next_month':
      return month(1)
    case 'this_year':
      return year(0)
    case 'last_year':
      return year(-1)
    case 'next_year':
      return year(1)
    case 'past_days':
      return [addDays(today, -(n ?? 7)), today]
    case 'next_days':
      return [today, addDays(today, n ?? 7)]
  }
}

/** The bucket of a date for grouping by day, week, month or year. */
export function bucketOf(
  date: string,
  by: 'day' | 'week' | 'month' | 'year',
  weekStart: WeekStart,
) {
  if (by === 'day') return date
  if (by === 'week') return startOfWeek(date, weekStart)
  if (by === 'month') return date.slice(0, 7)
  return date.slice(0, 4)
}

/** The day a due value counts for: where it starts, or today while its range is under way. */
export function dueDay(value: { start: string; end?: string | null }, today: string): string {
  const start = value.start.slice(0, 10)
  return start < today && value.end && value.end.slice(0, 10) >= today ? today : start
}

export type DueBucket = 'overdue' | 'today' | 'tomorrow' | 'this_week' | 'later'
export const DUE_BUCKETS: DueBucket[] = ['overdue', 'today', 'tomorrow', 'this_week', 'later']

/** The due bucket of a date: "This week" is the days after tomorrow up to the week's end. */
export function dueBucket(date: string, today: string, weekStart: WeekStart): DueBucket {
  if (date < today) return 'overdue'
  if (date === today) return 'today'
  if (date === addDays(today, 1)) return 'tomorrow'
  return date <= addDays(startOfWeek(today, weekStart), 6) ? 'this_week' : 'later'
}

/** Whole days from one date to another. */
export function daysBetween(from: string, to: string): number {
  const [a, b] = [parts(from), parts(to)]
  return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86_400_000)
}
