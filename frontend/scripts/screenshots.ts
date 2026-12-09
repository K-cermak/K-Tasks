// Renders the README and website screenshots in Images from a fresh instance.
// Run with `just screenshots`, which starts that instance; the base URL is the first argument.
// shortcut: only the empty shell exists so far; sample datasets and pages come with milestone 10.
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from '@playwright/test'

const base = process.argv[2] ?? 'http://127.0.0.1:18450'
const outDir = fileURLToPath(new URL('../../Images/', import.meta.url))
mkdirSync(outDir, { recursive: true })

const account = { display_name: 'Alex', email: 'alex@example.com', password: 'sample-password' }

const browser = await chromium.launch()
const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 } })
const setup = await context.request.post('/api/v1/auth/setup', { data: account })
if (!setup.ok()) throw new Error(`Setup failed: ${setup.status()} ${await setup.text()}`)

async function shoot(page: Page, file: string): Promise<void> {
  // A pointer over the rail expands it.
  await page.mouse.move(page.viewportSize()!.width / 2, 32)
  // Let fades settle, so nothing is caught mid-way.
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${outDir}${file}` })
  console.log(`Wrote Images/${file}`)
}

/** The desktop and phone layouts in both themes, at the given pixel density. */
async function series(scale: number, name: (view: 'desktop' | 'phone', theme: string) => string) {
  const shots = await browser.newContext({
    baseURL: base,
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: scale,
    storageState: await context.storageState(),
  })
  const page = await shots.newPage()
  await page.goto('/')
  await page.getByTestId('sync-status').and(page.locator('[data-state=synced]')).waitFor()
  for (const view of ['desktop', 'phone'] as const) {
    if (view === 'phone') await page.setViewportSize({ width: 390, height: 844 })
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme })
      await shoot(page, name(view, theme))
    }
  }
  await shots.close()
}

await series(1, (view, theme) => `github-${view}-${theme}.png`)
// The website's copies are sharp on high-density screens.
await series(2, (view, theme) => `web-${view}-${theme}.png`)

await browser.close()
