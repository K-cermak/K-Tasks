import { expect, test, type Page } from '@playwright/test'
import { accountMenu, newUser, signedIn } from './helpers'

test('signing out wipes the account from this browser', async ({ browser }) => {
  const user = await newUser(browser)
  const a = await signedIn(browser, user)
  await accountMenu(a.page, 'Sign out')
  await expect(a.page).toHaveURL(/\/login/)
  const keys = await a.page.evaluate(
    () =>
      new Promise<string[]>((resolve) => {
        const open = indexedDB.open('data')
        open.onsuccess = () => {
          const all = open.result.transaction('meta', 'readonly').objectStore('meta').getAllKeys()
          all.onsuccess = () => resolve(all.result as string[])
        }
      }),
  )
  expect(keys).not.toContain('userId')
  expect(keys).not.toContain('profile')
})

test('the sync status opens details with a sync button', async ({ browser }) => {
  const user = await newUser(browser)
  const a = await signedIn(browser, user)

  const details = a.page.getByTestId('sync-details')
  await a.page.getByTestId('sync-status').getByRole('button').click()
  await expect(details).toContainText('Synced')
  await expect(details.getByTestId('sync-details-last')).not.toHaveText('Never')
  await expect(details.getByTestId('sync-details-unsent')).toHaveText('0')
  await a.page.keyboard.press('Escape')

  await a.context.setOffline(true)
  await expect(a.page.getByTestId('sync-status')).toHaveAttribute('data-state', 'offline')
  await a.page.getByTestId('sync-status').getByRole('button').click()
  await expect(details).toContainText('Offline')

  await a.context.setOffline(false)
  await details.getByTestId('sync-now').click()
  await expect(details).toContainText('Synced')
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  /** Drags a finger down the screen; Playwright has no touch drag, so it goes through CDP. */
  async function pull(page: Page, by: number): Promise<void> {
    const cdp = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: y === undefined ? [] : [{ x: 100, y }],
      })
    await touch('touchStart', 120)
    for (let y = 120; y <= 120 + by; y += 15) await touch('touchMove', y)
    await touch('touchEnd')
  }

  test('pulling the screen down syncs at once', async ({ browser }) => {
    const user = await newUser(browser)
    const a = await signedIn(browser, user)
    const spinner = a.page.getByTestId('pull-to-sync')

    // A short pull springs back without syncing.
    await pull(a.page, 45)
    await expect(spinner).toHaveAttribute('data-phase', 'leaving')
    await expect(spinner).toHaveCount(0)

    const synced = a.page.waitForRequest(/\/sync\/pull/)
    await pull(a.page, 180)
    await expect(spinner).toHaveAttribute('data-phase', 'syncing')
    await synced
    await expect(spinner).toHaveCount(0)
    await expect(a.page.getByTestId('snackbar')).toHaveCount(0)

    await a.context.setOffline(true)
    await pull(a.page, 180)
    await expect(a.page.getByTestId('snackbar')).toContainText('You are offline')
  })
})
