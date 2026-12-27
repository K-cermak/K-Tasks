import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import type { Plugin } from 'vite'

/** The file the server merges into /third-party-notices.txt, written next to index.html. */
export const WEB_NOTICES_FILE = 'third-party-notices-web.txt'

const LICENSE_FILE = /^(licen[cs]e|copying|notice)([.-].*)?$/i

/**
 * The directory of the npm package a module or asset comes from, or null for the app's own files.
 * pnpm nests packages (node_modules/.pnpm/x@1/node_modules/x), so the last node_modules counts.
 */
export function packageDir(id: string): string | null {
  const path = id.replace(/^\0/, '').split('?')[0].replaceAll('\\', '/')
  const marker = '/node_modules/'
  const at = path.lastIndexOf(marker)
  if (at < 0) return null
  const rest = path.slice(at + marker.length).split('/')
  const length = rest[0]?.startsWith('@') ? 2 : 1
  if (rest.length <= length || rest[0] === '.pnpm') return null
  return path.slice(0, at + marker.length) + rest.slice(0, length).join('/')
}

interface PackageJson {
  name: string
  version: string
  license?: string | { type?: string }
  homepage?: string
  repository?: string | { url?: string }
}

function packageUrl(pkg: PackageJson): string {
  const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url
  const url = repo ?? pkg.homepage ?? `https://www.npmjs.com/package/${pkg.name}`
  return url
    .replace(/^git\+/, '')
    .replace(/\.git$/, '')
    .replace(/^git:\/\//, 'https://')
    .replace(/^github:/, 'https://github.com/')
}

/** One package's entry: name, version, licence, where it comes from and its licence files. */
export function noticeEntry(dir: string): { key: string; text: string } {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as PackageJson
  const license = (typeof pkg.license === 'string' ? pkg.license : pkg.license?.type) ?? 'UNKNOWN'
  const files = readdirSync(dir)
    .filter((name) => LICENSE_FILE.test(name))
    .sort()
  const texts = files.map((name) => readFileSync(join(dir, name), 'utf8').trim())
  const body = texts.length ? texts.join('\n\n') : 'The package includes no license file.'
  const text = `${pkg.name} ${pkg.version} — ${license}\n${packageUrl(pkg)}\n\n${body}\n`
  return { key: `${pkg.name}@${pkg.version}`, text }
}

/** Workbox modules mark themselves in the code they add to a service worker. */
const WORKBOX_MARKER = /workbox:([a-z-]+):/g

interface Options {
  /** Also read the generated service worker for Workbox modules (generateSW builds it outside Vite). */
  workboxIn?: string[]
  /**
   * Entries for code a package copies into its own files without shipping that code's licence, by
   * the name of the package that carries it, as files relative to the project root.
   */
  inlined?: Record<string, string[]>
}

/**
 * Lists the npm packages that end up in the built web app with their licences, for the
 * third-party notices. Only what the bundle contains counts, so build tools stay out.
 * `serviceWorker()` goes into vite-plugin-pwa's own build of an injectManifest worker.
 */
export function thirdPartyNotices(options: Options = {}): { app: Plugin; serviceWorker: Plugin } {
  const dirs = new Set<string>()
  let outDir = ''
  let root = ''

  const collect = (name: string): Plugin => ({
    name,
    apply: 'build',
    generateBundle(_, bundle) {
      for (const output of Object.values(bundle)) {
        const ids = output.type === 'chunk' ? Object.keys(output.modules) : output.originalFileNames
        for (const id of ids) {
          const dir = packageDir(id)
          if (dir) dirs.add(dir)
        }
      }
    },
  })

  const app: Plugin = {
    ...collect('third-party-notices'),
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
      root = config.root
    },
    // After vite-plugin-pwa, which builds the service worker when the app bundle is closed.
    closeBundle: {
      order: 'post',
      sequential: true,
      handler() {
        if (options.workboxIn?.length) {
          // pnpm keeps Workbox out of reach of the app, so it is found through the plugin that uses it.
          const pwa = createRequire(
            createRequire(join(root, 'package.json')).resolve('vite-plugin-pwa'),
          )
          const workbox = createRequire(pwa.resolve('workbox-build'))
          for (const file of options.workboxIn.flatMap((pattern) => matching(outDir, pattern))) {
            for (const [, module] of readFileSync(file, 'utf8').matchAll(WORKBOX_MARKER)) {
              dirs.add(dirname(workbox.resolve(`workbox-${module}/package.json`)))
            }
          }
        }
        const entries = new Map<string, string>()
        for (const dir of dirs) {
          const { key, text } = noticeEntry(dir)
          entries.set(key, text)
          for (const file of options.inlined?.[key.slice(0, key.lastIndexOf('@'))] ?? []) {
            const extra = readFileSync(join(root, file), 'utf8').trim() + '\n'
            entries.set(extra.slice(0, extra.indexOf(' — ')), extra)
          }
        }
        const sorted = [...entries.entries()].sort(([a], [b]) => a.localeCompare(b))
        writeFileSync(join(outDir, WEB_NOTICES_FILE), sorted.map(([, text]) => text).join('\n'))
      },
    },
  }
  return { app, serviceWorker: collect('third-party-notices-sw') }
}

function matching(dir: string, pattern: string): string[] {
  const regex = new RegExp(`^${pattern.replaceAll('.', '\\.').replaceAll('*', '.*')}$`)
  return readdirSync(dir)
    .filter((name) => regex.test(name))
    .map((name) => join(dir, name))
}
