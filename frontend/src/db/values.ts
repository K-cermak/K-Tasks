/**
 * Property values: what is valid for a type, and the conversions between types (SPEC 4.3, 5.2,
 * 5.5). The twin of backend/app/services/merge/values.py; both read shared/fixtures/conversions.json.
 */

export type PropertyType =
  | 'text'
  | 'number'
  | 'checkbox'
  | 'date'
  | 'select'
  | 'multi'
  | 'status'
  | 'rating'
  | 'url'
  | 'email'
  | 'phone'
  | 'created'
  | 'edited'
  | 'completed'

export const OPTION_TYPES: ReadonlySet<string> = new Set(['select', 'multi', 'status'])
export const READ_ONLY: ReadonlySet<string> = new Set(['created', 'edited', 'completed'])
const MAX_TEXT = 10_000
export const MAX_MULTI = 100
const TRUTHY = new Set(['true', 'yes', '1', 'x'])

/** The value does not survive; the item has no value for the property afterwards. */
export const DROP: unique symbol = Symbol('drop')
export type Converted = unknown

export interface DateValue {
  start: string
  end?: string
}

export interface OptionInfo {
  id: string
  name: string
  position: string
  group: string | null
  color: string
}

/** The options of the property a value is converted into. */
export interface OptionSink {
  readonly options: Map<string, OptionInfo>
  /** The ID of the option with this name, created if missing (deterministically). */
  optionFor(name: string, group: string | null): string
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/
// One host character is enough: with `+` it would overlap with \S*, and a long string that does not
// match would take quadratic time.
const URL_PATTERN = /^https?:\/\/[^\s/?#]\S*$/
const EMAIL = /^[^\s@]+@[^\s@]+$/
const PHONE = /^[0-9 +\-().\/]+$/
const NUMBER = /^[+-]?[0-9]+([.,][0-9]+)?$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const TEXTUAL: ReadonlySet<string> = new Set(['text', 'url', 'email', 'phone'])

function validDateText(value: unknown): value is string {
  if (typeof value !== 'string' || !(DATE.test(value) || DATE_TIME.test(value))) return false
  const [y, m, d] = value.slice(0, 10).split('-').map(Number) as [number, number, number]
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    return false
  }
  if (value.length === 10) return true
  const hours = Number(value.slice(11, 13))
  const minutes = Number(value.slice(14, 16))
  return hours < 24 && minutes < 60
}

export const validUrl = (text: string) => text.length <= 2048 && URL_PATTERN.test(text)
export const validEmail = (text: string) => text.length <= 320 && EMAIL.test(text)
export const validPhone = (text: string) =>
  text.length <= 64 && PHONE.test(text) && /[0-9]/.test(text)

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Whether a value has the shape of the type, before its content is checked. */
export function fits(type: string, raw: unknown): boolean {
  switch (type) {
    case 'text':
    case 'url':
    case 'email':
    case 'phone':
    case 'select':
    case 'status':
      return typeof raw === 'string'
    case 'number':
      return asNumber(raw) !== null
    case 'rating':
      return Number.isInteger(raw)
    case 'checkbox':
      return typeof raw === 'boolean'
    case 'date':
      return isPlainObject(raw) && 'start' in raw
    case 'multi':
      return Array.isArray(raw)
    default:
      return false
  }
}

/** The type a value of the wrong shape is read as before it is coerced (SPEC 5.2). */
export function suggestedType(raw: unknown): string | null {
  if (typeof raw === 'boolean') return 'checkbox'
  if (typeof raw === 'string') return 'text'
  if (asNumber(raw) !== null) return 'number'
  if (isPlainObject(raw) && 'start' in raw) return 'date'
  if (Array.isArray(raw)) return 'multi'
  return null
}

function checkDate(raw: Record<string, unknown>, config: Record<string, unknown>): unknown {
  if (Object.keys(raw).some((k) => k !== 'start' && k !== 'end') || !validDateText(raw.start)) {
    return DROP
  }
  const end = raw.end
  if (end === undefined || end === null) return { start: raw.start }
  if (!config.range || !validDateText(end)) return DROP
  if (end.length !== raw.start.length || end < raw.start) return DROP
  return { start: raw.start, end }
}

/** A value of the right shape as stored, or DROP when its content is not valid (SPEC 4.3). */
export function normalize(
  type: string,
  config: Record<string, unknown>,
  raw: unknown,
  options: Map<string, OptionInfo>,
): unknown {
  switch (type) {
    case 'text':
      return (raw as string).length <= MAX_TEXT ? raw : DROP
    case 'number':
      return asNumber(raw)
    case 'checkbox':
      return raw
    case 'rating':
      return (raw as number) >= 1 && (raw as number) <= 5 ? raw : DROP
    case 'date':
      return checkDate(raw as Record<string, unknown>, config)
    case 'select':
    case 'status':
      return options.has(raw as string) ? raw : DROP
    case 'multi': {
      const ids: string[] = []
      for (const value of raw as unknown[]) {
        if (typeof value === 'string' && options.has(value) && !ids.includes(value)) ids.push(value)
      }
      return ids.length ? ids.slice(0, MAX_MULTI) : DROP
    }
    case 'url':
      return validUrl(raw as string) ? raw : DROP
    case 'email':
      return validEmail(raw as string) ? raw : DROP
    case 'phone':
      return validPhone(raw as string) ? raw : DROP
    default:
      return DROP
  }
}

/** Plain decimal notation with the shortest digits that read back as the same number. */
export function numberText(value: number): string {
  const shortest = String(value)
  if (!/e/i.test(shortest)) return shortest
  const [mantissa, exponentText] = shortest.toLowerCase().split('e') as [string, string]
  const exponent = Number(exponentText)
  const negative = mantissa.startsWith('-')
  const digits = mantissa.replace('-', '').replace('.', '')
  const point = mantissa.replace('-', '').indexOf('.')
  const intLength = (point === -1 ? digits.length : point) + exponent
  let text: string
  if (intLength <= 0) text = '0.' + '0'.repeat(-intLength) + digits
  else if (intLength >= digits.length) text = digits + '0'.repeat(intLength - digits.length)
  else text = digits.slice(0, intLength) + '.' + digits.slice(intLength)
  return (negative ? '-' : '') + text
}

function byPosition(a: OptionInfo, b: OptionInfo): number {
  return a.position < b.position ? -1 : a.position > b.position ? 1 : a.id < b.id ? -1 : 1
}

/** What a value reads as, for a conversion to text (SPEC 5.5). */
export function displayText(
  type: string,
  value: unknown,
  options: Map<string, OptionInfo>,
): string {
  switch (type) {
    case 'text':
    case 'url':
    case 'email':
    case 'phone':
      return value as string
    case 'number':
      return numberText(value as number)
    case 'checkbox':
      return value ? 'true' : 'false'
    case 'rating':
      return String(value)
    case 'date': {
      const date = value as DateValue
      return date.end ? `${date.start}/${date.end}` : date.start
    }
    case 'select':
    case 'status':
      return options.get(value as string)?.name ?? ''
    case 'multi':
      return (value as string[])
        .flatMap((id) => options.get(id) ?? [])
        .sort(byPosition)
        .map((o) => o.name)
        .join(', ')
    default:
      return ''
  }
}

export function parseNumber(text: string): number | null {
  const compact = text.replace(/\s+/gu, '')
  if (!NUMBER.test(compact)) return null
  return asNumber(Number(compact.replace(',', '.')))
}

function fromText(text: string, target: string, sink: OptionSink): unknown {
  const trimmed = text.trim()
  switch (target) {
    case 'number':
      return parseNumber(text) ?? DROP
    case 'select':
    case 'status':
      return trimmed ? sink.optionFor(trimmed, target === 'status' ? 'todo' : null) : DROP
    case 'multi': {
      const ids: string[] = []
      for (const part of text.split(',')) {
        const name = part.trim()
        if (!name) continue
        const id = sink.optionFor(name, null)
        if (!ids.includes(id)) ids.push(id)
      }
      return ids.length ? ids.slice(0, MAX_MULTI) : DROP
    }
    case 'checkbox':
      return TRUTHY.has(trimmed.toLowerCase())
    case 'date':
      return validDateText(trimmed) ? { start: trimmed } : DROP
    case 'url':
      return validUrl(trimmed) ? trimmed : DROP
    case 'email':
      return validEmail(trimmed) ? trimmed : DROP
    case 'phone':
      return validPhone(trimmed) ? trimmed : DROP
    default:
      return DROP
  }
}

/**
 * A valid value of the source type as a value of the target type, or DROP (SPEC 5.5).
 * `yes` is the name of the option a checked checkbox becomes, in the account's language.
 */
export function convert(
  value: unknown,
  source: string,
  target: string,
  sourceOptions: Map<string, OptionInfo>,
  sink: OptionSink,
  yes: string,
): unknown {
  if (source === target) return value
  if (target === 'text') {
    const text = displayText(source, value, sourceOptions)
    return text ? text.slice(0, MAX_TEXT) : DROP
  }
  if (source === 'text') return fromText(value as string, target, sink)
  const optionSource = source === 'select' || source === 'status'
  if (optionSource && (target === 'select' || target === 'status')) {
    return sink.options.has(value as string) ? value : DROP
  }
  if (optionSource && target === 'multi') {
    return sink.options.has(value as string) ? [value] : DROP
  }
  if (source === 'multi' && (target === 'select' || target === 'status')) {
    const chosen = (value as string[]).flatMap((id) => sourceOptions.get(id) ?? []).sort(byPosition)
    const first = chosen[0]
    return first && sink.options.has(first.id) ? first.id : DROP
  }
  if (source === 'number' && target === 'rating') {
    const rounded = Math.floor((value as number) + 0.5)
    return rounded <= 0 ? DROP : Math.min(rounded, 5)
  }
  if (source === 'rating' && target === 'number') return value
  if (source === 'checkbox' && OPTION_TYPES.has(target)) {
    if (!value) return DROP
    const option = sink.optionFor(yes, target === 'status' ? 'todo' : null)
    return target === 'multi' ? [option] : option
  }
  return DROP
}

/**
 * A written value as stored for the property: checked, converted from the type its shape suggests
 * when it does not fit, or DROP (SPEC 5.2). `retired` holds the IDs of the property's options, live
 * or tombstoned, which a text property never stores as text.
 */
export function coerce(
  type: string,
  config: Record<string, unknown>,
  raw: unknown,
  sink: OptionSink,
  yes: string,
  retired: ReadonlySet<string> = new Set(),
): unknown {
  if (typeof raw === 'string') {
    if ((type === 'select' || type === 'status') && !UUID.test(raw)) {
      const converted = convert(raw, 'text', type, sink.options, sink, yes)
      return converted === DROP ? DROP : normalize(type, config, converted, sink.options)
    }
    if (TEXTUAL.has(type) && retired.has(raw)) return DROP
  }
  if (fits(type, raw)) return normalize(type, config, raw, sink.options)
  const source = suggestedType(raw)
  if (source === null) return DROP
  const valid = fits(source, raw) ? normalize(source, { range: true }, raw, sink.options) : DROP
  if (valid === DROP) return DROP
  const converted = convert(valid, source, type, sink.options, sink, yes)
  if (converted === DROP) return DROP
  return normalize(type, config, converted, sink.options)
}
