import { afterEach, describe, expect, it, vi } from 'vitest'
import { Failure } from '@/api/client'
import { getMeta } from '@/db/meta'
import { enqueueUpsert } from '@/db/outbox'
import { testDatabase } from '@/db/testing'
import type { AppDatabase } from '@/db/schema'
import {
  SyncEngine,
  type BlobTransfer,
  type PullResponse,
  type PushRequest,
  type PushResponse,
  type SyncState,
} from './engine'

const emptyChanges = () => ({
  datasets: [],
  properties: [],
  options: [],
  items: [],
  attachments: [],
  pages: [],
  rows: [],
  columns: [],
  blocks: [],
})

/** An op as a repository function would record it, for a row of its own. */
async function queue(db: AppDatabase, fields: Record<string, unknown> = {}): Promise<void> {
  await db.outbox.add({
    opId: crypto.randomUUID(),
    entity: 'item',
    entityId: crypto.randomUUID(),
    kind: 'upsert',
    fields,
    baseSeq: 0,
    editedAt: Date.now(),
    inFlight: 0,
    derived: 0,
  })
}

/** A scripted server that records what it was asked. */
class FakeServer {
  log: string[] = []
  pushes: PushRequest[] = []
  seq = 0
  failNext: Failure | null = null
  results: (op: PushRequest['ops'][number]) => PushResponse['results'][number] = (op) => ({
    op_id: op.op_id,
    status: 'applied',
  })
  pages: PullResponse[] = []

  push = (body: PushRequest): Promise<PushResponse> => {
    this.log.push(`push:${body.ops.length}`)
    if (this.failNext) return Promise.reject(this.take())
    this.pushes.push(body)
    this.seq += body.ops.length
    return Promise.resolve({ seq: this.seq, results: body.ops.map((op) => this.results(op)) })
  }

  pull = (since: number): Promise<PullResponse> => {
    this.log.push(`pull:${since}`)
    if (this.failNext) return Promise.reject(this.take())
    return Promise.resolve(
      this.pages.shift() ?? {
        seq: Math.max(since, this.seq),
        has_more: false,
        changes: emptyChanges(),
      },
    )
  }

  private take(): Failure {
    const failure = this.failNext!
    this.failNext = null
    return failure
  }
}

const engines: SyncEngine[] = []

function makeEngine(
  db: AppDatabase,
  server: FakeServer,
  extra: Partial<ConstructorParameters<typeof SyncEngine>[0]> = {},
) {
  const states: SyncState[] = []
  const engine = new SyncEngine({
    db,
    transport: server,
    deviceId: 'device-1',
    openEvents: null,
    onState: (s) => states.push(s),
    writeDelayMs: 60_000,
    ...extra,
  })
  engines.push(engine)
  return { engine, states }
}

afterEach(() => {
  for (const engine of engines.splice(0)) engine.stop()
})

