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

test('a calendar block lists the days of its calendars and shows an event, also offline', async ({
  browser,
}) => {
  const { page, context } = await signedIn(browser, await newUser(browser))
  await page.request.patch('/api/v1/me', { data: { timezone: 'Europe/Prague' } })
  await page.reload()
  const day = (offset: number) =>
    new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv', {
      timeZone: 'Europe/Prague',
    })
  const event = (title: string, start: string, end: string, more = {}) => ({
    title,
    start,
    end,
    all_day: false,
    location: '',
    description: '',
    ...more,
  })
  const events: Record<string, unknown[]> = {
    'https://example.com/family.ics': [
      event('Holiday', `${day(0)}T00:00`, `${day(2)}T00:00`, { all_day: true }),
      event('Dentist', `${day(1)}T09:30`, `${day(1)}T10:15`, {
        location: 'Main Street 5',
        description: 'Floor 2, https://example.com/map',
      }),
    ],
    'https://example.com/work.ics': [event('Review', `${day(10)}T14:00`, `${day(10)}T15:00`)],
  }
  await context.route('**/api/v1/calendar/events', (route: Route) => {
    const { url } = route.request().postDataJSON() as { url: string }
    return route.fulfill({ json: { events: events[url], fetched_at: Date.now() } })
  })
  await overview(page)
  await addBlock(page, 'calendar', async () => {
    await expect(page.getByTestId('add-block-submit')).toBeDisabled()
    await page.getByTestId('calendar-name').fill('Family')
    await page.getByTestId('calendar-url').fill('webcal://example.com/family.ics')
  })
  const block = page.locator('[data-kind=calendar]')
  await expect(block.getByTestId('calendar-title')).toHaveText('Family')
  await expect(block.getByTestId('calendar-day')).toHaveCount(2)
  await expect(block.getByTestId('calendar-day').first()).toContainText('Today')
  await expect(block.getByTestId('calendar-event')).toHaveText([
    /Holiday.*All day/,
    /Holiday.*All day/,
    /Dentist.*9:30.*10:15.*Main Street 5/,
  ])

  await block.getByTestId('block-menu').click()
  await page.getByRole('menuitem', { name: 'Edit calendar' }).click()
  await page.getByTestId('calendar-add').click()
  await page.getByTestId('calendar-name').last().fill('Work')
  await page.getByTestId('calendar-url').last().fill('example.com/work.ics')
  await page.getByRole('radio', { name: '14 days' }).click()
  await page.getByTestId('calendar-show-location').click()
  await page.getByTestId('add-block-submit').click()
  await expect(block.getByTestId('calendar-title')).toHaveText('Calendar')
  await expect(block.getByTestId('calendar-event')).toHaveCount(4)
  await expect(block).toContainText('Review')
  await expect(block).not.toContainText('Main Street 5')

  await block.getByTestId('calendar-event').filter({ hasText: 'Dentist' }).click()
  const detail = page.getByTestId('calendar-detail')
  await expect(detail).toContainText('Main Street 5')
  await expect(detail).toContainText('Family')
  await expect(detail.getByRole('link')).toHaveAttribute('href', 'https://example.com/map')
  await page.keyboard.press('Escape')
  await expect(detail).toHaveCount(0)

  // Without an answer the last events stay, with the time they were fetched.
  await context.unroute('**/api/v1/calendar/events')
  await context.route('**/api/v1/calendar/events', (route: Route) =>
    route.fulfill({ status: 502, json: { code: 'calendar_unavailable', message: '' } }),
  )
  await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'synced')
  await page.reload()
  await expect(block.getByTestId('calendar-event')).toHaveCount(4)
  await expect(block.getByTestId('calendar-updated')).toBeVisible()
  await expect(block.getByTestId('calendar-problem')).toHaveCount(0)
  await context.close()
})

