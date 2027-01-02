import { expect, test, type Locator, type Page } from '@playwright/test'
import { newUser, signedIn } from './helpers'

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }

async function box(locator: Locator) {
  const found = await locator.boundingBox()
  expect(found).not.toBeNull()
  return found!
}

/** True when every point of a 44 × 44 px square centred on the element reaches it. */
async function hits44(locator: Locator): Promise<boolean> {
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    return [-21, 0, 21].every((dx) =>
      [-21, 0, 21].every((dy) => el.contains(document.elementFromPoint(x + dx, y + dy))),
    )
  })
}

/** Waits until the history has an entry for each open layer, so Back has one to take. */
async function layers(page: Page, count: number): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => (history.state as { layer?: number } | null)?.layer ?? 0))
    .toBe(count)
}

/** A finger moving across the screen in small steps; Playwright has no touch drag of its own. */
async function swipe(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  during?: () => Promise<void>,
): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  const at = (t: number) => [{ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) })
  for (let step = 1; step <= 12; step++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(step / 12) })
    await page.waitForTimeout(16)
    if (step === 6) await during?.()
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

/** A touch that moves straight down by `dy` in even steps, `stepMs` apart. */
async function drag(
  page: Page,
  from: { x: number; y: number },
  dy: number,
  steps: number,
  stepMs: number,
  during?: () => Promise<void>,
) {
  const cdp = await page.context().newCDPSession(page)
  const at = (t: number) => [{ x: from.x, y: from.y + dy * t }]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) })
  for (let step = 1; step <= steps; step++) {
    await page.waitForTimeout(stepMs)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(step / steps) })
    if (step === Math.ceil(steps / 2)) await during?.()
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

