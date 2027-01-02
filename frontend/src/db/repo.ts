/**
 * The one write path for synced data on this device (SPEC 2): each function changes the local rows,
 * applies the derived changes of SPEC 5.5 and records the op in the outbox, in one transaction.
 * Components never call the network for synced data.
 */
import { datasetContext, isDone, refreshDerived } from './derive'
import {
  convertProperty,
  moveItem,
  purgeDataset,
  purgeItem,
  purgeOption,
  purgePage,
  purgeProperty,
  uniqueName,
} from './derived'
import { applyChange, enqueuePurge, enqueueUpsert, isChange } from './outbox'
import { emptyDoc } from './richtext'
import { db as defaultDb, type AppDatabase, type Entity, type LocalItem } from './schema'

const VALUE = 'value:'
/** Changes to these do not count as editing the item (SPEC 4.1). */
const NOT_EDITS = new Set(['position', 'trashed_at', 'conflict_of'])
/** Purging these changes other rows too, so a refusal makes the device pull everything again. */
const DERIVED_PURGES = new Set<Entity>(['dataset', 'property', 'option', 'item', 'page'])

let yesWord = 'Yes'

/** The word a checked checkbox becomes when converted to options, in the account's language. */
export function setYesWord(word: string): void {
  yesWord = word
}

function viewDefaults() {
  return {
    layout: 'list',
    filter: null,
    sorts: [],
    group: null,
    props: [],
    calcs: {},
    show_done: true,
    done_last: true,
    freeze_title: true,
    card: { size: 'medium', cover: true },
  }
}

/** The values a new row starts with, as the server fills them in (schemas/sync.py). */
function defaults(entity: Entity, now: number): Record<string, unknown> {
  switch (entity) {
    case 'dataset':
      return {
        kind: 'dataset',
        name: '',
        icon: 'list-checks',
        color: 'graphite',
        title_name: '',
        done_property_id: null,
        due_property_id: null,
        default_reminders: [],
        show_count: true,
        ...viewDefaults(),
        position: '',
        archived: false,
        trashed_at: null,
        created_at: now,
        updated_at: now,
      }
    case 'property':
      return { dataset_id: '', name: 'Property', type: 'text', config: {}, position: '' }
    case 'option':
      return { property_id: '', name: 'Option', color: 'graphite', group: null, position: '' }
    case 'item':
      return {
        dataset_id: '',
        parent_id: null,
        title: '',
        body: emptyDoc(),
        starred: false,
        values: {},
        completed_at: null,
        reminders: [],
        position: '',
        trashed_at: null,
        conflict_of: null,
        created_at: now,
        updated_at: now,
      }
    case 'attachment':
      return {
        item_id: '',
        blob_hash: '',
        kind: 'image',
        mime: 'application/octet-stream',
        name: '',
        size: 0,
        width: null,
        height: null,
        position: '',
      }
    case 'page':
      return {
        name: '',
        icon: 'layout-dashboard',
        color: 'graphite',
        position: '',
        archived: false,
        trashed_at: null,
        created_at: now,
      }
    case 'row':
      return { page_id: '', position: '' }
    case 'column':
      return { row_id: '', width: 12, position: '' }
    case 'block':
      return {
        page_id: '',
        column_id: '',
        position: '',
        kind: 'text',
        height: null,
        dataset_id: null,
        ...viewDefaults(),
        text: '',
        body: { type: 'doc', content: [] },
        icon: '',
        color: 'graphite',
        style: 'line',
        screen: 'today',
        title: '',
        target: null,
        url: '',
        blob_hash: null,
        mime: null,
        image_width: null,
        image_height: null,
        caption: '',
        face: 'digital',
        seconds: false,
        zone: '',
        show_zone: true,
        place: null,
        forecast: false,
        unit: 'c',
        colored: false,
        show_header: true,
        date: '',
        precision: 'days',
        yearly: false,
        show_date: true,
        background: '',
        always_edit: false,
        calendars: [],
        days: 7,
        show_location: true,
        show_tags: true,
        only_tags: [],
      }
  }
}

