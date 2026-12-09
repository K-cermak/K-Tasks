import { describe, expect, it } from 'vitest'
import { milliseconds } from './useCardMorph'

describe('milliseconds', () => {
  it('reads both units, as the minified build writes seconds', () => {
    expect(milliseconds('210ms')).toBe(210)
    expect(milliseconds(' .21s')).toBe(210)
    expect(milliseconds('0.3s')).toBe(300)
  })

  it('returns null for anything else', () => {
    expect(milliseconds('')).toBeNull()
    expect(milliseconds('fast')).toBeNull()
  })
})