describe('sync cycle', () => {
  it('runs blob upload, push, pull and blob download in that order', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    const blobs: BlobTransfer = {
      upload: () => Promise.resolve(void server.log.push('upload')),
      download: () => Promise.resolve(void server.log.push('download')),
      holdsBack: () => Promise.resolve(false),
      missing: () => Promise.resolve(false),
    }
    await queue(db, { title: 'x' })
    const { engine, states } = makeEngine(db, server, { blobs })
    await engine.start()
    expect(server.log).toEqual(['upload', 'push:1', 'pull:0', 'download'])
    expect(states.at(-1)).toBe('synced')
    expect(await db.outbox.count()).toBe(0)
    expect(await getMeta(db, 'cursor')).toBe(1)
  })

  it('pushes the outbox in order and sends the op fields as written', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    await queue(db, { title: 'First' })
    const { engine } = makeEngine(db, server)
    await engine.start()
    await queue(db, { title: 'Second' })
    await engine.sync()
    const ops = server.pushes.flatMap((p) => p.ops)
    expect(ops.map((o) => [o.entity, o.kind, o.fields.title])).toEqual([
      ['item', 'upsert', 'First'],
      ['item', 'upsert', 'Second'],
    ])
    expect(server.pushes[0]!.device_id).toBe('device-1')
  })

  it('splits pushes by op count and by size', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    for (let i = 0; i < 5; i++) await queue(db, { title: 'x'.repeat(400) })
    const { engine } = makeEngine(db, server, { maxOps: 2, maxBatchBytes: 2000 })
    await engine.start()
    expect(server.log.filter((l) => l.startsWith('push'))).toEqual(['push:2', 'push:2', 'push:1'])

    const big = new FakeServer()
    for (let i = 0; i < 3; i++) await queue(db, { title: 'y'.repeat(1000) })
    const { engine: second } = makeEngine(db, big, { maxBatchBytes: 2000 })
    await second.start()
    expect(big.log.filter((l) => l.startsWith('push'))).toEqual(['push:1', 'push:1', 'push:1'])
  })

  it('removes applied, gone and rejected ops and reports rejections', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    const statuses = ['applied', 'gone', 'rejected'] as const
    let n = 0
    server.results = (op) => {
      const status = statuses[n++ % 3]!
      return { op_id: op.op_id, status, error: status === 'rejected' ? 'invalid_field' : null }
    }
    for (let i = 0; i < 3; i++) await queue(db)
    const rejected = vi.fn()
    const { engine } = makeEngine(db, server, { onRejected: rejected })
    await engine.start()
    expect(await db.outbox.count()).toBe(0)
    expect(rejected).toHaveBeenCalledWith([expect.objectContaining({ error: 'invalid_field' })])
  })

  it('keeps blob_missing ops for a later cycle', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    server.results = (op) => ({ op_id: op.op_id, status: 'rejected', error: 'blob_missing' })
    await queue(db)
    const { engine, states } = makeEngine(db, server)
    await engine.start()
    expect(server.log).toEqual(['push:1', 'pull:0'])
    expect(await db.outbox.toArray()).toEqual([expect.objectContaining({ inFlight: 0 })])
    expect(states.at(-1)).toBe('synced')
  })

  it('runs another cycle when a blob_missing image will be uploaded again', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    let uploaded = false
    server.results = (op) =>
      uploaded
        ? { op_id: op.op_id, status: 'applied' }
        : { op_id: op.op_id, status: 'rejected', error: 'blob_missing' }
    const blobs: BlobTransfer = {
      upload: () => Promise.resolve(void server.log.push('upload')),
      download: () => Promise.resolve(),
      holdsBack: () => Promise.resolve(false),
      missing: () => Promise.resolve((uploaded = true)),
    }
    await queue(db)
    const { engine } = makeEngine(db, server, { blobs })
    await engine.start()
    expect(server.log).toEqual(['upload', 'push:1', 'pull:0', 'upload', 'push:1', 'pull:1'])
    expect(await db.outbox.count()).toBe(0)
  })

  it('pulls everything again when the server refuses an op that changed other rows here', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    await db.meta.put({ key: 'cursor', value: 40 })
    await queue(db, { type: 'select' })
    await db.outbox.toCollection().modify({ entity: 'property', derived: 1 })
    server.results = (op) => ({ op_id: op.op_id, status: 'rejected', error: 'invalid_type_change' })
    const { engine } = makeEngine(db, server)
    await engine.start()
    expect(server.log).toEqual(['push:1', 'pull:0'])
  })

  it('holds back ops the blob transfer is not ready for', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    await queue(db, { title: 'wait' })
    await queue(db, { title: 'go' })
    const blobs: BlobTransfer = {
      upload: () => Promise.resolve(),
      download: () => Promise.resolve(),
      holdsBack: (entry) => Promise.resolve(entry.fields.title === 'wait'),
      missing: () => Promise.resolve(false),
    }
    const { engine } = makeEngine(db, server, { blobs })
    await engine.start()
    expect(server.pushes.flatMap((p) => p.ops.map((o) => o.fields.title))).toEqual(['go'])
    expect(await db.outbox.count()).toBe(1)
  })

  it('sends a change made while the batch is being put together', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    await enqueueUpsert(db, 'item', 'a', { title: 'Old' }, 1)
    let changed = false
    const blobs: BlobTransfer = {
      upload: () => Promise.resolve(),
      download: () => Promise.resolve(),
      // Runs after the outbox was read and before its ops are marked as on their way.
      holdsBack: async () => {
        if (!changed) await enqueueUpsert(db, 'item', 'a', { title: 'New', starred: true }, 1)
        changed = true
        return false
      },
      missing: () => Promise.resolve(false),
    }
    const { engine } = makeEngine(db, server, { blobs })
    await engine.start()
    const sent = Object.assign({}, ...server.pushes.flatMap((p) => p.ops.map((o) => o.fields)))
    expect(sent).toEqual({ title: 'New', starred: true })
    expect(await db.outbox.count()).toBe(0)
  })

  it('does not send an op withdrawn while the batch is being put together', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    await queue(db, { title: 'Withdrawn' })
    const blobs: BlobTransfer = {
      upload: () => Promise.resolve(),
      download: () => Promise.resolve(),
      holdsBack: async () => {
        await db.outbox.clear()
        return false
      },
      missing: () => Promise.resolve(false),
    }
    const { engine } = makeEngine(db, server, { blobs })
    await engine.start()
    expect(server.pushes).toEqual([])
  })

  it('keeps an op that was changed while its older form was on the way', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    await enqueueUpsert(db, 'item', 'a', { title: 'Old' }, 1)
    const { engine } = makeEngine(db, {
      pull: server.pull,
      push: async (body) => {
        if (!server.pushes.length) {
          // Another tab that starts takes every op for one left behind.
          await db.outbox.toCollection().modify({ inFlight: 0 })
          await enqueueUpsert(db, 'item', 'a', { title: 'New' }, 1)
        }
        return server.push(body)
      },
    } as FakeServer)
    await engine.start()
    expect(server.pushes.map((p) => p.ops[0]!.fields.title)).toEqual(['Old', 'New'])
  })

  it('waits with ops held for Undo, and with the ops after them, until the hold ends', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    await queue(db, { title: 'Before' })
    await queue(db, { title: 'Held' })
    await db.outbox.update(2, { heldUntil: Date.now() + 150 })
    await queue(db, { title: 'After' })
    const { engine } = makeEngine(db, server)
    const request = vi.spyOn(engine, 'request')
    await engine.start()
    const titles = () => server.pushes.flatMap((p) => p.ops.map((o) => o.fields.title))
    expect(titles()).toEqual(['Before'])
    expect(request.mock.lastCall?.[0]).toBeGreaterThan(0)
    await new Promise((resolve) => setTimeout(resolve, 200))
    await engine.sync()
    expect(titles()).toEqual(['Before', 'Held', 'After'])
  })

  it('does not pull while an op that changed other rows here waits to be sent', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    await queue(db, { dataset_id: 'other' })
    await db.outbox.update(1, { derived: 1, heldUntil: Date.now() + 60_000 })
    const { engine } = makeEngine(db, server)
    await engine.start()
    expect(server.log).toEqual([])
    await db.outbox.update(1, { heldUntil: 0 })
    await engine.sync()
    expect(server.log).toEqual(['push:1', 'pull:0'])
  })

  it('pulls until has_more is false', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    server.pages = [
      { seq: 1000, has_more: true, changes: emptyChanges() },
      { seq: 1500, has_more: false, changes: emptyChanges() },
    ]
    const { engine } = makeEngine(db, server)
    await engine.start()
    expect(server.log).toEqual(['pull:0', 'pull:1000'])
    expect(await getMeta(db, 'cursor')).toBe(1500)
  })

  it('starts over when the server is behind the cursor', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    await db.meta.put({ key: 'cursor', value: 50 })
    server.pages = [
      { seq: 10, has_more: false, changes: emptyChanges() },
      { seq: 10, has_more: false, changes: emptyChanges() },
    ]
    const { engine } = makeEngine(db, server)
    await engine.start()
    expect(server.log).toEqual(['pull:50', 'pull:0'])
    expect(await getMeta(db, 'cursor')).toBe(10)
  })

  it('runs one cycle at a time and one more for requests made meanwhile', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    const { engine } = makeEngine(db, server)
    await engine.start()
    server.log = []
    await Promise.all([engine.sync(), engine.sync(), engine.sync()])
    expect(server.log).toEqual(['pull:0', 'pull:0'])
  })
})

