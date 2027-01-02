import { expect, test, type Page } from '@playwright/test'
import { newUser, signedIn } from './helpers'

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

async function layout(page: Page, name: string): Promise<void> {
  await page.getByRole('radiogroup', { name: 'Layout' }).getByRole('radio', { name }).click()
}

async function addInList(page: Page, ...titles: string[]): Promise<void> {
  await layout(page, 'List')
  for (const title of titles) {
    await page.getByTestId('add-row').fill(title)
    await page.getByTestId('add-row').press('Enter')
    await expect(row(page, title)).toHaveCount(1)
  }
}

/** Types into a table cell: selects it and types, as in a spreadsheet. */
async function typeInCell(page: Page, title: string, column: number, text: string): Promise<void> {
  await row(page, title).getByRole('gridcell').nth(column).click()
  await page.keyboard.type(text)
  await page.keyboard.press('Enter')
}

test('Books as a table grouped by status with calculations, as a board and as a gallery', async ({
  browser,
}) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await newDataset(page, 'books', 'Books')
  await addInList(page, 'Dune', 'Emma')
  await layout(page, 'Table')
  const table = page.getByTestId('table-layout')
  await expect(table).toBeVisible()
  // Columns: title, Status, Author, Rating, Finished, Genre, Pages.
  await typeInCell(page, 'Dune', 6, '412')
  await typeInCell(page, 'Emma', 6, '300')
  await row(page, 'Dune').getByRole('radio', { name: '4 of 5' }).click()
  await row(page, 'Emma').getByRole('radio', { name: '2 of 5' }).click()
  await expect(row(page, 'Dune')).toContainText('412')
  // The title stays in place over the scrolled columns, which must not show through.
  await expect(row(page, 'Dune').getByRole('gridcell').first()).not.toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)',
  )

  // A date cell opens its editor and keeps it, however the click and the focus race; afterwards
  // the keyboard is back in the table.
  for (let i = 0; i < 5; i++) {
    await row(page, 'Emma').getByText('Emma').click()
    await row(page, 'Dune').getByRole('button', { name: 'Finished' }).click()
    await page.waitForTimeout(300)
    await expect(page.getByTestId('date-start')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('date-start')).toHaveCount(0)
  }
  await expect(table).toBeFocused()

  // A click in a title types into it at once; leaving the table clears the marked cell.
  await row(page, 'Emma').getByRole('gridcell').first().click()
  await expect(page.getByTestId('table-title-input')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(table.locator('.outline-accent')).toHaveCount(1)
  await page.getByTestId('dataset-title').click()
  await expect(table.locator('.outline-accent')).toHaveCount(0)

  // Average rating and total pages in the footer.
  await page.getByRole('button', { name: 'Calculation for Rating' }).click()
  await page.getByRole('menuitem', { name: 'Average' }).click()
  await expect(page.getByRole('menu')).toHaveCount(0)
  await page.getByRole('button', { name: 'Calculation for Pages' }).click()
  await page.getByRole('menuitem', { name: 'Sum', exact: true }).click()
  await expect(table).toContainText(/Average\s*3/)
  await expect(table).toContainText(/Sum\s*712/)
  await expect(page.getByTestId(/^group-/).first()).toContainText('Want to read')

  // On the board, Dune goes from Want to read to Reading.
  await layout(page, 'Board')
  const board = page.getByTestId('board-layout')
  await expect(board).toBeVisible()
  const columns = page.locator('[data-column]')
  const card = row(page, 'Dune')
  const from = (await card.boundingBox())!
  const to = (await columns.nth(1).boundingBox())!
  await page.mouse.move(from.x + 20, from.y + 10)
  await page.mouse.down()
  for (let i = 1; i <= 15; i++) {
    await page.mouse.move(
      from.x + 20 + ((to.x + 40 - from.x - 20) * i) / 15,
      from.y + 10 + ((to.y + 20 - from.y - 10) * i) / 15,
    )
  }
  await page.mouse.up()
  await expect(columns.nth(1)).toContainText('Dune')
  await expect(columns.nth(0)).not.toContainText('Dune')

  await layout(page, 'Gallery')
  await expect(page.getByTestId('gallery-layout').locator('[data-item]')).toHaveCount(2)
})

