import { test, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { bookCard, importThroughDialog, withApp } from './helpers'

test('a second launch on the same library hands over to the running app and ends', async () => {
  test.skip(process.platform === 'darwin', 'macOS itself opens an app only once.')

  await withApp(async (app, page) => {
    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await expect(bookCard(page, 'Un paseo entre páginas')).toBeVisible()

    const { exe, data } = await app.evaluate(({ app }) => {
      app.once('second-instance', () => app.setName('second launch'))

      return { exe: process.execPath, data: app.getPath('userData') }
    })

    // Playwright starts the first app this way too: Ubuntu refuses the sandbox of an unpacked Electron.
    const sandbox = process.platform === 'linux' ? ['--no-sandbox'] : []

    const second = spawn(exe, [...sandbox, resolve('.')], {
      stdio: ['ignore', 'ignore', 'inherit'],
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: undefined,
        DOGEAR_USER_DATA: data,
        DOGEAR_BACKGROUND: '1',
      },
    })

    try {
      expect(await once(second, 'exit', { signal: AbortSignal.timeout(20000) })).toEqual([0, null])
    } finally {
      second.kill()
    }

    await expect.poll(() => app.evaluate(({ app }) => app.getName())).toBe('second launch')
    expect(app.windows()).toHaveLength(1)
    await expect(bookCard(page, 'Un paseo entre páginas')).toBeVisible()
  })
})