describe('failures', () => {
  it('shows offline when the connection drops while a cycle is under way', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    const { engine, states } = makeEngine(db, server)
    const pull = server.pull
    server.pull = (since) => {
      // The browser reports the loss mid-cycle; this response still made it through.
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
      window.dispatchEvent(new Event('offline'))
      return pull(since)
    }
    await engine.start()
    expect(states.at(-1)).toBe('offline')
    vi.restoreAllMocks()
  })

  it('backs off exponentially on network errors and keeps the outbox', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    await queue(db)
    const { engine, states } = makeEngine(db, server)
    const request = vi.spyOn(engine, 'request')
    server.failNext = new Failure(null, 'network', 'Network error')
    await engine.start()
    expect(states.at(-1)).toBe('offline')
    expect(request).toHaveBeenLastCalledWith(1000)
    expect(await db.outbox.toArray()).toEqual([expect.objectContaining({ inFlight: 0 })])

    server.failNext = new Failure(500, 'unknown', 'Server error')
    await engine.sync()
    expect(states.at(-1)).toBe('error')
    expect(request).toHaveBeenLastCalledWith(2000)

    await engine.sync()
    expect(states.at(-1)).toBe('synced')
    expect(await db.outbox.count()).toBe(0)
  })

  it('caps the backoff at 60 seconds', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    const { engine } = makeEngine(db, server)
    const request = vi.spyOn(engine, 'request')
    await engine.start()
    for (let i = 0; i < 9; i++) {
      server.failNext = new Failure(null, 'network', '')
      await engine.sync()
    }
    expect(request).toHaveBeenLastCalledWith(60_000)
  })

  it('stops on 401, keeps local data, and resumes after signing in again', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    await queue(db, { title: 'keep me' })
    const { engine, states } = makeEngine(db, server)
    server.failNext = new Failure(401, 'unauthorized', '')
    await engine.start()
    expect(states.at(-1)).toBe('unauthorized')
    expect(await db.outbox.count()).toBe(1)

    server.log = []
    engine.request()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(server.log).toEqual([])

    await engine.resume()
    expect(states.at(-1)).toBe('synced')
    expect(await db.outbox.count()).toBe(0)
  })

  it('sends ops left in flight by a closed tab again', async () => {
    const db = testDatabase()
    const server = new FakeServer()
    await queue(db)
    await db.outbox.toCollection().modify({ inFlight: 1 })
    const { engine } = makeEngine(db, server)
    await engine.start()
    expect(server.log[0]).toBe('push:1')
  })
})
