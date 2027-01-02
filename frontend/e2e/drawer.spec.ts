import { expect, test, type Locator, type Page } from '@playwright/test'
import { newUser, signedIn } from './helpers'

test.use({ viewport: { width: 1400, height: 900 } })

/** A click whose pointer drifts a pixel or two between press and release, as on a trackpad. */
async function shakyClick(page: Page, target: Locator): Promise<void> {
  await target.hover()
  // The rail widens under the pointer; the link settles first.
  await page.waitForTimeout(400)
  const box = (await target.boundingBox())!
  const [x, y] = [box.x + Math.min(40, box.width / 2), box.y + box.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 2, y + 1)
  await page.mouse.up()
}

test('a click in the drawer opens the page or dataset even when the pointer drifts', async ({
  browser,
}) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await page.goto('/today')
  const drawer = page.getByTestId('drawer')
  await shakyClick(page, drawer.getByRole('link', { name: 'My tasks' }))
  await expect(page).toHaveURL(/\/dataset\//)
  await shakyClick(page, drawer.getByRole('link', { name: 'Overview' }))
  await expect(page).toHaveURL(/\/page\//)
})

test('the logo leads to the home page, or to Today without one', async ({ browser }) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await page.goto('/today')
  // A new account has the Overview as its home page.
  await page.getByTestId('topbar-logo').click()
  await expect(page.getByTestId('page-title')).toHaveText('Overview')
  await page.request.patch('/api/v1/me', { data: { home_page_id: null } })
  await page.reload()
  await page.getByTestId('drawer').getByRole('link', { name: 'Upcoming' }).click()
  await page.getByTestId('topbar-logo').click()
  await expect(page).toHaveURL(/\/today$/)
})

test('the app opens with what the profile says', async ({ browser }) => {
  const { page } = await signedIn(browser, await newUser(browser))
  const opensOn = async (url: RegExp) => {
    await page.goto('/')
    await expect(page).toHaveURL(url)
  }
  const choose = async (value: string) => {
    await page.goto('/settings/preferences')
    const saved = page.waitForResponse(
      (r) => r.url().endsWith('/api/v1/me') && r.request().method() === 'PATCH',
    )
    await page.getByTestId('start-screen').selectOption(value)
    await saved
    // Somewhere else, so that the last place is not the one expected.
    await page.goto('/archive')
    await expect(page.getByTestId('archive')).toBeVisible()
  }
  await page.goto('/trash')
  await expect(page.getByTestId('trash')).toBeVisible()
  await opensOn(/\/trash$/)
  for (const screen of ['today', 'upcoming', 'starred']) {
    await choose(screen)
    await opensOn(new RegExp(`/${screen}$`))
  }
  await choose('home')
  await opensOn(/\/page\//)
  await expect(page.getByTestId('page-title')).toHaveText('Overview')
  await choose('last')
  await opensOn(/\/archive$/)
})

test('Today, Upcoming and Starred can be left out of the drawer, on every device', async ({
  browser,
}) => {
  const { context, page } = await signedIn(browser, await newUser(browser))
  const other = await context.newPage()
  const saved = () =>
    page.waitForResponse(
      (r) => r.url().endsWith('/api/v1/me') && r.request().method() === 'PATCH' && r.ok(),
    )
  await page.goto('/settings/preferences')
  for (const screen of ['today', 'starred']) {
    const done = saved()
    await page.getByTestId(`show-${screen}`).click()
    await done
  }
  await other.goto('/today')
  const drawer = other.getByTestId('drawer')
  // The screen itself still opens.
  await expect(other.getByTestId('cross-today')).toBeVisible()
  await expect(drawer.getByTestId('nav-upcoming')).toBeVisible()
  await expect(drawer.getByTestId('nav-today')).toHaveCount(0)
  await expect(drawer.getByTestId('nav-starred')).toHaveCount(0)

  await page.reload()
  await expect(page.getByTestId('show-today')).not.toBeChecked()
  const done = saved()
  await page.getByTestId('show-today').click()
  await done
  await other.reload()
  await expect(drawer.getByTestId('nav-today')).toBeVisible()
  await expect(drawer.getByTestId('nav-starred')).toHaveCount(0)
})

test('the count of unsent changes sits before the sync icon without moving the search', async ({
  browser,
}) => {
  const { context, page } = await signedIn(browser, await newUser(browser))
  const search = page.getByTestId('search')
  const before = (await search.boundingBox())!
  await page.getByTestId('drawer').getByRole('link', { name: 'My tasks' }).click()
  await context.setOffline(true)
  await page.getByTestId('add-row').fill('Offline')
  await page.getByTestId('add-row').press('Enter')
  await expect(page.getByTestId('unsent')).toBeVisible()
  expect(await search.boundingBox()).toEqual(before)
  const icon = (await page.getByTestId('sync-status').locator('svg').first().boundingBox())!
  const count = (await page.getByTestId('unsent').boundingBox())!
  expect(count.x + count.width).toBeLessThanOrEqual(icon.x)
  expect(count.x).toBeGreaterThanOrEqual(before.x + before.width)
  await context.setOffline(false)
  await expect(page.getByTestId('unsent')).toHaveCount(0)
})

test('a screen not opened yet still opens offline', async ({ browser }) => {
  const { context, page } = await signedIn(browser, await newUser(browser))
  // The screens are fetched once the app is idle after starting.
  await expect
    .poll(() =>
      page.evaluate(() =>
        performance.getEntriesByType('resource').some((e) => e.name.includes('TrashView')),
      ),
    )
    .toBe(true)
  await context.setOffline(true)
  await page.getByTestId('drawer').getByRole('link', { name: 'Trash' }).click()
  await expect(page.getByTestId('trash')).toBeVisible()
  await context.setOffline(false)
})

test('the sections of the drawer collapse, stay so after a reload and open for a new dataset', async ({
  browser,
}) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await page.getByRole('button', { name: 'Main menu' }).click()
  const drawer = page.getByTestId('drawer')
  const dataset = drawer.getByRole('link', { name: 'My tasks' })
  const overview = drawer.getByRole('link', { name: 'Overview' })
  await expect(dataset).toBeVisible()

  await page.getByTestId('toggle-datasets').click()
  await expect(dataset).toHaveCount(0)
  await expect(overview).toBeVisible()
  await page.getByTestId('toggle-pages').click()
  await expect(overview).toHaveCount(0)

  await page.reload()
  await expect(page.getByTestId('toggle-datasets')).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByTestId('toggle-pages')).toHaveAttribute('aria-expanded', 'false')
  await expect(dataset).toHaveCount(0)

  await page.getByTestId('new-dataset-button').click()
  await page.getByTestId('template-books').click()
  await page.getByTestId('dataset-name').fill('Books')
  await page.getByTestId('create-dataset').click()
  await expect(drawer.getByRole('link', { name: 'Books' })).toBeVisible()
  await expect(dataset).toBeVisible()
  await expect(overview).toHaveCount(0)
})

