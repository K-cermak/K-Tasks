import { AppDatabase } from './schema'

let counter = 0

/** A fresh database per test; fake-indexeddb keeps them in memory. */
export function testDatabase(): AppDatabase {
  counter += 1
  return new AppDatabase(`test-${counter}-${Math.random()}`)
}
