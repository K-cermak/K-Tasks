import { v5 as uuidv5 } from 'uuid'
import { PALETTE } from '@/palette'

/** NFC and the default Unicode lowercase, which Python's str.lower() matches (SPEC 4.9). */
export function foldName(name: string): string {
  return name.trim().normalize('NFC').toLowerCase()
}

export function fnv1a(bytes: Uint8Array): number {
  let h = 0x811c9dc5
  for (const byte of bytes) h = Math.imul(h ^ byte, 0x01000193) >>> 0
  return h
}

const encoder = new TextEncoder()

export function optionId(propertyId: string, name: string): string {
  return uuidv5(foldName(name), propertyId)
}

export function optionColor(name: string): string {
  return PALETTE[fnv1a(encoder.encode(foldName(name))) % PALETTE.length]!
}

/** Two devices may create the same name offline; the later one becomes "Name (2)" (SPEC 4.1). */
export function deduplicated(name: string, taken: Set<string>, maxLength: number): string {
  if (!taken.has(foldName(name))) return name
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`
    const candidate = name.slice(0, maxLength - suffix.length) + suffix
    if (!taken.has(foldName(candidate))) return candidate
  }
}
