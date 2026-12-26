import { expect, test, type Page } from '@playwright/test'
import { admin, adminPage, newUser, signedIn } from './helpers'

test.use({ viewport: { width: 1400, height: 1000 } })

async function drawer(page: Page): Promise<void> {
  const menu = page.getByRole('button', { name: 'Main menu' })
  if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click()
}

async function openItem(page: Page, title: string): Promise<void> {
  await page.locator(`[data-title="${title}"]`).getByTestId('row-open').click()
  await expect(page.getByTestId('item-detail')).toBeVisible()
}

test('reminders follow the form of the due date, sync, and new due dates get the defaults', async ({
  browser,
}) => {
  const user = await newUser(browser)
  const { page } = await signedIn(browser, user)
  await drawer(page)
  await page.getByTestId('new-dataset-button').click()
  await page.getByTestId('template-tasks').click()
  await page.getByTestId('dataset-name').fill('Errands')
  await page.getByTestId('create-dataset').click()
  await page
    .getByRole('radiogroup', { name: 'Layout' })
    .getByRole('radio', { name: 'List' })
    .click()
  for (const title of ['Passport', 'Bins']) {
    await page.getByTestId('add-row').fill(title)
    await page.getByTestId('add-row').press('Enter')
  }

  await openItem(page, 'Passport')
  const detail = page.getByTestId('item-detail')
  await expect(detail.getByTestId('reminders')).toHaveCount(0)
  await detail.getByTestId('date-start').fill('2026-12-24')
  await detail.getByTestId('reminder-add').selectOption('{"days":1,"at":"09:00"}')
  await expect(detail.getByTestId('reminder')).toHaveText(/The day before at/)
  // A custom one: three days before at 18:30.
  await detail.getByTestId('reminder-add').selectOption('custom')
  await detail.getByTestId('reminder-days').fill('3')
  await detail.getByTestId('reminder-time').fill('18:30')
  await detail.getByTestId('reminder-custom-add').click()
  await expect(detail.getByTestId('reminder')).toHaveText([/3 days before at/, /The day before at/])

  // With a time, the minutes-before kind applies; the date-only ones stay stored but hidden.
  await detail.getByTestId('date-time-toggle').click()
  await expect(detail.getByTestId('date-time-toggle')).toHaveAttribute('aria-pressed', 'true')
  await expect(detail.getByTestId('reminder')).toHaveCount(0)
  await detail.getByTestId('reminder-add').selectOption('{"before":10}')
  await expect(detail.getByTestId('reminder')).toHaveText(['10 minutes before'])
  await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'synced')

  const other = await signedIn(browser, user)
  await drawer(other.page)
  await other.page.locator('[data-testid^="nav-dataset-"]').filter({ hasText: 'Errands' }).click()
  await openItem(other.page, 'Passport')
  await expect(other.page.getByTestId('reminder')).toHaveText(['10 minutes before'])

  // Default reminders reach an item when it first gets a due date.
  await page.getByTestId('detail-close').click()
  await page.getByTestId('dataset-menu').click()
  await page.getByTestId('default-reminders-open').click()
  const defaults = page.getByTestId('default-reminders')
  await defaults.getByTestId('reminder-add').nth(1).selectOption('{"days":0,"at":"09:00"}')
  await expect(defaults.getByTestId('reminder')).toHaveText([/On the day at/])
  await page.keyboard.press('Escape')
  await openItem(page, 'Bins')
  await expect(page.getByTestId('reminders')).toHaveCount(0)
  await page.getByTestId('item-detail').getByTestId('date-start').fill('2026-12-28')
  await expect(page.getByTestId('item-detail').getByTestId('reminder')).toHaveText([
    /On the day at/,
  ])
})

test('a device in another time zone offers to switch the profile to it', async ({ browser }) => {
  const user = await newUser(browser)
  const context = await browser.newContext({ timezoneId: 'America/New_York' })
  await context.request.post('/api/v1/auth/login', { data: user })
  const page = await context.newPage()
  await page.goto('/today')
  // Accounts made in the tests start in UTC.
  await expect(page.getByTestId('zone-banner')).toContainText('America/New_York')
  await page.getByTestId('zone-switch').click()
  await expect(page.getByTestId('zone-banner')).toHaveCount(0)
  await page.goto('/settings/profile')
  await expect(page.getByTestId('timezone-input')).toHaveValue('America/New_York')
})

test('e-mail features appear once an admin sets up a mail server', async ({ browser }) => {
  const { page } = await adminPage(browser, 'email')
  const login = await browser.newPage()
  await login.goto('/login')
  await expect(login.getByText('Ask your administrator for a reset link')).toBeVisible()
  await expect(page.getByTestId('test-mail')).toHaveCount(0)

  const form = page.getByTestId('smtp-settings')
  // Save turns on once the stored settings are in the form, which would replace what was typed.
  await expect(form.getByRole('button', { name: 'Save' })).toBeEnabled()
  await form.getByLabel('Mail server').fill('smtp.invalid')
  await form.getByLabel('Sender address').fill('tasks@example.com')
  await form.getByRole('button', { name: 'Save' }).click()
  try {
    await expect(page.getByTestId('test-mail')).toBeVisible()
    // The server does not exist, so the test message fails and says so.
    await page.getByTestId('test-mail').click()
    await expect(
      page.getByText('The e-mail could not be sent. Check the SMTP settings.'),
    ).toBeVisible()

    await login.reload()
    await login.getByTestId('forgot-password').click()
    await login.getByLabel('E-mail').fill(admin.email)
    await login.getByRole('button', { name: 'Send the link' }).click()
    await expect(login.getByTestId('reset-request')).toContainText('the link is on its way')

    await page.goto('/settings/profile')
    await expect(page.getByTestId('email-reminders')).toBeVisible()
  } finally {
    await page.request.put('/api/v1/admin/smtp', { data: {} })
  }
})