test('filters and sorts through the view tools, and the view is kept on the dataset', async ({
  browser,
}) => {
  const user = await newUser(browser)
  const { page } = await signedIn(browser, user)
  await newDataset(page, 'tasks', 'Chores')
  await addInList(page, 'Water plants', 'Wash car', 'Buy milk')
  await page.getByTestId('tool-filter').click()
  await page.getByTestId('add-condition').click()
  await page.getByTestId('condition-value').fill('wa')
  await expect(row(page, 'Buy milk')).toHaveCount(0)
  await expect(row(page, 'Wash car')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await page.getByTestId('tool-sort').click()
  await page.getByTestId('add-sort').click()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-item]').first()).toHaveAttribute('data-title', 'Wash car')
  await expect(page.getByTestId('tool-filter')).toContainText('1')

  const other = await signedIn(browser, user)
  await drawer(other.page)
  await other.page.getByRole('link', { name: 'Chores' }).click()
  await expect(other.page.locator('[data-item]')).toHaveCount(2)
})

test('Today and Upcoming show due items across datasets; Starred the starred ones', async ({
  browser,
}) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await drawer(page)
  await page.getByRole('link', { name: 'My tasks' }).click()
  await addInList(page, 'Pay rent', 'Plan trip')
  const day = (offset: number) => {
    const d = new Date()
    d.setDate(d.getDate() + offset)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  for (const [title, offset] of [
    ['Pay rent', -1],
    ['Plan trip', 3],
  ] as const) {
    await row(page, title).getByTestId('row-open').click()
    await page.getByTestId('date-start').fill(day(offset))
    await page.getByTestId('detail-close').click()
  }
  await row(page, 'Plan trip').getByTestId('row-star').click()

  await page.getByTestId('nav-today').click()
  await expect(page.getByTestId('cross-group-overdue')).toContainText('Pay rent')
  await expect(page.getByTestId('count-today')).toHaveText('1')
  await expect(page.getByTestId('count-today')).toHaveClass(/text-danger/)
  await page.getByTestId('nav-upcoming').click()
  await expect(page.getByTestId(`cross-group-${day(3)}`)).toContainText('Plan trip')
  await page.getByTestId('nav-starred').click()
  await expect(page.getByTestId('cross-starred')).toContainText('Plan trip')

  // Done from Today: it leaves the list.
  await page.getByTestId('nav-today').click()
  await page.locator('[data-title="Pay rent"]').getByRole('checkbox').click()
  await expect(page.locator('[data-title="Pay rent"]')).toHaveCount(0)
})

test('several items selected with Ctrl go to the trash at once, and search finds notes', async ({
  browser,
}) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await newDataset(page, 'shopping', 'Groceries')
  await addInList(page, 'Apples', 'Pears', 'Plums')
  await row(page, 'Apples').getByTestId('row-open').click()
  await page.getByTestId('item-notes').click()
  await page.keyboard.type('Granny Smith')
  await page.getByTestId('detail-close').click()

  await row(page, 'Pears').click({ modifiers: ['ControlOrMeta'] })
  await row(page, 'Plums').click({ modifiers: ['ControlOrMeta'] })
  await expect(page.getByTestId('selection-count')).toHaveText('2 selected')
  await page.getByTestId('selection-trash').click()
  await expect(row(page, 'Pears')).toHaveCount(0)
  await expect(row(page, 'Plums')).toHaveCount(0)

  await page.getByTestId('search').fill('granny')
  await expect(page.getByTestId('search-group-Groceries')).toContainText('Apples')
  await page.getByTestId('search').fill('pears')
  await expect(page.getByTestId('search-results')).toContainText('Nothing matches')
})

