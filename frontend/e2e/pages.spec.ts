import { expect, test, type Locator, type Page } from '@playwright/test'
import { generateNKeysBetween } from 'fractional-indexing'
import { newUser, signedIn } from './helpers'

test.use({ viewport: { width: 1400, height: 1500 } })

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

/** Switches the page to editing mode, unless it is there already. */
async function editPage(page: Page): Promise<void> {
  await expect(page.getByTestId('page-title')).toBeVisible()
  const edit = page.getByTestId('edit-page')
  if (await edit.isVisible()) await edit.click()
  await expect(page.getByTestId('edit-done')).toBeVisible()
}

async function addDatasetBlock(page: Page, name: string): Promise<void> {
  const before = await block(page, name).count()
  await editPage(page)
  await page.getByTestId('add-block-button').click()
  await page.getByTestId(`pick-${name}`).click()
  await page.getByTestId('add-block-submit').click()
  await expect(block(page, name)).toHaveCount(before + 1)
  // The page scrolls to the new block with the focus; until then a measured position does not last.
  await expect(page.locator('[data-block]').getByTestId('block-menu').last()).toBeFocused()
}

const block = (page: Page, name: string) =>
  page
    .locator('[data-block]')
    .filter({ has: page.getByTestId('block-dataset-name').filter({ hasText: name }) })

const widths = (page: Page) =>
  page
    .locator('[data-column]')
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.width))

/** Drags a block by its grip to a point, as a mouse does. */
async function dragBlock(page: Page, source: Locator, x: number, y: number): Promise<void> {
  await source.hover()
  const grip = (await source.getByTestId('block-grip').first().boundingBox())!
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
  await page.mouse.down()
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(grip.x + ((x - grip.x) * i) / 12, grip.y + ((y - grip.y) * i) / 12)
  }
  await expect(page.getByTestId('drop-line')).toBeVisible()
  await page.mouse.up()
}

