import { expect, test } from '@playwright/test'
import { admin, adminPage } from './helpers'

// The limits apply to the whole instance while other tests run in parallel, so this one saves
// only the sign-in length, which no other test depends on, and puts it back.
test('an admin sets the instance limits, and shortening the trash period asks first', async ({
  browser,
}) => {
  const { page } = await adminPage(browser, 'limits')
  const form = page.getByTestId('instance-limits')
  const save = form.getByRole('button', { name: 'Save' })
  const days = form.getByLabel('Sign people out after inactivity (days)')
  const trash = form.getByLabel('Delete from the trash after (days)')
  await expect(days).toHaveValue('180')

  await days.fill('0')
  await save.click()
  await expect(form).toContainText('Enter a whole number from 1 to 3650.')

  await days.fill('90')
  await save.click()
  await expect(page.getByTestId('snackbar')).toContainText('Changes saved')
  await page.reload()
  await expect(days).toHaveValue('90')

  await trash.fill('3')
  await save.click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('longer than 3 days will be deleted forever')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await page.reload()
  await expect(trash).toHaveValue('7')

  await days.fill('180')
  await save.click()
  await expect(page.getByTestId('snackbar')).toContainText('Changes saved')
})

test('the administration is split into tabs, which leave nothing to go back to', async ({
  page,
}) => {
  await page.goto('/login')
  await page.getByLabel('E-mail').fill(admin.email)
  await page.getByLabel('Password').fill(admin.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByTestId('sync-status')).toBeVisible()
  await page.getByTestId('account-menu').click()
  await page.getByRole('menuitem', { name: 'Administration' }).click()
  await expect(page).toHaveURL(/\/admin\/users$/)
  await expect(page.getByTestId('users')).toBeVisible()
  await expect(page.getByTestId('admin-tabs').getByRole('link')).toHaveText([
    'Users',
    'Sign-in',
    'Limits',
    'E-mail',
    'Instance',
  ])
  const tabs: [string, string][] = [
    ['sign-in', 'captcha-settings'],
    ['limits', 'instance-limits'],
    ['email', 'smtp-settings'],
    ['instance', 'instance-status'],
  ]
  for (const [tab, section] of tabs) {
    await page.getByTestId(`admin-${tab}`).click()
    await expect(page).toHaveURL(new RegExp(`/admin/${tab}$`))
    await expect(page.getByTestId(section)).toBeVisible()
    await expect(page.getByTestId('users')).toHaveCount(0)
  }
  await page.getByTestId('page-back').click()
  await expect(page).not.toHaveURL(/\/admin/)
  await page.goBack()
  await expect(page).not.toHaveURL(/\/admin/)
})
