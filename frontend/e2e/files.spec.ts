import { createHash } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { newUser, signedIn } from './helpers'

test.use({ viewport: { width: 1400, height: 1000 } })

// A 1×1 PNG, decodable by the browser and by Pillow on the server.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)
const photo = { name: 'cover.png', mimeType: 'image/png', buffer: PNG }
const pdf = {
  name: 'notes.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n%%EOF\n'),
}

async function drawer(page: Page): Promise<void> {
  const menu = page.getByRole('button', { name: 'Main menu' })
  if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click()
}

async function layout(page: Page, name: string): Promise<void> {
  await page.getByRole('radiogroup', { name: 'Layout' }).getByRole('radio', { name }).click()
}

async function choose(page: Page, testId: string, files: (typeof photo)[]): Promise<void> {
  const chooser = page.waitForEvent('filechooser')
  await page.getByTestId(testId).click()
  await (await chooser).setFiles(files)
}

const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex')

/** The hashes of the images and files kept on a device. */
function storedHashes(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve) => {
        const open = indexedDB.open('data')
        open.onsuccess = () => {
          const all = open.result.transaction('blobs', 'readonly').objectStore('blobs').getAllKeys()
          all.onsuccess = () => resolve(all.result as string[])
        }
      }),
  )
}

test('a photo and a PDF attached offline upload later; another device downloads the PDF only when opened', async ({
  browser,
}) => {
  const user = await newUser(browser)
  const { page, context } = await signedIn(browser, user)
  await drawer(page)
  await page.getByTestId('new-dataset-button').click()
  await page.getByTestId('template-books').click()
  await page.getByTestId('dataset-name').fill('Books')
  await page.getByTestId('create-dataset').click()
  await layout(page, 'List')
  await page.getByTestId('add-row').fill('Dune')
  await page.getByTestId('add-row').press('Enter')
  await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'synced')

  await context.setOffline(true)
  await page.locator('[data-title="Dune"]').getByTestId('row-open').click()
  await choose(page, 'attach', [photo, pdf])
  const detail = page.getByTestId('attachments')
  await expect(detail.getByTestId('attachment-image').locator('img')).toBeVisible()
  await expect(detail.getByTestId('attachment-file')).toContainText('notes.pdf')
  await context.setOffline(false)
  await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'synced')

  // An image block on a page, with a caption.
  await drawer(page)
  await page.getByTestId('new-page-button').click()
  await page.getByTestId('prompt-input').fill('Shelf')
  await page.getByTestId('prompt-input').press('Enter')
  await page.getByTestId('add-block-button').click()
  await page.getByTestId('kind-image').click()
  await choose(page, 'pick-image', [photo])
  await page.getByLabel('Caption').fill('The shelf')
  await page.getByTestId('add-block-submit').click()
  await expect(page.getByTestId('image-block').locator('img')).toBeVisible()
  await expect(page.getByTestId('image-caption')).toHaveValue('The shelf')
  await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'synced')

  const other = await signedIn(browser, user)
  await drawer(other.page)
  await other.page.getByTestId('nav-page-Shelf').click()
  await expect(other.page.getByTestId('image-block').locator('img')).toBeVisible()
  await expect(other.page.getByTestId('image-caption-text')).toHaveText('The shelf')

  // The photo is here at once and covers the book in the gallery; the PDF stays on the server.
  await drawer(other.page)
  await other.page.locator('[data-testid^="nav-dataset-"]').filter({ hasText: 'Books' }).click()
  await layout(other.page, 'Gallery')
  await expect(other.page.getByTestId('card-cover').locator('img')).toBeVisible()
  await layout(other.page, 'List')
  await other.page.locator('[data-title="Dune"]').getByTestId('row-open').click()
  await expect(other.page.getByTestId('attachment-image').locator('img')).toBeVisible()
  await expect(other.page.getByTestId('sync-status')).toHaveAttribute('data-state', 'synced')
  expect(await storedHashes(other.page)).toEqual([sha(PNG)])

  const download = other.page.waitForEvent('download')
  await other.page.getByTestId('attachment-file').getByTitle('Download notes.pdf').click()
  expect((await download).suggestedFilename()).toBe('notes.pdf')
  expect((await storedHashes(other.page)).sort()).toEqual([sha(PNG), sha(pdf.buffer)].sort())
})