test('the Overview is rebuilt by dragging blocks into columns and rows, and a phone sees it', async ({
  browser,
}) => {
  const user = await newUser(browser)
  const { page } = await signedIn(browser, user)
  // A new account has a home page with My tasks on it.
  await drawer(page)
  await page.getByTestId('nav-page-Overview').click()
  await expect(page.getByTestId('page-title')).toHaveText('Overview')
  await expect(block(page, 'My tasks')).toHaveCount(1)
  // A page with blocks opens for viewing: no layout tools, even under the pointer.
  await block(page, 'My tasks').hover()
  await expect(page.getByTestId('block-grip')).toHaveCount(0)
  await expect(page.getByTestId('block-menu')).toHaveCount(0)
  await expect(page.getByTestId('add-block-button')).toHaveCount(0)
  await expect(page.getByTestId('add-block-end')).toHaveCount(0)
  await expect(block(page, 'My tasks').getByTestId('tool-filter')).toHaveCount(0)
  await newDataset(page, 'shopping', 'Shopping')
  await newDataset(page, 'wishlist', 'Wishlist')
  await page.getByTestId('nav-page-Overview').click()
  await addDatasetBlock(page, 'Shopping')
  await addDatasetBlock(page, 'Wishlist')
  expect(await page.locator('[data-row]').count()).toBe(3)

  // Shopping beside My tasks: a new column taking half of it.
  const tasks = (await block(page, 'My tasks').boundingBox())!
  await dragBlock(page, block(page, 'Shopping'), tasks.x + tasks.width - 20, tasks.y + 200)
  await expect.poll(() => widths(page)).toEqual(['6', '6', '12'])
  // Wishlist under Shopping, in the same column.
  const shopping = (await block(page, 'Shopping').boundingBox())!
  await dragBlock(
    page,
    block(page, 'Wishlist'),
    shopping.x + shopping.width / 2,
    shopping.y + shopping.height - 40,
  )
  await expect.poll(() => widths(page)).toEqual(['6', '6'])
  await expect(page.locator('[data-row]')).toHaveCount(1)

  // The gap between the columns: My tasks wider.
  const gap = (await page.locator('[data-testid^=gap-]').first().boundingBox())!
  await page.mouse.move(gap.x + gap.width / 2, gap.y + 200)
  await page.mouse.down()
  await page.mouse.move(gap.x + gap.width / 2 + 220, gap.y + 200, { steps: 8 })
  await expect(page.getByTestId('gap-ratio')).toHaveText('2 : 1')
  await page.mouse.up()
  await expect.poll(() => widths(page)).toEqual(['8', '4'])

  // Removing a block offers Undo; the dataset stays.
  await block(page, 'Wishlist').getByTestId('block-menu').click()
  await page.getByTestId('remove-block').click()
  await expect(block(page, 'Wishlist')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(block(page, 'Wishlist')).toHaveCount(1)

  // A block's height from its menu, which works on touch screens too.
  const before = (await block(page, 'Wishlist').boundingBox())!.height
  await block(page, 'Wishlist').getByTestId('block-menu').click()
  await page.getByTestId('height-large').click()
  await expect
    .poll(async () => (await block(page, 'Wishlist').boundingBox())!.height)
    .toBeGreaterThan(before + 100)
  await expect(page.getByTestId('block-resize').first()).toBeVisible()

  // Done, or Escape, goes back to viewing.
  await page.getByTestId('edit-done').click()
  await expect(page.getByTestId('block-menu')).toHaveCount(0)
  await expect(page.getByTestId('page-title')).toHaveText('Overview')
  await editPage(page)
  // The name and icon change only from the page menu, even while editing.
  await expect(page.getByTestId('page-title')).toHaveText('Overview')
  await page.getByTestId('icon-picker').click()
  await expect(page.getByRole('radiogroup', { name: 'Icon' })).toHaveCount(0)
  await page.locator('body').press('Escape')
  await expect(page.getByTestId('edit-page')).toBeVisible()
  await expect(page.locator('[data-testid^=gap-]')).toHaveCount(0)

  // On a phone the same page, its columns stacked.
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  await phone.request.post('/api/v1/auth/login', {
    data: { email: user.email, password: user.password },
  })
  const small = await phone.newPage()
  await small.goto('/')
  await expect(small.getByTestId('page-title')).toHaveText('Overview')
  await expect(block(small, 'Wishlist')).toHaveCount(1, { timeout: 15_000 })
  const boxes = await Promise.all(
    ['My tasks', 'Shopping', 'Wishlist'].map((n) => block(small, n).boundingBox()),
  )
  for (const box of boxes) expect(Math.round(box!.width)).toBeGreaterThan(340)
  expect(boxes[0]!.y).toBeLessThan(boxes[1]!.y)
  expect(boxes[1]!.y).toBeLessThan(boxes[2]!.y)
  // On a phone editing is in the page menu, and shows the block menus without hover.
  await expect(small.getByTestId('block-menu')).toHaveCount(0)
  await small.getByTestId('page-menu').click()
  await small.getByTestId('edit-page-menu').click()
  await expect(small.getByTestId('block-menu')).toHaveCount(3)
  await expect(small.getByTestId('edit-done')).toBeVisible()
})

test('the same dataset twice on a page with different filters, and blocks moved offline', async ({
  browser,
}) => {
  const user = await newUser(browser)
  const { page, context } = await signedIn(browser, user)
  await newDataset(page, 'tasks', 'Books')
  await page
    .getByRole('radiogroup', { name: 'Layout' })
    .getByRole('radio', { name: 'List' })
    .click()
  for (const title of ['Dune', 'Emma']) {
    await page.getByTestId('add-row').fill(title)
    await page.getByTestId('add-row').press('Enter')
  }
  await drawer(page)
  await page.getByTestId('new-page-button').click()
  await page.getByTestId('prompt-input').fill('Reading')
  await page.getByTestId('prompt-input').press('Enter')
  await expect(page.getByTestId('page-title')).toHaveText('Reading')
  await addDatasetBlock(page, 'Books')
  await addDatasetBlock(page, 'Books')
  const [first, second] = [block(page, 'Books').first(), block(page, 'Books').nth(1)]
  await first.hover()
  await first.getByTestId('tool-filter').click()
  await page.getByTestId('add-condition').click()
  await page.getByTestId('condition-value').fill('dune')
  await page.keyboard.press('Escape')
  await expect(first.locator('[data-item]')).toHaveCount(1)
  await expect(second.locator('[data-item]')).toHaveCount(2)

  // Offline, the second block goes up; it reaches the server once online.
  await context.setOffline(true)
  await second.getByTestId('block-menu').click()
  await page.getByTestId('move-up').click()
  await expect(block(page, 'Books').first().locator('[data-item]')).toHaveCount(2)
  await context.setOffline(false)
  await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'synced')

  const other = await signedIn(browser, user)
  await drawer(other.page)
  await other.page.getByTestId('nav-page-Reading').click()
  await expect(block(other.page, 'Books').first().locator('[data-item]')).toHaveCount(2)
  await expect(block(other.page, 'Books').nth(1).locator('[data-item]')).toHaveCount(1)

  // The app opens where it was left on this device.
  await page.goto('/')
  await expect(page).toHaveURL(/\/page\//)
  await expect(page.getByTestId('page-title')).toHaveText('Reading')

  // A link to another page is a real link, with the pointer of one.
  await editPage(page)
  await page.getByTestId('add-block-button').click()
  await page.getByTestId('kind-link').click()
  await page.getByTestId('link-target').selectOption({ label: 'Overview' })
  await page.getByTestId('add-block-submit').click()
  await page.getByTestId('edit-done').click()
  const link = page.getByTestId('link-block')
  await expect(link).toHaveAttribute('href', /\/page\//)
  await expect(link).toHaveCSS('cursor', 'pointer')
  await link.click()
  await expect(page.getByTestId('page-title')).toHaveText('Overview')
})

test('an item dragged onto a block of another dataset moves there after the confirmation', async ({
  browser,
}) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await newDataset(page, 'books', 'Books')
  await page.getByTestId('nav-page-Overview').click()
  await addDatasetBlock(page, 'Books')
  // Working with the items needs no editing mode.
  await page.getByTestId('edit-done').click()
  const tasks = block(page, 'My tasks')
  await tasks.getByTestId('add-row').fill('Read Dune')
  await tasks.getByTestId('add-row').press('Enter')
  const row = tasks.locator('[data-title="Read Dune"]')
  await row.getByTestId('row-open').click()
  await page.getByTestId('date-start').fill('2026-12-24')
  await page.getByTestId('detail-close').click()
  await row.hover()
  const handle = (await row.locator('.drag-handle').boundingBox())!
  const target = (await block(page, 'Books').boundingBox())!
  await page.mouse.move(handle.x + 10, handle.y + 10)
  await page.mouse.down()
  for (let i = 1; i <= 15; i++) {
    await page.mouse.move(
      handle.x + ((target.x + 200 - handle.x) * i) / 15,
      handle.y + ((target.y + 150 - handle.y) * i) / 15,
    )
  }
  await page.mouse.up()
  await expect(page.getByTestId('move-lost')).toHaveText('Due')
  await page.getByTestId('move-ok').click()
  await expect(block(page, 'Books').locator('[data-title="Read Dune"]')).toHaveCount(1)
  await expect(tasks.locator('[data-title="Read Dune"]')).toHaveCount(0)
})

test('a page is renamed and gets an icon and colour from its menu', async ({ browser }) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await drawer(page)
  await page.getByTestId('nav-page-Overview').click()
  await page.getByTestId('page-menu').click()
  await page.getByTestId('rename-page').click()
  await page.getByTestId('prompt-input').fill('Home')
  await page.getByTestId('prompt-input').press('Enter')
  await expect(page.getByTestId('page-title')).toHaveText('Home')

  await page.getByTestId('page-menu').click()
  await page.getByTestId('page-icon').click()
  await page.getByRole('radio', { name: 'Teal' }).click()
  await page.getByRole('radio', { name: 'book open', exact: true }).click()
  await page.keyboard.press('Escape')
  await drawer(page)
  const icon = page.getByTestId('nav-page-Home').locator('svg').first()
  await expect(icon).toHaveAttribute('style', /--hue-teal/)
  await expect(icon).toHaveClass(/lucide-book-open/)

  await page.getByTestId('search').fill('home')
  const found = page.getByTestId('search-results').getByRole('link', { name: 'Home' })
  await expect(found.locator('svg')).toHaveAttribute('style', /--hue-teal/)
  await expect(found.locator('svg')).toHaveClass(/lucide-book-open/)
})

