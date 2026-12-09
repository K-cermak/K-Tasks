import { i18n } from '@/i18n'

const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte']

/** A byte count for people in the interface language: "300 bytes", "12.3 MB", "12,3 Mo". */
export function formatBytes(bytes: number): string {
  let value = bytes
  let unit = 0
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000
    unit += 1
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1
  return new Intl.NumberFormat(i18n.global.locale.value, {
    style: 'unit',
    unit: units[unit],
    // Short forms of a byte are "byte" in English, so bytes are spelt out.
    unitDisplay: unit === 0 ? 'long' : 'short',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)
}
