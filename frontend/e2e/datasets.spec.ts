import { expect, test, type Page } from '@playwright/test'
import { newUser, signedIn } from './helpers'

/** Opens the drawer, or leaves it open: on a desktop it stays as it was left. */
async function drawer(page: Page): Promise<void> {
  const menu = page.getByRole('button', { name: 'Main menu' })
  if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click()
}

async function newDataset(page: Page, template: string, name: string): Promise<void> {
  await drawer(page)
  await page.getByTestId('new-dataset-button').click()
  await page.getByTestId(`template-${template}`).click()
  await page.getByTestId('dataset-name').fill(name)
  await page.getByTestId('create-dataset').click()
  await expect(page.getByTestId('dataset-title')).toHaveText(name)
}

const row = (page: Page, title: string) => page.locator(`[data-item][data-title="${title}"]`)

/** Adds items through the Add row of the list, one after another. */
async function addItems(page: Page, ...titles: string[]): Promise<void> {
  // Templates open in their own layout; items are added in the list here.
  await page
    .getByRole('radiogroup', { name: 'Layout' })
    .getByRole('radio', { name: 'List' })
    .click()
  for (const title of titles) {
    await page.getByTestId('add-row').fill(title)
    await page.getByTestId('add-row').press('Enter')
    await expect(row(page, title)).toHaveCount(1)
  }
}

async function synced(page: Page): Promise<void> {
  await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'synced')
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

test('Books from the template: values, a type change, and the same on a second device', async ({
  browser,
}) => {
  const user = await newUser(browser)
  const { page } = await signedIn(browser, user)
  await newDataset(page, 'books', 'Books')
  await addItems(page, 'Dune', 'Foundation')

  await row(page, 'Dune').getByTestId('row-open').click()
  const detail = page.getByTestId('item-detail')
  await detail.getByRole('textbox', { name: 'Author' }).fill('Frank Herbert')
  await detail.getByRole('radio', { name: '4 of 5' }).click()
  await detail.getByTestId('value-Genre').click()
  await page.getByTestId('option-search').fill('Sci-fi')
  await page.getByTestId('option-search').press('Enter')
  await page.keyboard.press('Escape')
  await detail.getByTestId('value-Status').click()
  await page.getByRole('option', { name: 'Reading' }).click()
  await expect(row(page, 'Dune')).toContainText('Frank Herbert')
  await expect(row(page, 'Dune')).toContainText('Sci-fi')

  // Author from text to select: the values become options, after saying how many.
  await page.getByTestId('properties-button').click()
  await page.getByTestId('property-Author').click()
  await page.getByTestId('type-select').click()
  await expect(page.getByTestId('type-change')).toContainText('converts 1 value')
  await page.getByTestId('apply-type').click()
  await expect(page.getByTestId('option-Frank Herbert')).toBeVisible()
  await page.keyboard.press('Escape')
  await synced(page)

  const other = await signedIn(browser, user)
  await drawer(other.page)
  await other.page.getByRole('link', { name: 'Books' }).click()
  await expect(row(other.page, 'Dune')).toContainText('Frank Herbert')
  await expect(row(other.page, 'Dune')).toContainText('Sci-fi')
})

