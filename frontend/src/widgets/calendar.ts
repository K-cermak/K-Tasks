/** The days of a calendar block and the texts of its events (SPEC 7.13). */
import type { components } from '@/api/schema'
import { validUrl } from '@/db/values'
import { addDays } from '@/query/dates'

export type CalendarEvents = components['schemas']['CalendarEvents']
export type CalendarEvent = components['schemas']['CalendarEvent']
export interface CalendarSource {
  name: string
  url: string
  color: string
}

/** An event on one of its days: the times are only those that fall on that day. */
export interface DayEvent {
  event: CalendarEvent
  source: CalendarSource
  start: string | null
  end: string | null
  over: boolean
}
export interface Day {
  date: string
  events: DayEvent[]
}

/** The address as the server takes it, or null. Calendars are often given as webcal://. */
export function calendarUrl(text: string): string | null {
  const value = text.trim().replace(/^webcals?:/i, 'https:')
  const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`
  return validUrl(url) && !/^https?:\/\/[^/?#]*@/i.test(url) ? url : null
}

export function sourceName(source: CalendarSource): string {
  return source.name || source.url.split('/')[2]!
}

/** The header of the block: its calendar when there is only one, or `several`. */
export function calendarTitle(sources: CalendarSource[], several: string): string {
  return sources.length === 1 ? sourceName(sources[0]!) : several
}

/**
 * The days from today on that have events, each with all-day events first. An event over several
 * days is on each of them. `now` is the wall-clock time as YYYY-MM-DDTHH:MM.
 */
export function agenda(
  calendars: { source: CalendarSource; events: CalendarEvent[] }[],
  now: string,
  days: number,
): Day[] {
  const today = now.slice(0, 10)
  return Array.from({ length: days }, (_, i) => addDays(today, i)).flatMap((date) => {
    const from = `${date}T00:00`
    const to = `${addDays(date, 1)}T00:00`
    const events = calendars.flatMap(({ source, events }) =>
      events
        .filter((e) => e.start < to && (e.end > from || (e.start === e.end && e.start >= from)))
        .map((event) => ({
          event,
          source,
          start: !event.all_day && event.start >= from ? event.start.slice(11) : null,
          end: !event.all_day && event.end < to ? event.end.slice(11) : null,
          over: event.end <= now && event.start < now,
        })),
    )
    // What goes on from the day before sorts with the all-day events, by the missing start.
    events.sort(
      (a, b) =>
        (a.start ?? '').localeCompare(b.start ?? '') || a.event.title.localeCompare(b.event.title),
    )
    return events.length ? [{ date, events }] : []
  })
}

/** Tags are compared as K-Calendar compares them, without regard to case. */
export const tagKey = (name: string) => name.trim().toLowerCase()

/** The names written in the field of the block's settings. */
export function splitTags(text: string): string[] {
  const names = text.split(/[,،、，]/).flatMap((name) => name.trim() || [])
  return [...new Map(names.map((name) => [tagKey(name), name])).values()]
}

/** The events with any of the tags; without tags to look for, all of them. */
export function withTags(events: CalendarEvent[], only: string[]): CalendarEvent[] {
  if (!only.length) return events
  const keys = new Set(only.map(tagKey))
  // An answer kept on the device from before events had tags has none.
  return events.filter((e) => (e.tags ?? []).some((name) => keys.has(tagKey(name))))
}

/** Google writes descriptions as HTML; only its text and the addresses of its links are kept. */
export function plainText(text: string): string {
  if (!/<\/?[a-z][^>]*>/i.test(text)) return text
  const { body } = new DOMParser().parseFromString(text, 'text/html')
  for (const a of body.querySelectorAll('a')) {
    const href = a.getAttribute('href') ?? ''
    if (validUrl(href) && !a.textContent.includes(href)) a.append(` ${href}`)
  }
  for (const end of body.querySelectorAll('br, p, div, li')) end.after('\n')
  return body.textContent.replace(/\n{3,}/g, '\n\n').trim()
}

/** A text cut at the web addresses in it, so that they can be links. */
export function linkParts(text: string): { text: string; href?: string }[] {
  return text.split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]])/i).flatMap((part, i) => {
    if (!part) return []
    return i % 2 && validUrl(part) ? [{ text: part, href: part }] : [{ text: part }]
  })
}
