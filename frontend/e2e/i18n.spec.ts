import { expect, test } from '@playwright/test'
import { newUser } from './helpers'

test('the sign-in page follows the device language', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'de-AT' })
  const page = await context.newPage()
  await page.goto('/login')
  await expect(page.getByRole('heading', { name: 'Anmelden' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'de')
  await context.close()
})

test('a chosen language follows the user to another device', async ({ browser }) => {
  const user = await newUser(browser)
  const signIn = async (locale: string) => {
    const context = await browser.newContext({ locale })
    await context.request.post('/api/v1/auth/login', { data: user })
    const page = await context.newPage()
    await page.goto('/settings/profile')
    return page
  }

  const phone = await signIn('de-DE')
  const language = phone.locator('#profile-language')
  await expect(language).toHaveValue('system')
  await expect(phone.getByText('Sprache', { exact: true })).toBeVisible()
  // Saved on the server before the other device asks for the profile.
  const saved = phone.waitForResponse(
    (response) => response.url().endsWith('/api/v1/me') && response.request().method() === 'PATCH',
  )
  await language.selectOption('ar')
  await saved
  await expect(phone.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(phone.getByRole('heading', { name: 'الملف الشخصي' })).toBeVisible()

  const laptop = await signIn('cs-CZ')
  await expect(laptop.locator('html')).toHaveAttribute('lang', 'ar')
  await laptop.locator('#profile-language').selectOption('system')
  await expect(laptop.locator('html')).toHaveAttribute('lang', 'cs')
  await expect(laptop.locator('html')).toHaveAttribute('dir', 'ltr')
  await expect(laptop.getByRole('heading', { name: 'Profil' })).toBeVisible()
})