test('tasks with subtasks and notes, moved into a project with the values it loses', async ({
  browser,
}) => {
  const user = await newUser(browser)
  const { page } = await signedIn(browser, user)
  await newDataset(page, 'project', 'House')
  await newDataset(page, 'tasksPriority', 'Errands')
  await addItems(page, 'Paint the fence', 'Buy paint')

  // Tab makes Buy paint a subtask of the item above it; Enter adds the next subtask.
  await row(page, 'Buy paint').getByTestId('row-title').focus()
  await page.keyboard.press('Tab')
  await expect(row(page, 'Buy paint')).toHaveClass(/ps-\[38px\]/)
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Buy brushes')
  await expect(row(page, 'Paint the fence')).toContainText('0/2')

  await row(page, 'Paint the fence').getByTestId('row-open').click()
  const detail = page.getByTestId('item-detail')
  await detail.getByTestId('value-Priority').click()
  await page.getByRole('option', { name: 'High' }).click()
  await detail.getByTestId('item-notes').click()
  await page.keyboard.type('- white\nsecond coat')
  await expect(detail.getByTestId('item-notes').locator('li')).toHaveCount(2)
  await page.getByTestId('detail-close').click()

  await row(page, 'Paint the fence').getByTestId('row-done').click()
  await expect(page.getByTestId('done-toggle')).toHaveText(/Done \(1\)/)
  await page.getByTestId('done-toggle').click()
  await row(page, 'Paint the fence').getByTestId('row-open').click()
  await detail.getByTestId('item-menu').click()
  await page.getByTestId('move-item').click()
  await page.getByTestId('move-to-House').click()
  await expect(page.getByTestId('move-lost')).toHaveText('Done')
  await page.getByTestId('move-ok').click()
  await expect(row(page, 'Paint the fence')).toHaveCount(0)

  await drawer(page)
  await page.getByRole('link', { name: 'House' }).click()
  // Priority kept its option by name; the subtasks came along.
  await page
    .getByRole('radiogroup', { name: 'Layout' })
    .getByRole('radio', { name: 'List' })
    .click()
  await expect(row(page, 'Paint the fence')).toContainText('High')
  await expect(row(page, 'Buy brushes')).toBeVisible()
})

test('an item goes to the trash with Undo, and comes back from the trash', async ({ browser }) => {
  const user = await newUser(browser)
  const { page } = await signedIn(browser, user)
  await newDataset(page, 'shopping', 'Shopping')
  await addItems(page, 'Milk', 'Eggs')
  await row(page, 'Milk').getByTestId('row-open').click()
  await page.getByTestId('item-menu').click()
  await page.getByTestId('trash-item').click()
  await expect(row(page, 'Milk')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(row(page, 'Milk')).toHaveCount(1)

  await row(page, 'Eggs').getByTestId('row-open').click()
  await page.getByTestId('item-menu').click()
  await page.getByTestId('trash-item').click()
  await drawer(page)
  await page.getByTestId('nav-trash').click()
  await page.getByTestId('trashed-Eggs').getByTestId('restore').click()
  await drawer(page)
  await page.getByRole('link', { name: 'Shopping' }).click()
  await expect(row(page, 'Eggs')).toHaveCount(1)
})

test('items added offline reach the server once back online', async ({ browser }) => {
  const user = await newUser(browser)
  const { page, context } = await signedIn(browser, user)
  await drawer(page)
  await page.getByRole('link', { name: 'My tasks' }).click()
  await context.setOffline(true)
  await addItems(page, 'Written offline')
  await context.setOffline(false)
  await synced(page)
  const other = await signedIn(browser, user)
  await drawer(other.page)
  await other.page.getByRole('link', { name: 'My tasks' }).click()
  await expect(row(other.page, 'Written offline')).toHaveCount(1)
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('adds with the floating button and opens items full screen, Back closes', async ({
    browser,
  }) => {
    const user = await newUser(browser)
    const { page } = await signedIn(browser, user)
    await drawer(page)
    await page.getByRole('link', { name: 'My tasks' }).click()
    await page.getByTestId('fab').click()
    await page.getByTestId('add-item-title').fill('Call the plumber')
    await page.getByTestId('add-item-title').press('Enter')
    await page.getByTestId('add-item-title').press('Escape')
    await page.getByTestId('row-title').filter({ hasText: 'Call the plumber' }).click()
    const detail = page.getByTestId('item-detail')
    await expect(detail).toBeVisible()
    const box = await detail.boundingBox()
    expect(box?.width).toBe(390)
    await page.goBack()
    await expect(detail).toHaveCount(0)
    await expect(page.getByTestId('dataset-title')).toHaveText('My tasks')
  })
})
