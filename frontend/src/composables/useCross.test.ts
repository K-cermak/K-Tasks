import { describe, expect, it } from 'vitest'
import type { LocalDataset, LocalItem, LocalProperty } from '@/db/schema'
import { crossGroups, type CrossItem } from './useCross'

const due = { id: 'due', type: 'date' } as LocalProperty
const books = { id: 'b', name: 'Books' } as LocalDataset
const tasks = { id: 't', name: 'Tasks' } as LocalDataset
const entry = (title: string, start: string, dataset = tasks, end?: string): CrossItem => ({
  item: {
    id: title,
    title,
    dueDate: start.slice(0, 10),
    values: { due: { start, end } },
  } as unknown as LocalItem,
  dataset,
  due,
})
const labels = {
  overdue: 'Overdue',
  today: 'Today',
  day: (d: string) => `day ${d}`,
  month: (m: string) => `month ${m}`,
}

describe('Today, Upcoming and Starred groups', () => {
  it('puts overdue before today, in due order with times', () => {
    const groups = crossGroups(
      'today',
      [
        entry('later', '2026-12-10T18:00'),
        entry('old', '2026-12-01'),
        entry('early', '2026-12-10T08:00'),
      ],
      '2026-12-10',
      labels,
      [],
    )
    expect(groups.map((g) => [g.label, g.items.map((e) => e.item.title)])).toEqual([
      ['Overdue', ['old']],
      ['Today', ['early', 'later']],
    ])
  })

  it('keeps a range in Today until it has ended', () => {
    const groups = crossGroups(
      'today',
      [
        entry('ended', '2026-12-07', tasks, '2026-12-09'),
        entry('last day', '2026-12-08', tasks, '2026-12-10'),
        entry('under way', '2026-12-09', tasks, '2026-12-12'),
      ],
      '2026-12-10',
      labels,
      [],
    )
    expect(groups.map((g) => [g.label, g.items.map((e) => e.item.title)])).toEqual([
      ['Overdue', ['ended']],
      ['Today', ['last day', 'under way']],
    ])
  })

  it('shows the coming week by day and later dates by month', () => {
    const groups = crossGroups(
      'upcoming',
      [
        entry('a', '2026-12-11'),
        entry('b', '2026-12-17'),
        entry('c', '2026-12-18'),
        entry('d', '2027-01-05'),
      ],
      '2026-12-10',
      labels,
      [],
    )
    expect(groups.map((g) => g.label)).toEqual([
      'day 2026-12-11',
      'day 2026-12-17',
      'month 2026-12',
      'month 2027-01',
    ])
  })

  it('groups starred items by dataset in library order', () => {
    const groups = crossGroups(
      'starred',
      [entry('x', '', tasks), entry('y', '', books)],
      '2026-12-10',
      labels,
      ['b', 't'],
    )
    expect(groups.map((g) => g.label)).toEqual(['Books', 'Tasks'])
  })
})
