import { Dexie, type EntityTable, type Table } from 'dexie'
import type { components } from '@/api/schema'

type Schemas = components['schemas']

/** The synced entities of SPEC 5.1. */
export type Entity =
  'dataset' | 'property' | 'option' | 'item' | 'attachment' | 'page' | 'row' | 'column' | 'block'

/** A synced row as stored locally: the server row without its bookkeeping, plus the server version. */
type Local<Row extends { seq: number; deleted: boolean }> = Omit<Row, 'seq' | 'deleted'> & {
  /** The row's seq as last seen from the server, sent as base_seq; 0 if it never reached the server. */
  serverSeq: number
}

export type LocalDataset = Local<Schemas['DatasetRow']>
export type LocalProperty = Local<Schemas['PropertyRow']>
export type LocalOption = Local<Schemas['OptionRow']>
export type LocalAttachment = Local<Schemas['AttachmentRow']>
export type LocalPage = Local<Schemas['PageRow']>
export type LocalRow = Local<Schemas['RowRow']>
export type LocalColumn = Local<Schemas['ColumnRow']>
export type LocalBlock = Local<Schemas['BlockRow']>

/** Fields derived on this device and never sent (SPEC 5.8); IndexedDB cannot index booleans. */
export interface ItemDerived {
  searchText: string
  done: 0 | 1
  /** The date part of the due value, or '' without one. */
  dueDate: string
  star: 0 | 1
}

export type LocalItem = Local<Schemas['ItemRow']> & ItemDerived

export interface SyncedRow {
  id: string
  serverSeq: number
}

export interface LocalBlob {
  hash: string
  blob: Blob
  uploaded: 0 | 1
  /** A file's name, which the upload sends so the server can check its type; none for images. */
  name?: string
}

export interface OutboxEntry {
  /** Auto-incremented; ops are pushed in this order. */
  seq?: number
  opId: string
  entity: Entity
  entityId: string
  kind: 'upsert' | 'purge'
  fields: Record<string, unknown>
  baseSeq: number
  editedAt: number
  /** 1 while a push carrying this op is under way; new edits must not be merged into it. */
  inFlight: 0 | 1
  /** 1 when the op changed other rows here too; if the server refuses it, everything is pulled again. */
  derived: 0 | 1
  /** Until when the op waits on this device, so the action it belongs to can be undone (undo.ts). */
  heldUntil?: number
}

export interface MetaEntry {
  key: string
  value: unknown
}

export class AppDatabase extends Dexie {
  datasets!: EntityTable<LocalDataset, 'id'>
  properties!: EntityTable<LocalProperty, 'id'>
  options!: EntityTable<LocalOption, 'id'>
  items!: EntityTable<LocalItem, 'id'>
  attachments!: EntityTable<LocalAttachment, 'id'>
  pages!: EntityTable<LocalPage, 'id'>
  rows!: EntityTable<LocalRow, 'id'>
  columns!: EntityTable<LocalColumn, 'id'>
  blocks!: EntityTable<LocalBlock, 'id'>
  blobs!: EntityTable<LocalBlob, 'hash'>
  outbox!: EntityTable<OutboxEntry, 'seq'>
  meta!: EntityTable<MetaEntry, 'key'>

  constructor(name = 'data') {
    super(name)
    this.version(1).stores({
      datasets: 'id, position',
      properties: 'id, dataset_id',
      options: 'id, property_id',
      items: 'id, dataset_id, [dataset_id+position], parent_id, dueDate, star',
      attachments: 'id, item_id, blob_hash',
      pages: 'id, position',
      rows: 'id, page_id',
      columns: 'id, row_id',
      blocks: 'id, page_id, column_id, dataset_id, blob_hash',
      blobs: 'hash, uploaded',
      outbox: '++seq, [entity+entityId]',
      meta: 'key',
    })
  }

  syncedTable(entity: Entity): Table<SyncedRow, string> {
    return {
      dataset: this.datasets,
      property: this.properties,
      option: this.options,
      item: this.items,
      attachment: this.attachments,
      page: this.pages,
      row: this.rows,
      column: this.columns,
      block: this.blocks,
    }[entity] as unknown as Table<SyncedRow, string>
  }

  get syncedTables() {
    return [
      this.datasets,
      this.properties,
      this.options,
      this.items,
      this.attachments,
      this.pages,
      this.rows,
      this.columns,
      this.blocks,
    ]
  }
}

export const db = new AppDatabase()
