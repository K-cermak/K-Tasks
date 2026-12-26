import { describe, expect, it } from 'vitest'
import { CloudMoon, CloudSun, Sun } from '@lucide/vue'
import { defaultUnit, temperature, weatherColor, weatherIcon, weatherKind } from './weather'

describe('weather', () => {
  it('folds the weather codes into a few kinds', () => {
    expect(weatherKind(0)).toBe('clear')
    expect(weatherKind(2)).toBe('partly')
    expect(weatherKind(48)).toBe('fog')
    expect(weatherKind(66)).toBe('freezing')
    expect(weatherKind(63)).toBe('rain')
    expect(weatherKind(86)).toBe('snow')
    expect(weatherKind(81)).toBe('showers')
    expect(weatherKind(99)).toBe('thunder')
    expect(weatherKind(7)).toBe('cloudy')
  })

  it('draws the sky of the day or the night', () => {
    expect(weatherIcon('clear')).toBe(Sun)
    expect(weatherIcon('partly', true)).toBe(CloudSun)
    expect(weatherIcon('partly', false)).toBe(CloudMoon)
  })

  it('colours the icons by the weather', () => {
    expect(weatherColor('clear')).toBe('amber')
    expect(weatherColor('partly', false)).toBe('indigo')
    expect(weatherColor('showers')).toBe('blue')
    expect(weatherColor('snow')).toBe('cyan')
    expect(weatherColor('thunder')).toBe('violet')
    expect(weatherColor('fog')).toBe('graphite')
  })

  it('writes temperatures in the chosen unit', () => {
    expect(temperature(3.4, 'c', 'en')).toBe('3°')
    expect(temperature(-0.4, 'c', 'en')).toBe('0°')
    expect(temperature(-1.6, 'c', 'en')).toBe('-2°')
    expect(temperature(20, 'f', 'en')).toBe('68°')
  })

  it('starts in Fahrenheit only where people use it', () => {
    expect(defaultUnit('en-US')).toBe('f')
    expect(defaultUnit('en')).toBe('f')
    expect(defaultUnit('en-GB')).toBe('c')
    expect(defaultUnit('cs-CZ')).toBe('c')
    expect(defaultUnit('not a locale')).toBe('c')
  })
})
