import { dropPending } from './outbox'
import { db as defaultDb, type AppDatabase } from './schema'

/** The hashes that live attachments and image blocks use. */
async function usedHashes(db: AppDatabase): Promise<Set<string>> {
  return new Set([
    ...((await db.attachments.orderBy('blob_hash').uniqueKeys()) as string[]),
    ...((await db.blocks.orderBy('blob_hash').uniqueKeys()) as string[]),
  ])
}

/** Images to keep on this device without being asked: those of image attachments and image blocks. */
export async function imageHashes(db: AppDatabase = defaultDb): Promise<string[]> {
  const attachments = await db.attachments.filter((a) => a.kind === 'image').toArray()
  const blocks = await db.blocks.filter((b) => b.kind === 'image' && !!b.blob_hash).toArray()
  return [...new Set([...attachments.map((a) => a.blob_hash), ...blocks.map((b) => b.blob_hash!)])]
}

/** Forgets stored bytes nothing uses any more, as after deleting an item elsewhere. */
export async function pruneBlobs(db: AppDatabase = defaultDb): Promise<void> {
  await db.transaction('rw', db.attachments, db.blocks, db.blobs, async () => {
    const used = await usedHashes(db)
    const stored = await db.blobs.toCollection().primaryKeys()
    await db.blobs.bulkDelete(stored.filter((hash) => !used.has(hash)))
  })
}

/**
 * Gives up on a blob the server refused, with the attachments and image blocks that use it. Their
 * ops were held back until the upload, so the server has never seen them.
 */
export async function discardBlob(hash: string, db: AppDatabase = defaultDb): Promise<number> {
  return db.transaction('rw', [db.attachments, db.blocks, db.blobs, db.outbox], async () => {
    const attachments = await db.attachments.where('blob_hash').equals(hash).toArray()
    const blocks = await db.blocks.where('blob_hash').equals(hash).toArray()
    for (const row of attachments) await dropPending(db, 'attachment', row.id)
    for (const row of blocks) await dropPending(db, 'block', row.id)
    await db.attachments.bulkDelete(attachments.map((row) => row.id))
    await db.blocks.bulkDelete(blocks.map((row) => row.id))
    await db.blobs.delete(hash)
    return attachments.length + blocks.length
  })
}

/** Files other than images kept on this device and already on the server, by hash (SPEC 9). */
async function keptFiles(db: AppDatabase): Promise<Map<string, number>> {
  const sizes = new Map<string, number>()
  for (const a of await db.attachments.filter((a) => a.kind === 'file').toArray()) {
    sizes.set(a.blob_hash, a.size)
  }
  const kept = await db.blobs.where('uploaded').equals(1).primaryKeys()
  return new Map(kept.filter((hash) => sizes.has(hash)).map((hash) => [hash, sizes.get(hash)!]))
}

/** The space the downloaded files take, in bytes. */
export async function downloadedFilesSize(db: AppDatabase = defaultDb): Promise<number> {
  return [...(await keptFiles(db)).values()].reduce((sum, size) => sum + size, 0)
}

/** Removes downloaded files; opening one downloads it again. Files not yet uploaded stay. */
export async function removeDownloadedFiles(db: AppDatabase = defaultDb): Promise<void> {
  await db.transaction('rw', db.attachments, db.blobs, async () => {
    await db.blobs.bulkDelete([...(await keptFiles(db)).keys()])
  })
}