test('a dataset can hide its count, and the preferences say what new ones start with', async ({
  browser,
}) => {
  const { page } = await signedIn(browser, await newUser(browser))
  const entry = (name: string) => page.getByTestId('drawer').getByRole('link', { name })
  const count = (name: string) => entry(name).getByTestId('dataset-count')
  const addItem = async () => {
    await page.getByTestId('add-row').fill('One')
    await page.getByTestId('add-row').press('Enter')
  }
  const create = async (name: string) => {
    const menu = page.getByRole('button', { name: 'Main menu' })
    if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click()
    await page.getByTestId('new-dataset-button').click()
    await page.getByTestId('dataset-name').fill(name)
    await page.getByTestId('create-dataset').click()
    await expect(page.getByTestId('dataset-title')).toHaveText(name)
    await addItem()
  }
  await entry('My tasks').click()
  await addItem()
  await expect(count('My tasks')).toHaveText('1')
  await page.getByTestId('dataset-menu').click()
  await page.getByTestId('show-count').click()
  await expect(count('My tasks')).toHaveCount(0)
  await create('Errands')
  await expect(count('Errands')).toHaveText('1')

  await page.goto('/settings/preferences')
  const saved = page.waitForResponse(
    (r) => r.url().endsWith('/api/v1/me') && r.request().method() === 'PATCH' && r.ok(),
  )
  await page.getByTestId('new-dataset-count').click()
  await saved
  await page.goto('/today')
  await create('Books')
  await expect(page.locator('[data-item][data-title="One"]')).toBeVisible()
  await expect(count('Books')).toHaveCount(0)
  // Existing datasets stay as they are.
  await expect(count('Errands')).toHaveText('1')
  await page.getByTestId('dataset-menu').click()
  await page.getByTestId('show-count').click()
  await expect(count('Books')).toHaveText('1')
})
