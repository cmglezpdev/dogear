import { test, expect, type Page } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, collectErrors, queryDb, useAppColorScheme } from './helpers'

const prefersDark = (page: Page): Promise<boolean> =>
  page.evaluate(() => window.matchMedia('(prefers-color-scheme: dark)').matches)

const chooseAppTheme = async (page: Page, name: 'System' | 'Light' | 'Dark'): Promise<void> => {
  const popover = page.getByRole('dialog', { name: 'Appearance settings' })

  if (!(await popover.isVisible())) await page.getByRole('button', { name: 'Appearance' }).click()

  await popover.getByRole('radiogroup', { name: 'App theme' }).getByRole('radio', { name }).click()
}

test('the app theme overrides the system setting and survives a relaunch', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-appearance-'))
  let app = await launch(data)

  try {
    let page = await app.firstWindow()
    const errors = collectErrors(page)

    await useAppColorScheme(page)

    await expect(page.getByRole('heading', { name: 'Your library' })).toBeVisible()

    await chooseAppTheme(page, 'Dark')
    await expect.poll(() => prefersDark(page)).toBe(true)

    await expect
      .poll(() => page.locator('.topbar').evaluate((el) => getComputedStyle(el).backgroundColor))
      .toBe('rgb(36, 39, 32)')

    await expect(
      page
        .getByRole('dialog', { name: 'Appearance settings' })
        .getByRole('radio', { name: 'Dark' }),
    ).toBeChecked()

    await page.screenshot({ path: 'tests/e2e/screenshots/appearance-app-dark.png' })

    // Rapid repeats converge on one stored row.
    await chooseAppTheme(page, 'Dark')
    expect(queryDb<{ value: string }>(data, 'SELECT value FROM settings')).toHaveLength(1)

    expect(
      JSON.parse(queryDb<{ value: string }>(data, 'SELECT value FROM settings')[0].value),
    ).toMatchObject({
      appTheme: 'dark',
    })

    expect(errors).toEqual([])

    await app.close()
    app = await launch(data)
    page = await app.firstWindow()
    const reopenedErrors = collectErrors(page)

    await useAppColorScheme(page)

    await expect(page.getByRole('heading', { name: 'Your library' })).toBeVisible()
    expect(await prefersDark(page)).toBe(true)

    await chooseAppTheme(page, 'Light')
    await expect.poll(() => prefersDark(page)).toBe(false)

    await expect
      .poll(() => page.locator('.topbar').evaluate((el) => getComputedStyle(el).backgroundColor))
      .toBe('rgb(255, 254, 250)')

    await page.screenshot({ path: 'tests/e2e/screenshots/appearance-app-light.png' })
    expect(reopenedErrors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})
