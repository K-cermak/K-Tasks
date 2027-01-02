import { expect, test, type Page } from '@playwright/test'
import { newUser, signedIn } from './helpers'

test.use({ viewport: { width: 1400, height: 1000 } })

async function createToken(
  page: Page,
  name: string,
  scope: 'Read' | 'Read and write',
): Promise<string> {
  await page.goto('/settings/tokens')
  await page.getByLabel('Name').fill(name)
  await page.getByLabel(scope, { exact: true }).check()
  await page.getByRole('button', { name: 'Create token' }).click()
  return page.getByTestId('new-token').getByRole('textbox').inputValue()
}

test('a write token adds a book by names, which the app shows; a read token cannot change it', async ({
  browser,
}) => {
  const { page } = await signedIn(browser, await newUser(browser))
  const menu = page.getByRole('button', { name: 'Main menu' })
  if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click()
  await page.getByTestId('new-dataset-button').click()
  await page.getByTestId('template-books').click()
  await page.getByTestId('dataset-name').fill('Books')
  await page.getByTestId('create-dataset').click()
  await expect(page.getByTestId('dataset-title')).toHaveText('Books')
  const datasetUrl = page.url()

  const write = await createToken(page, 'Importer', 'Read and write')
  const read = await createToken(page, 'Reader', 'Read')

  // A bare client, as curl would be: no cookies, only the token.
  const curl = (await browser.newContext()).request
  const as = (token: string) => ({ Authorization: `Bearer ${token}` })
  // The sync status still reads "synced" in the moment before a change is sent, so this waits for
  // the dataset itself.
  const findBooks = async () => {
    const response = await curl.get('/api/v1/datasets', { headers: as(read) })
    return ((await response.json()) as { id: string; name: string }[]).find(
      (d) => d.name === 'Books',
    )
  }
  await expect.poll(findBooks).toBeTruthy()
  const books = await findBooks()
  const created = await curl.post(`/api/v1/datasets/${books!.id}/items`, {
    headers: as(write),
    data: {
      title: 'Dune',
      values: { Author: 'Frank Herbert', Rating: 5, Genre: ['Science fiction'] },
    },
  })
  expect(created.status()).toBe(201)
  const book = (await created.json()) as { id: string; values: Record<string, unknown> }
  expect(book.values).toEqual({ Author: 'Frank Herbert', Rating: 5, Genre: ['Science fiction'] })

  const refused = await curl.patch(`/api/v1/items/${book.id}`, {
    headers: as(read),
    data: { title: 'Changed' },
  })
  expect(refused.status()).toBe(403)
  expect((await curl.get('/api/v1/me/tokens', { headers: as(read) })).status()).toBe(403)

  // The app hears about it at once and shows the book with its new genre.
  await page.goto(datasetUrl)
  const row = page.locator('[data-item][data-title="Dune"]')
  await expect(row).toContainText('Frank Herbert')
  await expect(row).toContainText('Science fiction')
})