test.describe('on a phone', () => {
  test.use(phone)

  test('a sheet drags down from anywhere on it, and a short slow drag lets it settle back', async ({
    browser,
  }) => {
    const { page } = await signedIn(browser, await newUser(browser))
    const menu = page.getByRole('menu')
    // Measured once the sheet has risen all the way.
    const risen = async (locator: Locator) => {
      await expect
        .poll(async () => Math.round((await box(locator)).y + (await box(locator)).height))
        .toBe(844)
      return box(locator)
    }

    // Short and slow, it settles back, and the item the finger left on is not chosen.
    await page.getByTestId('account-menu').click()
    const sheet = await risen(menu)
    const item = await box(menu.getByRole('menuitem', { name: 'Settings' }))
    await drag(page, { x: 195, y: item.y + item.height / 2 }, 40, 8, 60, async () => {
      expect(await menu.evaluate((el) => el.style.transform)).toContain('translateY')
    })
    await expect(menu).toBeVisible()
    await expect.poll(() => menu.evaluate((el) => el.style.transform)).toBe('')
    await expect(page).toHaveURL(/\/today$/)

    // A quick flick closes it though it is short of a quarter of the sheet.
    await drag(page, { x: 195, y: item.y + item.height / 2 }, Math.floor(sheet.height / 4), 2, 0)
    await expect(menu).toHaveCount(0)

    // A long drag from the middle of the content closes it too.
    await page.getByTestId('account-menu').click()
    const again = await risen(menu)
    await drag(page, { x: 195, y: again.y + again.height / 2 }, 200, 12, 40)
    await expect(menu).toHaveCount(0)
  })

  test('a swipe from the edge opens the drawer, and one back closes it', async ({ browser }) => {
    const { page } = await signedIn(browser, await newUser(browser))
    const menu = page.getByRole('button', { name: 'Main menu' })
    const drawer = page.getByTestId('drawer')
    // Halfway, the drawer follows the finger.
    await swipe(page, { x: 20, y: 400 }, { x: 260, y: 410 }, async () => {
      expect(await drawer.getAttribute('style')).toContain('translate')
    })
    await expect(menu).toHaveAttribute('aria-expanded', 'true')
    await expect.poll(async () => (await box(drawer)).x).toBe(0)
    await swipe(page, { x: 240, y: 400 }, { x: 20, y: 400 })
    await expect(menu).toHaveAttribute('aria-expanded', 'false')

    // A swipe that starts away from the edge, or goes up and down, is left to the page.
    await swipe(page, { x: 200, y: 400 }, { x: 380, y: 400 })
    await swipe(page, { x: 20, y: 600 }, { x: 30, y: 300 })
    await page.waitForTimeout(300)
    await expect(menu).toHaveAttribute('aria-expanded', 'false')

    // With reduced motion it opens without following the finger.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await swipe(page, { x: 20, y: 400 }, { x: 260, y: 400 }, async () => {
      expect((await drawer.getAttribute('style')) ?? '').not.toContain('translate')
    })
    await expect(menu).toHaveAttribute('aria-expanded', 'true')
  })

  test('Back closes the drawer before it navigates, and leaves no entry behind', async ({
    browser,
  }) => {
    const { page } = await signedIn(browser, await newUser(browser))
    const menu = page.getByRole('button', { name: 'Main menu' })
    // Closed with a tap on the scrim, the drawer takes its entry with it.
    await menu.click()
    await layers(page, 1)
    await page.mouse.click(370, 400)
    await expect(menu).toHaveAttribute('aria-expanded', 'false')
    await layers(page, 0)

    await menu.click()
    await page.getByTestId('drawer').getByRole('link', { name: 'Archive' }).click()
    await expect(page).toHaveURL(/\/archive$/)
    await expect(menu).toHaveAttribute('aria-expanded', 'false')
    await menu.click()
    await layers(page, 1)
    await page.goBack()
    await expect(menu).toHaveAttribute('aria-expanded', 'false')
    await expect(page).toHaveURL(/\/archive$/)
    // One Back reaches Today, past the entry the drawer had there when Archive was chosen.
    await page.goBack()
    await expect(page).toHaveURL(/\/today$/)
    await expect(page.getByTestId('empty-state')).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL('about:blank')
  })

  test('the top bar holds the search field, and the name stands beside the icon', async ({
    browser,
  }) => {
    const { page } = await signedIn(browser, await newUser(browser))
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
    await page.getByTestId('search').tap()
    await expect(page).toHaveURL(/\/today$/)
    await page.keyboard.type('over')
    await expect(page).toHaveURL(/\/search\?q=over$/)
    await expect(page.getByTestId('search')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL(/\/today$/)

    const me = (await (await page.request.get('/api/v1/me')).json()) as { home_page_id: string }
    await page.goto(`/page/${me.home_page_id}`)
    const title = await box(page.getByTestId('page-title'))
    const menu = await box(page.getByTestId('page-menu'))
    expect(Math.abs(title.y + title.height / 2 - (menu.y + menu.height / 2))).toBeLessThan(3)
  })

  test('the top bar takes taps over 44 px', async ({ browser }) => {
    const { page } = await signedIn(browser, await newUser(browser))
    for (const control of [
      page.getByRole('button', { name: 'Main menu' }),
      page.getByRole('search'),
      page.getByTestId('sync-status').getByRole('button'),
      page.getByTestId('account-menu'),
    ]) {
      expect(await hits44(control)).toBe(true)
    }
  })

  test('settings tabs and their back arrow leave no settings pages to come back to', async ({
    browser,
  }) => {
    const { page } = await signedIn(browser, await newUser(browser))
    const start = await page.evaluate(() => history.length)
    await page.getByTestId('account-menu').click()
    await page.getByRole('menuitem', { name: 'Settings' }).click()
    await expect(page).toHaveURL(/\/settings\/profile$/)
    for (const tab of ['security', 'storage', 'device']) {
      await page.getByTestId(`settings-${tab}`).click()
      await expect(page).toHaveURL(new RegExp(`/settings/${tab}$`))
    }
    expect(await page.evaluate(() => history.length)).toBe(start + 1)
    await page.getByTestId('page-back').click()
    await expect(page).toHaveURL(/\/today$/)
    // The entry before Today is the blank page the test started from.
    await page.goBack()
    await expect(page).toHaveURL('about:blank')
  })

  test('the sign-in form starts near the top with no field focused', async ({ page }) => {
    await page.goto('/login')
    const submit = page.getByRole('button', { name: 'Sign in' })
    await expect(submit).toBeVisible()
    const { y, height } = await box(submit)
    expect(y + height).toBeLessThan(844 / 2)
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
  })

  test('menus rise from the bottom and close by the backdrop, a drag or Back', async ({
    browser,
  }) => {
    const { page } = await signedIn(browser, await newUser(browser))
    const atBottom = async (locator: Locator) => {
      await expect(locator).toHaveClass(/ui-sheet/)
      await expect
        .poll(async () => Math.round((await box(locator)).y + (await box(locator)).height))
        .toBe(844)
      const { x, width } = await box(locator)
      expect([x, width]).toEqual([0, 390])
    }
    await page.getByTestId('account-menu').click()
    await atBottom(page.getByRole('menu'))
    await page.getByTestId('sheet-backdrop').click({ position: { x: 195, y: 100 } })
    await expect(page.getByRole('menu')).toHaveCount(0)

    await page.getByTestId('sync-status').getByRole('button').click()
    await atBottom(page.getByTestId('sync-details'))
    await layers(page, 1)
    await page.goBack()
    await expect(page.getByTestId('sync-details')).toHaveCount(0)

    await page.getByTestId('account-menu').click()
    const menu = page.getByRole('menu')
    await atBottom(menu)
    const handle = await box(menu.getByTestId('sheet-handle'))
    await swipe(page, { x: 195, y: handle.y + 12 }, { x: 195, y: handle.y + 212 })
    await expect(menu).toHaveCount(0)
  })
})

