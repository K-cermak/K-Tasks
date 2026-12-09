import { afterEach, describe, expect, it } from 'vitest'
import { applyLocale, applyTimeFormat, i18n, matchLocale, pluralIndex, textIn } from './i18n'
import { locales } from './locales'

const afternoon = new Date(2026, 0, 5, 13, 5)
const locale = (code: string) => locales.find((l) => l.code === code)!

describe('applyTimeFormat', () => {
  afterEach(() => applyTimeFormat('24h'))

  it('uses a 24-hour clock by default, also in English', () => {
    expect(i18n.global.d(afternoon, 'time')).toBe('13:05')
  })

  it('switches to a 12-hour clock and back', () => {
    applyTimeFormat('12h')
    expect(i18n.global.d(afternoon, 'time')).toMatch(/^1:05\sPM$/)
    applyTimeFormat(undefined)
    expect(i18n.global.d(afternoon, 'time')).toBe('13:05')
  })
})

describe('matchLocale', () => {
  it('takes the first preferred language the app has', () => {
    expect(matchLocale(['tlh', 'de-AT', 'fr'])).toBe('de')
    expect(matchLocale(['cs-CZ'])).toBe('cs')
  })

  it('matches Chinese and Portuguese by script and region', () => {
    expect(matchLocale(['zh-CN'])).toBe('zh-Hans')
    expect(matchLocale(['zh'])).toBe('zh-Hans')
    expect(matchLocale(['zh-TW'])).toBe('zh-Hant')
    expect(matchLocale(['zh-HK'])).toBe('zh-Hant')
    expect(matchLocale(['pt'])).toBe('pt-BR')
    expect(matchLocale(['pt-PT'])).toBe('pt-PT')
    expect(matchLocale(['pt-br'])).toBe('pt-BR')
  })

  it('takes Bokmål for Norwegian', () => {
    expect(matchLocale(['no'])).toBe('nb')
    expect(matchLocale(['nn-NO'])).toBe('nb')
  })

  it('falls back to English', () => {
    expect(matchLocale([])).toBe('en')
    expect(matchLocale(['tlh', 'not a tag'])).toBe('en')
  })
})

describe('pluralIndex', () => {
  it('picks Czech forms for one, few and other', () => {
    expect([1, 2, 4, 5, 0, 22].map((n) => pluralIndex(locale('cs'), n, 3))).toEqual([
      0, 1, 1, 2, 2, 2,
    ])
  })

  it('picks Russian forms for one, few and many', () => {
    expect([1, 21, 3, 22, 5, 11, 0].map((n) => pluralIndex(locale('ru'), n, 3))).toEqual([
      0, 0, 1, 1, 2, 2, 2,
    ])
  })

  it('uses the single form of languages without plurals', () => {
    expect(pluralIndex(locale('ja'), 5, 1)).toBe(0)
  })

  it('falls back to other for a category the list leaves out', () => {
    expect(pluralIndex(locale('fr'), 1_000_000, 2)).toBe(1)
  })

  it('never picks a form the message does not have', () => {
    expect(pluralIndex(locale('ar'), 100, 2)).toBe(1)
  })
})

describe('applyLocale', () => {
  afterEach(() => applyLocale('en'))

  it('loads a language, plural forms included, and sets lang and dir', async () => {
    await applyLocale('cs')
    expect(i18n.global.locale.value).toBe('cs')
    expect(document.documentElement.lang).toBe('cs')
    expect(i18n.global.t('sync.unsent', { count: 3 }, 3)).toMatch(/^3 /)
    await applyLocale('ar')
    expect(document.documentElement.dir).toBe('rtl')
    await applyLocale('en')
    expect(document.documentElement.dir).toBe('ltr')
  })

  it('follows the device for "system" and unknown codes', async () => {
    const languages = Object.getOwnPropertyDescriptor(Navigator.prototype, 'languages')!
    Object.defineProperty(navigator, 'languages', { value: ['de-DE'], configurable: true })
    try {
      await applyLocale('system')
      expect(i18n.global.locale.value).toBe('de')
      await applyLocale('xx')
      expect(i18n.global.locale.value).toBe('de')
    } finally {
      Object.defineProperty(Navigator.prototype, 'languages', languages)
      delete (navigator as unknown as Record<string, unknown>).languages
    }
  })
})

describe('textIn', () => {
  it('gives a text in another language without switching the interface', async () => {
    await applyLocale('en')
    expect(await textIn('cs', 'conversion.yes')).toBe('Ano')
    expect(i18n.global.locale.value).toBe('en')
    expect(await textIn('xx', 'conversion.yes')).toBe('Yes')
  })
})
