import { expect, test, type Page, type Route } from '@playwright/test'
import { adminPage, newUser, signedIn } from './helpers'

test.use({ viewport: { width: 1400, height: 1200 }, timezoneId: 'Europe/Prague' })
// Weather blocks are switched off for the whole instance in one of these tests.
test.describe.configure({ mode: 'serial' })

const BRNO = { name: 'Brno', region: 'South Moravian, Czechia', lat: 49.19522, lon: 16.60796 }
const WEATHER = {
  current: { temperature: 3.4, apparent: -0.8, code: 61, is_day: true },
  days: [61, 3, 0, 71, 45, 95].map((code, i) => ({
    date: `2026-12-${26 + i}`,
    code,
    low: -1 - i,
    high: 4 + i,
  })),
  fetched_at: Date.now(),
}

async function overview(page: Page): Promise<void> {
  const menu = page.getByRole('button', { name: 'Main menu' })
  if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click()
  await page.getByTestId('nav-page-Overview').click()
  await expect(page.getByTestId('page-title')).toHaveText('Overview')
}

async function addBlock(page: Page, kind: string, fill: () => Promise<void>): Promise<void> {
  if (await page.getByTestId('edit-page').isVisible()) await page.getByTestId('edit-page').click()
  await page.getByTestId('add-block-button').click()
  await page.getByTestId(`kind-${kind}`).click()
  await fill()
  await page.getByTestId('add-block-submit').click()
}

test('a clock block shows the time, digital or analog, with seconds and in another zone', async ({
  browser,
}) => {
  const { page } = await signedIn(browser, await newUser(browser))
  // The clock follows the profile's time zone unless it has its own.
  await page.request.patch('/api/v1/me', { data: { timezone: 'Europe/Prague' } })
  await page.reload()
  await overview(page)
  await addBlock(page, 'clock', async () => {})
  const clock = page.locator('[data-kind=clock]')
  await expect(clock.getByTestId('clock-zone')).toHaveText('Prague · UTC+1')
  await expect(clock.getByTestId('clock-time')).toHaveText(/^\d{1,2}:\d{2}$/)
  // Turning the seconds on later starts them at once, not at the next minute.
  await clock.getByTestId('block-menu').click()
  await page.getByRole('menuitem', { name: 'Edit clock' }).click()
  await page.getByTestId('clock-seconds').click()
  await page.getByTestId('add-block-submit').click()
  await expect(clock.getByTestId('clock-time')).toHaveText(/^\d{1,2}:\d{2}:\d{2}$/)
  const first = await clock.getByTestId('clock-time').textContent()
  await expect(clock.getByTestId('clock-time')).not.toHaveText(first!, { timeout: 3000 })

  await clock.getByTestId('block-menu').click()
  await page.getByRole('menuitem', { name: 'Edit clock' }).click()
  await page.getByRole('radio', { name: 'Analog' }).click()
  await page.getByRole('radio', { name: 'Another' }).click()
  await page.getByTestId('timezone-input').fill('new york')
  await page.getByRole('option', { name: 'America/New_York' }).click()
  await page.getByTestId('add-block-submit').click()
  await expect(clock.getByTestId('clock-analog')).toBeVisible()
  await expect(clock.getByTestId('clock-second')).toBeVisible()
  await expect(clock.getByTestId('clock-zone')).toHaveText('New York · UTC-5 · -6 hr')
  // The time is still there for screen readers.
  await expect(clock.getByTestId('clock-time')).toHaveText(/^\d{1,2}:\d{2}:\d{2}$/)

  await clock.getByTestId('block-menu').click()
  await page.getByRole('menuitem', { name: 'Edit clock' }).click()
  await page.getByTestId('clock-show-zone').click()
  await page.getByTestId('add-block-submit').click()
  await expect(clock.getByTestId('clock-zone')).toHaveCount(0)
  await expect(clock.getByTestId('clock-date')).toBeVisible()
})

test('a countdown block counts the days to a date, and up once it has passed', async ({
  browser,
}) => {
  const { page } = await signedIn(browser, await newUser(browser))
  // The profile is in UTC, and so are these days.
  const day = (offset: number) =>
    new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
  await overview(page)
  await addBlock(page, 'countdown', async () => {
    await expect(page.getByTestId('add-block-submit')).toBeDisabled()
    await page.getByTestId('countdown-title-input').fill('Final exam')
    await page.getByTestId('countdown-date-input').fill(day(42))
  })
  const block = page.locator('[data-kind=countdown]')
  const count = block.getByTestId('countdown-count')
  await expect(block.getByTestId('countdown-title')).toHaveText('Final exam')
  await expect(count).toHaveText('42days')
  await expect(block.getByTestId('countdown-date')).toContainText(day(42).slice(0, 4))

  const edit = async (change: () => Promise<void>) => {
    await block.getByTestId('block-menu').click()
    await page.getByRole('menuitem', { name: 'Edit countdown' }).click()
    await change()
    await page.getByTestId('add-block-submit').click()
  }
  await edit(() => page.getByTestId('countdown-date-input').fill(day(1)))
  await expect(count).toHaveText('Tomorrow')
  await edit(async () => {
    await page.getByTestId('countdown-date-input').fill(day(-12))
    await page.getByTestId('countdown-show-date').click()
  })
  await expect(count).toHaveText('12days ago')
  await expect(block.getByTestId('countdown-date')).toHaveCount(0)
  await edit(() => page.getByTestId('countdown-yearly').click())
  await expect(count).toHaveText(/^35[34]days$/)

  await edit(async () => {
    await page.getByTestId('countdown-date-input').fill(day(3))
    await page.getByTestId('countdown-time-input').fill('12:00')
    await page.getByRole('radio', { name: 'Seconds too' }).click()
  })
  await expect(count).toHaveText(/^[23]days\d+hr\d+min\d+sec$/)
  const first = await count.textContent()
  await expect(count).not.toHaveText(first!, { timeout: 3000 })

  // Without the header the title moves above the count.
  await block.getByTestId('block-menu').click()
  await page.getByTestId('show-header').click()
  await page.getByTestId('edit-done').click()
  await expect(block.getByTestId('countdown-title')).toHaveText('Final exam')
})

