// Renders the README and website screenshots in Images from a fresh instance.
// Run with `just screenshots`, which starts that instance; the base URL is the first argument.
// The sample data is made the way a person would: datasets from templates in the app, their items
// through the REST API, and the Overview page by adding and dragging blocks.
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium, expect, type Locator, type Page } from '@playwright/test'

const base = process.argv[2] ?? 'http://127.0.0.1:18450'
const outDir = fileURLToPath(new URL('../../Images/', import.meta.url))
mkdirSync(outDir, { recursive: true })

// The device and the account in one zone, so the app has no reason to offer a switch.
const timezoneId = 'Europe/Prague'
const account = {
  display_name: 'Alex',
  email: 'alex@example.com',
  password: 'sample-password',
  timezone: timezoneId,
}

const browser = await chromium.launch()
const context = await browser.newContext({
  baseURL: base,
  viewport: { width: 1280, height: 800 },
  timezoneId,
})
const setup = await context.request.post('/api/v1/auth/setup', { data: account })
if (!setup.ok()) throw new Error(`Setup failed: ${setup.status()} ${await setup.text()}`)

const page = await context.newPage()
// Tall enough that the page never scrolls while blocks are dragged.
await page.setViewportSize({ width: 1400, height: 1500 })

async function synced(page: Page): Promise<void> {
  await page.getByTestId('sync-status').and(page.locator('[data-state=synced]')).waitFor()
}

/** Every local change has reached the server, not only the last sync cycle finished. */
async function flushed(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const open = indexedDB.open('data')
            open.onsuccess = () => {
              const count = open.result.transaction('outbox').objectStore('outbox').count()
              count.onsuccess = () => resolve(count.result)
            }
          }),
      ),
    )
    .toBe(0)
}

async function drawer(page: Page): Promise<void> {
  const menu = page.getByRole('button', { name: 'Main menu' })
  if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click()
}

async function newDataset(template: string, name: string): Promise<void> {
  await drawer(page)
  await page.getByTestId('new-dataset-button').click()
  await page.getByTestId(`template-${template}`).click()
  await page.getByTestId('dataset-name').fill(name)
  await page.getByTestId('create-dataset').click()
  await expect(page.getByTestId('dataset-title')).toHaveText(name)
}

await page.goto('/')
await synced(page)
await newDataset('books', 'Books')
await newDataset('shopping', 'Shopping')
await synced(page)

// Items through the REST API, with a token as a script would use.
const created = await context.request.post('/api/v1/me/tokens', {
  data: { name: 'Sample data', scope: 'write' },
})
const headers = { Authorization: `Bearer ${((await created.json()) as { token: string }).token}` }
type Listed = { id: string; name: string }[]
let datasets: Listed = []
// The datasets reach the server with the next sync cycle.
await expect
  .poll(async () => {
    datasets = (await (await context.request.get('/api/v1/datasets', { headers })).json()) as Listed
    return datasets.map((d) => d.name).sort()
  })
  .toEqual(['Books', 'My tasks', 'Shopping'])
const idOf = (name: string) => datasets.find((d) => d.name === name)!.id

async function add(dataset: string, items: Record<string, unknown>[]): Promise<void> {
  for (const item of items) {
    const response = await context.request.post(`/api/v1/datasets/${idOf(dataset)}/items`, {
      headers,
      data: item,
    })
    if (!response.ok()) throw new Error(`Adding to ${dataset} failed: ${await response.text()}`)
  }
}

