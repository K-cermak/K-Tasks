import { describe, expect, it } from 'vitest'
import {
  addBlock,
  commandTarget,
  dragGap,
  dropTarget,
  evenSplit,
  moveBlock,
  pageModel,
  ratio,
  removeBlock,
  type LayoutChange,
  type PageGeometry,
  type PageModel,
} from './page'

/** A page from a compact spec: rows of columns of block IDs, with widths. */
function page(spec: [number, string[]][][]): PageModel {
  const rows: { id: string; position: string }[] = []
  const columns: { id: string; row_id: string; width: number; position: string }[] = []
  const blocks: { id: string; column_id: string; position: string }[] = []
  spec.forEach((row, r) => {
    rows.push({ id: `r${r}`, position: `a${r}` })
    row.forEach(([width, ids], c) => {
      columns.push({ id: `r${r}c${c}`, row_id: `r${r}`, width, position: `a${c}` })
      ids.forEach((id, b) => blocks.push({ id, column_id: `r${r}c${c}`, position: `a${b}` }))
    })
  })
  return pageModel(rows, columns, blocks)
}

/** Rows 100 px tall, columns side by side on a 1200 px page, blocks 50 px each. */
function geometry(model: PageModel): PageGeometry {
  return {
    rows: model.rows.map((row, r) => {
      const total = row.columns.reduce((sum, c) => sum + c.width, 0)
      let left = 0
      return {
        id: row.id,
        rect: { left: 0, right: 1200, top: r * 120, bottom: r * 120 + 100 },
        columns: row.columns.map((c) => {
          const width = (1200 * c.width) / total
          const rect = { left, right: left + width, top: r * 120, bottom: r * 120 + 100 }
          left += width
          return {
            id: c.id,
            rect,
            blocks: c.blocks.map((b, i) => ({
              id: b.id,
              rect: { ...rect, top: rect.top + i * 50, bottom: rect.top + i * 50 + 50 },
            })),
          }
        }),
      }
    }),
  }
}

const ids = () => {
  let n = 0
  return () => `new${++n}`
}

const summary = (changes: LayoutChange[]) =>
  changes.map((c) => [
    c.entity,
    c.id,
    c.kind,
    c.kind === 'purge' ? null : (c.fields.width ?? c.fields.column_id ?? null),
  ])

describe('drop targets', () => {
  const model = page([
    [
      [8, ['a', 'b']],
      [4, ['c']],
    ],
    [[12, ['d']]],
  ])
  const geo = geometry(model)

  it('makes a new column beside a column, a stack inside it, and a new row along a row edge', () => {
    expect(dropTarget(model, geo, 30, 60, 'd')).toEqual({
      kind: 'column',
      row: 'r0',
      index: 0,
      anchor: 'r0c0',
    })
    expect(dropTarget(model, geo, 1190, 60, 'd')).toEqual({
      kind: 'column',
      row: 'r0',
      index: 2,
      anchor: 'r0c1',
    })
    expect(dropTarget(model, geo, 400, 70, 'd')).toEqual({
      kind: 'stack',
      column: 'r0c0',
      index: 1,
    })
    expect(dropTarget(model, geo, 400, 95, 'd')).toEqual({ kind: 'row', before: 'r1' })
    expect(dropTarget(model, geo, 400, 3, 'd')).toEqual({ kind: 'row', before: 'r0' })
    expect(dropTarget(model, geo, 400, 110, 'd')).toEqual({ kind: 'row', before: 'r1' })
    expect(dropTarget(model, geo, 400, 500, 'a')).toEqual({ kind: 'row', before: null })
  })

  it('treats above or below a block alone in a single-column row as a new row', () => {
    expect(dropTarget(model, geo, 600, 125, 'a')).toEqual({ kind: 'row', before: 'r1' })
    expect(dropTarget(model, geo, 600, 200, 'a')).toEqual({ kind: 'row', before: null })
    expect(dropTarget(model, geo, 600, 160, 'd')).toBeNull()
  })

  it('offers no fifth column, except for reordering a lone block in its own row', () => {
    const full = page([
      [
        [3, ['a']],
        [3, ['b']],
        [3, ['c']],
        [3, ['d']],
      ],
      [[12, ['e']]],
    ])
    const geo = geometry(full)
    expect(dropTarget(full, geo, 5, 50, 'e')).toEqual({ kind: 'stack', column: 'r0c0', index: 1 })
    expect(dropTarget(full, geo, 5, 50, 'd')).toEqual({
      kind: 'column',
      row: 'r0',
      index: 0,
      anchor: 'r0c0',
    })
  })
})