test('a weather block finds its place by name, shows the forecast and keeps the last weather', async ({
  browser,
}) => {
  const { context, page } = await signedIn(browser, await newUser(browser))
  const searches: string[] = []
  await context.route('**/api/v1/weather/places?**', (route: Route) => {
    searches.push(new URL(route.request().url()).searchParams.get('q')!)
    return route.fulfill({ json: [BRNO] })
  })
  await context.route('**/api/v1/weather?**', (route: Route) => route.fulfill({ json: WEATHER }))
  await overview(page)
  await addBlock(page, 'weather', async () => {
    await expect(page.getByTestId('add-block-submit')).toBeDisabled()
    await page.getByTestId('place-input').pressSequentially('Brno')
    await page.getByTestId(`place-${BRNO.lat},${BRNO.lon}`).click()
    await expect(page.getByTestId('place-input')).toHaveValue('Brno')
    await page.getByRole('radio', { name: 'Now and 5 days' }).click()
    await expect(page.getByRole('radio', { name: '°C' })).toHaveAttribute('aria-checked', 'true')
  })
  // Typing waits for a pause instead of asking at every key.
  expect(searches).toEqual(['Brno'])
  const weather = page.locator('[data-kind=weather]')
  await expect(weather.getByTestId('weather-place')).toHaveText('Brno')
  await expect(weather.getByTestId('weather-temperature')).toHaveText('3°')
  await expect(weather.getByTestId('weather-description')).toHaveText('Rain')
  await expect(weather.getByTestId('weather-days').locator('li')).toHaveCount(5)
  await expect(weather.getByTestId('weather-updated')).toContainText('Open-Meteo')
  // A new block has coloured icons: rain is blue.
  await expect(weather.getByTestId('weather-icon')).toHaveAttribute('style', /--hue-blue/)

  await weather.getByTestId('block-menu').click()
  await page.getByRole('menuitem', { name: 'Edit weather' }).click()
  await page.getByRole('radio', { name: '°F' }).click()
  await page.getByRole('radio', { name: 'Now', exact: true }).click()
  await page.getByRole('radio', { name: 'Plain' }).click()
  await page.getByTestId('add-block-submit').click()
  await expect(weather.getByTestId('weather-temperature')).toHaveText('38°')
  await expect(weather.getByTestId('weather-icon')).not.toHaveAttribute('style', /--hue/)
  await expect(weather.getByTestId('weather-days')).toHaveCount(0)

  // The service fails: the block keeps what it had.
  await context.unroute('**/api/v1/weather?**')
  await context.route('**/api/v1/weather?**', (route: Route) =>
    route.fulfill({ status: 502, json: { code: 'weather_unavailable', message: '' } }),
  )
  await page.reload()
  await expect(weather.getByTestId('weather-temperature')).toHaveText('38°')
  await expect(weather.getByTestId('weather-updated')).toBeVisible()
})

test('turned off by an admin, a weather block shows only its place', async ({ browser }) => {
  const { context, page } = await signedIn(browser, await newUser(browser))
  await context.route('**/api/v1/weather/places?**', (route: Route) =>
    route.fulfill({ json: [BRNO] }),
  )
  await context.route('**/api/v1/weather?**', (route: Route) => route.fulfill({ json: WEATHER }))
  await overview(page)
  await addBlock(page, 'weather', async () => {
    await page.getByTestId('place-input').fill('Brno')
    await page.getByTestId(`place-${BRNO.lat},${BRNO.lon}`).click()
  })
  await expect(page.getByTestId('weather-now')).toBeVisible()
  // The header hides, but comes back below, where it is all the block has to show.
  await page.locator('[data-kind=weather]').getByTestId('block-menu').click()
  await page.getByTestId('show-header').click()
  await page.getByTestId('edit-done').click()
  await expect(page.getByTestId('weather-place')).toHaveCount(0)

  const admin = await adminPage(browser, 'limits')
  try {
    await admin.page.getByTestId('weather-blocks-toggle').click()
    await expect(admin.page.getByTestId('weather-blocks-toggle')).toHaveAttribute(
      'aria-checked',
      'false',
    )
    await page.reload()
    await expect(page.getByTestId('weather-place')).toHaveText('Brno')
    await expect(page.getByTestId('weather-now')).toHaveCount(0)
    await page.getByTestId('edit-page').click()
    await page.getByTestId('add-block-button').click()
    await expect(page.getByTestId('kind-clock')).toBeVisible()
    await expect(page.getByTestId('kind-weather')).toHaveCount(0)
  } finally {
    await admin.page.request.patch('/api/v1/admin/settings', {
      data: { weather_blocks_enabled: true },
    })
  }
})