test('a page and a dataset go to the trash only after a confirmation', async ({ browser }) => {
  const { page } = await signedIn(browser, await newUser(browser))
  const dialog = page.getByRole('alertdialog')
  const trash = async (menu: string) => {
    await page.getByTestId(menu).click()
    await page.getByRole('menuitem', { name: 'Move to trash' }).click()
  }
  for (const [name, title, menu] of [
    ['Overview', 'page-title', 'page-menu'],
    ['My tasks', 'dataset-title', 'dataset-menu'],
  ] as const) {
    const link = page.getByTestId('drawer').getByRole('link', { name })
    await link.click()
    await trash(menu)
    await expect(dialog).toContainText(`Move “${name}” to the trash?`)
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId(title)).toHaveText(name)

    await trash(menu)
    await dialog.getByRole('button', { name: 'Move to trash' }).click()
    await expect(page).toHaveURL(/\/today$/)
    await expect(link).toHaveCount(0)
  }
})

test('a text block is rich text, formatted while editing and read-only while viewing', async ({
  browser,
}) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await drawer(page)
  await page.getByTestId('nav-page-Overview').click()
  await editPage(page)
  await page.getByTestId('add-block-button').click()
  await page.getByTestId('kind-text').click()
  await page.getByTestId('add-block-submit').click()
  const text = page.getByTestId('text-block')
  // The new block takes the focus, ready to type in.
  await expect(text).toBeFocused()
  await page.keyboard.type('- milk')
  await page.keyboard.press('Enter')
  await page.keyboard.type('bread')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.press('ControlOrMeta+b')
  await page.keyboard.type('Bold')
  await expect(text.locator('li')).toHaveCount(2)
  await expect(text.locator('strong')).toHaveText('Bold')
  await page.keyboard.press('ControlOrMeta+b')
  await page.keyboard.type(' see https://example.com/list.')
  // A typed address shows as a link, without the full stop after it.
  await expect(text.locator('a')).toHaveAttribute('href', 'https://example.com/list')

  // Only the block being written in offers its formats.
  const format = page
    .locator('[data-kind=text]')
    .getByRole('button', { name: 'Format', includeHidden: true })
  await expect(format).toBeVisible()
  await page.getByTestId('add-block-button').click()
  await page.getByTestId('kind-text').click()
  await page.getByTestId('add-block-submit').click()
  await expect(text.last()).toBeFocused()
  await expect(format.first()).toBeHidden()
  await expect(format.last()).toBeVisible()

  await page.getByTestId('edit-done').click()
  await expect(text.first()).toHaveAttribute('contenteditable', 'false')
  const popup = page.context().waitForEvent('page')
  await text.first().locator('a').click()
  expect((await popup).url()).toBe('https://example.com/list')
  await (await popup).close()
  await expect(page.getByRole('button', { name: 'Format' })).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId('text-block').first().locator('li')).toHaveCount(2)
})

