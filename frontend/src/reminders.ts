/**
 * Reminders as items store them (SPEC 4.8, 10): `{before}` minutes before a due time, or
 * `{days, at}` a time of day some days before a due date. A list keeps both kinds; only the kind
 * that matches the due value's form fires.
 */

export interface BeforeReminder {
  before: number
}
export interface DayReminder {
  days: number
  at: string
}
export type Reminder = BeforeReminder | DayReminder

export const MAX_REMINDERS = 10
export const MAX_BEFORE = 40_320
export const MAX_DAYS = 28
export const TIMED_PRESETS: BeforeReminder[] = [0, 5, 10, 15, 30, 60, 1440].map((before) => ({
  before,
}))
export const DAY_PRESETS: DayReminder[] = [
  { days: 0, at: '09:00' },
  { days: 1, at: '09:00' },
  { days: 1, at: '18:00' },
  { days: 7, at: '09:00' },
]

export const isTimed = (r: Reminder): r is BeforeReminder => 'before' in r

export function sameReminder(a: Reminder, b: Reminder): boolean {
  return isTimed(a)
    ? isTimed(b) && a.before === b.before
    : !isTimed(b) && a.days === b.days && a.at === b.at
}

/** The reminders that apply to a due value of this form. */
export function forForm(reminders: Reminder[], timed: boolean): Reminder[] {
  return reminders.filter((r) => isTimed(r) === timed)
}

/** Adds a reminder unless it is there already, keeping the list in the order they fire. */
export function addReminder(reminders: Reminder[], added: Reminder): Reminder[] {
  if (reminders.some((r) => sameReminder(r, added))) return reminders
  return [...reminders, added].sort((a, b) => order(b) - order(a))
}

function order(r: Reminder): number {
  if (isTimed(r)) return r.before
  const [h, m] = r.at.split(':').map(Number)
  return r.days * 1440 - ((h ?? 0) * 60 + (m ?? 0))
}

export type TimedUnit = 'minutes' | 'hours' | 'days'

/** The largest unit that divides the minutes evenly: 120 is 2 hours, 90 stays 90 minutes. */
export function toUnit(minutes: number): { amount: number; unit: TimedUnit } {
  if (minutes > 0 && minutes % 1440 === 0) return { amount: minutes / 1440, unit: 'days' }
  if (minutes > 0 && minutes % 60 === 0) return { amount: minutes / 60, unit: 'hours' }
  return { amount: minutes, unit: 'minutes' }
}

export function fromUnit(amount: number, unit: TimedUnit): number {
  const minutes = amount * (unit === 'days' ? 1440 : unit === 'hours' ? 60 : 1)
  return Math.min(Math.max(Math.round(minutes), 0), MAX_BEFORE)
}

export interface ReminderWords {
  t: (key: string, values?: Record<string, unknown>, plural?: number) => string
  time: (hhmm: string) => string
}

export function describeReminder(r: Reminder, words: ReminderWords): string {
  if (!isTimed(r)) {
    const time = words.time(r.at)
    if (r.days === 0) return words.t('reminders.sameDay', { time })
    if (r.days === 1) return words.t('reminders.dayBefore', { time })
    return words.t('reminders.daysBefore', { n: r.days, time }, r.days)
  }
  if (r.before === 0) return words.t('reminders.atDue')
  const { amount, unit } = toUnit(r.before)
  return words.t(`reminders.before.${unit}`, { n: amount }, amount)
}