test('a right click on an item opens its menu in the list and the table', async ({ browser }) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await newDataset(page, 'shopping', 'Groceries')
  await addInList(page, 'Apples', 'Pears')
  const menu = page.getByTestId('item-context-menu')

  await row(page, 'Apples').click({ button: 'right' })
  await menu.getByRole('menuitemcheckbox', { name: 'Star' }).click()
  await expect(menu).toHaveCount(0)
  await expect(row(page, 'Apples').getByRole('button', { name: 'Star' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  await layout(page, 'Table')
  await row(page, 'Pears').getByRole('gridcell').nth(1).click({ button: 'right' })
  await menu.getByRole('menuitem', { name: 'Duplicate' }).click()
  await expect(row(page, 'Pears')).toHaveCount(2)
  await row(page, 'Pears').first().click({ button: 'right' })
  await menu.getByRole('menuitem', { name: 'Open' }).click()
  await expect(page.getByTestId('item-detail')).toBeVisible()
  await row(page, 'Apples').click({ button: 'right' })
  await menu.getByRole('menuitem', { name: 'Move to trash' }).click()
  await expect(row(page, 'Apples')).toHaveCount(0)
})

test('a table footer without calculations stays empty until the pointer is over it', async ({
  browser,
}) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await newDataset(page, 'shopping', 'Groceries')
  await addInList(page, 'Apples')
  await layout(page, 'Table')
  const add = page.getByText('Calculate').first()
  await expect(add).toHaveCSS('opacity', '0')
  await expect(add.locator('xpath=ancestor::*[@role="gridcell"]')).toHaveCSS(
    'border-inline-end-color',
    'rgba(0, 0, 0, 0)',
  )
  await add.hover()
  await expect(add).toHaveCSS('opacity', '1')
})

test('the first column of a table stays in place, unless the view turns that off', async ({
  browser,
}) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await page.setViewportSize({ width: 800, height: 800 })
  await newDataset(page, 'books', 'Books')
  await addInList(page, 'Dune')
  await layout(page, 'Table')
  /** How far the title is from the edge of the table once the others are scrolled. */
  const offset = () =>
    page.getByTestId('table-layout').evaluate((table) => {
      table.scrollLeft = 200

      const edge = table.getBoundingClientRect().left
      const at = (cell: Element) => Math.round(cell.getBoundingClientRect().left - edge)
      return [
        at(table.querySelector('[role=columnheader]')!),
        at(table.querySelector('[data-title=Dune] > div')!),
      ]
    })
  const toggle = async () => {
    await page.getByTestId('tool-options').click()
    await page.getByTestId('freeze-title').click()
    await page.keyboard.press('Escape')
  }
  const frozen = await offset()
  expect(Math.min(...frozen)).toBeGreaterThanOrEqual(0)
  await toggle()
  await expect.poll(offset).toEqual(frozen.map((left) => left - 200))
  await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'synced')
  await page.reload()
  await expect.poll(offset).toEqual(frozen.map((left) => left - 200))
  await toggle()
  await expect.poll(offset).toEqual(frozen)
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  async function swipe(page: Page, title: string, dx: number): Promise<void> {
    const box = (await row(page, title).boundingBox())!
    const cdp = await page.context().newCDPSession(page)
    const y = box.y + box.height / 2
    // From the side the finger moves away from, so it stays on the screen.
    const x = dx > 0 ? box.x + 40 : box.x + box.width - 40
    const at = (t: number) => [{ x: x + dx * t, y }]
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) })
    for (let step = 1; step <= 12; step++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(step / 12) })
      await page.waitForTimeout(16)
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }

  test('a swipe right marks done and a swipe left moves to the trash with Undo', async ({
    browser,
  }) => {
    const { page } = await signedIn(browser, await newUser(browser))
    await page.getByRole('button', { name: 'Main menu' }).click()
    await page.getByRole('link', { name: 'My tasks' }).click()
    for (const title of ['Feed cat', 'Call mum']) {
      await page.getByTestId('fab').click()
      await page.getByTestId('add-item-title').fill(title)
      await page.getByTestId('add-item-title').press('Enter')
      await page.getByTestId('add-item-title').press('Escape')
      await expect(row(page, title)).toHaveCount(1)
    }
    // The closing sheet keeps the page from touches until it has given focus back, its last step.
    await expect(page.getByTestId('fab')).toBeFocused()
    // The list moves down once the pages showing the dataset are known.
    await expect(page.getByText('On pages:')).toBeVisible()
    await swipe(page, 'Feed cat', 250)
    await expect(page.getByTestId('done-toggle')).toContainText('1')
    await swipe(page, 'Call mum', -250)
    await expect(row(page, 'Call mum')).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(row(page, 'Call mum')).toHaveCount(1)
  })
})