test('text gets colours, links with their own text and checklists', async ({ browser }) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await drawer(page)
  await page.getByTestId('nav-page-Overview').click()
  await editPage(page)
  await page.getByTestId('add-block-button').click()
  await page.getByTestId('kind-text').click()
  await page.getByTestId('add-block-submit').click()
  const text = page.getByTestId('text-block')
  const block = page.locator('[data-kind=text]')
  const format = block.getByRole('button', { name: 'Format' })
  await expect(text).toBeFocused()
  await page.keyboard.type('Red')
  await page.keyboard.press('Shift+Home')
  await format.click()
  await page.getByTestId('format-textColor').click()
  await page.getByTestId('hue-red').click()
  await expect(text.locator('[data-span=red]')).toHaveText('Red')
  // Highlighted as well, then without it again.
  await format.click()
  await page.getByTestId('format-highlight').click()
  await page.getByTestId('hue-amber').click()
  await expect(text.locator('mark')).toHaveText('Red')
  await format.click()
  await page.getByTestId('format-highlight').click()
  await page.getByTestId('hue-none').click()
  await expect(text.locator('mark')).toHaveCount(0)

  // A link made at the caret, with an address written without https://.
  await page.keyboard.press('End')
  // The editor hears of the moved caret a moment later; Enter before that replaces the selection.
  await expect.poll(() => page.evaluate(() => getSelection()!.toString())).toBe('')
  await page.keyboard.press('Enter')
  await format.click()
  await page.getByTestId('format-link').click()
  await page.getByTestId('link-address').fill('example.com/list')
  await page.getByTestId('link-text').fill('My list')
  await page.getByTestId('link-save').click()
  await expect(text.locator('[data-span=red]')).toHaveText('Red')
  const link = text.getByRole('link', { name: 'My list' })
  await expect(link).toHaveAttribute('href', 'https://example.com/list')
  await expect(text).toBeFocused()
  await expect(block.getByTestId('link-open')).toHaveAttribute('href', 'https://example.com/list')
  await block.getByTestId('link-edit').click()
  await page.getByTestId('link-text').fill('The list')
  await page.getByTestId('link-save').click()
  await expect(text.locator('a')).toHaveText('The list')
  await expect(text).toBeFocused()

  await page.keyboard.press('Enter')
  await page.keyboard.type('[ ] milk')
  await page.keyboard.press('Enter')
  await page.keyboard.type('bread')
  await page.getByTestId('edit-done').click()

  // While viewing, links open and the checklist can be ticked, but the text stays as it is.
  await expect(text).toHaveAttribute('contenteditable', 'false')
  const popup = page.context().waitForEvent('page')
  await text.locator('a').click()
  expect((await popup).url()).toBe('https://example.com/list')
  await (await popup).close()
  await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'synced')
  const saved = page.waitForResponse((response) => response.url().includes('/sync/push'))
  await text.getByRole('checkbox', { name: 'milk' }).click()
  await expect(text.getByRole('checkbox', { name: 'milk' })).toBeChecked()
  await saved
  await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'synced')
  await page.reload()
  await expect(text.getByRole('checkbox', { name: 'milk' })).toBeChecked()
  await expect(text.getByRole('checkbox', { name: 'bread' })).not.toBeChecked()
})

