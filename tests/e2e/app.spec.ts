import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
test('opens the isolated Electron application with built-in SQLite', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-e2e-'))
  const env: Record<string, string> = { DOGEAR_USER_DATA: data }
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value
  delete env.ELECTRON_RUN_AS_NODE
  const app = await electron.launch({ args: ['.'], env })
  try { await expect((await app.firstWindow()).getByRole('heading', { name: 'Dogear' })).toBeVisible() }
  finally { await app.close(); await rm(data, { recursive: true, force: true }) }
})
