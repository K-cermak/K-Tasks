import { describe, expect, it } from 'vitest'
import fixtures from '../../../shared/fixtures/conversions.json'
import { PALETTE } from '@/palette'
import { deduplicated, foldName, optionColor, optionId } from './names'
import { DROP, coerce, convert, normalize, numberText, type OptionInfo } from './values'

const PID = fixtures.property_id

interface Case {
  from: string
  to: string
  value: unknown
  expect: unknown
  options?: { name: string; position: string; group: string | null; color: string }[]
  created?: { name: string; group: string | null }[]
}

/** The options of the converted property, creating missing ones as the merge service does. */
class Sink {
  options: Map<string, OptionInfo>
  created: { name: string; group: string | null }[] = []
  constructor(listed: Map<string, OptionInfo>) {
    this.options = new Map(listed)
  }
  optionFor(name: string, group: string | null): string {
    for (const option of this.options.values())
      if (foldName(option.name) === foldName(name)) return option.id
    const id = optionId(PID, name)
    this.options.set(id, { id, name: name.trim(), position: '', group, color: optionColor(name) })
    this.created.push({ name: name.trim(), group })
    return id
  }
}

function resolve(value: unknown, ids: Map<string, string>): unknown {
  if (typeof value === 'string' && value.startsWith('@')) {
    const name = value.slice(1)
    return ids.get(name) ?? optionId(PID, name)
  }
  if (Array.isArray(value)) return value.map((v) => resolve(v, ids))
  return value
}

describe('shared vectors', () => {
  it('lists the palette in the same order', () => {
    expect([...PALETTE]).toEqual(fixtures.palette)
  })

  it.each(fixtures.names)('folds $name into its ID and colour', (c) => {
    expect(foldName(c.name)).toBe(c.fold)
    expect(optionId(PID, c.name)).toBe(c.option_id)
    expect(optionColor(c.name)).toBe(c.color)
  })

  it.each(fixtures.conversions as Case[])('converts $from to $to: $value', (c) => {
    const listed = new Map<string, OptionInfo>(
      (c.options ?? []).map((o) => [`listed-${o.name}`, { id: `listed-${o.name}`, ...o }]),
    )
    const ids = new Map([...listed.values()].map((o) => [o.name, o.id]))
    const sink = new Sink(listed)
    let converted = convert(resolve(c.value, ids), c.from, c.to, listed, sink, fixtures.yes)
    if (converted !== DROP) converted = normalize(c.to, {}, converted, sink.options)
    expect(converted === DROP ? null : converted).toEqual(resolve(c.expect, ids))
    if (c.created) expect(sink.created).toEqual(c.created)
  })
})

describe('coercions', () => {
  it.each(fixtures.coercions as (Case & { type: string; retired?: string[] })[])(
    'reads $value written to a $type property',
    (c) => {
      const listed = new Map<string, OptionInfo>(
        (c.options ?? []).map((o) => [`listed-${o.name}`, { id: `listed-${o.name}`, ...o }]),
      )
      const ids = new Map([...listed.values()].map((o) => [o.name, o.id]))
      const sink = new Sink(listed)
      const value = coerce(c.type, {}, c.value, sink, fixtures.yes, new Set(c.retired ?? []))
      expect(value === DROP ? null : value).toEqual(resolve(c.expect, ids))
      if (c.created) expect(sink.created).toEqual(c.created)
    },
  )
})

describe('values', () => {
  it('writes numbers without exponents', () => {
    expect(numberText(1e21)).toBe('1000000000000000000000')
    expect(numberText(-1.5e-10)).toBe('-0.00000000015')
    expect(numberText(5)).toBe('5')
  })

  it('reads a value of another shape as the type it suggests', () => {
    const sink = new Sink(new Map())
    expect(coerce('number', {}, '1 234,5', sink, 'Yes')).toBe(1234.5)
    expect(coerce('text', {}, true, sink, 'Yes')).toBe('true')
    expect(coerce('select', {}, true, sink, 'Ano')).toBe(optionId(PID, 'Ano'))
    expect(coerce('number', {}, 'nope', sink, 'Yes')).toBe(DROP)
  })

  it('keeps names unique', () => {
    expect(deduplicated('status', new Set([foldName('Status'), foldName('Status (2)')]), 100)).toBe(
      'status (3)',
    )
  })
})