test('a text block can have a background and stay editable while viewing', async ({ browser }) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await drawer(page)
  await page.getByTestId('nav-page-Overview').click()
  await editPage(page)
  await page.getByTestId('add-block-button').click()
  await page.getByTestId('kind-text').click()
  await page.getByTestId('hue-blue').click()
  await page.getByTestId('always-edit').click()
  await page.getByTestId('add-block-submit').click()
  await page.getByTestId('edit-done').click()
  const text = page.getByTestId('text-block')
  await text.click()
  await page.keyboard.type('Written while viewing')
  // Leaving the text saves it at once.
  const saved = page.waitForResponse((response) => response.url().includes('/sync/push'))
  await page.getByTestId('page-title').click()
  await saved
  await expect(page.locator('[data-kind=text] [style*="--hue-blue"]')).toBeVisible()
  await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'synced')
  await page.reload()
  await expect(text).toHaveText('Written while viewing')

  await editPage(page)
  await page.locator('[data-kind=text]').getByTestId('block-menu').click()
  await page.getByTestId('edit-block').click()
  await page.getByTestId('hue-none').click()
  await page.getByTestId('always-edit').click()
  await page.getByTestId('add-block-submit').click()
  await expect(page.locator('[data-kind=text] [style*="--hue-blue"]')).toHaveCount(0)
  await page.getByTestId('edit-done').click()
  await expect(text).toHaveAttribute('contenteditable', 'false')
})

test('a heading gets an icon, and a divider a style and a label', async ({ browser }) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await drawer(page)
  await page.getByTestId('nav-page-Overview').click()
  await editPage(page)
  await page.getByTestId('add-block-button').click()
  await page.getByTestId('kind-heading').click()
  await page.getByTestId('block-text').fill('Reading')
  await page.getByTestId('add-block-submit').click()
  // Opened while the dialog is still closing, the picker keeps the focus.
  await page.locator('[data-kind=heading]').getByTestId('icon-picker').click()
  await page.getByRole('radio', { name: 'Red', exact: true }).click()
  await page.getByRole('radio', { name: 'book open', exact: true }).click()
  await page.keyboard.press('Escape')

  await page.getByTestId('add-block-button').click()
  await page.getByTestId('kind-divider').click()
  await page.getByRole('radio', { name: 'Space', exact: true }).click()
  await page.getByTestId('divider-label').fill('Later')
  await page.getByTestId('add-block-submit').click()

  await page.getByTestId('edit-done').click()
  const heading = page.getByTestId('heading-block')
  await expect(heading).toHaveText('Reading')
  await expect(heading.locator('svg')).toHaveAttribute('style', /--hue-red/)
  const divider = page.getByTestId('divider-block')
  await expect(divider).toHaveText('Later')
  await expect(divider.locator('hr')).toHaveCount(0)
})

test('a screen block shows Today, Upcoming or Starred on a page', async ({ browser }) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await drawer(page)
  await page.getByTestId('nav-page-Overview').click()
  // A starred item in My tasks.
  const tasks = block(page, 'My tasks')
  await tasks.getByTestId('add-row').fill('Call the plumber')
  await tasks.getByTestId('add-row').press('Enter')
  await editPage(page)
  await page.getByTestId('add-block-button').click()
  await page.getByTestId('kind-screen').click()
  await page.getByRole('radio', { name: 'Starred', exact: true }).click()
  await page.getByTestId('add-block-submit').click()
  await page.getByTestId('edit-done').click()
  const starred = page.locator('[data-kind=screen]')
  await expect(starred.getByTestId('block-screen-name')).toHaveText('Starred')
  await expect(starred.locator('[data-title="Call the plumber"]')).toHaveCount(0)

  await tasks.locator('[data-title="Call the plumber"]').getByTestId('row-star').click()
  await expect(starred.locator('[data-title="Call the plumber"]')).toBeVisible()
  await starred.getByTestId('block-screen-name').click()
  await expect(page).toHaveURL(/\/starred$/)
})

