/**
 * The derived changes of SPEC 5.5, applied on this device so the interface is right offline. The
 * twin of backend/app/services/merge; neither side records extra ops for them, and the server's
 * identical result arrives with the next pull. Tested against shared/fixtures/.
 *
 * Every function here must run inside a transaction that includes all synced tables and the outbox.
 * Rows the server would tombstone are simply removed here, with their pending ops.
 */
import { generateKeyBetween } from 'fractional-indexing'
import { isDone, datasetContext } from './derive'
import { deduplicated, foldName, optionColor, optionId } from './names'
import { dropPending } from './outbox'
import type {
  AppDatabase,
  Entity,
  LocalBlock,
  LocalItem,
  LocalOption,
  LocalProperty,
} from './schema'
import { DROP, OPTION_TYPES, convert, normalize, type OptionInfo, type OptionSink } from './values'

const ROLE_TYPES: Record<'done_property_id' | 'due_property_id', ReadonlySet<string>> = {
  done_property_id: new Set(['checkbox', 'status']),
  due_property_id: new Set(['date']),
}

function info(option: LocalOption): OptionInfo {
  return {
    id: option.id,
    name: option.name,
    position: option.position,
    group: option.group,
    color: option.color,
  }
}

function byPosition(a: { position: string; id: string }, b: { position: string; id: string }) {
  return a.position < b.position ? -1 : a.position > b.position ? 1 : a.id < b.id ? -1 : 1
}

async function remove(db: AppDatabase, entity: Entity, id: string): Promise<void> {
  await db.syncedTable(entity).delete(id)
  await dropPending(db, entity, id)
}

/** The row an op purges goes, but the purge op itself stays in the outbox. */
async function removeRoot(db: AppDatabase, entity: Entity, id: string): Promise<void> {
  await db.syncedTable(entity).delete(id)
}

/** The options of one property as values are converted into it, creating missing ones by name. */
export class OptionPlan implements OptionSink {
  options: Map<string, OptionInfo>
  rows: Map<string, LocalOption>
  private byName = new Map<string, string>()
  private created = new Map<string, { name: string; group: string | null; color: string }>()

  private constructor(
    private readonly db: AppDatabase,
    readonly property: LocalProperty,
    rows: LocalOption[],
  ) {
    this.rows = new Map(rows.map((o) => [o.id, o]))
    this.options = new Map(rows.map((o) => [o.id, info(o)]))
    for (const o of [...rows].sort(byPosition)) {
      const key = foldName(o.name)
      if (!this.byName.has(key)) this.byName.set(key, o.id)
    }
  }

  static async of(db: AppDatabase, property: LocalProperty): Promise<OptionPlan> {
    return new OptionPlan(
      db,
      property,
      await db.options.where('property_id').equals(property.id).toArray(),
    )
  }

  optionFor(name: string, group: string | null, color?: string): string {
    const key = foldName(name)
    const known = this.byName.get(key)
    if (known) return known
    const id = optionId(this.property.id, name)
    this.byName.set(key, id)
    // A live option with the deterministic ID was renamed since; it still is that option.
    if (this.rows.has(id)) return id
    const trimmed = name.trim().slice(0, 100)
    const hue = color ?? optionColor(trimmed)
    this.created.set(id, { name: trimmed, group, color: hue })
    this.options.set(id, { id, name: trimmed, position: '', group, color: hue })
    return id
  }

  async create(): Promise<void> {
    let last =
      [...this.rows.values()]
        .map((o) => o.position)
        .sort()
        .at(-1) ?? null
    const ordered = [...this.created].sort(([, a], [, b]) =>
      foldName(a.name) < foldName(b.name) ? -1 : 1,
    )
    for (const [id, { name, group, color }] of ordered) {
      last = generateKeyBetween(last, null)
      const row: LocalOption = {
        id,
        property_id: this.property.id,
        name,
        group,
        color,
        position: last,
        serverSeq: 0,
      }
      await this.db.options.put(row)
      this.rows.set(id, row)
    }
    this.created.clear()
  }
}

