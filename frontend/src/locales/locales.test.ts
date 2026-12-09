import { baseCompile } from '@intlify/message-compiler'
import { describe, expect, it } from 'vitest'
import { locales } from './index'

// Raw text rather than JSON imports, which the vue-i18n plugin compiles into functions.
const files = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('./*.json', { query: '?raw', import: 'default', eager: true }),
  ).map(([path, text]) => [path.slice(2, -5), JSON.parse(text) as Messages]),
)

type Messages = { [key: string]: string | Messages }

function flatten(messages: Messages, prefix = ''): Record<string, string> {
  return Object.fromEntries(
    Object.entries(messages).flatMap(([key, value]) =>
      typeof value === 'string'
        ? [[`${prefix}${key}`, value]]
        : Object.entries(flatten(value, `${prefix}${key}.`)),
    ),
  )
}

const placeholders = (message: string) =>
  [...new Set([...message.matchAll(/\{(\w+)\}/g)].map((match) => match[1]))].sort()

const english = flatten(files.en ?? {})

describe('locales', () => {
  it('has a JSON file for every listed locale and no unlisted files', () => {
    expect(Object.keys(files).sort()).toEqual(locales.map((l) => l.code).sort())
  })

  it('lists each code once, sorted by English name', () => {
    const names = locales.map((l) => l.english)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')))
    expect(new Set(locales.map((l) => l.code)).size).toBe(locales.length)
  })

  it('has CLDR plural categories in CLDR order', () => {
    const order = ['zero', 'one', 'two', 'few', 'many', 'other']
    for (const { code, plurals } of locales) {
      const indices = plurals.map((category) => order.indexOf(category))
      expect(indices, code).toEqual([...indices].sort())
      expect(new Set(plurals).size, code).toBe(plurals.length)
    }
  })

  for (const { code, plurals } of locales) {
    describe(code, () => {
      const messages = flatten(files[code] ?? {})

      it('has the same keys as English', () => {
        expect(Object.keys(messages).sort()).toEqual(Object.keys(english).sort())
      })

      it('keeps the placeholders and plural forms of every message', () => {
        for (const [key, message] of Object.entries(messages)) {
          const source = english[key]
          if (source === undefined) continue
          expect(message.trim(), key).not.toBe('')
          expect(placeholders(message), key).toEqual(placeholders(source))
          const forms = message.split('|').length
          expect(forms, key).toBe(source.includes('|') ? plurals.length : 1)
        }
      })

      it('compiles every message', () => {
        for (const [key, message] of Object.entries(messages)) {
          const errors: string[] = []
          baseCompile(message, { onError: (error) => errors.push(error.message) })
          expect(errors, key).toEqual([])
        }
      })
    })
  }
})

// The server names the option a checked checkbox becomes (SPEC 5.5); both sides must agree.
const server = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('../../../backend/app/locales/*.json', {
      query: '?raw',
      import: 'default',
      eager: true,
    }),
  ).map(([path, text]) => [path.split('/').pop()!.replace('.json', ''), JSON.parse(text)]),
)

describe('texts shared with the server', () => {
  it.each(locales.map((l) => l.code))('%s says Yes like the server', (code) => {
    expect(server[code]?.conversion.yes).toBeTruthy()
    expect(flatten(files[code]!)['conversion.yes']).toBe(server[code].conversion.yes)
  })
})