test('the icon picker stays open, finds icons by keyword and category, and works offline', async ({
  browser,
}) => {
  const { context, page } = await signedIn(browser, await newUser(browser))
  await drawer(page)
  await page.getByTestId('nav-page-Overview').click()
  const title = page.getByTestId('icon-picker').locator('svg')
  const navIcon = page.getByTestId('nav-page-Overview').locator('svg').first()
  // The app and its full icon set are kept on the device once the service worker is in charge.
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await context.setOffline(true)
  await page.getByTestId('page-menu').click()
  await page.getByTestId('page-icon').click()

  const search = page.getByTestId('icon-search')
  await expect(search).toBeFocused()
  await page.getByRole('radio', { name: 'rocket', exact: true }).click()
  await expect(title).toHaveClass(/lucide-rocket/)
  await page.getByTestId('icons-food').click()
  await page.getByRole('radio', { name: 'croissant', exact: true }).click()
  await expect(title).toHaveClass(/lucide-croissant/)

  await search.fill('kniha')
  await expect(page.getByTestId('no-icons')).toHaveText('Nothing matches “kniha”.')
  await search.fill('transport')
  await expect(page.getByRole('radio', { name: 'car front', exact: true })).toBeVisible()
  await search.fill('morning')
  await page.getByRole('radio', { name: 'alarm clock', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('icon-list')).toHaveCount(0)
  await expect(navIcon).toHaveClass(/lucide-alarm-clock/)

  // An icon outside the basic ones is there again after a start without a network.
  await page.reload()
  await expect(navIcon).toHaveClass(/lucide-alarm-clock/)
})

test('the header of a block hides while viewing, on every device, and shows while editing', async ({
  browser,
}) => {
  const user = await newUser(browser)
  const { page } = await signedIn(browser, user)
  await drawer(page)
  await page.getByTestId('nav-page-Overview').click()
  await editPage(page)
  const dataset = page.locator('[data-kind=dataset]')
  await dataset.getByTestId('block-menu').click()
  await page.getByTestId('show-header').click()
  // Editing needs the header for its tools, so there it only says that it is hidden.
  await expect(dataset.getByTestId('block-dataset-name')).toBeVisible()
  const hidden = dataset.getByTestId('header-hidden')
  await expect(hidden).toHaveAttribute('title', 'Hidden while viewing')
  await page.getByTestId('edit-done').click()
  await expect(dataset.getByTestId('block-dataset-name')).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'My tasks' })).toBeVisible()

  const other = await signedIn(browser, user)
  await drawer(other.page)
  await other.page.getByTestId('nav-page-Overview').click()
  const same = other.page.locator('[data-kind=dataset]')
  await expect(same).toBeVisible()
  await expect(same.getByTestId('block-dataset-name')).toHaveCount(0)
  await editPage(other.page)
  await same.getByTestId('header-hidden').click()
  await expect(same.getByTestId('header-hidden')).toHaveCount(0)
  await other.page.getByTestId('edit-done').click()
  await expect(same.getByTestId('block-dataset-name')).toBeVisible()
  await expect(dataset.getByTestId('block-dataset-name')).toBeVisible()
})