/** Converts every value of a property to its new type (SPEC 5.5). */
export async function convertProperty(
  db: AppDatabase,
  property: LocalProperty,
  oldType: string,
  yes: string,
): Promise<void> {
  const newType = property.type
  const plan = await OptionPlan.of(db, property)
  const sourceOptions = new Map(plan.options)
  if (!OPTION_TYPES.has(newType)) plan.options = new Map()
  const items = await db.items.where('dataset_id').equals(property.dataset_id).sortBy('id')
  for (const item of items) {
    const current = item.values[property.id]
    if (current === undefined || current === null) continue
    let converted = convert(current, oldType, newType, sourceOptions, plan, yes)
    if (converted !== DROP) converted = normalize(newType, property.config, converted, plan.options)
    const values = { ...item.values }
    if (converted === DROP) delete values[property.id]
    else values[property.id] = converted
    await db.items.update(item.id, { values })
  }
  await plan.create()
  for (const option of plan.rows.values()) {
    if (OPTION_TYPES.has(oldType) && !OPTION_TYPES.has(newType)) {
      await remove(db, 'option', option.id)
    } else if (newType === 'status' && option.group === null) {
      await db.options.update(option.id, { group: 'todo' })
    } else if (newType !== 'status' && option.group !== null) {
      await db.options.update(option.id, { group: null })
    }
  }
  const dataset = await db.datasets.get(property.dataset_id)
  for (const [role, types] of Object.entries(ROLE_TYPES) as [
    keyof typeof ROLE_TYPES,
    Set<string>,
  ][]) {
    if (dataset?.[role] === property.id && !types.has(newType)) {
      await db.datasets.update(dataset.id, { [role]: null })
    }
  }
}

export async function purgeProperty(db: AppDatabase, property: LocalProperty): Promise<void> {
  for (const option of await db.options.where('property_id').equals(property.id).toArray()) {
    await remove(db, 'option', option.id)
  }
  for (const item of await db.items.where('dataset_id').equals(property.dataset_id).toArray()) {
    if (!(property.id in item.values)) continue
    const values = { ...item.values }
    delete values[property.id]
    await db.items.update(item.id, { values })
  }
  const dataset = await db.datasets.get(property.dataset_id)
  for (const role of Object.keys(ROLE_TYPES) as (keyof typeof ROLE_TYPES)[]) {
    if (dataset?.[role] === property.id) await db.datasets.update(dataset.id, { [role]: null })
  }
  await removeRoot(db, 'property', property.id)
}

export async function purgeOption(db: AppDatabase, option: LocalOption): Promise<void> {
  await removeRoot(db, 'option', option.id)
  const property = await db.properties.get(option.property_id)
  if (!property) return
  for (const item of await db.items.where('dataset_id').equals(property.dataset_id).toArray()) {
    const current = item.values[property.id]
    const values = { ...item.values }
    if (current === option.id) delete values[property.id]
    else if (Array.isArray(current) && current.includes(option.id)) {
      const rest = current.filter((id) => id !== option.id)
      if (rest.length) values[property.id] = rest
      else delete values[property.id]
    } else continue
    await db.items.update(item.id, { values })
  }
}

/** Values of one dataset as values of another: same name and type, options by name. */
class ValueMapper {
  private plans = new Map<string, OptionPlan>()
  private sourcePlans = new Map<string, OptionPlan>()

  private constructor(
    private readonly db: AppDatabase,
    private readonly source: Map<string, LocalProperty>,
    private readonly target: Map<string, LocalProperty>,
  ) {}

  static async of(db: AppDatabase, sourceId: string, targetId: string): Promise<ValueMapper> {
    const source = await db.properties.where('dataset_id').equals(sourceId).toArray()
    const targets = (await db.properties.where('dataset_id').equals(targetId).toArray()).sort(
      byPosition,
    )
    const target = new Map<string, LocalProperty>()
    for (const p of targets) {
      const key = `${foldName(p.name)}\u0000${p.type}`
      if (!target.has(key)) target.set(key, p)
    }
    return new ValueMapper(db, new Map(source.map((p) => [p.id, p])), target)
  }

  private async plan(cache: Map<string, OptionPlan>, property: LocalProperty) {
    let plan = cache.get(property.id)
    if (!plan) cache.set(property.id, (plan = await OptionPlan.of(this.db, property)))
    return plan
  }

  async mapped(values: Record<string, unknown>): Promise<Record<string, unknown>> {
    const result: Record<string, unknown> = {}
    for (const [id, value] of Object.entries(values)) {
      const source = this.source.get(id)
      const target = source && this.target.get(`${foldName(source.name)}\u0000${source.type}`)
      if (!source || !target) continue
      if (!OPTION_TYPES.has(source.type)) {
        result[target.id] = value
        continue
      }
      const sourcePlan = await this.plan(this.sourcePlans, source)
      const plan = await this.plan(this.plans, target)
      const keep = source.type === 'status'
      const ids: string[] = []
      for (const optionId of Array.isArray(value) ? (value as string[]) : [value as string]) {
        const option = sourcePlan.rows.get(optionId)
        if (!option) continue
        // A done item stays done: a created status option keeps its group and colour.
        ids.push(
          plan.optionFor(option.name, keep ? option.group : null, keep ? option.color : undefined),
        )
      }
      if (ids.length) result[target.id] = source.type === 'multi' ? ids : ids[0]
    }
    return result
  }

