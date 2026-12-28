import { test, expect, type Page } from '@playwright/test'
import { pushUpdate, withApp } from './helpers'

// Where the last button of the header ends, and where the window buttons start.
const headerEnd = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement('div')

    probe.style.width = 'calc(env(titlebar-area-x) + env(titlebar-area-width))'
    document.body.append(probe)

    const free = probe.getBoundingClientRect().width

    probe.remove()

    const last = document.querySelector('.topbar-actions > :last-child')

    return { last: last?.getBoundingClientRect().right ?? 0, free, window: innerWidth }
  })

test('the window buttons on Windows never cover the header at the minimum width', async () => {
  test.skip(process.platform !== 'win32', 'Only Windows has its window buttons at the right.')

  await withApp(async (app, page) => {
    const name = page.locator('.brand').getByText('Dogear')

    await expect(name).toBeInViewport()

    await app.evaluate(({ BrowserWindow }) => {
      const [win] = BrowserWindow.getAllWindows()

      win.setSize(...(win.getMinimumSize() as [number, number]))
    })

    await pushUpdate(app, {
      kind: 'downloading',
      release: { version: '0.2.0', notes: [] },
      received: 40,
      total: 100,
    })

    await expect(page.getByRole('button', { name: 'Downloading update' })).toBeVisible()

    const { last, free, window } = await headerEnd(page)

    expect(window).toBeLessThan(800)
    expect(free).toBeLessThan(window - 100)
    expect(last).toBeLessThanOrEqual(free)
    await expect(name).not.toBeInViewport()
  })
})