test('a dataset block in a narrow column keeps its tools and its menu within reach', async ({
  browser,
}) => {
  const { page } = await signedIn(browser, await newUser(browser))
  const pulled = (await (await page.request.get('/api/v1/sync/pull?since=0')).json()) as {
    changes: { pages: { id: string }[]; datasets: { id: string }[] }
  }
  const page_id = pulled.changes.pages[0].id
  const dataset_id = pulled.changes.datasets[0].id
  const op = (entity: string, id: string, fields: object) => ({
    op_id: crypto.randomUUID(),
    entity,
    id,
    kind: 'upsert',
    fields,
    base_seq: 0,
    edited_at: Date.now(),
  })
  const row_id = crypto.randomUUID()
  const ops = [op('row', row_id, { page_id, position: 'a5' })]
  for (const position of ['a0', 'a1', 'a2', 'a3']) {
    const column_id = crypto.randomUUID()
    ops.push(
      op('column', column_id, { row_id, position, width: 3 }),
      op('block', crypto.randomUUID(), {
        page_id,
        column_id,
        position: 'a0',
        kind: 'dataset',
        dataset_id,
      }),
    )
  }
  const pushed = await page.request.post('/api/v1/sync/push', {
    data: { device_id: crypto.randomUUID(), ops },
  })
  const { results } = (await pushed.json()) as { results: { status: string }[] }
  expect(results.every((r) => r.status === 'applied')).toBe(true)

  await page.getByTestId('drawer').getByRole('link', { name: 'Overview' }).click()
  await editPage(page)
  const blocks = page.locator('[data-kind=dataset]')
  await expect(blocks).toHaveCount(5)
  await expect(blocks.first().getByTestId('tool-filter')).toBeVisible()
  const narrow = blocks.nth(1)
  await expect(narrow.getByTestId('tool-filter')).toHaveCount(0)

  await narrow.getByTestId('view-settings').click()
  await page.getByRole('dialog').getByRole('radio', { name: 'Table' }).click()
  await page.keyboard.press('Escape')
  await expect(narrow.getByRole('grid')).toBeVisible()
  await expect(blocks.nth(2).getByRole('grid')).toHaveCount(0)

  await narrow.getByTestId('block-menu').click()
  await page.getByTestId('show-header').click()
  await narrow.getByTestId('header-hidden').click()
  await expect(narrow.getByTestId('header-hidden')).toHaveCount(0)
})

test('the preferences say whether new blocks show their header', async ({ browser }) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await page.goto('/settings/preferences')
  const saved = page.waitForResponse(
    (r) => r.url().endsWith('/api/v1/me') && r.request().method() === 'PATCH' && r.ok(),
  )
  await page.getByTestId('new-block-header').click()
  await saved
  await page.goto('/today')
  await page.getByTestId('drawer').getByRole('link', { name: 'Overview' }).click()
  await editPage(page)
  await page.getByTestId('add-block-button').click()
  await page.getByTestId('kind-clock').click()
  await page.getByTestId('add-block-submit').click()
  const clock = page.locator('[data-kind=clock]')
  await expect(clock.getByTestId('header-hidden')).toBeVisible()
  // The block that was there keeps its header.
  await expect(page.locator('[data-kind=dataset]')).toHaveCount(1)
  await expect(page.locator('[data-kind=dataset]').getByTestId('header-hidden')).toHaveCount(0)

  // A block added from the screen of its dataset follows the preference too.
  await page.getByTestId('drawer').getByRole('link', { name: 'My tasks' }).click()
  await page.getByTestId('add-to-page').click()
  await page.getByRole('menuitem', { name: 'Overview' }).click()
  await page.getByTestId('drawer').getByRole('link', { name: 'Overview' }).click()
  await editPage(page)
  await expect(page.locator('[data-kind=dataset]')).toHaveCount(2)
  await expect(page.locator('[data-kind=dataset]').getByTestId('header-hidden')).toHaveCount(1)
})

test('removing a text block asks first, unless it is empty', async ({ browser }) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await page.getByTestId('drawer').getByRole('link', { name: 'Overview' }).click()
  await editPage(page)
  const blocks = page.locator('[data-kind=text]')
  const addText = async () => {
    await page.getByTestId('add-block-button').click()
    await page.getByTestId('kind-text').click()
    await page.getByTestId('add-block-submit').click()
    await expect(blocks).toHaveCount(1)
  }
  const remove = async () => {
    await blocks.getByTestId('block-menu').click()
    await page.getByTestId('remove-block').click()
  }
  await addText()
  await remove()
  await expect(blocks).toHaveCount(0)

  await addText()
  await blocks.locator('[contenteditable=true]').click()
  await page.keyboard.type('The code of the gate is 42')
  await remove()
  const dialog = page.getByRole('alertdialog')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(blocks).toContainText('The code of the gate')
  await remove()
  await dialog.getByRole('button', { name: 'Remove from page' }).click()
  await expect(blocks).toHaveCount(0)
})