  async create(): Promise<void> {
    for (const plan of this.plans.values()) await plan.create()
  }
}

/** Maps the values of an item and its subtasks into the dataset it moved to (SPEC 5.5). */
export async function moveItem(
  db: AppDatabase,
  item: LocalItem,
  oldDatasetId: string,
  keepParent: boolean,
): Promise<void> {
  const mapper = await ValueMapper.of(db, oldDatasetId, item.dataset_id)
  const moved: LocalItem[] = [
    item,
    ...(await db.items.where('parent_id').equals(item.id).toArray()),
  ]
  for (const row of moved) {
    const changes: Partial<LocalItem> = {
      dataset_id: item.dataset_id,
      values: await mapper.mapped(row.values),
    }
    if (row === item && row.parent_id !== null && !keepParent) changes.parent_id = null
    await db.items.update(row.id, changes)
  }
  // The options first: whether an item is done can depend on a status option just created.
  await mapper.create()
  const ctx = await datasetContext(db, item.dataset_id)
  for (const { id } of moved) {
    const row = await db.items.get(id)
    if (row && row.completed_at !== null && !isDone(row, ctx)) {
      await db.items.update(id, { completed_at: null })
    }
  }
}

export async function purgeItem(db: AppDatabase, itemId: string, root = true): Promise<void> {
  for (const sub of await db.items.where('parent_id').equals(itemId).toArray()) {
    await purgeItem(db, sub.id, false)
  }
  for (const attachment of await db.attachments.where('item_id').equals(itemId).toArray()) {
    await remove(db, 'attachment', attachment.id)
  }
  await (root ? removeRoot : remove)(db, 'item', itemId)
}

async function linksTo(
  db: AppDatabase,
  key: 'page' | 'dataset',
  id: string,
): Promise<LocalBlock[]> {
  return db.blocks.filter((b) => b.kind === 'link' && b.target?.[key] === id).toArray()
}

/** Removes blocks, then the columns and rows that leaves empty. */
export async function removeBlocks(db: AppDatabase, blocks: LocalBlock[]): Promise<void> {
  const columns = new Set(blocks.map((b) => b.column_id))
  for (const block of blocks) await remove(db, 'block', block.id)
  const rows = new Set<string>()
  for (const columnId of columns) {
    const column = await db.columns.get(columnId)
    if (!column || (await db.blocks.where('column_id').equals(columnId).count())) continue
    rows.add(column.row_id)
    await remove(db, 'column', columnId)
  }
  for (const rowId of rows) {
    if (!(await db.columns.where('row_id').equals(rowId).count())) await remove(db, 'row', rowId)
  }
}

export async function purgeDataset(db: AppDatabase, datasetId: string): Promise<void> {
  for (const item of await db.items.where('dataset_id').equals(datasetId).toArray()) {
    for (const attachment of await db.attachments.where('item_id').equals(item.id).toArray()) {
      await remove(db, 'attachment', attachment.id)
    }
    await remove(db, 'item', item.id)
  }
  for (const property of await db.properties.where('dataset_id').equals(datasetId).toArray()) {
    for (const option of await db.options.where('property_id').equals(property.id).toArray()) {
      await remove(db, 'option', option.id)
    }
    await remove(db, 'property', property.id)
  }
  await removeBlocks(db, [
    ...(await db.blocks.where('dataset_id').equals(datasetId).toArray()),
    ...(await linksTo(db, 'dataset', datasetId)),
  ])
  await removeRoot(db, 'dataset', datasetId)
}

export async function purgePage(db: AppDatabase, pageId: string): Promise<void> {
  for (const block of await db.blocks.where('page_id').equals(pageId).toArray()) {
    await remove(db, 'block', block.id)
  }
  for (const row of await db.rows.where('page_id').equals(pageId).toArray()) {
    for (const column of await db.columns.where('row_id').equals(row.id).toArray()) {
      await remove(db, 'column', column.id)
    }
    await remove(db, 'row', row.id)
  }
  await removeBlocks(db, await linksTo(db, 'page', pageId))
  await removeRoot(db, 'page', pageId)
}

/** The name a property or option gets when another one already has it, as the server decides. */
export function uniqueName(name: string, siblings: { id: string; name: string }[], id: string) {
  return deduplicated(
    name,
    new Set(siblings.filter((s) => s.id !== id).map((s) => foldName(s.name))),
    100,
  )
}
