import { Failure } from '@/api/client'
import { discardBlob, imageHashes, pruneBlobs } from '@/db/blobs'
import type { AppDatabase, OutboxEntry } from '@/db/schema'
import type { BlobTransfer } from './engine'

export interface BlobApi {
  exists(hash: string): Promise<boolean>
  /** With a name, the bytes are a file rather than an image. */
  upload(hash: string, blob: Blob, name?: string): Promise<void>
  /** Null when the server does not have it for this user. */
  download(hash: string): Promise<Blob | null>
}

// Answers that will not change on a retry: the file is too large, of a refused type, or corrupted.
const REFUSED = new Set([400, 413, 415, 422])

/** Moves blob bytes in the first and last step of a sync cycle (SPEC 5, 9). */
export class BlobSync implements BlobTransfer {
  constructor(
    private readonly db: AppDatabase,
    private readonly api: BlobApi,
    private readonly options: {
      /** "Download images on demand": the cycle then leaves images on the server. */
      onDemand?: () => Promise<boolean>
      /** Blobs the server refused, after the attachments and blocks using them were removed here. */
      onRefused?: (count: number) => void
    } = {},
  ) {}

  async upload(): Promise<void> {
    for (const { hash, blob, name } of await this.db.blobs.where('uploaded').equals(0).toArray()) {
      try {
        if (!(await this.api.exists(hash))) await this.api.upload(hash, blob, name)
      } catch (e) {
        if (e instanceof Failure && e.status !== null && REFUSED.has(e.status)) {
          console.warn('Upload refused by the server', hash, e.code)
          this.options.onRefused?.(await discardBlob(hash, this.db))
          continue
        }
        throw e
      }
      await this.db.blobs.update(hash, { uploaded: 1 })
    }
  }

  async holdsBack(entry: OutboxEntry): Promise<boolean> {
    const carries = entry.entity === 'attachment' || entry.entity === 'block'
    const hash = carries ? entry.fields.blob_hash : undefined
    if (entry.kind !== 'upsert' || typeof hash !== 'string') return false
    return (await this.db.blobs.get(hash))?.uploaded === 0
  }

  /**
   * The server no longer has a blob this device marked as uploaded, as when it was cleaned up
   * after its last item was deleted elsewhere. Uploading it again lets the op through.
   */
  async missing(entry: OutboxEntry): Promise<boolean> {
    const hash = entry.fields.blob_hash
    if (typeof hash !== 'string' || !(await this.db.blobs.get(hash))) return false
    await this.db.blobs.update(hash, { uploaded: 0 })
    return true
  }

  async download(): Promise<void> {
    await pruneBlobs(this.db)
    if (await this.options.onDemand?.()) return
    // Files other than images are downloaded only when opened (SPEC 9).
    await this.fetch(await imageHashes(this.db))
  }

  /** Downloads one blob now, for an image on demand or a file being opened. */
  async downloadOne(hash: string): Promise<void> {
    await this.fetch([hash])
  }

  private async fetch(hashes: Iterable<unknown>): Promise<void> {
    for (const hash of new Set(hashes)) {
      if (typeof hash !== 'string' || !hash || (await this.db.blobs.get(hash))) continue
      const blob = await this.api.download(hash)
      // Missing for now, for example while another device has not uploaded it yet.
      if (!blob) continue
      await this.db.blobs.put({ hash, blob, uploaded: 1 })
    }
  }
}