test('a number shows as a bar or a ring, coloured by a scale', async ({ browser }) => {
  const { page } = await signedIn(browser, await newUser(browser))
  await newDataset(page, 'books', 'Books')
  await addInList(page, 'Dune', 'Emma')
  await layout(page, 'Table')
  await typeInCell(page, 'Dune', 6, '5')
  await typeInCell(page, 'Emma', 6, '1')

  await page.getByTestId('properties-button').click()
  await page.getByTestId('property-Pages').click()
  await page.getByTestId('display-bar').click()
  await page.getByTestId('color-green_red').click()
  await page.getByTestId('number-max').fill('5')
  await page.getByTestId('number-max').press('Enter')
  await page.keyboard.press('Escape')
  const bar = (title: string) => row(page, title).getByTestId('number-bar').locator('span span')
  await expect(bar('Dune')).toHaveAttribute('style', /width: 100%.*--hue-red/)
  await expect(bar('Emma')).toHaveAttribute('style', /width: 20%.*--hue-green/)
  await expect(row(page, 'Emma').getByRole('gridcell').nth(6)).toHaveText('1')

  // Without its number, the ring says it to screen readers.
  await page.getByTestId('properties-button').click()
  await page.getByTestId('property-Pages').click()
  await page.getByTestId('display-ring').click()
  await page.getByTestId('show-number').click()
  await page.keyboard.press('Escape')
  await expect(row(page, 'Emma').getByRole('gridcell').nth(6)).toHaveText('')
  await expect(row(page, 'Emma').getByRole('meter', { name: 'Pages' })).toHaveAttribute(
    'aria-valuetext',
    '1',
  )
  // The cell still takes a number, once the closed dialog has given the focus back.
  await expect(page.getByTestId('properties-button')).toBeFocused()
  await row(page, 'Emma').getByRole('gridcell').nth(6).click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('4')
  await page.keyboard.press('Enter')
  await expect(row(page, 'Emma').getByRole('meter')).toHaveAttribute('aria-valuenow', '80')
})

test('a due date with a range is overdue only after its end', async ({ browser }) => {
  const { page } = await signedIn(browser, await newUser(browser))
  const pulled = (await (await page.request.get('/api/v1/sync/pull?since=0')).json()) as {
    changes: { datasets: { id: string; due_property_id: string }[] }
  }
  const { id: dataset_id, due_property_id: due } = pulled.changes.datasets[0]
  const day = (n: number) =>
    page.evaluate((days) => {
      const d = new Date()
      d.setDate(d.getDate() + days)
      const pad = (v: number) => String(v).padStart(2, '0')
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    }, n)
  const op = (entity: string, id: string, fields: object) => ({
    op_id: crypto.randomUUID(),
    entity,
    id,
    kind: 'upsert',
    fields,
    base_seq: 0,
    edited_at: Date.now(),
  })
  const item = async (title: string, position: string, start: number, end: number) =>
    op('item', crypto.randomUUID(), {
      dataset_id,
      title,
      position,
      [`value:${due}`]: { start: await day(start), end: await day(end) },
    })
  const push = async (ops: object[]) => {
    const pushed = await page.request.post('/api/v1/sync/push', {
      data: { device_id: crypto.randomUUID(), ops },
    })
    const { results } = (await pushed.json()) as { results: { status: string }[] }
    expect(results.every((r) => r.status === 'applied')).toBe(true)
  }
  await push([
    op('property', due, { config: { range: true } }),
    await item('Exam period', 'a5', -3, 2),
  ])
  await page.getByTestId('drawer').getByRole('link', { name: 'Today' }).click()
  const main = page.getByRole('main')
  await expect(main.getByText('Exam period')).toBeVisible()
  await expect(main.getByText('Overdue')).toHaveCount(0)
  await expect(main.locator('.text-danger')).toHaveCount(0)

  await push([await item('Old trip', 'a6', -3, -1)])
  await expect(main.getByText('Old trip')).toBeVisible()
  await expect(main.getByText('Overdue')).toHaveCount(1)
})
