import { beforeAll, describe, expect, it } from 'vitest'
import { ICONS, ICON_CATEGORIES, allIcons, iconFor, loadIcons, type IconCategory } from './icons'
import { searchIcons } from './iconSearch'
import { TEMPLATES } from './templates'

const names = (over: Partial<Record<IconCategory, string>> = {}) =>
  ({ ...Object.fromEntries(ICON_CATEGORIES.map((c) => [c, c])), ...over }) as Record<
    IconCategory,
    string
  >
const search = (query: string, over = {}) =>
  searchIcons(allIcons.value!.values(), query, names(over)).map((icon) => icon.key)

describe('the icon set', () => {
  it('shows an empty place while it loads and the icon after', async () => {
    const before = iconFor('alarm-clock')
    expect(before).not.toBe(ICONS['list-checks'])
    await loadIcons()
    expect(iconFor('alarm-clock')).toBe(allIcons.value!.get('alarm-clock')!.component)
    expect(iconFor('alarm-clock')).not.toBe(before)
    expect(iconFor('from-a-newer-version')).toBe(ICONS['list-checks'])
    expect(iconFor('', 'layout-dashboard')).toBe(ICONS['layout-dashboard'])
  })

  it('has the basic icons, keys the server accepts and only known categories', () => {
    for (const key of Object.keys(ICONS)) expect(allIcons.value!.has(key), key).toBe(true)
    for (const template of TEMPLATES) expect(ICONS[template.icon], template.key).toBeDefined()
    for (const { key, categories } of allIcons.value!.values()) {
      expect(key).toMatch(/^[a-z0-9-]{1,64}$/)
      expect(categories.length, key).toBeGreaterThan(0)
      for (const category of categories) expect(ICON_CATEGORIES, key).toContain(category)
    }
  })
})

describe('searchIcons', () => {
  beforeAll(loadIcons)

  it('finds by the start of a word in the name, then by keyword', () => {
    const found = search('car')
    expect(found).toContain('car-front')
    expect(found).not.toContain('scan')
    expect(search('vehicle')).toContain('car')
    expect(found.indexOf('car')).toBeLessThan(
      found.findIndex((key) => !key.split('-').some((word) => word.startsWith('car'))),
    )
  })

  it('needs every word of the query', () => {
    expect(search('book open')).toContain('book-open')
    expect(search('book open')).not.toContain('book')
  })

  it('finds by a translated category, without case or diacritics', () => {
    expect(search('JIDLO', { food: 'Jídlo a pití' })).toContain('pizza')
    expect(search('饮食', { food: '美食饮食' })).toContain('pizza')
  })

  it('finds nothing for an empty query or a word it does not know', () => {
    expect(search('  ')).toEqual([])
    expect(search('kniha')).toEqual([])
  })
})
