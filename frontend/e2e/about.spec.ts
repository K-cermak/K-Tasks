import { expect, test } from '@playwright/test'
import { newUser, signedIn } from './helpers'

test('settings show the version, the links and the third-party notices', async ({
  browser,
  request,
}) => {
  const config = (await (await request.get('/api/v1/config')).json()) as { version: string }
  const { page } = await signedIn(browser, await newUser(browser))
  await page.goto('/settings/about')
  await expect(page.getByTestId('about-version')).toContainText(config.version)
  await expect(page.getByTestId('about-report')).toHaveAttribute('href', /\/issues$/)
  await expect(page.getByTestId('about-notices')).toHaveAttribute(
    'href',
    '/third-party-notices.txt',
  )

  // Once the service worker controls the page, it must not answer the notices with the app.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.goto('/third-party-notices.txt')
  const text = (await page.locator('body').textContent()) ?? ''
  const [web, server] = text.split('== In the server ==')
  expect(web).toContain('== In the web app ==')
  expect(web).toMatch(/^@vue\/runtime-core \d/m)
  expect(web).toMatch(/^@fontsource-variable\/geist \d/m)
  expect(web).toMatch(/^workbox-precaching \d/m)
  expect(web).toMatch(/^sortablejs 1\.15\.2 /m)
  expect(server).toMatch(/^fastapi \d/m)
  expect(server).toMatch(/^Python \d/m)
  expect(server).not.toMatch(/^pytest \d/m)
  expect(server).toContain('Weather data by Open-Meteo.com')
})
