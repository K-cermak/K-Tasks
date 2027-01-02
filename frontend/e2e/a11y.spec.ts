import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { admin, signedIn } from './helpers'

// One after another: they share the admin's data, and a change another test makes would arrive
// over the live sync mid-check, halfway through its entrance, and fail the contrast rule.
test.describe.configure({ mode: 'serial' })

/** Fails with axe's findings, as rule, impact and the elements involved, so the report is readable. */
async function expectAccessible(page: Page, where: string): Promise<void> {
  // Mid-animation colours are blends of the final ones, which axe would measure instead.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  )
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    // The app does not zoom like a page, by the owner's decision (SPEC 12, Accessibility).
    .disableRules(['meta-viewport'])
    .analyze()
  const found = violations.map(
    (v) =>
      `${where}: ${v.id} (${v.impact}) ${v.help}\n` +
      v.nodes
        .map((n) => `    ${n.target.join(' ')}: ${n.any[0]?.message ?? n.failureSummary}`)
        .join('\n'),
  )
  // Soft, so that one run lists the findings of every screen.
  expect.soft(found, found.join('\n')).toEqual([])
}

// Each tab of the administration, with what shows that it has loaded: a Save button is disabled
// until its settings arrive, and axe must not catch it turning on.
const ADMIN: [string, (page: Page) => Promise<void>][] = [
  [
    '/admin/users',
    (page) => expect(page.getByTestId('users').getByRole('listitem').first()).toBeVisible(),
  ],
  [
    '/admin/sign-in',
    (page) =>
      expect(
        page.getByTestId('captcha-settings').getByRole('button', { name: 'Save' }),
      ).toBeVisible(),
  ],
  [
    '/admin/limits',
    (page) =>
      expect(page.getByTestId('instance-limits').getByRole('textbox').first()).not.toHaveValue(''),
  ],
  [
    '/admin/email',
    (page) =>
      expect(page.getByTestId('smtp-settings').getByRole('button', { name: 'Save' })).toBeEnabled(),
  ],
  ['/admin/instance', (page) => expect(page.getByTestId('instance-status')).toBeVisible()],
]

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the main screens pass an accessibility check in the ${colorScheme} theme`, async ({
    browser,
  }) => {
    // Many screens, each scanned in full.
    test.slow()
    const { page } = await signedIn(browser, admin)
    await page.emulateMedia({ colorScheme })
    await expectAccessible(page, 'today')
    // The rail opens a moment after the pointer arrives, and its labels fade in after that.
    await page.getByTestId('drawer').hover()
    await expect
      .poll(() => page.getByTestId('drawer').evaluate((el) => el.getBoundingClientRect().width))
      .toBe(280)
    await expect
      .poll(() =>
        page
          .getByTestId('nav-trash')
          .locator('span')
          .evaluate((el) => getComputedStyle(el).opacity),
      )
      .toBe('1')
    await expectAccessible(page, 'open rail')
    await page.getByTestId('sync-status').getByRole('button').click()
    await expectAccessible(page, 'sync details')
    await page.keyboard.press('Escape')

    for (const path of [
      '/upcoming',
      '/starred',
      '/archive',
      '/trash',
      '/search?q=accessible',
      '/settings/profile',
      '/settings/preferences',
      '/settings/security',
      '/settings/tokens',
      '/settings/storage',
      '/settings/device',
    ]) {
      await page.goto(path)
      await expect(page.locator('main, [role=main]').first()).toBeVisible()
      await expectAccessible(page, path)
    }
    for (const [path, loaded] of ADMIN) {
      await page.goto(path)
      await loaded(page)
      await expectAccessible(page, path)
    }

    // A dataset with an item, its open detail, the property editor and the New dataset dialog.
    await page.goto('/today')
    await page.getByTestId('drawer').getByRole('link', { name: 'My tasks' }).click()
    const title = `Checked in ${colorScheme}`
    await page.getByTestId('add-row').fill(title)
    await page.getByTestId('add-row').press('Enter')
    const row = page.locator(`[data-item][data-title="${title}"]`)
    await row.getByTestId('row-open').click()
    await expect(page.getByTestId('item-detail')).toBeVisible()
    await expectAccessible(page, 'dataset and item detail')
    await page.getByTestId('properties-button').click()
    await expectAccessible(page, 'properties')
    await page.getByTestId('properties-list').getByRole('button').first().click()
    await expectAccessible(page, 'property editor')
    await page.keyboard.press('Escape')
    await page.getByTestId('detail-close').click()
    await row.getByTestId('row-done').click()
    await page.getByTestId('done-toggle').click()
    await expectAccessible(page, 'done section')
    for (const name of ['Table', 'Board', 'Gallery']) {
      await page.getByRole('radiogroup', { name: 'Layout' }).getByRole('radio', { name }).click()
      await expectAccessible(page, name)
    }
    await page.getByTestId('tool-filter').click()
    await page.getByTestId('add-condition').click()
    await expectAccessible(page, 'filter')
    await page.keyboard.press('Escape')
    await page
      .getByRole('radiogroup', { name: 'Layout' })
      .getByRole('radio', { name: 'List' })
      .click()
    await page.getByTestId('tool-filter').click()
    await page.getByTestId('condition-remove').click()
    await page.keyboard.press('Escape')
    // The home page with its blocks, and the Add block dialog.
    await page.getByTestId('drawer').getByRole('link', { name: 'Overview' }).click()
    await expect(page.getByTestId('page-view')).toBeVisible()
    // Away from the rail, which otherwise stays open with its labels fading.
    await page.mouse.move(900, 700)
    await expect
      .poll(() => page.getByTestId('drawer').evaluate((el) => el.getBoundingClientRect().width))
      .toBe(72)
    await expectAccessible(page, 'page')
    await page.getByTestId('edit-page').click()
    await expectAccessible(page, 'page in editing mode')
    await page.getByTestId('add-block-button').click()
    await expectAccessible(page, 'add block')
    await page.keyboard.press('Escape')
  })
}

test('tabbing through the search field leaves the screen as it is', async ({ browser }) => {
  const { page } = await signedIn(browser, admin)
  await page.getByTestId('search').focus()
  await page.keyboard.press('Tab')
  await expect(page).toHaveURL(/\/today$/)
  await page.getByTestId('search').focus()
  await page.keyboard.type('x')
  await expect(page).toHaveURL(/\/search\?q=x$/)
})

test('the sign-in page passes an accessibility check', async ({ page }) => {
  await page.goto('/login')
  await expect(page.getByLabel('E-mail')).toBeVisible()
  await expectAccessible(page, 'login')
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('the shell and the open drawer pass an accessibility check', async ({ browser }) => {
    const { page } = await signedIn(browser, admin)
    await page.setViewportSize({ width: 390, height: 844 })
    await expectAccessible(page, 'phone today')
    await page.getByRole('button', { name: 'Main menu' }).click()
    await expect(page.getByTestId('drawer-scrim')).toBeVisible()
    await expectAccessible(page, 'phone drawer')
  })
})