test('a calendar block shows the tags of events and can be limited to some of them', async ({
  browser,
}) => {
  const { page, context } = await signedIn(browser, await newUser(browser))
  const today = new Date().toISOString().slice(0, 10)
  const event = (title: string, ...tags: string[]) => ({
    title,
    tags,
    start: `${today}T00:00`,
    end: `${today}T23:59`,
    all_day: false,
    location: '',
    description: '',
  })
  const events = [
    event('Exam', 'Škola', 'Brno', 'Maths', 'Winter', 'Oral'),
    event('Lecture', 'škola'),
    event('Shift', 'Work'),
    event('Dentist'),
  ]
  await context.route('**/api/v1/calendar/events', (route: Route) =>
    route.fulfill({ json: { events, fetched_at: Date.now() } }),
  )
  await overview(page)
  await addBlock(page, 'calendar', async () => {
    await page.getByTestId('calendar-url').fill('https://example.com/a.ics')
    await expect(page.getByTestId('calendar-tag-offer')).toHaveCount(0)
  })
  const block = page.locator('[data-kind=calendar]')
  const shown = block.getByTestId('calendar-event')
  await expect(shown).toHaveCount(4)
  const exam = shown.filter({ hasText: 'Exam' })
  await expect(exam.getByTestId('calendar-tags')).toHaveText(/Škola\s*Brno\s*Maths\s*\+2/)
  await expect(shown.filter({ hasText: 'Dentist' }).getByTestId('calendar-tags')).toHaveCount(0)
  await exam.click()
  await expect(page.getByTestId('calendar-detail-tags').getByRole('listitem')).toHaveText([
    'Škola',
    'Brno',
    'Maths',
    'Winter',
    'Oral',
  ])
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('calendar-detail')).toHaveCount(0)

  const edit = async (change: () => Promise<void>) => {
    await block.getByTestId('block-menu').click()
    await page.getByRole('menuitem', { name: 'Edit calendar' }).click()
    await change()
    await page.getByTestId('add-block-submit').click()
  }
  const only = page.getByTestId('calendar-only-tags')
  await edit(() => only.fill('ŠKOLA'))
  await expect(shown).toHaveText([/Exam/, /Lecture/])
  // The tags that the calendars have are offered, but not those already chosen.
  await edit(async () => {
    await expect(only).toHaveValue('ŠKOLA')
    const offers = page.getByTestId('calendar-tag-offer')
    await expect(offers).toHaveText(['Brno', 'Maths', 'Oral', 'Winter', 'Work'])
    await offers.filter({ hasText: 'Work' }).click()
    await expect(only).toHaveValue('ŠKOLA, Work')
    await page.getByTestId('calendar-show-tags').click()
  })
  await expect(shown).toHaveText([/Exam/, /Lecture/, /Shift/])
  await expect(block.getByTestId('calendar-tags')).toHaveCount(0)

  await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'synced')
  await page.reload()
  await expect(shown).toHaveCount(3)
  await context.close()
})

test('a calendar on an internal network is refused, and an admin can turn the blocks off', async ({
  browser,
}) => {
  const { page, context } = await signedIn(browser, await newUser(browser))
  await overview(page)
  await addBlock(page, 'calendar', async () => {
    await page.getByTestId('calendar-url').fill('http://127.0.0.1:9/a.ics')
  })
  const block = page.locator('[data-kind=calendar]')
  await expect(block.getByTestId('calendar-problem')).toContainText('internal network')
  await page.getByTestId('edit-done').click()
  await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'synced')

  const admin = await adminPage(browser)
  const toggle = (on: boolean) =>
    admin.page.request.patch('/api/v1/admin/settings', {
      data: { calendar_blocks_enabled: on },
    })
  await toggle(false)
  try {
    await page.reload()
    await expect(block.getByTestId('calendar-title')).toBeVisible()
    await expect(block.getByTestId('calendar-problem')).toHaveCount(0)
    await page.getByTestId('edit-page').click()
    await page.getByTestId('add-block-button').click()
    await expect(page.getByTestId('kind-weather')).toBeVisible()
    await expect(page.getByTestId('kind-calendar')).toHaveCount(0)
  } finally {
    await toggle(true)
    await admin.context.close()
  }
  await context.close()
})
