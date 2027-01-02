/** Time in a zone for the clock block (SPEC 7.10), from the device's clock. */

export interface ClockTime {
  hours: number
  minutes: number
  seconds: number
}

/** The city of an IANA zone as people write it: "America/Argentina/Buenos_Aires" → "Buenos Aires". */
export function zoneCity(zone: string): string {
  return (zone.split('/').pop() ?? zone).replace(/_/g, ' ')
}

/** The wall-clock time in a zone. */
export function timeIn(date: Date, zone: string): ClockTime {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(date)
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  return { hours: part('hour'), minutes: part('minute'), seconds: part('second') }
}

/** The wall-clock date and time in a zone, as the milliseconds they would be in UTC. */
export function wallClock(date: Date, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(date)
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  return Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second'),
  )
}

/** Minutes the zone is ahead of UTC at that moment. */
export function zoneOffset(date: Date, zone: string): number {
  return Math.round((wallClock(date, zone) - date.getTime()) / 60_000)
}

/** The zone's offset from UTC as people write it: "UTC+1", "UTC+5:30", "UTC-5", "UTC". */
export function utcOffset(date: Date, zone: string, locale: string): string {
  const minutes = zoneOffset(date, zone)
  if (minutes === 0) return 'UTC'
  const hours = new Intl.NumberFormat(locale, { signDisplay: 'always' }).format(
    Math.trunc(minutes / 60),
  )
  const rest = Math.abs(minutes % 60)
  return `UTC${hours}${rest ? `:${String(rest).padStart(2, '0')}` : ''}`
}

/** How far `zone` is ahead of `own`, in hours ("+6 hr"), or null when they agree. */
export function zoneDifference(
  date: Date,
  zone: string,
  own: string,
  locale: string,
): string | null {
  const minutes = zoneOffset(date, zone) - zoneOffset(date, own)
  if (minutes === 0) return null
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'hour',
    unitDisplay: 'short',
    signDisplay: 'always',
    maximumFractionDigits: 2,
  }).format(minutes / 60)
}

/** The angles of the hands in degrees, clockwise from 12. */
export function handAngles(time: ClockTime): { hour: number; minute: number; second: number } {
  return {
    hour: ((time.hours % 12) + time.minutes / 60) * 30,
    minute: (time.minutes + time.seconds / 60) * 6,
    second: time.seconds * 6,
  }
}