test('the wheel over a long list in a block scrolls the page', async ({ browser }) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await page.setViewportSize({ width: 1200, height: 800 })
  await page.getByTestId('drawer').getByRole('link', { name: 'Overview' }).click()
  // Pushed in one batch: typing this many rows takes a slow machine longer than a test may.
  const datasets = (await (await page.request.get('/api/v1/datasets')).json()) as { id: string }[]
  const keys = generateNKeysBetween(null, null, 210)
  const add = async (from: number, to: number) => {
    const ops = keys.slice(from - 1, to).map((position, i) => ({
      op_id: crypto.randomUUID(),
      entity: 'item',
      id: crypto.randomUUID(),
      kind: 'upsert',
      fields: { dataset_id: datasets[0].id, title: `Item ${from + i}`, position },
      base_seq: 0,
      edited_at: Date.now(),
    }))
    const pushed = await page.request.post('/api/v1/sync/push', {
      data: { device_id: crypto.randomUUID(), ops },
    })
    const { results } = (await pushed.json()) as { results: { status: string }[] }
    expect(results.every((r) => r.status === 'applied')).toBe(true)
  }
  const rows = page.getByTestId('row-title')
  await add(1, 30)
  await expect(rows).toHaveCount(30)
  await rows.nth(5).hover()
  await page.mouse.wheel(0, 300)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200)

  // A long one has only the rows near the screen in the page, and its end is there when reached.
  await page.evaluate(() => window.scrollTo(0, 0))
  await add(31, 210)
  await expect.poll(() => rows.count()).toBeLessThan(30)
  await expect(async () => {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await expect(rows.last()).toHaveValue('Item 210', { timeout: 1000 })
    await expect(rows.last()).toBeInViewport({ timeout: 1000 })
  }).toPass()
})

test('the browser tab carries the name of the screen', async ({ browser }) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await expect(page).toHaveTitle(/^Today \| .+/)
  const links = page.getByTestId('drawer')
  await links.getByRole('link', { name: 'Overview' }).click()
  await expect(page).toHaveTitle(/^Overview \| .+/)
  await links.getByRole('link', { name: 'My tasks' }).click()
  await expect(page).toHaveTitle(/^My tasks \| .+/)
  await page.goto('/settings')
  await expect(page).toHaveTitle(/^Settings \| .+/)
})

test('a second item takes the place of the open one, and closing once closes the panel', async ({
  browser,
}) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await newDataset(page, 'books', 'Books')
  const table = page.getByRole('radiogroup', { name: 'Layout' })
  await table.getByRole('radio', { name: 'List' }).click()
  for (const title of ['One', 'Two', 'Three']) {
    await page.getByTestId('add-row').fill(title)
    await page.getByTestId('add-row').press('Enter')
    await expect(page.locator(`[data-item][data-title="${title}"]`)).toHaveCount(1)
  }
  await table.getByRole('radio', { name: 'Gallery' }).click()
  const detail = page.getByTestId('item-detail')
  const open = async (title: string) => {
    await page.getByTestId('gallery-layout').getByText(title, { exact: true }).click()
    await expect(detail.getByTestId('detail-title')).toHaveValue(title)
  }
  for (const title of ['One', 'Two', 'Three']) await open(title)
  await page.getByTestId('detail-close').click()
  await expect(detail).toHaveCount(0)
  await expect(page.getByTestId('dataset-title')).toHaveText('Books')

  await open('One')
  await open('Two')
  await page.goBack()
  await expect(detail).toHaveCount(0)
  await expect(page.getByTestId('dataset-title')).toHaveText('Books')
})

test('the calculations of a table are chosen only while the page is edited', async ({
  browser,
}) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await page.getByTestId('drawer').getByRole('link', { name: 'Overview' }).click()
  await page.getByTestId('add-row').fill('Water the plants')
  await page.getByTestId('add-row').press('Enter')
  await editPage(page)
  const tasks = block(page, 'My tasks')
  await tasks.getByTestId('tool-options').click()
  await page.getByRole('radio', { name: 'Table' }).click()
  await page.keyboard.press('Escape')
  const calculate = tasks.getByText('Calculate', { exact: true })
  await expect(calculate.first()).toBeAttached()
  await page.getByTestId('edit-done').click()
  await expect(tasks.getByTestId('table-layout')).toBeVisible()
  await expect(calculate).toHaveCount(0)

  await editPage(page)
  await calculate.first().click()
  await page.getByRole('menuitem', { name: 'Count', exact: true }).click()
  await page.getByTestId('edit-done').click()
  await expect(tasks.getByText('Count', { exact: true })).toBeVisible()
  await expect(tasks.getByRole('button', { name: /Calculation/ })).toHaveCount(0)
  await expect(calculate).toHaveCount(0)
})
