/**
 * Page layout operations (SPEC 7.1, 7.2): where a dragged block would land, and the changes to rows,
 * columns and blocks that moving it, adding it or dragging a column gap makes. Pure functions over a
 * page model; the caller turns the changes into repository writes.
 */
import { generateKeyBetween } from 'fractional-indexing'

export const UNITS = 12
export const MIN_WIDTH = 2
export const MAX_COLUMNS = 4
/** The band along a row's top and bottom edge that starts a new row there (from the mockup). */
export const ROW_EDGE_PX = 10
/** How far from a column's side a drop makes a new column: 30 % of its width, at most 140 px. */
export const COLUMN_EDGE = { share: 0.3, max: 140 }

export interface BlockModel {
  id: string
  position: string
}

export interface ColumnModel {
  id: string
  width: number
  position: string
  blocks: BlockModel[]
}

export interface RowModel {
  id: string
  position: string
  columns: ColumnModel[]
}

export interface PageModel {
  rows: RowModel[]
}

const order = (a: { position: string; id: string }, b: { position: string; id: string }) =>
  a.position < b.position ? -1 : a.position > b.position ? 1 : a.id < b.id ? -1 : 1

/** Builds the ordered model of a page from its rows, columns and blocks. */
export function pageModel(
  rows: { id: string; position: string }[],
  columns: { id: string; row_id: string; width: number; position: string }[],
  blocks: { id: string; column_id: string; position: string }[],
): PageModel {
  return {
    rows: [...rows].sort(order).map((row) => ({
      id: row.id,
      position: row.position,
      columns: columns
        .filter((c) => c.row_id === row.id)
        .sort(order)
        .map((c) => ({
          id: c.id,
          width: c.width,
          position: c.position,
          blocks: blocks
            .filter((b) => b.column_id === c.id)
            .sort(order)
            .map((b) => ({ id: b.id, position: b.position })),
        })),
    })),
  }
}

export type DropTarget =
  | { kind: 'row'; before: string | null }
  | { kind: 'column'; row: string; index: number; anchor: string }
  | { kind: 'stack'; column: string; index: number }

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

/** Where the rows, columns and blocks of a page are on screen, in their model order. */
export interface PageGeometry {
  rows: {
    id: string
    rect: Rect
    columns: { id: string; rect: Rect; blocks: { id: string; rect: Rect }[] }[]
  }[]
}

function locate(page: PageModel, blockId: string) {
  for (const row of page.rows) {
    for (const column of row.columns) {
      const index = column.blocks.findIndex((b) => b.id === blockId)
      if (index !== -1) return { row, column, index }
    }
  }
  return null
}

/**
 * Where a block dragged to (x, y) would land (SPEC 7.2): beside a column a new column, above or
 * below a block into that column, along a row's edge or between rows a new row. Null is nowhere.
 */
export function dropTarget(
  page: PageModel,
  geometry: PageGeometry,
  x: number,
  y: number,
  blockId: string,
): DropTarget | null {
  const source = locate(page, blockId)
  if (!source) return null
  for (const [ri, rowGeometry] of geometry.rows.entries()) {
    const row = page.rows[ri]!
    const { rect } = rowGeometry
    if (y < rect.top || y > rect.bottom) continue
    const next = page.rows[ri + 1]?.id ?? null
    if (y < rect.top + ROW_EDGE_PX) return { kind: 'row', before: row.id }
    if (y > rect.bottom - ROW_EDGE_PX) return { kind: 'row', before: next }
    const ci = rowGeometry.columns.findIndex((c) => x >= c.rect.left && x <= c.rect.right)
    if (ci === -1) return null
    const column = row.columns[ci]!
    const columnRect = rowGeometry.columns[ci]!.rect
    // Four columns at most, but a lone block moved within its own row only reorders the columns.
    const alone = source.row.id === row.id && source.column.blocks.length === 1
    const canAdd = row.columns.length < MAX_COLUMNS || alone
    const edge = Math.min(COLUMN_EDGE.max, (columnRect.right - columnRect.left) * COLUMN_EDGE.share)
    if (canAdd && x < columnRect.left + edge)
      return { kind: 'column', row: row.id, index: ci, anchor: column.id }
    if (canAdd && x > columnRect.right - edge) {
      return { kind: 'column', row: row.id, index: ci + 1, anchor: column.id }
    }
    if (column.blocks.length === 1 && column.blocks[0]!.id === blockId) return null
    const blocks = rowGeometry.columns[ci]!.blocks
    let index = blocks.findIndex((b) => y < (b.rect.top + b.rect.bottom) / 2)
    if (index === -1) index = blocks.length
    // A block alone in a single-column row has no "same column": above or below it is a new row.
    if (row.columns.length === 1 && column.blocks.length === 1) {
      return { kind: 'row', before: index === 0 ? row.id : next }
    }
    return { kind: 'stack', column: column.id, index }
  }
  // Between rows or past the last one.
  const index = geometry.rows.findIndex((r) => y < (r.rect.top + r.rect.bottom) / 2)
  return { kind: 'row', before: index === -1 ? null : page.rows[index]!.id }
}

