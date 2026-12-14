import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { pushUpdate, withApp } from './helpers'

// Chromium adds the slash to an address without a path.
const links = {
  'Source code': 'https://github.com/cmglezpdev/dogear',
  'Report a bug': 'https://github.com/cmglezpdev/dogear/issues',
  GitHub: 'https://github.com/cmglezpdev',
  LinkedIn: 'https://www.linkedin.com/in/cmglezpdev/',
  X: 'https://x.com/cmglezpdev',
  Portfolio: 'https://cmglezp.dev/',
  Email: 'mailto:carlos@cmglezp.dev',
}

async function openAbout(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'About Dogear' }).click()
  await expect(page.getByRole('heading', { name: 'Dogear', level: 1 })).toBeVisible()
}

test('About opens from Settings, shows the version, and goes back one page at a time', () =>
  withApp(async (_app, page) => {
    const { version } = JSON.parse(await readFile('package.json', 'utf8')) as { version: string }
    const versionLine = page.getByText(/^Version /)
    const back = page.getByRole('banner').getByRole('button').first()

    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await expect(page.getByRole('region', { name: 'About' })).toContainText(`Version ${version} · `)

    await page.getByRole('button', { name: 'About Dogear' }).click()
    await expect(page.getByRole('heading', { name: 'Dogear', level: 1 })).toBeVisible()
    await expect(versionLine).toHaveText(/ · [A-Z][a-z]{2} \d{1,2}, \d{4}$/)
    await expect(versionLine).toContainText(`Version ${version} · `)

    await expect(back).toHaveText('Settings')
    await back.click()
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()

    await expect(back).toHaveText('Library')
    await back.click()
    await expect(page.getByRole('heading', { name: 'Your library' })).toBeVisible()
  }))

test('About shows the update status, and the release notes before a download', () =>
  withApp(async (app, page) => {
    await openAbout(page)

    const updates = page.getByRole('region', { name: 'Updates' })
    const status = updates.getByRole('status')
    const action = updates.getByRole('button')
    const notes = updates.getByRole('region', { name: 'Release notes' })

    await pushUpdate(app, { kind: 'idle', checkedAt: new Date(2026, 2, 10, 9, 5).toISOString() })
    await expect(status).toHaveText(/^Dogear is up to date\./)
    await expect(action).toHaveText('Check for updates')
    await expect(notes).toHaveCount(0)
    // The pointer rests on a link after the last click, and the button fades in when it turns on.
    await page.mouse.move(0, 0)
    await expect(action).toHaveCSS('opacity', '1')
    await page.screenshot({ path: 'tests/e2e/screenshots/about.png' })

    await pushUpdate(app, {
      kind: 'available',
      release: { version: '0.2.0', notes: [{ title: 'Features', items: ['an About page'] }] },
    })

    await expect(status).toHaveText('Dogear 0.2.0 is available.')
    await expect(notes.getByText('an About page')).toBeVisible()
    await expect(action).toHaveText('Download update')

    await pushUpdate(app, { kind: 'error', retry: 'check', message: 'Dogear is offline.' })
    await expect(status).toHaveText('Dogear is offline.')
    await expect(action).toHaveText('Try again')
  }))

test('each link on About opens its address outside the app', () =>
  withApp(async (app, page) => {
    await app.evaluate(({ shell }) => {
      const opened: string[] = []

      Object.assign(globalThis, { openedLinks: opened })

      shell.openExternal = async (url) => {
        opened.push(url)
      }
    })

    const opened = () =>
      app.evaluate(() => (globalThis as unknown as { openedLinks: string[] }).openedLinks)

    await openAbout(page)
    await expect(page.getByRole('link')).toHaveText(Object.keys(links))

    const expected: string[] = []

    for (const [name, url] of Object.entries(links)) {
      await page.getByRole('link', { name, exact: true }).click()
      expected.push(url)
      await expect.poll(opened).toEqual(expected)
    }

    expect(app.windows()).toHaveLength(1)
  }))
