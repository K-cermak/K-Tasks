/**
 * Dataset actions of SPEC 8: creating one from a template or a saved template, saving one as a
 * template, adding properties and options, and what a type change would do to the values.
 */
import { generateNKeysBetween } from 'fractional-indexing'
import { PALETTE } from '@/palette'
import { OptionPlan } from './derived'
import { insertKeys } from './positions'
import { create, defaultConfig, update } from './repo'
import { db as defaultDb, type AppDatabase, type LocalDataset, type LocalProperty } from './schema'
import { DROP, OPTION_TYPES, convert, normalize } from './values'

const byPosition = (a: { position: string; id: string }, b: { position: string; id: string }) =>
  a.position < b.position ? -1 : a.position > b.position ? 1 : a.id < b.id ? -1 : 1

export interface PlannedOption {
  /** What the view refers to the option by. */
  ref?: string
  name: string
  color: string
  group: string | null
}

export interface PlannedProperty {
  /** What the view refers to the property by. */
  ref: string
  name: string
  type: string
  config: Record<string, unknown>
  options: PlannedOption[]
  role: 'done' | 'due' | null
}

/** A dataset's structure to write: properties, options, roles and view, never items. */
export interface DatasetPlan {
  properties: PlannedProperty[]
  /** View fields (SPEC 4.8) that name properties and options by their refs. */
  view: Record<string, unknown>
}

const VIEW_FIELDS = [
  'layout',
  'filter',
  'sorts',
  'group',
  'props',
  'calcs',
  'show_done',
  'done_last',
  'freeze_title',
  'card',
] as const

/** View fields with the properties and options they name swapped for others. */
export function remapView(view: Record<string, unknown>, ids: Map<string, string>) {
  const id = (ref: unknown) => (typeof ref === 'string' ? (ids.get(ref) ?? ref) : ref)
  const idList = (list: unknown) => (Array.isArray(list) ? list.map(id) : list)
  const result: Record<string, unknown> = { ...view }
  type Node = { prop?: unknown; value?: unknown; items?: Node[] }
  const node = (n: Node): Node =>
    n.items
      ? { ...n, items: n.items.map(node) }
      : { ...n, prop: id(n.prop), value: idList(n.value) }
  if (view.filter) result.filter = node(view.filter)
  if (Array.isArray(view.sorts)) {
    result.sorts = view.sorts.map((s: { prop: string }) => ({ ...s, prop: id(s.prop) }))
  }
  const group = view.group as { prop: string; hidden: string[] } | null | undefined
  if (group) result.group = { ...group, prop: id(group.prop), hidden: idList(group.hidden) }
  if (Array.isArray(view.props)) {
    result.props = view.props.map((p: { id: string }) => ({ ...p, id: id(p.id) }))
  }
  if (view.calcs) {
    result.calcs = Object.fromEntries(
      Object.entries(view.calcs as Record<string, string>).map(([k, v]) => [id(k), v]),
    )
  }
  return result
}

/** A dataset's structure as a plan, for saving it as a template or making one from a template. */
export async function planOf(datasetId: string, db: AppDatabase = defaultDb): Promise<DatasetPlan> {
  const dataset = (await db.datasets.get(datasetId))!
  const properties = (await db.properties.where('dataset_id').equals(datasetId).toArray()).sort(
    byPosition,
  )
  const planned: PlannedProperty[] = []
  for (const p of properties) {
    const options = (await db.options.where('property_id').equals(p.id).toArray()).sort(byPosition)
    planned.push({
      ref: p.id,
      name: p.name,
      type: p.type,
      config: p.config,
      options: options.map((o) => ({ ref: o.id, name: o.name, color: o.color, group: o.group })),
      role:
        dataset.done_property_id === p.id
          ? 'done'
          : dataset.due_property_id === p.id
            ? 'due'
            : null,
    })
  }
  const view = Object.fromEntries(VIEW_FIELDS.map((f) => [f, dataset[f]]))
  return { properties: planned, view }
}

export interface NewDataset {
  name: string
  icon: string
  color: string
  kind?: 'dataset' | 'template'
  title_name?: string
  default_reminders?: unknown[]
  show_count?: boolean
}

