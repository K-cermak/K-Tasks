import { insertKeys } from './positions'
import { create } from './repo'
import { db as defaultDb, type AppDatabase, type LocalAttachment } from './schema'

/** An image or file ready to attach: its bytes and what the attachment records about them. */
export interface Upload {
  kind: 'image' | 'file'
  hash: string
  blob: Blob
  mime: string
  name: string
  size: number
  width: number | null
  height: number | null
}

export async function itemAttachments(
  itemId: string,
  db: AppDatabase = defaultDb,
): Promise<LocalAttachment[]> {
  const rows = await db.attachments.where('item_id').equals(itemId).toArray()
  return rows.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0))
}

/** Keeps bytes on this device until the next sync cycle uploads them (SPEC 9). */
export async function storeBlob(upload: Upload, db: AppDatabase = defaultDb): Promise<void> {
  if (await db.blobs.get(upload.hash)) return
  await db.blobs.put({
    hash: upload.hash,
    blob: upload.blob,
    uploaded: 0,
    ...(upload.kind === 'file' && { name: upload.name }),
  })
}

/**
 * Attaches images and files after the item's existing attachments. Their ops wait in the outbox
 * until the bytes are uploaded.
 */
export async function attach(
  itemId: string,
  uploads: Upload[],
  db: AppDatabase = defaultDb,
): Promise<void> {
  if (uploads.length === 0) return
  await db.transaction('rw', [...db.syncedTables, db.outbox, db.blobs], async () => {
    const existing = await itemAttachments(itemId, db)
    const keys = insertKeys(
      existing.map((a) => a.position),
      existing.length,
      uploads.length,
    )
    for (const [n, { blob: _blob, hash, ...fields }] of uploads.entries()) {
      await storeBlob(uploads[n]!, db)
      await create(
        'attachment',
        { ...fields, item_id: itemId, blob_hash: hash, position: keys[n] },
        db,
      )
    }
  })
}
