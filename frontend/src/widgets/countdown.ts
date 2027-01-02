/** The time left until a date, or since it, for the countdown block (SPEC 7.12). */
import { wallClock } from './clock'

export type Precision = 'days' | 'minutes' | 'seconds'

const DAY_S = 86_400

/** A floating date or date-time as milliseconds, as if it were in UTC. */
const floating = (text: string) => Date.parse(text.length > 10 ? `${text}Z` : `${text}T00:00Z`)

/** The date a yearly countdown leads to: the first that is not before today, nor before its own. */
export function occurrence(date: string, yearly: boolean, now: Date, zone: string): string {
  const today = new Date(wallClock(now, zone)).toISOString().slice(0, 10)
  if (!yearly || date.slice(0, 10) >= today) return date
  const inYear = (year: number) => {
    const day = date.slice(4, 10)
    const leap = new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1
    return `${year}${day === '-02-29' && !leap ? '-02-28' : day}${date.slice(10)}`
  }
  const year = Number(today.slice(0, 4))
  const next = inYear(year)
  return next.slice(0, 10) >= today ? next : inYear(year + 1)
}

export interface Count {
  passed: boolean
  days: number
  hours: number
  minutes: number
  seconds: number
}

/**
 * What is left until the date, or has passed since. Both ends are wall-clock times, so the count
 * agrees with the calendar across a change of the clocks. Only days compares calendar days; with
 * minutes, a begun minute counts while counting down, so the count reaches zero at the time itself.
 */
export function countTo(date: string, precision: Precision, now: Date, zone: string): Count {
  const wall = wallClock(now, zone)
  if (precision === 'days') {
    const day = DAY_S * 1000
    const days = Math.floor(floating(date) / day) - Math.floor(wall / day)
    return { passed: days < 0, days: Math.abs(days), hours: 0, minutes: 0, seconds: 0 }
  }
  const difference = (floating(date) - wall) / 1000
  const passed = difference < 0
  let total = Math.abs(difference)
  if (precision === 'minutes') total = (passed ? Math.floor : Math.ceil)(total / 60) * 60
  return {
    passed,
    days: Math.floor(total / DAY_S),
    hours: Math.floor((total % DAY_S) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  }
}

/** A count as it stands in the block: small words around a large number. */
export interface Figure {
  before: string
  /** Null where the language has a word instead, such as the Arabic dual. */
  number: string | null
  after: string
}

function figure(parts: { type: string; value: string }[]): Figure {
  const numeric = (type: string) => type === 'integer' || type === 'group'
  const first = parts.findIndex((p) => numeric(p.type))
  const text = (list: typeof parts) =>
    list
      .map((p) => p.value)
      .join('')
      .trim()
  if (first < 0) return { before: text(parts), number: null, after: '' }
  const before = text(parts.slice(0, first))
  // Hebrew writes its dual as the word followed by the number in brackets.
  if (before.endsWith('(')) return { before: before.slice(0, -1).trim(), number: null, after: '' }
  return {
    before,
    number: text(parts.filter((p) => numeric(p.type))),
    after: text(parts.slice(first).filter((p) => !numeric(p.type))),
  }
}

/** "42" over "days", or for the past "12" with the language's own words for "days ago". */
export function daysFigure(count: Count, locale: string): Figure {
  return figure(
    count.passed
      ? new Intl.RelativeTimeFormat(locale, { numeric: 'always' }).formatToParts(-count.days, 'day')
      : new Intl.NumberFormat(locale, {
          style: 'unit',
          unit: 'day',
          unitDisplay: 'long',
        }).formatToParts(count.days),
  )
}

/** One figure for each unit of the precision, with short unit names. */
export function unitFigures(count: Count, precision: Precision, locale: string): Figure[] {
  const units = ['day', 'hour', 'minute', ...(precision === 'seconds' ? ['second'] : [])] as const
  return units.map((unit) =>
    figure(
      new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' }).formatToParts(
        count[`${unit as 'day' | 'hour' | 'minute' | 'second'}s`],
      ),
    ),
  )
}