/** One change to a synced row, as the caller will write it. */
export type LayoutChange =
  | {
      entity: 'row' | 'column' | 'block'
      id: string
      kind: 'create'
      fields: Record<string, unknown>
    }
  | {
      entity: 'row' | 'column' | 'block'
      id: string
      kind: 'update'
      fields: Record<string, unknown>
    }
  | { entity: 'row' | 'column' | 'block'; id: string; kind: 'purge' }

const between = (list: { position: string }[], index: number) =>
  generateKeyBetween(list[index - 1]?.position ?? null, list[index]?.position ?? null)

/** Width splits of a row of n columns, as even as twelfths allow. */
export function evenSplit(n: number): number[] {
  const base = Math.floor(UNITS / n)
  return Array.from({ length: n }, (_, i) => base + (i < UNITS - base * n ? 1 : 0))
}

/**
 * The changes that move a block to a drop target (SPEC 7.2). A new column takes half of the column
 * it was dropped beside, or of the widest one when that is narrower than 4/12; a column left empty
 * goes and its width goes to its left neighbour (or right); a lone block moved within its own row
 * takes its column along, width included.
 */
export function moveBlock(
  page: PageModel,
  blockId: string,
  target: DropTarget,
  newId: () => string = () => crypto.randomUUID(),
): LayoutChange[] {
  const source = locate(page, blockId)
  if (!source) return []
  const changes: LayoutChange[] = []
  const { row: sourceRow, column: sourceColumn } = source
  const emptied = sourceColumn.blocks.length === 1

  if (target.kind === 'column' && target.row === sourceRow.id && emptied) {
    const others = sourceRow.columns.filter((c) => c.id !== sourceColumn.id)
    const from = sourceRow.columns.indexOf(sourceColumn)
    const index = target.index > from ? target.index - 1 : target.index
    changes.push({
      entity: 'column',
      id: sourceColumn.id,
      kind: 'update',
      fields: { position: between(others, index) },
    })
    return changes
  }

  // The source column first: emptied, it goes and hands its width on.
  let rows = page.rows
  if (emptied) {
    const at = sourceRow.columns.indexOf(sourceColumn)
    const rest = sourceRow.columns.filter((c) => c.id !== sourceColumn.id)
    const heir = rest[Math.max(0, at - 1)]
    if (heir) {
      changes.push({
        entity: 'column',
        id: heir.id,
        kind: 'update',
        fields: { width: heir.width + sourceColumn.width },
      })
    }
    rows = rows.map((r) =>
      r.id !== sourceRow.id
        ? r
        : {
            ...r,
            columns: rest.map((c) =>
              c === heir ? { ...c, width: c.width + sourceColumn.width } : c,
            ),
          },
    )
  }

  if (target.kind === 'stack') {
    const column = rows.flatMap((r) => r.columns).find((c) => c.id === target.column)!
    const blocks = column.blocks
    let index = target.index
    const own = blocks.findIndex((b) => b.id === blockId)
    if (own !== -1 && own < index) index -= 1
    const others = blocks.filter((b) => b.id !== blockId)
    changes.push({
      entity: 'block',
      id: blockId,
      kind: 'update',
      fields: { column_id: column.id, position: between(others, index) },
    })
  } else if (target.kind === 'column') {
    const row = rows.find((r) => r.id === target.row)!
    const anchor = row.columns.find((c) => c.id === target.anchor)
    const donor =
      anchor && anchor.width >= 4
        ? anchor
        : [...row.columns].sort((a, b) => b.width - a.width).find((c) => c.width >= 4)
    let index = target.index
    if (emptied && row.id === sourceRow.id && sourceRow.columns.indexOf(sourceColumn) < index)
      index -= 1
    const column = newId()
    let width: number
    if (donor) {
      width = Math.floor(donor.width / 2)
      changes.push({
        entity: 'column',
        id: donor.id,
        kind: 'update',
        fields: { width: donor.width - width },
      })
    } else {
      const split = evenSplit(row.columns.length + 1)
      width = split[index]!
      const rest = split.filter((_, i) => i !== index)
      row.columns.forEach((c, i) =>
        changes.push({ entity: 'column', id: c.id, kind: 'update', fields: { width: rest[i] } }),
      )
    }
    changes.push({
      entity: 'column',
      id: column,
      kind: 'create',
      fields: { row_id: row.id, width, position: between(row.columns, index) },
    })
    changes.push({
      entity: 'block',
      id: blockId,
      kind: 'update',
      fields: { column_id: column, position: generateKeyBetween(null, null) },
    })
  } else {
    changes.push(...newRow(rows, target.before, blockId, newId))
  }

  if (emptied) {
    changes.push({ entity: 'column', id: sourceColumn.id, kind: 'purge' })
    if (sourceRow.columns.length === 1)
      changes.push({ entity: 'row', id: sourceRow.id, kind: 'purge' })
  }
  return changes
}