/** Writes a new dataset with the structure of a plan, at the end of the library. */
export async function createDataset(
  fields: NewDataset,
  plan: DatasetPlan,
  db: AppDatabase = defaultDb,
): Promise<string> {
  return db.transaction('rw', [...db.syncedTables, db.outbox], async () => {
    const positions = (await db.datasets.toArray()).map((d) => d.position).sort()
    const id = await create(
      'dataset',
      { kind: 'dataset', ...fields, position: insertKeys(positions, positions.length)[0] },
      db,
    )
    const ids = new Map<string, string>()
    const roles: Record<string, string> = {}
    const keys = generateNKeysBetween(null, null, plan.properties.length)
    for (const [index, p] of plan.properties.entries()) {
      const propId = await create(
        'property',
        { dataset_id: id, name: p.name, type: p.type, config: p.config, position: keys[index] },
        db,
      )
      ids.set(p.ref, propId)
      if (p.role) roles[`${p.role}_property_id`] = propId
      const optionKeys = generateNKeysBetween(null, null, p.options.length)
      for (const [n, o] of p.options.entries()) {
        const optionId = await create(
          'option',
          {
            property_id: propId,
            name: o.name,
            color: o.color,
            group: o.group,
            position: optionKeys[n],
          },
          db,
        )
        if (o.ref) ids.set(o.ref, optionId)
      }
    }
    const view = remapView(plan.view, ids)
    await update('dataset', id, { ...roles, ...view }, db)
    return id
  })
}

/** Copies a dataset's structure into a template of the given name (SPEC 8.2). */
export async function saveAsTemplate(
  dataset: LocalDataset,
  name: string,
  db: AppDatabase = defaultDb,
): Promise<string> {
  const { icon, color, title_name, default_reminders } = dataset
  return createDataset(
    { name, icon, color, title_name, default_reminders, kind: 'template' },
    await planOf(dataset.id, db),
    db,
  )
}

/** The palette hue used least among a property's options, the first of them on a tie (SPEC 12). */
export function leastUsedColor(used: string[]): string {
  const counts = new Map<string, number>(PALETTE.map((c) => [c, 0]))
  for (const c of used) if (counts.has(c)) counts.set(c, counts.get(c)! + 1)
  let best: string = PALETTE[0]
  for (const c of PALETTE) if (counts.get(c)! < counts.get(best)!) best = c
  return best
}

/** Adds a property at the end; a status property gets its three options (SPEC 4.3). */
export async function addProperty(
  datasetId: string,
  { name, type }: { name: string; type: string },
  statusNames: [string, string, string],
  db: AppDatabase = defaultDb,
): Promise<string> {
  return db.transaction('rw', [...db.syncedTables, db.outbox], async () => {
    const siblings = (await db.properties.where('dataset_id').equals(datasetId).toArray()).sort(
      byPosition,
    )
    const id = await create(
      'property',
      {
        dataset_id: datasetId,
        name,
        type,
        position: insertKeys(
          siblings.map((p) => p.position),
          siblings.length,
        )[0],
      },
      db,
    )
    if (type === 'status') {
      const keys = generateNKeysBetween(null, null, 3)
      const groups = ['todo', 'progress', 'done'] as const
      const colors = ['graphite', 'blue', 'green'] as const
      for (const n of [0, 1, 2]) {
        await create(
          'option',
          {
            property_id: id,
            name: statusNames[n],
            group: groups[n],
            color: colors[n],
            position: keys[n],
          },
          db,
        )
      }
    }
    return id
  })
}

/** Adds an option at the end of its property, or of its group for a status, in the least used hue. */
export async function addOption(
  property: LocalProperty,
  name: string,
  group: string | null = null,
  db: AppDatabase = defaultDb,
): Promise<string> {
  const options = (await db.options.where('property_id').equals(property.id).toArray()).sort(
    byPosition,
  )
  const inGroup = property.type === 'status' ? (group ?? 'todo') : null
  // A status option goes after the last of its group, so the groups stay together.
  let index = options.length
  if (inGroup) {
    const last = options.map((o) => o.group).lastIndexOf(inGroup)
    if (last >= 0) index = last + 1
  }
  return create(
    'option',
    {
      property_id: property.id,
      name,
      group: inGroup,
      color: leastUsedColor(options.map((o) => o.color)),
      position: insertKeys(
        options.map((o) => o.position),
        index,
      )[0],
    },
    db,
  )
}

/** How many values a type change would convert and how many it would drop (SPEC 8.3). */
export async function conversionPreview(
  property: LocalProperty,
  newType: string,
  yes: string,
  db: AppDatabase = defaultDb,
): Promise<{ converted: number; dropped: number }> {
  const plan = await OptionPlan.of(db, property)
  const sourceOptions = new Map(plan.options)
  if (!OPTION_TYPES.has(newType)) plan.options = new Map()
  const config = defaultConfig(newType)
  let converted = 0
  let dropped = 0
  for (const item of await db.items.where('dataset_id').equals(property.dataset_id).sortBy('id')) {
    const value = item.values[property.id]
    if (value === undefined || value === null) continue
    let result = convert(value, property.type, newType, sourceOptions, plan, yes)
    if (result !== DROP) result = normalize(newType, config, result, plan.options)
    if (result === DROP) dropped += 1
    else converted += 1
  }
  return { converted, dropped }
}