test('the text size is a device setting that enlarges the text, not the layout', async ({
  browser,
}) => {
  const { page } = await signedIn(browser, await newUser(browser))
  const fontSize = () => page.evaluate(() => getComputedStyle(document.body).fontSize)
  const barHeight = () => page.evaluate(() => document.querySelector('header')!.offsetHeight)
  expect(await fontSize()).toBe('14px')
  const bar = await barHeight()
  await page.goto('/settings/device')
  await page.getByLabel('Text size').selectOption({ label: 'Extra large' })
  expect(await fontSize()).toBe('17.5px')
  // Kept on the device, from the first paint on.
  await page.goto('/')
  await expect(page.getByTestId('sync-status')).toBeVisible()
  expect(await fontSize()).toBe('17.5px')
  expect(await barHeight()).toBe(bar)
  await page.goto('/settings/device')
  await expect(page.getByLabel('Text size')).toHaveValue('xl')
  await page.getByLabel('Text size').selectOption({ label: 'Default' })
  expect(await fontSize()).toBe('14px')
})

test.describe('on a phone, in a table and the detail', () => {
  test.use(phone)

  test('rows open by a chevron, an empty date says Empty, and the top bar alone names the screen', async ({
    browser,
  }) => {
    const { page } = await signedIn(browser, await newUser(browser))
    await page.getByRole('button', { name: 'Main menu' }).tap()
    await page.getByTestId('drawer').getByRole('link', { name: 'My tasks' }).tap()
    await page.getByTestId('fab').tap()
    await page.getByTestId('add-item-title').fill('Water the plants')
    await page.getByTestId('add-item-title').press('Enter')
    await page.getByRole('button', { name: 'Close', exact: true }).first().tap()
    await page
      .getByRole('radiogroup', { name: 'Layout' })
      .getByRole('radio', { name: 'Table' })
      .tap()
    const open = page.getByRole('button', { name: 'Open' }).first()
    await expect(open).toBeVisible()
    await expect(open.locator('svg')).toBeVisible()
    await expect(open.getByText('Open')).toBeHidden()
    await open.tap()
    const detail = page.getByTestId('item-detail')
    await expect(detail.getByText('Empty', { exact: true }).first()).toBeVisible()
    await expect(detail.getByTestId('date-start')).toHaveCSS('color', 'rgba(0, 0, 0, 0)')

    await page.goBack()
    await page.getByRole('button', { name: 'Main menu' }).tap()
    await page.getByTestId('nav-page-Overview').tap()
    // The header names the page and keeps the home mark, and the blocks keep their height.
    await expect(page.getByTestId('page-title')).toHaveText('Overview')
    await expect(page.getByTestId('page-title')).toBeInViewport()
    await expect(page.getByTestId('home-mark')).toBeVisible()
    expect((await box(page.locator('[data-kind=dataset]').first())).height).toBeGreaterThan(420)
  })
})

