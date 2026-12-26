import type { Component } from 'vue'
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudHail,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudRainWind,
  CloudSnow,
  CloudSun,
  Moon,
  Sun,
} from '@lucide/vue'

/** The weather codes of the World Meteorological Organization, folded into what the block says. */
export type WeatherKind =
  | 'clear'
  | 'partly'
  | 'cloudy'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'freezing'
  | 'snow'
  | 'showers'
  | 'thunder'

const KINDS: [WeatherKind, number[]][] = [
  ['clear', [0]],
  ['partly', [1, 2]],
  ['cloudy', [3]],
  ['fog', [45, 48]],
  ['drizzle', [51, 53, 55]],
  ['freezing', [56, 57, 66, 67]],
  ['rain', [61, 63, 65]],
  ['snow', [71, 73, 75, 77, 85, 86]],
  ['showers', [80, 81, 82]],
  ['thunder', [95, 96, 99]],
]

export function weatherKind(code: number): WeatherKind {
  return KINDS.find(([, codes]) => codes.includes(code))?.[0] ?? 'cloudy'
}

export function weatherIcon(kind: WeatherKind, day = true): Component {
  switch (kind) {
    case 'clear':
      return day ? Sun : Moon
    case 'partly':
      return day ? CloudSun : CloudMoon
    case 'fog':
      return CloudFog
    case 'drizzle':
      return CloudDrizzle
    case 'rain':
      return CloudRain
    case 'freezing':
      return CloudHail
    case 'snow':
      return CloudSnow
    case 'showers':
      return CloudRainWind
    case 'thunder':
      return CloudLightning
    default:
      return Cloud
  }
}

/** The palette hue of a coloured icon (SPEC 7.11). */
export function weatherColor(kind: WeatherKind, day = true): string {
  switch (kind) {
    case 'clear':
    case 'partly':
      return day ? 'amber' : 'indigo'
    case 'drizzle':
    case 'rain':
    case 'showers':
      return 'blue'
    case 'freezing':
    case 'snow':
      return 'cyan'
    case 'thunder':
      return 'violet'
    default:
      return 'graphite'
  }
}

export type TemperatureUnit = 'c' | 'f'

/** A temperature the server gave in °C, rounded to whole degrees in the block's unit. */
export function temperature(celsius: number, unit: TemperatureUnit, locale: string): string {
  const value = Math.round(unit === 'f' ? (celsius * 9) / 5 + 32 : celsius)
  // Rounding −0.4 gives −0, which would be written "-0".
  return `${new Intl.NumberFormat(locale).format(value === 0 ? 0 : value)}°`
}

// Regions that measure temperature in Fahrenheit.
const FAHRENHEIT = new Set(['US', 'LR', 'MM', 'BS', 'BZ', 'KY', 'PW', 'FM', 'MH'])

/** The unit a new block starts in, from the device's region (SPEC 7.11). */
export function defaultUnit(language = navigator.language): TemperatureUnit {
  try {
    return FAHRENHEIT.has(new Intl.Locale(language).maximize().region ?? '') ? 'f' : 'c'
  } catch {
    return 'c'
  }
}
