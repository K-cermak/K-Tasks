import { describe, expect, it } from 'vitest'
import { handAngles, timeIn, utcOffset, zoneCity, zoneDifference, zoneOffset } from './clock'

const moment = new Date(Date.UTC(2026, 11, 26, 13, 5, 30))

describe('clock', () => {
  it('names a zone by its city', () => {
    expect(zoneCity('America/Argentina/Buenos_Aires')).toBe('Buenos Aires')
    expect(zoneCity('Europe/Prague')).toBe('Prague')
    expect(zoneCity('UTC')).toBe('UTC')
  })

  it('reads the wall-clock time in a zone', () => {
    expect(timeIn(moment, 'Europe/Prague')).toEqual({ hours: 14, minutes: 5, seconds: 30 })
    expect(timeIn(moment, 'Asia/Kolkata')).toEqual({ hours: 18, minutes: 35, seconds: 30 })
    expect(timeIn(new Date(Date.UTC(2026, 11, 26, 23, 30)), 'UTC').hours).toBe(23)
  })

  it('gives the offset and the difference between zones', () => {
    expect(zoneOffset(moment, 'Europe/Prague')).toBe(60)
    expect(zoneOffset(moment, 'America/New_York')).toBe(-300)
    expect(zoneDifference(moment, 'America/New_York', 'Europe/Prague', 'en')).toBe('-6 hr')
    expect(zoneDifference(moment, 'Asia/Kolkata', 'Europe/Prague', 'en')).toBe('+4.5 hr')
    expect(zoneDifference(moment, 'Europe/Berlin', 'Europe/Prague', 'en')).toBeNull()
  })

  it('writes the offset from UTC', () => {
    expect(utcOffset(moment, 'Europe/Prague', 'en')).toBe('UTC+1')
    expect(utcOffset(moment, 'America/New_York', 'en')).toBe('UTC-5')
    expect(utcOffset(moment, 'Asia/Kolkata', 'en')).toBe('UTC+5:30')
    expect(utcOffset(moment, 'America/St_Johns', 'en')).toBe('UTC-3:30')
    expect(utcOffset(moment, 'UTC', 'en')).toBe('UTC')
  })

  it('turns the hands', () => {
    expect(handAngles({ hours: 15, minutes: 30, seconds: 15 })).toEqual({
      hour: 105,
      minute: 181.5,
      second: 90,
    })
  })
})
