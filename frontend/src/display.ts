/**
 * How values read in the interface (SPEC 4.3, 6.2): numbers in their format, dates relative to
 * today, and whether a due date is past. In the interface language through Intl.
 */
import { i18n } from '@/i18n'
import { addDays, dueDay, localDate } from '@/query/dates'
import type { DateValue } from '@/db/values'

export interface NumberConfig {
  format?: 'number' | 'percent' | 'currency'
  decimals?: number | null
  currency?: string
  unit?: string
  grouping?: boolean
  display?: 'number' | 'bar' | 'ring'
  /** The number that fills the bar or the ring, and ends the colour scale. */
  max?: number
  show_number?: boolean
  color?: string
}

/** The steps of the colour scales of numbers, from the palette (SPEC 4.3). */
export const SCALE = ['green', 'lime', 'amber', 'orange', 'red'] as const

/** How much of its maximum a number is, from 0 to 1. */
export function numberShare(value: number, config: NumberConfig): number {
  return Math.min(1, Math.max(0, value / (config.max || 100)))
}

/** The palette colour of a number: the one chosen, or the step of a scale it falls into. */
export function numberColor(value: number, config: NumberConfig): string {
  const color = config.color ?? 'graphite'
  if (color !== 'green_red' && color !== 'red_green') return color
  // Multiplied before it is divided, so that 3 of 5 is exactly the third step.
  const step = Math.ceil((value * SCALE.length) / (config.max || 100)) - 1
  const index = Math.min(SCALE.length - 1, Math.max(0, step))
  return SCALE[color === 'green_red' ? index : SCALE.length - 1 - index]!
}

const locale = () => i18n.global.locale.value

/** A number as its property shows it: "1 250 Kč", "50 %", "12 min", "1999". */
export function formatNumber(value: number, config: NumberConfig, lang = locale()): string {
  const digits =
    typeof config.decimals === 'number'
      ? { minimumFractionDigits: config.decimals, maximumFractionDigits: config.decimals }
      : { maximumFractionDigits: 20 }
  const options: Intl.NumberFormatOptions = { ...digits, useGrouping: config.grouping !== false }
  let shown = value
  if (config.format === 'percent') {
    options.style = 'percent'
    shown = value / 100
  } else if (config.format === 'currency') {
    options.style = 'currency'
    options.currency = config.currency || 'EUR'
    if (typeof config.decimals !== 'number') delete options.maximumFractionDigits
  }
  let text: string
  try {
    text = new Intl.NumberFormat(lang, options).format(shown)
  } catch {
    // An unknown currency code from another device.
    text = new Intl.NumberFormat(lang, digits).format(value)
  }
  return config.unit ? `${text} ${config.unit}` : text
}

function utc(date: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d))
}

/** A date as "Today", "Tomorrow", "Yesterday" or short, with its time; `relative` off for plain. */
export function formatDate(text: string, today = localDate(Date.now()), relative = true): string {
  const { t } = i18n.global
  const date = text.slice(0, 10)
  let label: string
  if (relative && date === today) label = t('dates.today')
  else if (relative && date === addDays(today, 1)) label = t('dates.tomorrow')
  else if (relative && date === addDays(today, -1)) label = t('dates.yesterday')
  else {
    const sameYear = date.slice(0, 4) === today.slice(0, 4)
    label = new Intl.DateTimeFormat(locale(), {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      ...(sameYear ? {} : { year: 'numeric' }),
      timeZone: 'UTC',
    }).format(utc(date))
  }
  if (text.length <= 10) return label
  return `${label} ${formatClock(text.slice(11, 16))}`
}

/** A time of day written HH:MM, in the interface's time format. */
export function formatClock(hhmm: string): string {
  const [hours, minutes] = hhmm.split(':').map(Number) as [number, number]
  return i18n.global.d(new Date(2000, 0, 1, hours, minutes), 'time')
}

export function formatDateValue(value: DateValue, today?: string, relative = true): string {
  const start = formatDate(value.start, today, relative)
  return value.end ? `${start} – ${formatDate(value.end, today, relative)}` : start
}

/**
 * Whether a due value is past (for a date-time, once its time has passed) or today (6.2). A range
 * is today until its end has passed.
 */
export function dueState(value: DateValue, now = new Date()): 'past' | 'today' | null {
  const today = localDate(now.getTime())
  const date = dueDay(value, today)
  if (date < today) return 'past'
  if (date > today) return null
  const last = value.end ?? value.start
  if (last.length > 10 && last.slice(0, 10) === today) {
    const pad = (n: number) => String(n).padStart(2, '0')
    if (last.slice(11, 16) < `${pad(now.getHours())}:${pad(now.getMinutes())}`) return 'past'
  }
  return 'today'
}

/** A timestamp as a date with its time, or only its time when it is today. */
export function formatMoment(ms: number): string {
  const { d } = i18n.global
  const sameDay = localDate(ms) === localDate(Date.now())
  return d(new Date(ms), sameDay ? 'time' : 'dateTime')
}

/** A calculation's result as a footer or a group header shows it (SPEC 6.1). */
export function formatCalc(
  result: number | string | null | undefined,
  calc: string,
  property: { type: string; config: object } | undefined,
): string {
  if (result === null || result === undefined) return ''
  const { t } = i18n.global
  if (typeof result === 'string') return formatDate(result, undefined, false)
  if (calc.startsWith('percent')) {
    return new Intl.NumberFormat(locale(), { style: 'percent', maximumFractionDigits: 1 }).format(
      result / 100,
    )
  }
  if (calc === 'date_range') return t('views.calc.days', { count: result }, result)
  if (calc.startsWith('count') || calc === 'checked' || calc === 'unchecked') {
    return new Intl.NumberFormat(locale()).format(result)
  }
  if (property?.type === 'number') {
    const config = property.config as NumberConfig
    // An average of whole numbers still shows a fraction, unless the property fixes the decimals.
    const decimals = config.decimals ?? (Number.isInteger(result) ? null : 2)
    return formatNumber(result, { ...config, decimals })
  }
  return new Intl.NumberFormat(locale(), { maximumFractionDigits: 2 }).format(result)
}