/** The config a type starts with (SPEC 4.3). */
export function defaultConfig(type: string): Record<string, unknown> {
  if (type === 'number') {
    return {
      format: 'number',
      decimals: null,
      currency: 'EUR',
      unit: '',
      grouping: true,
      display: 'number',
      max: 100,
      show_number: true,
      color: 'graphite',
    }
  }
  return type === 'date' ? { range: false } : {}
}

function writeTables(db: AppDatabase) {
  return [...db.syncedTables, db.outbox]
}

/** Splits an op's fields into the row's own fields and item values. */
function split(fields: Record<string, unknown>) {
  const own: Record<string, unknown> = {}
  const values: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(fields)) {
    if (name.startsWith(VALUE)) values[name.slice(VALUE.length)] = value
    else own[name] = value
  }
  return { own, values }
}

function withValues(current: Record<string, unknown>, written: Record<string, unknown>) {
  const values = { ...current }
  for (const [id, value] of Object.entries(written)) {
    const next = isChange(value)
      ? applyChange((values[id] as string[] | undefined) ?? [], value)
      : value
    if (next === null || (Array.isArray(next) && next.length === 0)) delete values[id]
    else values[id] = next
  }
  return values
}

async function siblingsOf(db: AppDatabase, entity: Entity, row: Record<string, unknown>) {
  if (entity === 'property')
    return db.properties
      .where('dataset_id')
      .equals(row.dataset_id as string)
      .toArray()
  return db.options
    .where('property_id')
    .equals(row.property_id as string)
    .toArray()
}

/**
 * A dataset's default reminders, for an item that gets its first due date (SPEC 10); null when
 * nothing changes, as for an item that has reminders of its own.
 */
async function defaultReminders(
  db: AppDatabase,
  datasetId: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  reminders: unknown,
): Promise<unknown[] | null> {
  if (Array.isArray(reminders) && reminders.length) return null
  const dataset = await db.datasets.get(datasetId)
  const due = dataset?.due_property_id
  if (!dataset || !due || before[due] || !after[due] || !dataset.default_reminders.length)
    return null
  return dataset.default_reminders
}

/** Makes a row and returns its ID. Item values go in as `value:<property id>` fields. */
export async function create(
  entity: Entity,
  fields: Record<string, unknown>,
  db: AppDatabase = defaultDb,
  id: string = crypto.randomUUID(),
): Promise<string> {
  await db.transaction('rw', writeTables(db), async () => {
    const now = Date.now()
    const { own, values } = split(fields)
    const row: Record<string, unknown> = { ...defaults(entity, now), ...own, id, serverSeq: 0 }
    if (entity === 'property') {
      row.config = { ...defaultConfig(row.type as string), ...(row.config as object) }
    }
    if (entity === 'option') {
      const property = await db.properties.get(row.property_id as string)
      row.group = property?.type === 'status' ? (row.group ?? 'todo') : null
    }
    if (entity === 'property' || entity === 'option') {
      row.name = uniqueName(row.name as string, await siblingsOf(db, entity, row), id)
    }
    let sent = fields
    if (entity === 'item') {
      row.values = withValues({}, values)
      Object.assign(row, { searchText: '', done: 0, dueDate: '', star: 0 })
      const ctx = await datasetContext(db, row.dataset_id as string)
      if (!('completed_at' in own) && isDone(row as Pick<LocalItem, 'values'>, ctx)) {
        row.completed_at = now
        sent = { ...sent, completed_at: now }
      }
      const given = await defaultReminders(
        db,
        row.dataset_id as string,
        {},
        row.values as Record<string, unknown>,
        row.reminders,
      )
      if (given) row.reminders = (sent = { ...sent, reminders: given }).reminders
    }
    await db.syncedTable(entity).put(row as never)
    await enqueueUpsert(db, entity, id, sent, 0)
    await refreshAfter(db, entity, row)
  })
  return id
}

