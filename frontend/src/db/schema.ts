import { Dexie, type EntityTable } from 'dexie'

/** The synced entities of SPEC 5.1. Their tables come with the data model; until then none is synced. */
export type Entity =
  'dataset' | 'property' | 'option' | 'item' | 'attachment' | 'page' | 'row' | 'column' | 'block'

export interface LocalBlob {
  hash: string
  blob: Blob
  uploaded: 0 | 1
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
}

export interface MetaEntry {
  key: string
  value: unknown
}

export class AppDatabase extends Dexie {
  blobs!: EntityTable<LocalBlob, 'hash'>
  outbox!: EntityTable<OutboxEntry, 'seq'>
  meta!: EntityTable<MetaEntry, 'key'>

  constructor(name = 'data') {
    super(name)
    this.version(1).stores({
      blobs: 'hash, uploaded',
      outbox: '++seq, [entity+entityId]',
      meta: 'key',
    })
  }
}

export const db = new AppDatabase()
