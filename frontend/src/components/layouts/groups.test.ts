import { describe, expect, it } from 'vitest'
import type { LocalOption, LocalProperty } from '@/db/schema'
import { groupLabel, groupValues } from './groups'

const status = { id: 's', type: 'status' } as LocalProperty
const tags = { id: 't', type: 'multi' } as LocalProperty
const done = { id: 'c', type: 'checkbox' } as LocalProperty
const due = { id: 'd', type: 'date' } as LocalProperty
const options = [
  { id: 'o1', property_id: 's', name: 'Doing', color: 'blue', group: 'progress' },
  { id: 'o2', property_id: 's', name: 'Done', color: 'green', group: 'done' },
] as LocalOption[]
const byId = new Map(options.map((o) => [o.id, o]))

describe('groups', () => {
  it('read as options, status groups, checkboxes, due buckets and periods', () => {
    const by = (b: string) => ({ prop: 'x', by: b }) as never
    expect(groupLabel('o1', by('option'), status, byId, '2026-12-10')).toEqual({
      name: 'Doing',
      color: 'blue',
    })
    expect(groupLabel('none', by('option'), status, byId, '2026-12-10').name).toBe('No value')
    expect(groupLabel('progress', by('status_group'), status, byId, '2026-12-10').name).toBe(
      'In progress',
    )
    expect(groupLabel('checked', by('option'), done, byId, '2026-12-10').name).toBe('Checked')
    expect(groupLabel('overdue', by('due'), due, byId, '2026-12-10').name).toBe('Overdue')
    expect(groupLabel('2026-12', by('month'), due, byId, '2026-12-10').name).toBe('December 2026')
    expect(groupLabel('2026-12-11', by('day'), due, byId, '2026-12-10').name).toBe('Tomorrow')
  })

  it('give a new item the value that puts it in the group', () => {
    expect(groupValues('o1', { prop: 's', by: 'option' }, status, options)).toEqual({ s: 'o1' })
    expect(groupValues('done', { prop: 's', by: 'status_group' }, status, options)).toEqual({
      s: 'o2',
    })
    expect(groupValues('o9', { prop: 't', by: 'option' }, tags, options)).toEqual({ t: ['o9'] })
    expect(groupValues('checked', { prop: 'c', by: 'option' }, done, options)).toEqual({ c: true })
    expect(groupValues('none', { prop: 's', by: 'option' }, status, options)).toEqual({})
    expect(groupValues('2026-12-24', { prop: 'd', by: 'day' }, due, options)).toEqual({
      d: { start: '2026-12-24' },
    })
  })
})
