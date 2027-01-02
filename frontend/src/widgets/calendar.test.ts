import { describe, expect, it } from 'vitest'
import {
  agenda,
  calendarTitle,
  calendarUrl,
  linkParts,
  plainText,
  type CalendarEvent,
} from './calendar'

const source = { name: 'Family', url: 'https://example.com/a.ics', color: 'blue' }
function event(title: string, start: string, end: string, all_day = false): CalendarEvent {
  return { title, start, end, all_day, location: '', description: '' }
}
function read(events: CalendarEvent[], now = '2027-01-04T10:00', days = 7) {
  return agenda([{ source, events }], now, days).map((day) => [
    day.date,
    ...day.events.map((e) => `${e.start ?? ''}-${e.end ?? ''} ${e.event.title}`),
  ])
}

describe('the days of a calendar block', () => {
  it('lists only the days with events, all-day ones first', () => {
    expect(
      read([
        event('Late', '2027-01-04T18:00', '2027-01-04T19:00'),
        event('Early', '2027-01-04T08:00', '2027-01-04T09:30'),
        event('Holiday', '2027-01-04T00:00', '2027-01-05T00:00', true),
        event('Dentist', '2027-01-06T08:00', '2027-01-06T08:00'),
      ]),
    ).toEqual([
      ['2027-01-04', '- Holiday', '08:00-09:30 Early', '18:00-19:00 Late'],
      ['2027-01-06', '08:00-08:00 Dentist'],
    ])
  })

  it('shows an event over several days on each of them, with the times of that day', () => {
    expect(read([event('Trip', '2027-01-04T18:00', '2027-01-06T12:00')])).toEqual([
      ['2027-01-04', '18:00- Trip'],
      ['2027-01-05', '- Trip'],
      ['2027-01-06', '-12:00 Trip'],
    ])
    // Midnight ends the day before.
    expect(read([event('Party', '2027-01-04T18:00', '2027-01-05T00:00')])).toEqual([
      ['2027-01-04', '18:00- Party'],
    ])
  })

  it('keeps to its range, also with an answer from an earlier day', () => {
    const events = [
      event('Yesterday', '2027-01-03T10:00', '2027-01-03T11:00'),
      event('Today', '2027-01-04T00:00', '2027-01-04T00:00'),
      event('Tomorrow', '2027-01-05T00:00', '2027-01-05T00:00'),
    ]
    expect(read(events, '2027-01-04T10:00', 1)).toEqual([['2027-01-04', '00:00-00:00 Today']])
  })

  it('knows what is over', () => {
    const over = (now: string) =>
      agenda([{ source, events: [event('A', '2027-01-04T08:00', '2027-01-04T09:00')] }], now, 1)[0]!
        .events[0]!.over
    expect([over('2027-01-04T08:30'), over('2027-01-04T09:00')]).toEqual([false, true])
  })
})

describe('the address of a calendar', () => {
  it('may come as webcal or without a scheme', () => {
    expect(calendarUrl(' webcal://example.com/a.ics ')).toBe('https://example.com/a.ics')
    expect(calendarUrl('example.com/a.ics')).toBe('https://example.com/a.ics')
    expect(calendarUrl('http://192.168.1.5:8000/a.ics')).toBe('http://192.168.1.5:8000/a.ics')
  })
  it('is refused with another scheme or a password', () => {
    for (const bad of ['', 'ftp://example.com/a.ics', 'https://me:secret@example.com/a.ics'])
      expect(calendarUrl(bad)).toBeNull()
  })
  it('names a calendar without a name', () => {
    expect(calendarTitle([{ ...source, name: '' }], 'Calendar')).toBe('example.com')
    expect(calendarTitle([source, source], 'Calendar')).toBe('Calendar')
  })
})

describe('the texts of an event', () => {
  it('lose their HTML but keep the links', () => {
    expect(
      plainText('<p>Bring <b>towels</b></p><a href="https://example.com/x">Map</a><br>See you'),
    ).toBe('Bring towels\nMap https://example.com/x\nSee you')
    expect(plainText('1 < 2 & 3 > 2')).toBe('1 < 2 & 3 > 2')
  })
  it('are cut at the addresses in them', () => {
    expect(linkParts('Join (https://example.com/a?b=1).')).toEqual([
      { text: 'Join (' },
      { text: 'https://example.com/a?b=1', href: 'https://example.com/a?b=1' },
      { text: ').' },
    ])
  })
})
