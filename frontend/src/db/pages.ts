/** Page layout changes (layout/page.ts) written through the repositories. */
import { addBlock, pageModel, type LayoutChange } from '@/layout/page'
import { create, purge, update } from './repo'
import { db as defaultDb, type AppDatabase } from './schema'

/** Writes the changes of a layout operation on a page in one transaction. */
export async function applyLayout(
  pageId: string,
  changes: LayoutChange[],
  db: AppDatabase = defaultDb,
): Promise<void> {
  await db.transaction('rw', [...db.syncedTables, db.outbox], async () => {
    for (const change of changes) {
      if (change.kind === 'purge') await purge(change.entity, change.id, db)
      else if (change.kind === 'update') await update(change.entity, change.id, change.fields, db)
      else {
        const fields =
          change.entity === 'column' ? change.fields : { page_id: pageId, ...change.fields }
        await create(change.entity, fields, db, change.id)
      }
    }
  })
}

/** Adds a dataset block with the given view in a new row at the end of a page (SPEC 7.2). */
export async function addToPage(
  pageId: string,
  datasetId: string,
  view: object,
  db: AppDatabase = defaultDb,
): Promise<void> {
  await db.transaction('rw', [...db.syncedTables, db.outbox], async () => {
    const rows = await db.rows.where('page_id').equals(pageId).toArray()
    const columns = await db.columns
      .where('row_id')
      .anyOf(rows.map((r) => r.id))
      .toArray()
    const blocks = await db.blocks.where('page_id').equals(pageId).toArray()
    const model = pageModel(rows, columns, blocks)
    await applyLayout(
      pageId,
      addBlock(model, { kind: 'dataset', dataset_id: datasetId, ...view }),
      db,
    )
  })
}
