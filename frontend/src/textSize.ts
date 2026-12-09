import { ref } from 'vue'
import { getMeta, setDeviceSettings, type DeviceSettings } from '@/db/meta'
import { db } from '@/db/schema'

/** The device setting "Text size" (SPEC 9, Settings); m is the default. */
export const textSizes = ['s', 'm', 'l', 'xl'] as const

export type TextSize = (typeof textSizes)[number]

const STORAGE_KEY = 'textSize'

/**
 * How much larger than the default the type unit is (--type in tokens.css), from this setting and
 * on iOS from the system's text size. The masonry widens its columns by it, so cards keep about as
 * many words per line.
 */
export const typeScale = ref(1)

export function parseTextSize(value: unknown): TextSize | null {
  return textSizes.find((size) => size === value) ?? null
}

/** Reads the type unit back from the page, as iOS decides part of it. */
export function measureType(): void {
  const probe = document.createElement('div')
  probe.style.cssText = 'position: absolute; visibility: hidden; width: var(--type)'
  document.body.append(probe)
  typeScale.value = probe.getBoundingClientRect().width / 16 || 1
  probe.remove()
}

export function applyTextSize(size: TextSize, root: HTMLElement = document.documentElement): void {
  if (size === 'm') delete root.dataset.textSize
  else root.dataset.textSize = size
  if (document.body) measureType()
}

/**
 * The setting lives in IndexedDB with the other device settings, which is asynchronous; a copy in
 * localStorage lets the first paint already use it, as with the theme.
 */
export function rememberedTextSize(): TextSize {
  try {
    return parseTextSize(localStorage.getItem(STORAGE_KEY)) ?? 'm'
  } catch {
    return 'm'
  }
}

export async function setTextSize(size: TextSize): Promise<void> {
  applyTextSize(size)
  try {
    localStorage.setItem(STORAGE_KEY, size)
  } catch {
    // Without storage the stored setting still applies, a moment after the first paint.
  }
  await setDeviceSettings(db, { textSize: size })
}

/** Applies the stored setting and keeps the type unit measured while the app runs. */
export async function startTextSize(): Promise<void> {
  measureType()
  // iOS changes its text size in the Settings app, so while this one is in the background.
  document.addEventListener('visibilitychange', measureType)
  window.addEventListener('resize', measureType)
  const stored = parseTextSize((await getMeta<Partial<DeviceSettings>>(db, 'device'))?.textSize)
  if (stored && stored !== rememberedTextSize()) await setTextSize(stored)
}