describe('moving blocks', () => {
  it('moves within a column', () => {
    const model = page([[[12, ['a', 'b', 'c']]]])
    const [change] = moveBlock(model, 'c', { kind: 'stack', column: 'r0c0', index: 0 })
    expect(change).toMatchObject({ entity: 'block', id: 'c', fields: { column_id: 'r0c0' } })
    expect((change as unknown as { fields: { position: string } }).fields.position < 'a0').toBe(
      true,
    )
  })

  it('gives a new column half of its neighbour, or of the widest when that is too narrow', () => {
    const model = page([
      [
        [9, ['a']],
        [3, ['b']],
      ],
      [[12, ['c', 'x']]],
    ])
    expect(
      summary(
        moveBlock(model, 'c', { kind: 'column', row: 'r0', index: 0, anchor: 'r0c0' }, ids()),
      ),
    ).toEqual([
      ['column', 'r0c0', 'update', 5],
      ['column', 'new1', 'create', 4],
      ['block', 'c', 'update', 'new1'],
    ])
    expect(
      summary(
        moveBlock(model, 'c', { kind: 'column', row: 'r0', index: 2, anchor: 'r0c1' }, ids()),
      ),
    ).toEqual([
      ['column', 'r0c0', 'update', 5],
      ['column', 'new1', 'create', 4],
      ['block', 'c', 'update', 'new1'],
    ])
    // No column wide enough to halve, as after concurrent edits: an even split.
    const narrow = page([
      [
        [2, ['a']],
        [3, ['b']],
        [3, ['c']],
      ],
      [[12, ['e', 'f']]],
    ])
    expect(
      summary(
        moveBlock(narrow, 'e', { kind: 'column', row: 'r0', index: 0, anchor: 'r0c0' }, ids()),
      ),
    ).toEqual([
      ['column', 'r0c0', 'update', 3],
      ['column', 'r0c1', 'update', 3],
      ['column', 'r0c2', 'update', 3],
      ['column', 'new1', 'create', 3],
      ['block', 'e', 'update', 'new1'],
    ])
  })

  it('removes an emptied column, giving its width to its left neighbour, and an emptied row', () => {
    const model = page([
      [
        [4, ['a']],
        [8, ['b']],
      ],
      [[12, ['c']]],
    ])
    expect(summary(moveBlock(model, 'b', { kind: 'stack', column: 'r1c0', index: 1 }))).toEqual([
      ['column', 'r0c0', 'update', 12],
      ['block', 'b', 'update', 'r1c0'],
      ['column', 'r0c1', 'purge', null],
    ])
    expect(summary(moveBlock(model, 'a', { kind: 'stack', column: 'r1c0', index: 0 }))).toEqual([
      ['column', 'r0c1', 'update', 12],
      ['block', 'a', 'update', 'r1c0'],
      ['column', 'r0c0', 'purge', null],
    ])
    expect(summary(moveBlock(model, 'c', { kind: 'stack', column: 'r0c0', index: 1 }))).toEqual([
      ['block', 'c', 'update', 'r0c0'],
      ['column', 'r1c0', 'purge', null],
      ['row', 'r1', 'purge', null],
    ])
  })

  it('moves a lone block within its own row by moving its column with its width', () => {
    const model = page([
      [
        [4, ['a']],
        [8, ['b', 'c']],
      ],
    ])
    const changes = moveBlock(model, 'a', { kind: 'column', row: 'r0', index: 2, anchor: 'r0c1' })
    expect(changes).toHaveLength(1)
    expect(changes[0]).toMatchObject({ entity: 'column', id: 'r0c0', kind: 'update' })
    expect((changes[0] as unknown as { fields: { position: string } }).fields.position > 'a1').toBe(
      true,
    )
  })

  it('makes a new row with one full-width column', () => {
    const model = page([
      [
        [6, ['a']],
        [6, ['b']],
      ],
    ])
    expect(summary(moveBlock(model, 'a', { kind: 'row', before: null }, ids()))).toEqual([
      ['column', 'r0c1', 'update', 12],
      ['row', 'new1', 'create', null],
      ['column', 'new2', 'create', 12],
      ['block', 'a', 'update', 'new2'],
      ['column', 'r0c0', 'purge', null],
    ])
  })
})

describe('commands and gaps', () => {
  const model = page([
    [
      [6, ['a', 'b']],
      [6, ['c']],
    ],
    [[12, ['d']]],
  ])

  it('move a block up, down and to a new row without a pointer', () => {
    expect(commandTarget(model, 'b', 'up')).toEqual({ kind: 'stack', column: 'r0c0', index: 0 })
    expect(commandTarget(model, 'a', 'down')).toEqual({ kind: 'stack', column: 'r0c0', index: 2 })
    expect(commandTarget(model, 'a', 'up')).toEqual({ kind: 'row', before: 'r0' })
    expect(commandTarget(model, 'c', 'down')).toEqual({ kind: 'row', before: 'r1' })
    expect(commandTarget(model, 'd', 'up')).toEqual({ kind: 'row', before: 'r0' })
    expect(commandTarget(model, 'd', 'down')).toBeNull()
    expect(commandTarget(model, 'd', 'newRow')).toBeNull()
    expect(commandTarget(model, 'c', 'newRow')).toEqual({ kind: 'row', before: 'r1' })
  })

  it('adds a block in a new row at the end', () => {
    const changes = addBlock(model, { kind: 'divider', page_id: 'p' }, ids())
    expect(summary(changes)).toEqual([
      ['row', 'new2', 'create', null],
      ['column', 'new3', 'create', 12],
      ['block', 'new1', 'create', 'new3'],
    ])
    expect(changes[2]).toMatchObject({ fields: { kind: 'divider', page_id: 'p' } })
  })

  it('removes a block, an emptied column handing its width on, an emptied row going too', () => {
    expect(summary(removeBlock(model, 'b'))).toEqual([['block', 'b', 'purge', null]])
    expect(summary(removeBlock(model, 'c'))).toEqual([
      ['block', 'c', 'purge', null],
      ['column', 'r0c0', 'update', 12],
      ['column', 'r0c1', 'purge', null],
    ])
    expect(summary(removeBlock(model, 'd'))).toEqual([
      ['block', 'd', 'purge', null],
      ['column', 'r1c0', 'purge', null],
      ['row', 'r1', 'purge', null],
    ])
  })

  it('drags a gap in twelfths, never below two, and shows the ratio', () => {
    expect(dragGap(6, 6, -2)).toEqual([4, 8])
    expect(dragGap(6, 6, -9)).toEqual([2, 10])
    expect(dragGap(6, 6, 9)).toEqual([10, 2])
    expect(ratio(4, 8)).toBe('1 : 2')
    expect(ratio(5, 7)).toBe('5 : 7')
    expect(evenSplit(5)).toEqual([3, 3, 2, 2, 2])
  })
})
