import {
  _electron as electron,
  expect,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { UpdateState, UpdateStatus } from '@shared/contracts'

// `now` starts the app's clock at that instant (DOGEAR_NOW), so a test can read on a chosen day.
export async function launch(data: string, now?: string): Promise<ElectronApplication> {
  const env: Record<string, string> = {}

  for (const [key, value] of Object.entries(process.env))
    if (value !== undefined && key !== 'ELECTRON_RUN_AS_NODE') env[key] = value

  // Set after the copy, so a value exported in the shell cannot point a test at a real library.
  env.DOGEAR_USER_DATA = data

  if (now) env.DOGEAR_NOW = now

  // Tests run invisible and never take focus. DOGEAR_E2E_VISIBLE=1 shows the windows again.
  if (process.env.DOGEAR_E2E_VISIBLE === '1') delete env.DOGEAR_BACKGROUND
  else env.DOGEAR_BACKGROUND = '1'

  // DOGEAR_E2E_APP runs the tests against a packaged binary instead of the project build.
  const packaged = process.env.DOGEAR_E2E_APP

  // A development build adds these itself. A packaged one would use the real Keychain.
  const testKeychain = ['--use-mock-keychain', '--password-store=basic']

  const app = await electron.launch(
    packaged
      ? { executablePath: packaged, args: testKeychain, env }
      : { args: [resolve('.')], env },
  )

  // Chromium does not hit-test an element while it takes part in a view transition, so the reader
  // ignores the mouse for the length of the morph. Specs that are not about the transition run
  // with reduced motion; transition.spec.ts turns motion back on.
  await (await app.firstWindow()).emulateMedia({ reducedMotion: 'reduce' })

  return app
}

// Playwright emulates `prefers-color-scheme: light` in every window it opens, which would hide what
// the app's own theme does to the media query. A test that checks the app theme drops the emulation.
export async function useAppColorScheme(page: Page): Promise<void> {
  await page.emulateMedia({ colorScheme: null })
}

// An element's computed colour as sRGB. Chromium keeps oklch() as written, so a canvas converts it.
export function elementRgb(
  target: Locator,
  property: 'color' | 'backgroundColor' | 'borderTopColor',
): Promise<number[]> {
  return target.evaluate((element, name) => {
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })

    if (!context) throw new Error('No canvas.')

    context.fillStyle = getComputedStyle(element)[name]
    context.fillRect(0, 0, 1, 1)

    return Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3))
  }, property)
}

// A colour token on the root, such as `--primary`, as sRGB.
export function tokenRgb(page: Page, token: string): Promise<number[]> {
  return page.evaluate((name) => {
    const probe = document.createElement('div')

    probe.style.color = `var(${name})`
    document.documentElement.append(probe)

    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })

    if (!context) throw new Error('No canvas.')

    context.fillStyle = getComputedStyle(probe).color
    probe.remove()
    context.fillRect(0, 0, 1, 1)

    return Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3))
  }, token)
}

// The largest difference between two colours in any channel.
export const rgbDistance = (a: number[], b: number[]): number =>
  Math.max(...a.map((channel, index) => Math.abs(channel - b[index])))

// A book's card in the library. Its other buttons carry the title too, so a role and a name match both.
export const bookCard = (page: Page, title: string): Locator =>
  page.locator('.book-card').filter({ hasText: title })

export async function importThroughDialog(app: ElectronApplication, source: string): Promise<void> {
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, source)

  await (await app.firstWindow()).getByRole('button', { name: 'Import', exact: true }).click()
}

// Answers the next system save dialogs with `destination`, or cancels them when it is null.
export async function answerSaveDialog(
  app: ElectronApplication,
  destination: string | null,
): Promise<void> {
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = async () => ({ canceled: path === null, filePath: path ?? '' })
  }, destination)
}

export function collectErrors(page: Page): string[] {
  const errors: string[] = []

  page.on('pageerror', (error) => errors.push(error.message))

  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })

  return errors
}

