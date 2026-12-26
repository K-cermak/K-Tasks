import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test'

export const admin = { name: 'Ada Admin', email: 'ada@example.com', password: 'admin-password' }

/** A fresh user per test, invited by the admin through the API, so parallel tests do not share data. */
export async function newUser(browser: Browser): Promise<{ email: string; password: string }> {
  const context = await browser.newContext()
  await context.request.post('/api/v1/auth/login', {
    data: { email: admin.email, password: admin.password },
  })
  const invite = (await (
    await context.request.post('/api/v1/admin/invites', { data: {} })
  ).json()) as {
    url: string
  }
  // Workers run in parallel, so a timestamp alone can repeat.
  const user = { email: `user-${crypto.randomUUID()}@example.com`, password: 'user-password' }
  const accepted = await context.request.post('/api/v1/auth/invite/accept', {
    data: {
      token: invite.url.split('/').pop(),
      email: user.email,
      display_name: 'Tester',
      password: user.password,
    },
  })
  expect(accepted.ok()).toBe(true)
  await context.close()
  return user
}

/** A browser signed in as the user, showing Today. */
export async function signedIn(
  browser: Browser,
  user: { email: string; password: string },
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext()
  const login = await context.request.post('/api/v1/auth/login', {
    data: { email: user.email, password: user.password },
  })
  expect(login.ok()).toBe(true)
  const page = await context.newPage()
  // Today rather than the home page, so every test starts on the same screen.
  await page.goto('/today')
  await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'synced')
  return { context, page }
}

export async function accountMenu(page: Page, item: string): Promise<void> {
  await page.getByTestId('account-menu').click()
  await page.getByRole('menuitem', { name: item }).click()
}

/** The admin signed in on a context of their own, on a tab of the administration. */
export async function adminPage(
  browser: Browser,
  tab: 'users' | 'sign-in' | 'limits' | 'email' | 'instance' = 'users',
) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto('/login')
  await page.getByLabel('E-mail').fill(admin.email)
  await page.getByLabel('Password').fill(admin.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByTestId('sync-status')).toBeVisible()
  await page.goto(`/admin/${tab}`)
  return { context, page }
}