/** Changes fields of a row, with the derived changes a type change or a move brings. */
export async function update(
  entity: Entity,
  id: string,
  fields: Record<string, unknown>,
  db: AppDatabase = defaultDb,
): Promise<void> {
  await db.transaction('rw', writeTables(db), async () => {
    const row = (await db.syncedTable(entity).get(id)) as Record<string, unknown> | undefined
    if (!row) return
    const { own, values } = split(fields)
    const patch: Record<string, unknown> = { ...own }
    const sent = { ...fields }
    let derived = false
    if (entity === 'property' && 'type' in own && own.type !== row.type && !('config' in own)) {
      patch.config = defaultConfig(own.type as string)
    }
    if ((entity === 'property' || entity === 'option') && 'name' in own) {
      patch.name = uniqueName(own.name as string, await siblingsOf(db, entity, row), id)
    }
    const moving = entity === 'item' && 'dataset_id' in own && own.dataset_id !== row.dataset_id
    if (entity === 'item') {
      patch.values = withValues(row.values as Record<string, unknown>, values)
      if (Object.keys(fields).some((name) => !NOT_EDITS.has(name))) patch.updated_at = Date.now()
      // The client writes when an item became done, with the change that made it so (SPEC 4.1).
      if (!moving && !('completed_at' in own) && Object.keys(values).length) {
        const ctx = await datasetContext(db, row.dataset_id as string)
        const was = isDone(row as Pick<LocalItem, 'values'>, ctx)
        const is = isDone({ values: patch.values as LocalItem['values'] }, ctx)
        if (was !== is) patch.completed_at = sent.completed_at = is ? Date.now() : null
      }
      if (!moving && !('reminders' in own) && Object.keys(values).length) {
        const given = await defaultReminders(
          db,
          row.dataset_id as string,
          row.values as Record<string, unknown>,
          patch.values as Record<string, unknown>,
          row.reminders,
        )
        if (given) patch.reminders = sent.reminders = given
      }
    }
    if (entity === 'dataset' && Object.keys(own).some((name) => name !== 'position')) {
      patch.updated_at = Date.now()
    }
    await db.syncedTable(entity).update(id, patch)
    const next = { ...row, ...patch }
    if (entity === 'property' && 'type' in own && own.type !== row.type) {
      derived = true
      await convertProperty(db, next as never, row.type as string, yesWord)
    }
    if (moving) {
      derived = true
      await moveItem(db, next as unknown as LocalItem, row.dataset_id as string, 'parent_id' in own)
    }
    await enqueueUpsert(db, entity, id, sent, row.serverSeq as number, derived)
    await refreshAfter(db, entity, next)
  })
}

/** Deletes a row for good, with everything that belongs to it (SPEC 5.5). */
export async function purge(
  entity: Entity,
  id: string,
  db: AppDatabase = defaultDb,
): Promise<void> {
  await db.transaction('rw', writeTables(db), async () => {
    const table = db.syncedTable(entity)
    const row = (await table.get(id)) as Record<string, unknown> | undefined
    if (!row) return
    await enqueuePurge(db, entity, id, row.serverSeq as number, DERIVED_PURGES.has(entity))
    switch (entity) {
      case 'dataset':
        await purgeDataset(db, id)
        break
      case 'property':
        await purgeProperty(db, row as never)
        break
      case 'option':
        await purgeOption(db, row as never)
        break
      case 'item':
        await purgeItem(db, id)
        break
      case 'page':
        await purgePage(db, id)
        break
      default:
        // Emptied columns and rows are purged by the layout operations that empty them (SPEC 5.6).
        await table.delete(id)
    }
    await refreshAfter(db, entity, row)
  })
}

async function refreshAfter(db: AppDatabase, entity: Entity, row: Record<string, unknown>) {
  if (entity === 'item') {
    await refreshDerived(db, { items: [row.id as string] })
    return
  }
  let dataset: string | undefined
  if (entity === 'dataset') dataset = row.id as string
  if (entity === 'property') dataset = row.dataset_id as string
  if (entity === 'option')
    dataset = (await db.properties.get(row.property_id as string))?.dataset_id
  if (dataset) await refreshDerived(db, { datasets: [dataset] })
}
