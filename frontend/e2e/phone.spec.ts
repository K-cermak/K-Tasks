import { expect, test, type Locator, type Page } from '@playwright/test'
import { card, newUser, signedIn } from './helpers'

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }

/** Writes a note from the floating button, the way a phone has to. */
async function addOnPhone(page: Page, title: string, body = ''): Promise<void> {
  await page.getByTestId('fab').click()
  await page.getByTestId('editor-title').fill(title)
  if (body) {
    await page.getByTestId('editor-body').click()
    await page.keyboard.type(body)
  }
  await page.getByTestId('close-note').click()
  await expect(page.getByTestId('editor')).toHaveCount(0)
  await expect(card(page, title)).toBeVisible()
}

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

/** Gives the open note a new label through its More menu. */
async function labelOpenNote(page: Page, name: string): Promise<void> {
  await page.getByTestId('note-form').getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Add label' }).click()
  await page.getByTestId('label-picker').getByRole('textbox').fill(name)
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('note-form').getByTestId('label-chip')).toHaveText([name])
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('label-picker')).toHaveCount(0)
}

function intersects(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAFElEQVR4nGM8YaPBgA0wYRWlkwQAsioBOPy3KEAAAAAASUVORK5CYII=',
  'base64',
)

/** Waits until the history has an entry for each open layer, so Back has one to take. */
async function layers(page: Page, count: number): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => (history.state as { layer?: number } | null)?.layer ?? 0))
    .toBe(count)
}

