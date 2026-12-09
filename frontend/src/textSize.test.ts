import { afterEach, describe, expect, it } from 'vitest'
import { applyTextSize, parseTextSize, rememberedTextSize, setTextSize } from './textSize'
import { deviceSettings } from '@/db/meta'
import { db } from '@/db/schema'

afterEach(() => localStorage.clear())

describe('applyTextSize', () => {
  it('sets data-text-size for a size other than the default and removes it for the default', () => {
    const root = document.createElement('html')
    applyTextSize('xl', root)
    expect(root.dataset.textSize).toBe('xl')
    applyTextSize('m', root)
    expect(root.dataset.textSize).toBeUndefined()
  })
})

describe('parseTextSize', () => {
  it('accepts known sizes only', () => {
    expect(parseTextSize('l')).toBe('l')
    expect(parseTextSize('xxl')).toBeNull()
    expect(parseTextSize(null)).toBeNull()
  })
})

describe('setTextSize', () => {
  it('keeps the size with the device settings and a copy for the first paint', async () => {
    await setTextSize('s')
    expect(document.documentElement.dataset.textSize).toBe('s')
    expect(rememberedTextSize()).toBe('s')
    expect((await deviceSettings(db)).textSize).toBe('s')
    await setTextSize('m')
    expect(rememberedTextSize()).toBe('m')
  })
})
