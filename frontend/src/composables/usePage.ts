import { computed } from 'vue'
import { db, type LocalBlock, type LocalColumn, type LocalPage, type LocalRow } from '@/db/schema'
import { pageModel } from '@/layout/page'
import { useLiveQuery } from './useLiveQuery'

/** A page with its rows, columns and blocks, and its layout model, kept up to date. */
export function usePage(id: () => string) {
  const data = useLiveQuery(
    async () => {
      const pageId = id()
      const page = await db.pages.get(pageId)
      const rows = await db.rows.where('page_id').equals(pageId).toArray()
      const columns = await db.columns
        .where('row_id')
        .anyOf(rows.map((r) => r.id))
        .toArray()
      const blocks = await db.blocks.where('page_id').equals(pageId).toArray()
      return { page, rows, columns, blocks }
    },
    {
      page: undefined as LocalPage | undefined,
      rows: [] as LocalRow[],
      columns: [] as LocalColumn[],
      blocks: [] as LocalBlock[],
    },
    id,
  )
  const page = computed(() => (data.value.page?.id === id() ? data.value.page : undefined))
  // Blocks whose column is gone, as after concurrent edits, are left out until the server settles it.
  const model = computed(() => pageModel(data.value.rows, data.value.columns, data.value.blocks))
  const blocks = computed(() => new Map(data.value.blocks.map((b) => [b.id, b])))
  return { page, model, blocks }
}
