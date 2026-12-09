/**
 * The built-in dataset templates (SPEC 8.2). A template names its properties, options and view by
 * keys; `plan` turns it into a DatasetPlan in the interface language, which db/datasets.ts writes.
 */
import type { PaletteColor } from '@/palette'
import type { DatasetPlan, PlannedProperty } from '@/db/datasets'

type Group = 'todo' | 'progress' | 'done'

interface TemplateOption {
  key: string
  color: PaletteColor
  group?: Group
}

interface TemplateProperty {
  key: string
  type: string
  config?: Record<string, unknown>
  options?: TemplateOption[]
  role?: 'done' | 'due'
  /** Left off the second line and the columns of the view. */
  hidden?: boolean
}

export interface Template {
  key: string
  icon: string
  color: PaletteColor
  properties: TemplateProperty[]
  layout: 'list' | 'table' | 'board' | 'gallery'
  /** The property the view groups by: by option, or for a board its columns. */
  group?: string
  calcs?: Record<string, string>
}

const done: TemplateProperty = { key: 'done', type: 'checkbox', role: 'done', hidden: true }
const bought: TemplateProperty = { ...done, key: 'bought' }
const due: TemplateProperty = { key: 'due', type: 'date', role: 'due' }
const rating: TemplateProperty = { key: 'rating', type: 'rating' }
const priority: TemplateProperty = {
  key: 'priority',
  type: 'select',
  options: [
    { key: 'high', color: 'red' },
    { key: 'medium', color: 'amber' },
    { key: 'low', color: 'graphite' },
  ],
}
const status = (todo: string, progress: string, finished: string): TemplateProperty => ({
  key: 'status',
  type: 'status',
  role: 'done',
  options: [
    { key: todo, color: 'graphite', group: 'todo' },
    { key: progress, color: 'blue', group: 'progress' },
    { key: finished, color: 'green', group: 'done' },
  ],
})

export const TEMPLATES: Template[] = [
  {
    key: 'tasks',
    icon: 'list-checks',
    color: 'blue',
    properties: [done, due],
    layout: 'list',
  },
  {
    key: 'tasksPriority',
    icon: 'flag',
    color: 'red',
    properties: [done, due, priority, { key: 'tags', type: 'multi' }],
    layout: 'list',
  },
  {
    key: 'shopping',
    icon: 'shopping-cart',
    color: 'green',
    properties: [bought, { key: 'quantity', type: 'text' }, { key: 'shop', type: 'select' }],
    layout: 'list',
    group: 'shop',
  },
  {
    key: 'books',
    icon: 'book-open',
    color: 'violet',
    properties: [
      status('wantToRead', 'reading', 'read'),
      { key: 'author', type: 'text' },
      rating,
      { key: 'finished', type: 'date' },
      { key: 'genre', type: 'multi' },
      { key: 'pages', type: 'number' },
    ],
    layout: 'table',
    group: 'status',
  },
  {
    key: 'films',
    icon: 'film',
    color: 'pink',
    properties: [
      status('wantToWatch', 'watching', 'watched'),
      {
        key: 'type',
        type: 'select',
        options: [
          { key: 'film', color: 'indigo' },
          { key: 'series', color: 'teal' },
        ],
      },
      rating,
      { key: 'year', type: 'number', config: { grouping: false } },
      { key: 'genre', type: 'multi' },
    ],
    layout: 'gallery',
  },
  {
    key: 'wishlist',
    icon: 'gift',
    color: 'red',
    properties: [
      bought,
      { key: 'price', type: 'number', config: { format: 'currency' } },
      { key: 'link', type: 'url' },
      { key: 'for', type: 'select' },
    ],
    layout: 'table',
    calcs: { price: 'sum' },
  },
  {
    key: 'recipes',
    icon: 'chef-hat',
    color: 'teal',
    properties: [
      { key: 'category', type: 'select' },
      { key: 'time', type: 'number', config: { unit: 'minutes' } },
      rating,
      { key: 'source', type: 'url' },
      { key: 'tags', type: 'multi' },
    ],
    layout: 'gallery',
  },
  {
    key: 'project',
    icon: 'rocket',
    color: 'indigo',
    properties: [status('notStarted', 'inProgress', 'done'), due, priority],
    layout: 'board',
    group: 'status',
  },
  { key: 'blank', icon: 'square-dashed', color: 'graphite', properties: [], layout: 'table' },
]

// The currency of a region, where it is not the euro (ISO 3166 to ISO 4217).
const CURRENCIES: Record<string, string> = {
  AE: 'AED',
  AU: 'AUD',
  BG: 'BGN',
  BR: 'BRL',
  CA: 'CAD',
  CH: 'CHF',
  CN: 'CNY',
  CZ: 'CZK',
  DK: 'DKK',
  GB: 'GBP',
  HK: 'HKD',
  HU: 'HUF',
  ID: 'IDR',
  IL: 'ILS',
  IN: 'INR',
  IR: 'IRR',
  IS: 'ISK',
  JP: 'JPY',
  KR: 'KRW',
  MX: 'MXN',
  NO: 'NOK',
  NZ: 'NZD',
  PL: 'PLN',
  RO: 'RON',
  RS: 'RSD',
  RU: 'RUB',
  SA: 'SAR',
  SE: 'SEK',
  SG: 'SGD',
  TH: 'THB',
  TR: 'TRY',
  TW: 'TWD',
  UA: 'UAH',
  US: 'USD',
  VN: 'VND',
  ZA: 'ZAR',
}

/** The currency of the region of a locale such as "cs-CZ", or EUR (SPEC 8.2). */
export function currencyFor(locale: string): string {
  try {
    const region = new Intl.Locale(locale).maximize().region
    return (region && CURRENCIES[region]) ?? 'EUR'
  } catch {
    return 'EUR'
  }
}

/** The texts a template needs, from the locale files. */
export interface TemplateTexts {
  name: (template: string) => string
  property: (key: string) => string
  option: (key: string) => string
  minutes: string
}

/** A template as rows to write, named in the interface language. */
export function plan(template: Template, texts: TemplateTexts, currency: string): DatasetPlan {
  const properties: PlannedProperty[] = template.properties.map((p) => {
    const config = { ...p.config }
    if (config.format === 'currency') config.currency = currency
    if (config.unit === 'minutes') config.unit = texts.minutes
    return {
      ref: p.key,
      name: texts.property(p.key),
      type: p.type,
      config,
      options: (p.options ?? []).map((o) => ({
        name: texts.option(o.key),
        color: o.color,
        group: o.group ?? null,
      })),
      role: p.role ?? null,
    }
  })
  const visible = template.properties.filter((p) => !p.hidden).map((p) => p.key)
  return {
    properties,
    view: {
      layout: template.layout,
      group: template.group
        ? { prop: template.group, by: 'option', hide_empty: false, hidden: [] }
        : null,
      props: visible.map((id) => ({ id, width: null })),
      calcs: template.calcs ?? {},
    },
  }
}
