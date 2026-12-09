/**
 * Undo for one user action (SPEC 12, Shell). The action's ops wait on this device instead of being
 * sent, for as long as the snackbar offers Undo; Undo then puts back every local row the action
 * changed and takes its ops out again. This works for purges too, which the server cannot undo.
 */
import {
  Dexie,
  type CreatingHookContext,
  type IndexableType,
  type Table,
  type Transaction,
} from 'dexie'
import { localWrites } from './outbox'
import { db as defaultDb, type AppDatabase, type OutboxEntry } from './schema'

/** As long as the snackbar shows a message (stores/snackbar.ts). */
export const UNDO_MS = 6000

export interface Undo {
  /** Puts everything back; false, changing nothing, when the ops have been sent meanwhile. */
  undo(): Promise<boolean>
}

interface Touched {
  table: string
  key: IndexableType
  /** The row before the action; undefined when the action created it. */
  before: Record<string, unknown> | undefined
  after?: Record<string, unknown>
}

type Row = Record<string, unknown>

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  return ka.length === kb.length && ka.every((k) => equal((a as Row)[k], (b as Row)[k]))
}

/**
 * Takes back what the action changed in each field (and in each item value), but keeps a field
 * that changed again since, as from a pull.
 */
function restored(before: Row, after: Row, current: Row): Row {
  const result = { ...current }
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (equal(current[key], after[key])) {
      if (key in before) result[key] = before[key]
      else delete result[key]
    } else if (key === 'values') {
      result.values = restored(
        (before.values ?? {}) as Row,
        (after.values ?? {}) as Row,
        (current.values ?? {}) as Row,
      )
    }
  }
  return result
}

/** Runs an action that can be undone; its ops are held for `holdMs`. */
export async function undoable(
  action: () => Promise<unknown>,
  db: AppDatabase = defaultDb,
  holdMs = UNDO_MS,
): Promise<Undo> {
  // One row type for all, so the hooks of every table take the same subscribers.
  const tables = [...db.syncedTables, db.outbox] as unknown as Table<Row, IndexableType>[]
  const touched = new Map<string, Touched>()
  let outer: Transaction | null = null
  const within = (transaction: Transaction | undefined) => {
    for (let t = transaction; t; t = t.parent) if (t === outer) return true
    return false
  }
  const record = (table: string, key: IndexableType, before: unknown) => {
    const id = `${table}\u0000${JSON.stringify(key)}`
    if (touched.has(id)) return
    touched.set(id, {
      table,
      key,
      before: before === undefined ? undefined : structuredClone(before as Row),
    })
  }
  const hooks = tables.map((table) => {
    const name = table.name
    const creating = function (
      this: CreatingHookContext<Row, IndexableType>,
      key: IndexableType,
      _obj: Row,
      transaction: Transaction,
    ) {
      if (!within(transaction)) return
      // The outbox numbers its entries itself; the number is known only once written.
      if (key === undefined) this.onsuccess = (created) => record(name, created, undefined)
      else record(name, key, undefined)
    }
    const updating = (_mods: object, key: IndexableType, obj: Row, t: Transaction) => {
      if (within(t)) record(name, key, obj)
    }
    const deleting = (key: IndexableType, obj: Row, t: Transaction) => {
      if (within(t)) record(name, key, obj)
    }
    table.hook('creating', creating)
    table.hook('updating', updating)
    table.hook('deleting', deleting)
    return () => {
      table.hook('creating').unsubscribe(creating)
      table.hook('updating').unsubscribe(updating)
      table.hook('deleting').unsubscribe(deleting)
    }
  })

  const held: number[] = []
  try {
    await db.transaction('rw', tables, async () => {
      outer = Dexie.currentTransaction
      await action()
      const until = Date.now() + holdMs
      for (const entry of touched.values()) {
        const now = (await db.table(entry.table).get(entry.key)) as Row | undefined
        entry.after = now && structuredClone(now)
        if (entry.table === db.outbox.name && now) {
          held.push(entry.key as number)
          await db.outbox.update(entry.key as number, { heldUntil: until })
        }
      }
    })
  } finally {
    for (const off of hooks) off()
  }

  return {
    undo: () =>
      db.transaction('rw', tables, async () => {
        for (const seq of held) {
          const entry: OutboxEntry | undefined = await db.outbox.get(seq)
          if (!entry || entry.inFlight) return false
        }
        for (const { table: name, key, before, after } of touched.values()) {
          const table = db.table(name)
          const current = (await table.get(key)) as Row | undefined
          if (!before) {
            if (current) await table.delete(key)
          } else if (!current || name === db.outbox.name || !after) {
            await table.put(before)
          } else {
            await table.put(restored(before, after, current))
          }
        }
        // Ops the action had merged away or dropped are back and wait to be sent.
        localWrites.dispatchEvent(new Event('write'))
        return true
      }),
  }
}