async function longPress(page: Page, locator: Locator): Promise<void> {
  const { x, y, width } = await box(locator)
  const cdp = await page.context().newCDPSession(page)
  const touchPoints = [{ x: x + width / 2, y: y + 20 }]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints })
  await page.waitForTimeout(700)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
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
    await addOnPhone(page, 'Sheets', 'Text')
    await card(page, 'Sheets').click()
    const form = page.getByTestId('note-form')
    const menu = page.getByRole('menu')
    // Measured once the sheet has risen all the way.
    const risen = async (locator: Locator) => {
      await expect
        .poll(async () => Math.round((await box(locator)).y + (await box(locator)).height))
        .toBe(844)
      return box(locator)
    }

    // Short and slow, it settles back, and the item the finger left on is not chosen.
    await form.getByRole('button', { name: 'More' }).click()
    const sheet = await risen(menu)
    const item = await box(menu.getByRole('menuitem', { name: 'Delete' }))
    await drag(page, { x: 195, y: item.y + item.height / 2 }, 40, 8, 60, async () => {
      expect(await menu.evaluate((el) => el.style.transform)).toContain('translateY')
    })
    await expect(menu).toBeVisible()
    await expect.poll(() => menu.evaluate((el) => el.style.transform)).toBe('')
    await expect(page.getByTestId('editor')).toBeVisible()

    // A quick flick closes it though it is short of a quarter of the sheet.
    await drag(page, { x: 195, y: item.y + item.height / 2 }, Math.floor(sheet.height / 4), 2, 0)
    await expect(menu).toHaveCount(0)
    await expect(page.getByTestId('editor')).toBeVisible()

    // A long drag from the middle of the content closes it too.
    await form.getByRole('button', { name: 'Background colour' }).click()
    const picker = await risen(page.getByTestId('color-picker'))
    await drag(page, { x: 195, y: picker.y + picker.height / 2 }, 200, 12, 40)
    await expect(page.getByTestId('color-picker')).toHaveCount(0)
    await expect(page.getByTestId('editor')).toBeVisible()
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

  test('photos are swiped through and swiped down to close', async ({ browser }) => {
    const { page } = await signedIn(browser, await newUser(browser))
    await addOnPhone(page, 'Album')
    await card(page, 'Album').click()
    for (const name of ['one.png', 'two.png']) {
      const chooser = page.waitForEvent('filechooser')
      await page.getByTestId('editor-add-image').click()
      await (await chooser).setFiles({ name, mimeType: 'image/png', buffer: PNG })
    }
    await expect(page.getByTestId('note-form').getByTestId('note-image')).toHaveCount(2)
    await page.getByTestId('note-form').getByTestId('note-image').first().click()
    const viewer = page.getByTestId('image-viewer')
    await expect(viewer).toContainText('1 / 2')
    await swipe(page, { x: 300, y: 420 }, { x: 80, y: 430 })
    await expect(viewer).toContainText('2 / 2')
    await swipe(page, { x: 200, y: 300 }, { x: 205, y: 600 })
    await expect(viewer).toHaveCount(0)
    await expect(page.getByTestId('editor')).toBeVisible()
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
    // One Back reaches the notes, past the entry the drawer had there when Archive was chosen.
    await page.goBack()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByTestId('note-card').or(page.getByTestId('empty-state'))).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL('about:blank')
  })

  test('Back clears a selection, then navigates as usual', async ({ browser }) => {
    const { page } = await signedIn(browser, await newUser(browser))
    await addOnPhone(page, 'Chosen')
    await longPress(page, card(page, 'Chosen'))
    await expect(page.getByTestId('selection-count')).toHaveText('1 selected')
    await layers(page, 1)
    await page.goBack()
    await expect(page.getByTestId('selection-bar')).toHaveCount(0)
    await expect(page).toHaveURL(/\/$/)
    await page.goBack()
    await expect(page).toHaveURL('about:blank')
  })

  test('Back closes the image viewer and keeps the note open', async ({ browser }) => {
    const { page } = await signedIn(browser, await newUser(browser))
    await addOnPhone(page, 'Photo')
    await card(page, 'Photo').click()
    const chooser = page.waitForEvent('filechooser')
    await page.getByTestId('editor-add-image').click()
    await (await chooser).setFiles({ name: 'map.png', mimeType: 'image/png', buffer: PNG })
    await page.getByTestId('note-form').getByTestId('note-image').click()
    const viewer = page.getByTestId('image-viewer')
    await expect(viewer).toBeVisible()
    await layers(page, 1)
    await page.goBack()
    await expect(viewer).toHaveCount(0)
    await expect(page.getByTestId('editor')).toBeVisible()
    await expect(page).toHaveURL(/\/note\//)

    // Closed with its own button, the viewer leaves the next Back to close the note.
    await page.getByTestId('note-form').getByTestId('note-image').click()
    await layers(page, 1)
    await viewer.getByRole('button', { name: 'Close' }).click()
    await expect(viewer).toHaveCount(0)
    await layers(page, 0)
    await page.goBack()
    await expect(page.getByTestId('editor')).toHaveCount(0)
    await expect(page).toHaveURL(/\/$/)
  })

  for (const width of [320, 390, 412]) {
    test(`the snackbar leaves the floating buttons free at ${width} px`, async ({ browser }) => {
      const { page } = await signedIn(browser, await newUser(browser))
      await page.setViewportSize({ width, height: 844 })
      await addOnPhone(page, 'Receipt')
      await card(page, 'Receipt').click()
      await page.getByTestId('note-form').getByRole('button', { name: 'Archive' }).click()
      const snackbar = page.getByTestId('snackbar')
      await expect(snackbar).toContainText('Note archived')
      // The buttons slide up out of the way.
      await expect
        .poll(async () => intersects(await box(snackbar), await box(page.getByTestId('fabs'))))
        .toBe(false)
      await page.getByTestId('fab').click()
      await expect(page.getByTestId('editor')).toBeVisible()
    })
  }

  test('cards offer no label removal, the editor a full-size one', async ({ browser }) => {
    const { page } = await signedIn(browser, await newUser(browser))
    await addOnPhone(page, 'Tagged')
    await card(page, 'Tagged').click()
    await labelOpenNote(page, 'Work')
    const remove = page.getByTestId('note-form').getByTestId('label-remove')
    await expect(remove).toBeVisible()
    expect(await hits44(remove)).toBe(true)
    await page.getByTestId('editor-back').click()
    await expect(card(page, 'Tagged').getByTestId('label-chip')).toHaveText(['Work'])
    await expect(card(page, 'Tagged').getByTestId('label-remove')).toBeHidden()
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
    await expect(page).toHaveURL(/\/$/)
    // The entry before the notes is the blank page the test started from.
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

  test('tapping below a note puts the cursor at its end', async ({ browser }) => {
    const { page } = await signedIn(browser, await newUser(browser))
    await addOnPhone(page, 'Short', 'Hello')
    await card(page, 'Short').click()
    // The note has finished growing out of its card.
    await expect(page.getByTestId('editor-underlay')).toBeAttached()
    const toolbar = await box(page.getByTestId('close-note'))
    await page.touchscreen.tap(195, toolbar.y - 120)
    await expect(page.getByTestId('editor-body')).toBeFocused()
    await page.keyboard.type(' there')
    await page.getByTestId('editor-back').click()
    await expect(card(page, 'Short').getByTestId('card-body')).toHaveText('Hello there')

    // A checklist gets the new item field.
    await page.getByTestId('fab-list').click()
    await expect(page.getByTestId('add-item')).toBeFocused()
    await page.keyboard.type('Milk')
    await page.getByTestId('editor-title').fill('Shop')
    await page.touchscreen.tap(195, toolbar.y - 120)
    await expect(page.getByTestId('add-item')).toBeFocused()
    await page.getByTestId('editor-back').click()

    // A note in the trash is read-only and stays so.
    await card(page, 'Short').click()
    await page.getByTestId('note-form').getByRole('button', { name: 'More' }).click()
    await page.getByRole('menuitem', { name: 'Delete note' }).click()
    await expect(page.getByTestId('editor')).toHaveCount(0)
    await page.goto('/trash')
    await card(page, 'Short').click()
    await expect(page.getByTestId('editor')).toBeVisible()
    await page.touchscreen.tap(195, toolbar.y - 120)
    expect(
      await page.evaluate(() =>
        document.activeElement?.matches('input, textarea, [contenteditable="true"]'),
      ),
    ).toBe(false)
  })

  test('the note colour goes on under an iOS keyboard', async ({ browser }) => {
    const { page } = await signedIn(browser, await newUser(browser))
    await page.getByTestId('fab').click()
    await page.getByTestId('note-form').getByRole('button', { name: 'Background colour' }).click()
    await page.getByRole('radio', { name: 'Fog' }).click()
    await page.keyboard.press('Escape')
    // iOS keeps the layout viewport with the keyboard up and shrinks the visual one.
    await page.evaluate(() =>
      document.documentElement.style.setProperty('--viewport-height', '400px'),
    )
    const underlay = page.getByTestId('editor-underlay')
    await expect.poll(async () => (await box(underlay)).y).toBe(400)
    expect((await box(underlay)).height).toBe(844 - 400)
    const colour = (locator: Locator) =>
      locator.evaluate((el) => getComputedStyle(el).backgroundColor)
    expect(await colour(underlay)).toBe(await colour(page.getByTestId('note-form')))

    // Also for a note that grew out of its card.
    await page.getByTestId('editor-title').fill('Coloured')
    await page.getByTestId('editor-back').click()
    await expect(page.getByTestId('editor')).toHaveCount(0)
    await card(page, 'Coloured').click()
    await expect(page.getByTestId('editor')).toHaveAttribute('data-morph', /waiting|growing/)
    await expect(underlay).toBeAttached()
    expect(await colour(underlay)).toBe(await colour(page.getByTestId('note-form')))
  })

  test('controls on the notes and in the editor take taps over 44 px', async ({ browser }) => {
    const { page } = await signedIn(browser, await newUser(browser))
    await page.getByTestId('fab-list').click()
    await expect(page.getByTestId('add-item')).toBeFocused()
    await page.keyboard.type('Milk')
    await expect(page.getByTestId('item-text')).toHaveValue('Milk')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Eggs')
    await expect(page.getByTestId('item-text')).toHaveCount(2)
    await page.getByTestId('editor-title').fill('Shop')
    await page.getByTestId('item-checkbox').nth(1).click()
    await page.getByTestId('checked-toggle').click()
    await labelOpenNote(page, 'Food')
    const form = page.getByTestId('note-form')
    const atLeast44 = async (locator: Locator) => {
      const { width, height } = await box(locator)
      expect(
        Math.min(width, height),
        await locator.evaluate((el) => el.outerHTML.slice(0, 80)),
      ).toBeGreaterThanOrEqual(44)
    }

    await atLeast44(page.getByTestId('editor-title'))
    // The new item field's label, which focuses it, takes the row's hairline borders too.
    await atLeast44(page.getByTestId('add-item').locator('xpath=ancestor::label[1]'))
    await atLeast44(page.getByTestId('close-note'))
    for (const control of [
      form.getByTestId('item-checkbox').first(),
      form.getByTestId('checked-toggle'),
      form.getByTestId('label-remove'),
    ]) {
      expect(await hits44(control), (await control.getAttribute('data-testid')) ?? '').toBe(true)
    }
    // Remove buttons show only on the item being edited.
    await expect(form.getByTestId('item-remove').first()).toBeHidden()
    await form.getByTestId('item-text').first().focus()
    await expect(form.getByTestId('item-remove').first()).toBeVisible()
    expect(await hits44(form.getByTestId('item-remove').first())).toBe(true)
    await form.getByTestId('item-remove').first().click()
    await expect(form.getByTestId('item-text')).toHaveCount(1)
    await page.getByTestId('editor-back').click()
    await expect(page.getByTestId('editor')).toHaveCount(0)

    const shop = card(page, 'Shop')
    await expect(shop.getByTestId('card-checked')).toBeVisible()
    // "N checked items" is a 44 px row across the card.
    const checked = shop.getByTestId('card-checked')
    expect((await box(checked)).height).toBeGreaterThanOrEqual(44)
    const edges = await box(shop)
    const middle = (await box(checked)).y + 22
    expect(
      await page.evaluate(
        ({ xs, y }) => xs.map((x) => document.elementFromPoint(x, y)?.getAttribute('data-testid')),
        { xs: [edges.x + 3, edges.x + edges.width - 3], y: middle },
      ),
    ).toEqual(['card-checked', 'card-checked'])
    expect(await hits44(shop.getByTestId('label-chip'))).toBe(true)
    await atLeast44(page.getByTestId('sync-status').getByRole('button'))
    await atLeast44(page.getByTestId('account-menu'))
    await atLeast44(page.getByTestId('fab-list'))
    // A card checkbox takes its row's height, from the card's edge to its text.
    const checkbox = shop.getByRole('checkbox')
    const row = await box(checkbox.locator('xpath=ancestor::li[1]'))
    const tick = await box(checkbox)
    const reaches = await page.evaluate(
      ({ points }) => points.map(([x, y]) => document.elementFromPoint(x, y)?.role),
      {
        points: [
          [tick.x - 14, row.y + 1],
          [tick.x - 14, row.y + row.height - 1],
          [tick.x + tick.width + 6, row.y + row.height / 2],
        ],
      },
    )
    expect(reaches).toEqual(['checkbox', 'checkbox', 'checkbox'])

    await page.goto('/settings/profile')
    for (const option of await page.locator('.ui-segmented__option').all()) await atLeast44(option)
  })

  test('a pressed card is tinted, and a long-press gives a short buzz', async ({ browser }) => {
    const { page, context } = await signedIn(browser, await newUser(browser))
    await addOnPhone(page, 'Pressed')
    expect(
      await page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('-webkit-tap-highlight-color'),
      ),
    ).toBe('rgba(0, 0, 0, 0)')
    await page.evaluate(() => {
      const buzzes: unknown[] = []
      Object.assign(window, { buzzes })
      Object.defineProperty(navigator, 'vibrate', {
        value: (pattern: unknown) => buzzes.push(pattern) > 0,
      })
    })
    const pressed = card(page, 'Pressed')
    const { x, y, width } = await box(pressed)
    const cdp = await context.newCDPSession(page)
    const point = [{ x: x + width / 2, y: y + 20 }]
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point })
    await expect(page.getByTestId('selection-count')).toHaveText('1 selected')
    expect(await page.evaluate(() => (window as unknown as { buzzes: unknown[] }).buzzes)).toEqual([
      10,
    ])
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.getByRole('button', { name: 'Clear selection' }).click()

    // Chromium sets no :active state for touches sent through CDP, so a press of the emulated
    // pointer stands in for the finger here.
    const shadow = () => pressed.evaluate((el) => getComputedStyle(el).boxShadow)
    await page.mouse.move(x + width / 2, y + 20)
    await page.mouse.down()
    await expect.poll(shadow).toContain('inset')
    await page.mouse.up()
    await expect.poll(shadow).not.toContain('inset')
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

    await addOnPhone(page, 'Menus', 'Text')
    await card(page, 'Menus').click()
    const form = page.getByTestId('note-form')
    const picker = page.getByTestId('color-picker')
    await form.getByRole('button', { name: 'Background colour' }).click()
    await atBottom(picker)
    // A tap beside the sheet closes the sheet, not the note.
    await page.getByTestId('sheet-backdrop').click({ position: { x: 195, y: 100 } })
    await expect(picker).toHaveCount(0)
    await expect(page.getByTestId('editor')).toBeVisible()

    await form.getByRole('button', { name: 'Background colour' }).click()
    await atBottom(picker)
    const handle = await box(picker.getByTestId('sheet-handle'))
    await swipe(page, { x: 195, y: handle.y + 12 }, { x: 195, y: handle.y + 212 })
    await expect(picker).toHaveCount(0)

    await form.getByRole('button', { name: 'More' }).click()
    await atBottom(page.getByRole('menu'))
    await layers(page, 1)
    await page.goBack()
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(page.getByTestId('editor')).toBeVisible()
    await expect(page).toHaveURL(/\/note\//)

    await form.getByRole('button', { name: 'More' }).click()
    await page.getByRole('menuitem', { name: 'Add label' }).click()
    await atBottom(page.getByTestId('label-picker'))
    await page.keyboard.press('Escape')

    // Formatting takes the toolbar's place and leaves the cursor in the text.
    await page.getByTestId('editor-body').click()
    await form.getByRole('button', { name: 'Formatting' }).click()
    await atBottom(page.getByTestId('format-menu'))
    await expect(page.getByTestId('editor-body')).toBeFocused()
    await page.getByRole('button', { name: 'Bold' }).click()
    await expect(page.getByTestId('format-menu')).toHaveCount(0)
    await page.keyboard.type(' strong')
    await expect(page.getByTestId('editor-body').locator('strong')).toHaveText('strong')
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
    expect((await box(page.locator('header'))).height).toBe(64 + 59)
    await page.getByRole('button', { name: 'Main menu' }).click()
    await below(page.getByTestId('drawer').getByRole('link', { name: 'Notes' }))
    await page.mouse.click(380, 400)
    await addOnPhone(page, 'Under the bar')
    await card(page, 'Under the bar').click()
    await below(page.getByTestId('editor-back'))
    await page.getByTestId('editor-back').click()
    await expect(page.getByTestId('editor')).toHaveCount(0)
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

test.describe('with an on-screen keyboard', () => {
  test.use(phone)

  test('Enter in the title says next and goes on to the text', async ({ browser }) => {
    const { page } = await signedIn(browser, await newUser(browser))
    await page.getByTestId('fab').click()
    const title = page.getByTestId('editor-title')
    await expect(title).toHaveAttribute('enterkeyhint', 'next')
    await title.fill('Shopping')
    await title.press('Enter')
    await expect(page.getByTestId('editor-body')).toBeFocused()
    await page.keyboard.type('Bread')
    await page.getByTestId('editor-back').click()
    await expect(card(page, 'Shopping').getByTestId('card-body')).toHaveText('Bread')

    await page.getByTestId('fab-list').click()
    await expect(page.getByTestId('add-item')).toHaveAttribute('enterkeyhint', 'enter')
    await page.keyboard.type('Milk')
    await expect(page.getByTestId('item-text')).toHaveAttribute('enterkeyhint', 'next')
    await page.getByTestId('editor-title').fill('List')
    await page.getByTestId('editor-title').press('Enter')
    await expect(page.getByTestId('add-item')).toBeFocused()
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

  test('a swipe from the left edge closes the note and leaves settings', async ({ browser }) => {
    const { page, context } = await signedIn(browser, await newUser(browser))
    await context.addInitScript(() =>
      Object.defineProperty(navigator, 'standalone', { get: () => true }),
    )
    await page.reload()
    await addOnPhone(page, 'Swiped')
    await card(page, 'Swiped').click()
    await expect(page.getByTestId('editor-underlay')).toBeAttached()
    await swipe(page, { x: 6, y: 400 }, { x: 220, y: 410 })
    await expect(page.getByTestId('editor')).toHaveCount(0)
    await expect(page).toHaveURL(/\/$/)

    await page.getByTestId('account-menu').click()
    await page.getByRole('menuitem', { name: 'Settings' }).click()
    await expect(page).toHaveURL(/\/settings\//)
    await swipe(page, { x: 6, y: 400 }, { x: 220, y: 410 })
    await expect(page).toHaveURL(/\/$/)
  })
})

test.describe('in Safari on a phone', () => {
  test.use(phone)

  test('a swipe from the edge leaves the note to the browser', async ({ browser }) => {
    const { page } = await signedIn(browser, await newUser(browser))
    await addOnPhone(page, 'Kept')
    await card(page, 'Kept').click()
    await expect(page.getByTestId('editor-underlay')).toBeAttached()
    await swipe(page, { x: 6, y: 400 }, { x: 220, y: 410 })
    await page.waitForTimeout(300)
    await expect(page.getByTestId('editor')).toBeVisible()
  })
})

test('on a desktop Back goes through the pages, whatever is selected', async ({ browser }) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await page.getByTestId('composer').click()
  await page.getByTestId('editor-title').fill('Desk')
  await page.getByTestId('close-note').click()
  await card(page, 'Desk').hover()
  await card(page, 'Desk').getByTestId('card-select').click()
  await expect(page.getByTestId('selection-count')).toHaveText('1 selected')
  await page.goBack()
  await expect(page).toHaveURL('about:blank')
})

test('on a desktop the sign-in form focuses the e-mail field', async ({ page }) => {
  await page.goto('/login')
  await expect(page.getByLabel('E-mail')).toBeFocused()
})

test('on a desktop the label remove button shows on hover', async ({ browser }) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await page.getByTestId('composer').click()
  await page.getByTestId('editor-title').fill('Hovered')
  await labelOpenNote(page, 'Home')
  await page.getByTestId('close-note').click()
  const chip = card(page, 'Hovered').getByTestId('label-chip')
  await expect(chip).toHaveText(['Home'])
  const remove = card(page, 'Hovered').getByTestId('label-remove')
  await expect(remove).toBeHidden()
  await chip.hover()
  await expect(remove).toBeVisible()
  await remove.click()
  await expect(chip).toHaveCount(0)
  await page.getByTestId('snackbar').getByRole('button', { name: 'Undo' }).click()
  await expect(chip).toHaveText(['Home'])
})