// Runs a test in an app with an empty library, and fails it on any renderer error.
export async function withApp(
  run: (app: ElectronApplication, page: Page) => Promise<void>,
): Promise<void> {
  const data = await mkdtemp(join(tmpdir(), 'dogear-e2e-'))
  const app = await launch(data)

  try {
    const page = await app.firstWindow()
    const errors = collectErrors(page)

    await expect(page.getByRole('heading', { name: 'Your library' })).toBeVisible()
    await run(app, page)
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
}

// Sends the window an update status, as main does, with 0.1.0 as the installed version.
export function pushUpdate(app: ElectronApplication, state: UpdateState): Promise<void> {
  const status: UpdateStatus = { version: '0.1.0', state }

  return app.evaluate(({ BrowserWindow }, next) => {
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send('updates:status', next)
  }, status)
}

export async function expectEpubHeading(page: Page, heading: string): Promise<void> {
  // Foliate uses closed shadow roots. Playwright still exposes their real frames.
  await expect
    .poll(async () => {
      for (const frame of page.frames())
        if (
          frame.url().startsWith('blob:') &&
          // Foliate replaces section frames while paginating, so a frame can detach mid-check.
          (await frame
            .getByRole('heading', { name: heading, exact: true })
            .isVisible()
            .catch(() => false))
        )
          return true

      return false
    })
    .toBe(true)
}

// A PDF comment editor opens with autofocus, which Tiptap applies a frame later and which puts the
// caret back at the end. `fill` selects the old text first, so filling before that frame appends
// instead of replacing. Wait for the focus. An EPUB comment editor does not take the focus in the
// tests, so they fill it directly; they only fill empty editors.
export async function fillEditor(
  editor: import('@playwright/test').Locator,
  text: string,
): Promise<void> {
  await expect(editor).toBeFocused()
  await editor.fill(text)
}

export async function selectWithMouse(
  page: Page,
  target: import('@playwright/test').Locator,
): Promise<void> {
  const box = await target.boundingBox()

  if (!box) throw new Error('Text is not visible.')

  await page.mouse.move(box.x + 1, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 16 })
  await page.mouse.up()
}

export async function clickText(
  page: Page,
  target: import('@playwright/test').Locator,
): Promise<void> {
  const box = await target.boundingBox()

  if (!box) throw new Error('Text is not visible.')

  const glyph = await target.evaluate((element) => {
    const range = document.createRange()

    range.selectNodeContents(element)
    const rect = range.getBoundingClientRect()
    const box = element.getBoundingClientRect()

    return { x: rect.x - box.x + rect.width / 2, y: rect.y - box.y + rect.height / 2 }
  })

  await page.mouse.click(box.x + glyph.x, box.y + glyph.y)
}

// Reads the app's database directly. Safe while the app runs: SQLite WAL allows another reader.
// The clock as the app writes it, for a time under an hour: 75 is `01:15`.
export const minutesAndSeconds = (seconds: number): string =>
  [Math.floor(seconds / 60), seconds % 60].map((part) => String(part).padStart(2, '0')).join(':')

export function queryDb<T extends Record<string, unknown>>(
  data: string,
  sql: string,
  ...params: SQLInputValue[]
): T[] {
  const db = new DatabaseSync(join(data, 'dogear.db'), { readOnly: true })

  try {
    return db.prepare(sql).all(...params) as T[]
  } finally {
    db.close()
  }
}

// Selects the chapter heading of garden.epub with the mouse, retrying while Foliate replaces its frames.
export async function selectEpubHeading(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      for (const frame of page.frames()) {
        if (!frame.url().startsWith('blob:')) continue

        const heading = frame.getByRole('heading', { name: 'El umbral', exact: true })

        if (!(await heading.isVisible().catch(() => false))) continue

        try {
          await selectWithMouse(page, heading)

          return true
        } catch {
          /* Foliate can replace a frame during reflow. */
        }
      }

      return false
    })
    .toBe(true)
}
