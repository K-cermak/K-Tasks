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
