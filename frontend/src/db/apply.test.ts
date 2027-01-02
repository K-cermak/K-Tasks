import { describe, expect, it } from 'vitest'
import type { components } from '@/api/schema'
import { applyChanges } from './apply'
import { getMeta } from './meta'
import { create, update } from './repo'
import { testDatabase } from './testing'

type Changes = components['schemas']['Changes']

function changes(partial: Partial<Changes>): Changes {
  return {
    datasets: [],
    properties: [],
    options: [],
    items: [],
    attachments: [],
    pages: [],
    rows: [],
    columns: [],
    blocks: [],
    ...partial,
  }
}

const VIEW = {
  layout: 'list',
  filter: null,
  sorts: [],
  group: null,
  props: [],
  calcs: {},
  show_done: true,
  done_last: true,
  freeze_title: true,
  show_count: true,
  card: { size: 'medium', cover: true },
}

function datasetRow(id: string, seq: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    seq,
    deleted: false,
    kind: 'dataset',
    name: 'Books',
    icon: 'book',
    color: 'blue',
    title_name: '',
    done_property_id: null,
    due_property_id: null,
    default_reminders: [],
    ...VIEW,
    position: 'a0',
    archived: false,
    trashed_at: null,
    created_at: 1,
    updated_at: 1,
    ...extra,
  }
}

function itemRow(id: string, seq: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    seq,
    deleted: false,
    dataset_id: 'ds',
    parent_id: null,
    title: 'Dune',
    body: { type: 'doc', content: [] },
    starred: false,
    values: {},
    completed_at: null,
    reminders: [],
    position: 'a0',
    trashed_at: null,
    conflict_of: null,
    created_at: 1,
    updated_at: 1,
    ...extra,
  }
}

const prop = (id: string, type: string, seq: number) => ({
  id,
  seq,
  deleted: false,
  dataset_id: 'ds',
  name: id,
  type,
  config: {},
  position: 'a0',
})

describe('applying pulled rows', () => {
  it('stores rows with their server version, derives local fields and moves the cursor', async () => {
    const db = testDatabase()
    await applyChanges(
      db,
      changes({
        datasets: [datasetRow('ds', 1, { done_property_id: 'status', due_property_id: 'due' })],
        properties: [prop('status', 'status', 2), prop('due', 'date', 3)],
        options: [
          {
            id: 'read',
            seq: 4,
            deleted: false,
            property_id: 'status',
            name: 'Read',
            color: 'green',
            group: 'done',
            position: 'a0',
          },
        ],
        items: [
          itemRow('dune', 5, {
            starred: true,
            values: { status: 'read', due: { start: '2026-12-24T10:00' } },
          }),
        ],
      }),
      5,
    )
    expect(await db.items.get('dune')).toMatchObject({
      serverSeq: 5,
      done: 1,
      star: 1,
      dueDate: '2026-12-24',
      searchText: 'dune\n\nread',
    })
    expect(await getMeta(db, 'cursor')).toBe(5)
    // A status option moving to another group changes whether items are done.
    await applyChanges(
      db,
      changes({
        options: [
          {
            id: 'read',
            seq: 6,
            deleted: false,
            property_id: 'status',
            name: 'Read',
            color: 'green',
            group: 'todo',
            position: 'a0',
          },
        ],
      }),
      6,
    )
    expect((await db.items.get('dune'))!.done).toBe(0)
  })

  it('keeps local values of fields and of item values with pending ops', async () => {
    const db = testDatabase()
    await applyChanges(
      db,
      changes({
        datasets: [datasetRow('ds', 1)],
        properties: [prop('a', 'text', 2), prop('b', 'text', 3)],
      }),
      3,
    )
    const id = await create(
      'item',
      { dataset_id: 'ds', position: 'a0', title: 'Mine', 'value:a': 'mine' },
      db,
    )
    await applyChanges(
      db,
      changes({
        items: [
          itemRow(id, 9, { title: 'Theirs', values: { a: 'theirs', b: 'theirs' }, starred: true }),
        ],
      }),
      9,
    )
    expect(await db.items.get(id)).toMatchObject({
      title: 'Mine',
      starred: true,
      values: { a: 'mine', b: 'theirs' },
      serverSeq: 9,
    })
  })

  it('removes a tombstoned row with the rows made here that belong to it', async () => {
    const db = testDatabase()
    await applyChanges(
      db,
      changes({ datasets: [datasetRow('ds', 1)], items: [itemRow('parent', 2)] }),
      2,
    )
    const sub = await create('item', { dataset_id: 'ds', position: 'a0', parent_id: 'parent' }, db)
    await applyChanges(db, changes({ datasets: [{ ...datasetRow('ds', 3), deleted: true }] }), 3)
    expect(await db.items.count()).toBe(0)
    expect(await db.outbox.filter((o) => o.entityId === sub).count()).toBe(0)
  })

  it('does not bring back a row with a pending purge', async () => {
    const db = testDatabase()
    await applyChanges(db, changes({ datasets: [datasetRow('ds', 1)] }), 1)
    await update('dataset', 'ds', { name: 'x' }, db)
    const { purge } = await import('./repo')
    await purge('dataset', 'ds', db)
    await applyChanges(db, changes({ datasets: [datasetRow('ds', 2, { name: 'Back?' })] }), 2)
    expect(await db.datasets.get('ds')).toBeUndefined()
  })
})
