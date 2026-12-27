import { execFileSync, spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout, clearTimeout } from 'node:timers'
import { createServer } from 'node:net'
import { chromium, expect } from '@playwright/test'

// Temporary data folder
const data = await mkdtemp(join(tmpdir(), 'dogear-dev-'))
const env = { ...process.env, DOGEAR_USER_DATA: data, DOGEAR_BACKGROUND: '1' }

delete env.ELECTRON_RUN_AS_NODE

// Find a free debugging port
const server = createServer()

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const address = server.address()

if (!address || typeof address === 'string') throw new Error('No local port available')

const port = address.port

await new Promise((resolve) => server.close(resolve))

const windows = process.platform === 'win32'

// Launch the development app. Windows runs pnpm.cmd only through a shell.
const child = spawn(`pnpm dev --remoteDebuggingPort ${port}`, {
  cwd: new URL('..', import.meta.url),
  env,
  shell: true,
  detached: !windows,
  stdio: ['ignore', 'pipe', 'pipe'],
})

let output = ''

try {
  const endpoint = await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error(`Development app did not start.\n${output}`)),
      30000,
    )

    const read = (chunk) => {
      output += String(chunk)
      const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)/)

      if (match) {
        clearTimeout(timeout)
        resolve(match[1])
      }
    }

    child.stdout.on('data', read)
    child.stderr.on('data', read)

    child.on('exit', (code) => {
      clearTimeout(timeout)
      reject(new Error(`Development app exited ${code}.\n${output}`))
    })
  })

  // Attach and check the renderer
  const browser = await chromium.connectOverCDP(endpoint)
  const context = browser.contexts()[0]
  const page = context.pages()[0] ?? (await context.waitForEvent('page'))
  const errors = []

  page.on('pageerror', (error) => errors.push(error.message))

  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Your library' })).toBeVisible()
  expect(errors).toEqual([])
  console.log('pnpm dev: library visible; no renderer console errors or uncaught exceptions.')
  await browser.close()
} finally {
  // Stop the app and remove temporary data
  if (child.pid) {
    try {
      // Windows has no process groups to signal, so taskkill ends the child and all it started.
      if (windows) execFileSync('taskkill', ['/pid', String(child.pid), '/t', '/f'])
      else process.kill(-child.pid, 'SIGTERM')
    } catch {
      /* already stopped */
    }
  }

  await new Promise((resolve) =>
    child.exitCode === null ? child.once('exit', resolve) : resolve(),
  )

  // Windows holds the files of a killed process for a moment.
  await rm(data, { recursive: true, force: true, maxRetries: 10 })
}
