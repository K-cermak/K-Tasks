// Writes src/iconSet.json, every Lucide icon with its categories and English keywords, for the icon
// picker. The npm package has the drawings only, so the categories and keywords come from the Lucide
// repository at the installed version. Run with `just icon-set` after updating @lucide/vue.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const packageDir = fileURLToPath(new URL('../node_modules/@lucide/vue/', import.meta.url))
const target = fileURLToPath(new URL('../src/iconSet.json', import.meta.url))

// Lucide's categories merged into those of the picker (ICON_CATEGORIES in src/icons.ts).
const MERGED: Record<string, string> = {
  home: 'home',
  buildings: 'home',
  tools: 'home',
  'food-beverage': 'food',
  travel: 'travel',
  transportation: 'travel',
  navigation: 'travel',
  logistics: 'travel',
  sports: 'sports',
  gaming: 'sports',
  nature: 'nature',
  animals: 'nature',
  weather: 'nature',
  sustainability: 'nature',
  medical: 'health',
  accessibility: 'health',
  education: 'science',
  science: 'science',
  shopping: 'shopping',
  finance: 'shopping',
  people: 'people',
  account: 'people',
  social: 'people',
  emoji: 'people',
  multimedia: 'media',
  photography: 'media',
  design: 'media',
  communication: 'communication',
  mail: 'communication',
  notifications: 'communication',
  time: 'time',
  files: 'files',
  charts: 'files',
  devices: 'technology',
  connectivity: 'technology',
  security: 'technology',
  development: 'technology',
  ai: 'technology',
  text: 'text',
  'letters-digits': 'text',
  math: 'text',
  shapes: 'shapes',
  layout: 'shapes',
  arrows: 'shapes',
  cursors: 'shapes',
}

interface Meta {
  tags: string[]
  categories: string[]
}
type Node = [string, Record<string, string>][]

const { version } = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as {
  version: string
}
const response = await fetch(
  `https://codeload.github.com/lucide-icons/lucide/tar.gz/refs/tags/${version}`,
)
if (!response.ok) throw new Error(`Lucide ${version}: HTTP ${response.status}`)
const dir = mkdtempSync(join(tmpdir(), 'lucide-'))
const metas = new Map<string, Meta>()
try {
  const archive = join(dir, 'lucide.tar.gz')
  writeFileSync(archive, Buffer.from(await response.arrayBuffer()))
  execFileSync('tar', ['-xzf', archive, '-C', dir, '--strip-components', '1'])
  for (const file of readdirSync(join(dir, 'icons'))) {
    if (!file.endsWith('.json')) continue
    metas.set(file.slice(0, -5), JSON.parse(readFileSync(join(dir, 'icons', file), 'utf8')) as Meta)
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}

/** A variant names its base icon as `$extends:<icon>` instead of repeating its values. */
function resolve(name: string, field: keyof Meta): string[] {
  return (metas.get(name)?.[field] ?? []).flatMap((value) => {
    if (value.startsWith('$extends:')) return resolve(value.slice('$extends:'.length), field)
    return value.startsWith('$') ? [] : [value]
  })
}

const lines: string[] = []
for (const name of [...metas.keys()].sort()) {
  const url = pathToFileURL(join(packageDir, 'dist/esm/icons', `${name}.mjs`)).href
  const { __iconData } = (await import(url)) as { __iconData: { node: Node } }
  const categories = resolve(name, 'categories').map((category) => {
    const merged = MERGED[category]
    if (!merged) throw new Error(`Lucide has a new category, add it to MERGED: ${category}`)
    return merged
  })
  if (!categories.length) throw new Error(`No category: ${name}`)
  const entry = {
    categories: [...new Set(categories)],
    tags: [...new Set(resolve(name, 'tags').map((tag) => tag.toLowerCase()))].join(' '),
    // The keys only help Vue tell the parts of a drawing apart; random, they would not compress.
    node: __iconData.node.map(([tag, { key: _key, ...attributes }]) => [tag, attributes]),
  }
  lines.push(`${JSON.stringify(name)}:${JSON.stringify(entry)}`)
}
// One line per icon, so an update of Lucide shows as the icons it changed.
writeFileSync(target, `{\n${lines.join(',\n')}\n}\n`)
console.log(`Lucide ${version}: ${lines.length} icons`)
