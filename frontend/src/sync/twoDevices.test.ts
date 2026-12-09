/**
 * Two devices against a running server, each with its own local database and sync engine: edits
 * made offline and online on both, a type conversion and multi-select tags added on both sides.
 * Runs only with SYNC_SERVER set (`just test-sync` starts a fresh server for it).
 */
import { describe, expect, it } from 'vitest'
import { Failure } from '@/api/client'
import { optionId } from '@/db/names'
import { create, update } from '@/db/repo'
import type { AppDatabase } from '@/db/schema'
import { testDatabase } from '@/db/testing'
import { SyncEngine, type PullResponse, type PushRequest, type PushResponse } from './engine'

// The app's types know no Node; Vitest runs in it all the same.
const BASE = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env
  .SYNC_SERVER
const ACCOUNT = { email: 'two@example.com', display_name: 'Two', password: 'two-devices-password' }

class Device {
  db: AppDatabase = testDatabase()
  online = true
  engine: SyncEngine
  private cookie = ''

  constructor(readonly name: string) {
    this.engine = new SyncEngine({
      db: this.db,
      transport: { push: (body) => this.push(body), pull: (since) => this.pull(since) },
      deviceId: crypto.randomUUID(),
      openEvents: null,
      onRejected: (results) => {
        throw new Error(`${this.name}: refused ${JSON.stringify(results)}`)
      },
    })
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (!this.online) throw new Failure(null, 'network', 'offline')
    const response = await fetch(`${BASE}/api/v1${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Origin: BASE!, Cookie: this.cookie },
    })
    const cookie = response.headers.getSetCookie().find((c) => c.startsWith('session='))
    if (cookie) this.cookie = cookie.split(';')[0]!
    if (!response.ok) throw new Failure(response.status, 'http', await response.text())
    return (await response.json()) as T
  }

  async signIn(): Promise<void> {
    try {
      await this.request('/auth/setup', { method: 'POST', body: JSON.stringify(ACCOUNT) })
    } catch {
      await this.request('/auth/login', { method: 'POST', body: JSON.stringify(ACCOUNT) })
    }
  }

  push = (body: PushRequest) =>
    this.request<PushResponse>('/sync/push', { method: 'POST', body: JSON.stringify(body) })
  pull = (since: number) => this.request<PullResponse>(`/sync/pull?since=${since}`)

  async sync(): Promise<void> {
    await this.engine.sync()
    expect(this.engine.state).toBe(this.online ? 'synced' : 'offline')
  }

  /** Every synced row, for comparing two devices. */
  async snapshot() {
    return Object.fromEntries(
      await Promise.all(
        this.db.syncedTables.map(async (t) => [t.name, await t.orderBy('id').toArray()]),
      ),
    )
  }
}

describe.skipIf(!BASE)('two devices against a running server', () => {
  it('stay in step through offline and online edits', async () => {
    const laptop = new Device('laptop')
    const phone = new Device('phone')
    await laptop.signIn()
    await phone.signIn()
    await laptop.engine.start()
    await phone.engine.start()

    const books = await create('dataset', { name: 'Books', position: 'a5' }, laptop.db)
    const genre = await create(
      'property',
      { dataset_id: books, name: 'Genre', type: 'text', position: 'a0' },
      laptop.db,
    )
    const tags = await create(
      'property',
      { dataset_id: books, name: 'Tags', type: 'multi', position: 'a1' },
      laptop.db,
    )
    const home = await create(
      'option',
      { property_id: tags, name: 'Home', position: 'a0' },
      laptop.db,
    )
    const work = await create(
      'option',
      { property_id: tags, name: 'Work', position: 'a1' },
      laptop.db,
    )
    const dune = await create(
      'item',
      { dataset_id: books, title: 'Dune', position: 'a0', [`value:${genre}`]: 'Sci-fi' },
      laptop.db,
    )
    const notes = await create(
      'item',
      { dataset_id: books, title: 'Notes', position: 'a1' },
      laptop.db,
    )
    await laptop.sync()
    await phone.sync()
    expect((await phone.db.items.get(dune))?.values).toEqual({ [genre]: 'Sci-fi' })

    // Both offline.
    laptop.online = false
    phone.online = false
    await update('property', genre, { type: 'select' }, laptop.db)
    await update('item', dune, { [`value:${tags}`]: { add: [home], remove: [] } }, laptop.db)
    await update('item', notes, { title: 'Notes from the laptop' }, laptop.db)
    await update('item', dune, { [`value:${tags}`]: { add: [work], remove: [] } }, phone.db)
    const hobbit = await create(
      'item',
      { dataset_id: books, title: 'Hobbit', position: 'a2', [`value:${genre}`]: 'Fantasy' },
      phone.db,
    )
    await laptop.sync()
    await phone.sync()
    const sciFi = optionId(genre, 'Sci-fi')
    expect((await laptop.db.items.get(dune))?.values[genre]).toBe(sciFi)

    // Back online, one after the other, and once more so both have everything.
    laptop.online = true
    phone.online = true
    await laptop.sync()
    await phone.sync()
    await laptop.sync()

    expect(await laptop.snapshot()).toEqual(await phone.snapshot())
    const final = (await phone.db.items.get(dune))!
    expect(final.values).toEqual({ [genre]: sciFi, [tags]: [home, work] })
    expect((await phone.db.items.get(hobbit))?.values).toEqual({
      [genre]: optionId(genre, 'Fantasy'),
    })
    expect((await phone.db.items.get(notes))?.title).toBe('Notes from the laptop')
    expect((await phone.db.properties.get(genre))?.type).toBe('select')
    expect(await laptop.db.outbox.count()).toBe(0)
    expect(await phone.db.outbox.count()).toBe(0)

    // Online, a change on one device reaches the other with its next cycle.
    await update(
      'item',
      hobbit,
      { [`value:${tags}`]: { add: [home], remove: [] }, starred: true },
      phone.db,
    )
    await phone.sync()
    await laptop.sync()
    expect(await laptop.db.items.get(hobbit)).toMatchObject({
      starred: true,
      star: 1,
      values: { [tags]: [home] },
    })
    laptop.engine.stop()
    phone.engine.stop()
  })
})
