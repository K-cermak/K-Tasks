import { describe, expect, it } from 'vitest'
import { BlobSync, type BlobApi } from '@/sync/blobs'
import { attach, itemAttachments, type Upload } from './attachments'
import { downloadedFilesSize, removeDownloadedFiles } from './blobs'
import { testDatabase } from './testing'

function upload(kind: 'image' | 'file', hash: string, name: string): Upload {
  return {
    kind,
    hash,
    blob: new Blob([hash]),
    mime: kind === 'image' ? 'image/png' : 'application/pdf',
    name,
    size: hash.length,
    width: kind === 'image' ? 4 : null,
    height: kind === 'image' ? 3 : null,
  }
}

describe('attachments', () => {
  it('keeps the bytes for upload and adds the attachments after the existing ones', async () => {
    const db = testDatabase()
    await attach('item', [upload('image', 'a', 'photo.png')], db)
    await attach('item', [upload('file', 'b', 'report.pdf'), upload('image', 'a', 'again.png')], db)

    const rows = await itemAttachments('item', db)
    expect(rows.map((r) => r.name)).toEqual(['photo.png', 'report.pdf', 'again.png'])
    expect(rows[1]).toMatchObject({ kind: 'file', blob_hash: 'b', width: null, size: 1 })
    // The same image twice is stored once; a file keeps its name for the upload.
    expect(await db.blobs.toArray()).toEqual([
      { hash: 'a', blob: expect.anything(), uploaded: 0 },
      expect.objectContaining({ hash: 'b', uploaded: 0, name: 'report.pdf' }),
    ])
    const ops = await db.outbox.toArray()
    expect(ops.map((o) => [o.entity, o.fields.blob_hash])).toEqual([
      ['attachment', 'a'],
      ['attachment', 'b'],
      ['attachment', 'a'],
    ])
  })

  it('uploads a file with its name, so the server can check its type', async () => {
    const db = testDatabase()
    await attach('item', [upload('file', 'b', 'report.pdf'), upload('image', 'a', 'x.png')], db)
    const sent: [string, string | undefined][] = []
    const api: BlobApi = {
      exists: () => Promise.resolve(false),
      upload: (hash, _blob, name) => Promise.resolve(void sent.push([hash, name])),
      download: () => Promise.resolve(null),
    }
    await new BlobSync(db, api).upload()
    expect(sent.sort()).toEqual([
      ['a', undefined],
      ['b', 'report.pdf'],
    ])
  })

  it('removes downloaded files but not images or files still to upload', async () => {
    const db = testDatabase()
    await attach(
      'item',
      [upload('file', 'old', 'a.pdf'), upload('file', 'new', 'b.pdf'), upload('image', 'img', 'c')],
      db,
    )
    await db.blobs.update('old', { uploaded: 1 })
    await db.blobs.update('img', { uploaded: 1 })

    expect(await downloadedFilesSize(db)).toBe(3)
    await removeDownloadedFiles(db)
    expect(await downloadedFilesSize(db)).toBe(0)
    expect((await db.blobs.toCollection().primaryKeys()).sort()).toEqual(['img', 'new'])
  })
})