const day = (offset: number) => {
  const date = new Date(Date.now() + offset * 86_400_000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

await add('My tasks', [
  { title: 'Renew the passport', due: `${day(0)}T10:30`, starred: true },
  { title: 'Call the plumber about the boiler', due: day(0) },
  { title: 'Pay the electricity bill', due: day(1) },
  { title: 'Book the dentist', due: day(3) },
  { title: 'Plan the weekend trip', notes: 'Train tickets, the cabin, a map' },
  { title: 'Return the library books', values: { Done: true } },
])
const book = (
  title: string,
  author: string,
  rating: number | null,
  genre: string,
  status: string,
) => ({
  title,
  values: { Author: author, Rating: rating, Genre: [genre], Status: status },
})
await add('Books', [
  book('Project Hail Mary', 'Andy Weir', 5, 'Science fiction', 'Reading'),
  book('The Name of the Wind', 'Patrick Rothfuss', null, 'Fantasy', 'Want to read'),
  book('Klara and the Sun', 'Kazuo Ishiguro', null, 'Literary', 'Want to read'),
  book('Dune', 'Frank Herbert', 5, 'Science fiction', 'Read'),
  book('Educated', 'Tara Westover', 4, 'Memoir', 'Read'),
])
const buy = (title: string, shop: string, quantity = '', bought = false) => ({
  title,
  values: { Shop: shop, Quantity: quantity || null, Bought: bought },
})
await add('Shopping', [
  buy('Milk', 'Supermarket', '2 l'),
  buy('Coffee beans', 'Supermarket', '500 g'),
  buy('Sourdough bread', 'Bakery'),
  buy('Apples', 'Market', '1 kg'),
  buy('Tomatoes', 'Market'),
  buy('Eggs', 'Supermarket', '10', true),
])
await synced(page)

// The Overview: Shopping beside My tasks, Books as a board below.
await drawer(page)
await page.getByTestId('nav-page-Overview').click()
await page.getByTestId('edit-page').click()
for (const [name, layout] of [
  ['Shopping', 'List'],
  ['Books', 'Board'],
] as const) {
  await page.getByTestId('add-block-button').click()
  await page.getByTestId(`pick-${name}`).click()
  await page
    .getByRole('radiogroup', { name: 'Layout' })
    .getByRole('radio', { name: layout })
    .click()
  await page.getByTestId('add-block-submit').click()
}
const block = (name: string): Locator =>
  page
    .locator('[data-block]')
    .filter({ has: page.getByTestId('block-dataset-name').filter({ hasText: name }) })
const source = block('Shopping')
await source.hover()
const target = (await block('My tasks').boundingBox())!
const grip = (await source.getByTestId('block-grip').first().boundingBox())!
await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
await page.mouse.down()
const [x, y] = [target.x + target.width - 20, target.y + 200]
for (let i = 1; i <= 12; i++) {
  await page.mouse.move(grip.x + ((x - grip.x) * i) / 12, grip.y + ((y - grip.y) * i) / 12)
}
await page.getByTestId('drop-line').waitFor()
await page.mouse.up()
await expect
  .poll(() =>
    page
      .locator('[data-column]')
      .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.width)),
  )
  .toEqual(['6', '6', '12'])
await page.getByTestId('edit-done').click()
await flushed(page)
const overview = page.url()
await drawer(page)
await page.getByTestId('drawer').getByRole('link', { name: 'Books' }).click()
const books = page.url()
await page.close()

async function shoot(page: Page, file: string): Promise<void> {
  // On the empty part of the top bar: away from the rail, which a pointer over it expands, and
  // from blocks, which show their tools under it.
  await page.mouse.move(page.viewportSize()!.width * 0.65, 32)
  // Let fades settle, so nothing is caught mid-way.
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${outDir}${file}` })
  console.log(`Wrote Images/${file}`)
}

/** The Overview on a desktop and a phone, and Books as a table, in both themes. */
async function series(scale: number, prefix: string) {
  const storageState = await context.storageState()
  const desktop = await browser.newContext({
    baseURL: base,
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: scale,
    timezoneId,
    storageState,
  })
  // A phone, with touch: the app shows the phone's own controls, not a narrow desktop window.
  const phone = await browser.newContext({
    baseURL: base,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: scale * 2,
    isMobile: true,
    hasTouch: true,
    timezoneId,
    storageState,
  })
  const shots = [
    ['desktop', desktop, overview],
    ['books', desktop, books],
    ['phone', phone, overview],
  ] as const
  for (const [view, shotContext, url] of shots) {
    const page = await shotContext.newPage()
    await page.goto(url)
    await synced(page)
    // The rail rather than the open drawer, so the page has the width for its columns.
    const menu = page.getByRole('button', { name: 'Main menu' })
    if (view !== 'phone' && (await menu.getAttribute('aria-expanded')) === 'true')
      await menu.click()
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme })
      await shoot(page, `${prefix}-${view}-${theme}.png`)
    }
    await page.close()
  }
  await desktop.close()
  await phone.close()
}

await series(1, 'github')
// The website's copies are sharp on high-density screens.
await series(2, 'web')

await browser.close()