test.describe('under a status bar that lies over the page', () => {
  test.use(phone)

  test('every page keeps clear of it', async ({ browser }) => {
    const { page, context } = await signedIn(browser, await newUser(browser))
    // A status bar taking the top 59 px, as on an iPhone with a Dynamic Island.
    const cdp = await context.newCDPSession(page)
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, topMax: 59 } })
    await page.reload()
    const below = async (locator: Locator) =>
      expect((await box(locator)).y).toBeGreaterThanOrEqual(59)
    await below(page.getByRole('button', { name: 'Main menu' }))
    // The bar keeps its full height below the inset.
    expect((await box(page.getByRole('banner'))).height).toBe(64 + 59)
    await page.getByRole('button', { name: 'Main menu' }).click()
    await below(page.getByTestId('drawer').getByRole('link', { name: 'Today' }))
    await page.mouse.click(380, 400)
    // Closing the drawer goes back in the history; a navigation started meanwhile is aborted.
    await layers(page, 0)
    await page.goto('/settings/profile')
    await below(page.getByTestId('page-back'))
    const guest = await browser.newContext()
    const login = await guest.newPage()
    await (
      await guest.newCDPSession(login)
    ).send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, topMax: 59 } })
    await login.goto('/login')
    await below(login.getByRole('heading', { name: 'Sign in' }))
    await guest.close()
  })
})

test.describe('on a narrow phone', () => {
  test.use({ ...phone, viewport: { width: 320, height: 640 } })

  test('settings tabs that do not fit fade out where more lie, and the open one shows', async ({
    browser,
  }) => {
    const { page } = await signedIn(browser, await newUser(browser))
    const tabs = page.getByTestId('settings-tabs')
    const mask = () => tabs.evaluate((el) => getComputedStyle(el).maskImage)
    await page.goto('/settings/profile')
    await expect.poll(mask).toContain('linear-gradient')
    // A scrollbar would run over the strip's hairline; the faded edges stand in for it.
    expect(await tabs.evaluate((el) => getComputedStyle(el).scrollbarWidth)).toBe('none')
    await page.goto('/settings/device')
    const device = await box(page.getByTestId('settings-device'))
    expect(device.x).toBeGreaterThanOrEqual(0)
    expect(device.x + device.width).toBeLessThanOrEqual(321)
    await expect.poll(mask).toMatch(/^linear-gradient\(to right, rgba\(0, 0, 0, 0\)/)
  })
})

test.describe('in the iOS Home Screen app', () => {
  test.use(phone)

  test('a swipe from the left edge leaves settings', async ({ browser }) => {
    const { page, context } = await signedIn(browser, await newUser(browser))
    await context.addInitScript(() =>
      Object.defineProperty(navigator, 'standalone', { get: () => true }),
    )
    await page.reload()
    await page.getByTestId('account-menu').click()
    await page.getByRole('menuitem', { name: 'Settings' }).click()
    await expect(page).toHaveURL(/\/settings\//)
    await swipe(page, { x: 6, y: 400 }, { x: 220, y: 410 })
    await expect(page).toHaveURL(/\/today$/)
  })
})

test('on a desktop the sign-in form focuses the e-mail field', async ({ page }) => {
  await page.goto('/login')
  await expect(page.getByLabel('E-mail')).toBeFocused()
})