function newRow(
  rows: RowModel[],
  before: string | null,
  blockId: string,
  newId: () => string,
): LayoutChange[] {
  const at = before === null ? rows.length : rows.findIndex((r) => r.id === before)
  const row = newId()
  const column = newId()
  return [
    { entity: 'row', id: row, kind: 'create', fields: { position: between(rows, at) } },
    {
      entity: 'column',
      id: column,
      kind: 'create',
      fields: { row_id: row, width: UNITS, position: generateKeyBetween(null, null) },
    },
    {
      entity: 'block',
      id: blockId,
      kind: 'update',
      fields: { column_id: column, position: generateKeyBetween(null, null) },
    },
  ]
}

/**
 * The keyboard and touch commands of the block menu (SPEC 7.2): up and down within the column,
 * past its end into a new row above or below its row; or a new row right after its row.
 */
export function commandTarget(
  page: PageModel,
  blockId: string,
  command: 'up' | 'down' | 'newRow',
): DropTarget | null {
  const source = locate(page, blockId)
  if (!source) return null
  const { row, column, index } = source
  const rowIndex = page.rows.indexOf(row)
  const lone = row.columns.length === 1 && column.blocks.length === 1
  if (command === 'newRow')
    return lone ? null : { kind: 'row', before: page.rows[rowIndex + 1]?.id ?? null }
  if (command === 'up') {
    if (index > 0) return { kind: 'stack', column: column.id, index: index - 1 }
    if (lone && rowIndex === 0) return null
    return { kind: 'row', before: lone ? page.rows[rowIndex - 1]!.id : row.id }
  }
  if (index < column.blocks.length - 1)
    return { kind: 'stack', column: column.id, index: index + 2 }
  if (lone && rowIndex === page.rows.length - 1) return null
  return { kind: 'row', before: page.rows[rowIndex + (lone ? 2 : 1)]?.id ?? null }
}

/** The changes that add a new block in a new row at the end of the page (SPEC 7.2). */
export function addBlock(
  page: PageModel,
  fields: Record<string, unknown>,
  newId: () => string = () => crypto.randomUUID(),
): LayoutChange[] {
  const block = newId()
  const changes = newRow(page.rows, null, block, newId)
  const place = changes.pop() as { fields: Record<string, unknown> }
  return [
    ...changes,
    { entity: 'block', id: block, kind: 'create', fields: { ...fields, ...place.fields } },
  ]
}

/**
 * The changes that take a block off its page (SPEC 7.2): a column it leaves empty goes and hands
 * its width to its left neighbour (or right), and a row left empty goes too.
 */
export function removeBlock(page: PageModel, blockId: string): LayoutChange[] {
  const source = locate(page, blockId)
  if (!source) return []
  const { row, column } = source
  const changes: LayoutChange[] = [{ entity: 'block', id: blockId, kind: 'purge' }]
  if (column.blocks.length > 1) return changes
  const at = row.columns.indexOf(column)
  const rest = row.columns.filter((c) => c.id !== column.id)
  const heir = rest[Math.max(0, at - 1)]
  if (heir) {
    changes.push({
      entity: 'column',
      id: heir.id,
      kind: 'update',
      fields: { width: heir.width + column.width },
    })
  }
  changes.push({ entity: 'column', id: column.id, kind: 'purge' })
  if (!rest.length) changes.push({ entity: 'row', id: row.id, kind: 'purge' })
  return changes
}

/** Widths of two neighbouring columns while their gap is dragged by some twelfths (SPEC 7.2). */
export function dragGap(left: number, right: number, delta: number): [number, number] {
  const total = left + right
  const next = Math.max(MIN_WIDTH, Math.min(total - MIN_WIDTH, left + delta))
  return [next, total - next]
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)

/** The ratio shown while a gap is dragged, such as "1 : 2". */
export function ratio(left: number, right: number): string {
  const g = gcd(left, right) || 1
  return `${left / g} : ${right / g}`
}
