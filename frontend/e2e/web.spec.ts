import { expect, test, type Page } from '@playwright/test'
import { adminPage, newUser, signedIn } from './helpers'

test.use({ viewport: { width: 1400, height: 1000 } })

const DASHBOARD = 'https://grafana.example.com/d/home'
const REFUSES = 'https://bank.example.com/'

async function newPage(page: Page, name: string): Promise<void> {
  const menu = page.getByRole('button', { name: 'Main menu' })
  if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click()
  await page.getByTestId('new-page-button').click()
  await page.getByTestId('prompt-input').fill(name)
  await page.getByTestId('prompt-input').press('Enter')
  await expect(page.getByTestId('page-title')).toHaveText(name)
}

test('a web block shows an embedded page, opens a refusing one in a new window, and is a link offline or when turned off', async ({
  browser,
}) => {
  const user = await newUser(browser)
  const { page, context } = await signedIn(browser, user)
  // Stand-ins for the sites, so the test needs no network: one embeds, one forbids it.
  await context.route(DASHBOARD, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Temperatures</h1>' }),
  )
  await context.route(REFUSES, (route) =>
    route.fulfill({
      contentType: 'text/html',
      headers: { 'X-Frame-Options': 'DENY' },
      body: '<h1>Account</h1>',
    }),
  )
  await newPage(page, 'Home')
  await page.getByTestId('add-block-button').click()
  await page.getByTestId('kind-web').click()
  await expect(page.getByTestId('web-limits')).toContainText('Open in a new window')
  // Only https:// can be embedded.
  await page.getByTestId('web-url').fill('http://grafana.example.com/')
  await expect(page.getByTestId('add-block-submit')).toBeDisabled()
  await page.getByTestId('web-url').fill(DASHBOARD)
  await page.getByTestId('web-title-input').fill('Grafana')
  await page.getByTestId('add-block-submit').click()

  const frame = page.getByTestId('web-frame')
  await expect(frame).toHaveAttribute(
    'sandbox',
    'allow-scripts allow-same-origin allow-forms allow-popups',
  )
  await expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer')
  await expect(page.frameLocator('[data-testid=web-frame]').getByText('Temperatures')).toBeVisible()
  await expect(page.getByTestId('web-title')).toHaveText('Grafana')

  // A site that refuses embedding leaves the frame empty; the new window still opens it.
  await page.locator('[data-kind=web]').getByTestId('block-menu').click()
  await page.getByTestId('edit-block').click()
  await page.getByTestId('web-url').fill(REFUSES)
  await page.getByTestId('add-block-submit').click()
  await expect(frame).toHaveAttribute('src', REFUSES)
  await expect(page.frameLocator('[data-testid=web-frame]').getByText('Account')).toHaveCount(0)
  const popup = context.waitForEvent('page')
  await page.getByTestId('web-open').click()
  expect((await popup).url()).toBe(REFUSES)
  await (await popup).close()

  // Offline: the title and the link, no frame.
  await context.setOffline(true)
  await expect(page.getByTestId('web-offline')).toContainText(REFUSES)
  await expect(page.getByTestId('web-title')).toHaveText('Grafana')
  await expect(frame).toHaveCount(0)
  await context.setOffline(false)
  await expect(frame).toBeVisible()

  // Without its header the block keeps its buttons over the corner of the page.
  await page.locator('[data-kind=web]').getByTestId('block-menu').click()
  await page.getByTestId('show-header').click()
  await expect(page.getByTestId('web-title')).toBeVisible()
  await page.getByTestId('edit-done').click()
  await expect(page.getByTestId('web-title')).toHaveCount(0)
  await page.mouse.move(0, 0)
  await expect(page.getByTestId('web-corner')).toHaveCSS('opacity', '0')
  await frame.hover()
  await expect(page.getByTestId('web-corner')).toHaveCSS('opacity', '1')
  await expect(page.getByTestId('web-reload')).toBeVisible()
  const again = context.waitForEvent('page')
  await page.getByTestId('web-open').click()
  await (await again).close()

  // Turned off by the admin: the block is a link, and the dialog no longer offers it.
  const admin = await adminPage(browser, 'limits')
  try {
    await admin.page.getByTestId('web-blocks-toggle').click()
    await expect(admin.page.getByTestId('web-blocks-toggle')).toHaveAttribute(
      'aria-checked',
      'false',
    )
    await page.reload()
    await expect(page.getByTestId('link-block')).toHaveAttribute('href', REFUSES)
    await expect(page.getByTestId('web-frame')).toHaveCount(0)
    await page.getByTestId('edit-page').click()
    await page.getByTestId('add-block-button').click()
    await expect(page.getByTestId('kind-image')).toBeVisible()
    await expect(page.getByTestId('kind-web')).toHaveCount(0)
  } finally {
    await admin.page.request.patch('/api/v1/admin/settings', { data: { web_blocks_enabled: true } })
  }
})
