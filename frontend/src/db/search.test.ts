import { describe, expect, it } from 'vitest'
import { fold, matches } from './search'

describe('search folding', () => {
  it('ignores case and diacritics', () => {
    expect(fold('Černý KŮŇ Žluťoučký')).toBe('cerny kun zlutoucky')
    expect(matches(fold('Pan Černý'), 'cerny')).toBe(true)
    expect(matches(fold('Pan Černý'), 'ČERNÝ pan')).toBe(true)
    expect(matches(fold('Pan Černý'), 'cerny bily')).toBe(false)
    expect(matches(fold('anything'), '   ')).toBe(false)
  })
})
