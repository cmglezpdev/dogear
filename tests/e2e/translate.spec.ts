import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  bookCard,
  collectErrors,
  elementRgb,
  expectEpubHeading,
  fillEditor,
  importThroughDialog,
  launch,
  queryDb,
  rgbDistance,
  selectEpubHeading,
  selectWithMouse,
  useAppColorScheme,
} from './helpers'

const KEY = 'sk-e2e-secret-4f9c'
const PDF = { file: resolve('tests/fixtures/walk.pdf'), title: 'Un paseo entre páginas' }
const EPUB = { file: resolve('tests/fixtures/garden.epub'), title: 'El jardín de las palabras' }
const LINE = 'Pagina 1: El jardin de las palabras'

// A provider on this computer

interface Asked {
  language: string | undefined
  text: string
  body: string
}

type Reply = { status: number; answer: unknown }

const translated = (content: string): Reply => ({
  status: 200,
  answer: {
    id: 'chat-1',
    created: 1,
    model: 'test-model',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
  },
})

// `asked` holds the translation requests. A null `reply` keeps them waiting, and `closed` counts the
// ones whose connection the app closed. By default the answer names the language and the text.
async function startProvider() {
  const state = {
    asked: [] as Asked[],
    closed: 0,
    reply: ((asked) => translated(`[${asked.language}] ${asked.text}`)) as
      ((asked: Asked) => Reply) | null,
  }

  const send = (response: ServerResponse, { status, answer }: Reply): void =>
    void response.writeHead(status, { connection: 'close' }).end(JSON.stringify(answer))

  const server = createServer(async (request, response) => {
    if (request.method === 'GET') {
      send(response, { status: 200, answer: { data: [{ id: 'test-model', created: 1 }] } })

      return
    }

    let body = ''

    for await (const part of request) body += part

    const [system, user] = JSON.parse(body).messages
    const language = /this language: (.+?)\. /.exec(system.content)?.[1]
    const asked = { language, text: user.content, body }

    state.asked.push(asked)

    response.on('close', () => {
      if (!response.writableEnded) state.closed++
    })

    if (state.reply) send(response, state.reply(asked))
  })

  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))

  const { port } = server.address() as AddressInfo

  return {
    state,
    host: `127.0.0.1:${port}`,
    stop: () =>
      new Promise((done) => {
        server.close(done)
        server.closeAllConnections()
      }),
  }
}

interface Context {
  app: ElectronApplication
  data: string
  page: Page
  host: string
  provider: Awaited<ReturnType<typeof startProvider>>['state']
  stopProvider: () => Promise<unknown>
}

// An app with one book in its library. It has no translation settings yet.
async function withBook(
  book: { file: string },
  run: (context: Context) => Promise<void>,
): Promise<void> {
  const data = await mkdtemp(join(tmpdir(), 'dogear-translate-'))
  const provider = await startProvider()
  const app = await launch(data)

  try {
    const page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, book.file)
    await expect(page.locator('.book-card')).toBeVisible()

    await run({
      app,
      data,
      page,
      host: provider.host,
      provider: provider.state,
      stopProvider: provider.stop,
    })

    expect(errors).toEqual([])
  } finally {
    await app.close()
    await provider.stop()
    await rm(data, { recursive: true, force: true })
  }
}

// Settings

const section = (page: Page) => page.getByRole('region', { name: 'Translation' })
const languageField = (page: Page) => section(page).getByLabel('Translate to')

const openSettings = (page: Page) =>
  page.getByRole('button', { name: 'Settings', exact: true }).click()

const backToLibrary = (page: Page) =>
  page.getByRole('button', { name: 'Library', exact: true }).click()

async function saveCustomKey(page: Page, host: string): Promise<void> {
  await section(page).getByRole('radio', { name: 'Custom' }).click()
  await section(page).getByLabel('Base URL').fill(`http://${host}/v1`)
  await section(page).getByLabel('API key').fill(KEY)
  await section(page).getByRole('button', { name: 'Save' }).click()
}

async function chooseModel(page: Page): Promise<void> {
  await section(page)
    .getByRole('button', { name: /^Model:/ })
    .click()

  await page.getByRole('option', { name: 'test-model' }).click()
}

async function setUp({ page, host }: Context, language: string | null = 'Spanish'): Promise<void> {
  await openSettings(page)

  if (language !== null) {
    await languageField(page).fill(language)
    await languageField(page).press('Enter')
  }

  await saveCustomKey(page, host)
  await chooseModel(page)
  await backToLibrary(page)
}

const storedLanguage = (data: string): unknown =>
  queryDb<{ value: string }>(data, 'SELECT value FROM settings').map(
    ({ value }) => JSON.parse(value).translation.language,
  )[0]

// The reader

const line = (page: Page) =>
  page.locator('[data-page="1"] .textLayer').getByText(LINE, { exact: true })

async function openPdf(page: Page): Promise<void> {
  await page.locator('.book-card').click()
  await expect(page.locator('[data-page="1"] .textLayer span').first()).toBeVisible()
}

const note = (page: Page) => page.getByRole('dialog', { name: 'Edit note' })
const view = (page: Page) => page.getByRole('dialog', { name: 'Translation' })
const to = (page: Page) => view(page).getByRole('textbox', { name: 'To', exact: true })
const result = (page: Page) => view(page).getByRole('status').first()
const problem = (page: Page) => view(page).getByRole('alert')

const button = (page: Page, name: string) =>
  page.getByRole('dialog').getByRole('button', { name, exact: true })

async function selectLine(page: Page): Promise<void> {
  await selectWithMouse(page, line(page))
  await expect(note(page)).toBeVisible()
}

// Translating

test('a phrase of a PDF is translated in its popover, and only the phrase is sent', () =>
  withBook(PDF, async (context) => {
    const { data, page, provider } = context

    await setUp(context)
    await openPdf(page)
    await selectLine(page)
    expect(provider.asked).toEqual([])

    await button(page, 'Translate').click()
    await expect(result(page)).toHaveText(`[Spanish] ${LINE}`)
    await expect(to(page)).toHaveValue('Spanish')

    expect(provider.asked).toHaveLength(1)
    expect(provider.asked[0].text).toBe(LINE)
    expect(provider.asked[0].body).not.toContain(PDF.title)
    expect(provider.asked[0].body).not.toContain('Leer es detenerse')

    // Another language, for this phrase alone
    await to(page).fill('English')
    await to(page).press('Enter')
    await expect(result(page)).toHaveText(`[English] ${LINE}`)
    expect(storedLanguage(data)).toBe('Spanish')

    await button(page, 'Back').click()
    await expect(button(page, 'Translate')).toBeFocused()
    await button(page, 'Translate').click()
    await expect(result(page)).toHaveText(`[Spanish] ${LINE}`)

    // The colours still highlight
    await button(page, 'Back').click()
    await note(page).getByRole('radio', { name: 'Green', exact: true }).click()
    await expect(page.locator('.pdf-highlight')).toHaveCount(1)

    expect(queryDb(data, 'SELECT color, body FROM annotations')).toEqual([
      { color: 'green', body: '' },
    ])
  }))

test('a phrase of an EPUB is translated, and highlighting and commenting still work', () =>
  withBook(EPUB, async (context) => {
    const { data, page, provider } = context

    await setUp(context)
    await page.locator('.book-card').click()
    await expectEpubHeading(page, 'El umbral')
    await selectEpubHeading(page)

    await button(page, 'Translate').click()
    await expect(result(page)).toHaveText('[Spanish] El umbral')
    expect(provider.asked.map(({ text }) => text)).toEqual(['El umbral'])
    expect(provider.asked[0].body).not.toContain('Capítulo')

    await to(page).fill('English')
    await to(page).press('Enter')
    await expect(result(page)).toHaveText('[English] El umbral')
    expect(storedLanguage(data)).toBe('Spanish')

    // Escape also cancels after a click in the book
    const { reply } = provider

    provider.reply = null
    await to(page).press('Enter')
    await expect(result(page)).toHaveText('Translating…')
    await expect.poll(() => provider.asked.length).toBe(3)

    const book = await page.locator('.epub-content').boundingBox()

    if (!book) throw new Error('Book not visible.')

    await page.mouse.click(book.x + book.width / 2, book.y + book.height - 60)
    await page.keyboard.press('Escape')
    await expect(view(page)).toBeHidden()
    await expect.poll(() => provider.closed).toBe(1)
    provider.reply = reply

    await selectEpubHeading(page)
    await button(page, 'Add comment').click()
    await note(page).getByRole('textbox', { name: 'Comment', exact: true }).fill('The entrance')
    await button(page, 'Save').click()
    await expect(note(page)).toBeHidden()
    expect(queryDb(data, 'SELECT body FROM annotations')).toEqual([{ body: 'The entrance' }])
  }))

test('Back keeps a comment and a colour that are not saved', () =>
  withBook(PDF, async (context) => {
    const { data, page } = context
    const comment = note(page).getByRole('textbox', { name: 'Comment', exact: true })

    await setUp(context)
    await openPdf(page)
    await selectLine(page)
    await button(page, 'Add comment').click()
    await fillEditor(comment, 'Ask about this')
    await note(page).getByRole('radio', { name: 'Red', exact: true }).click()

    await button(page, 'Translate').click()
    await expect(result(page)).toHaveText(`[Spanish] ${LINE}`)
    await button(page, 'Back').click()

    await expect(comment).toHaveText('Ask about this')
    await expect(note(page).getByRole('radio', { name: 'Red', exact: true })).toBeChecked()
    await button(page, 'Save').click()
    await expect(page.locator('.pdf-highlight')).toHaveCount(1)

    expect(queryDb(data, 'SELECT color, body FROM annotations')).toEqual([
      { color: 'red', body: 'Ask about this' },
    ])
  }))

test('a saved highlight can be translated, and a sticky note has nothing to translate', () =>
  withBook(PDF, async (context) => {
    const { page } = context

    await setUp(context)
    await openPdf(page)
    await selectLine(page)
    await note(page).getByRole('radio', { name: 'Yellow', exact: true }).click()
    await expect(note(page)).toBeHidden()

    await line(page).click()
    await expect(button(page, 'Delete')).toBeVisible()

    // The buttons fit in one row
    const rows = await note(page)
      .getByRole('button', { name: /^(Save|Translate|Delete|Close)$/ })
      .evaluateAll((buttons) => new Set(buttons.map((b) => b.getBoundingClientRect().top)).size)

    expect(rows).toBe(1)

    await button(page, 'Translate').click()
    await expect(result(page)).toHaveText(`[Spanish] ${LINE}`)
    await button(page, 'Close').click()
    await expect(view(page)).toBeHidden()
    await expect(page.locator('.pdf-highlight')).toHaveCount(1)

    const paper = await page.locator('[data-page="1"]').boundingBox()

    if (!paper) throw new Error('Page not visible.')

    await page.getByRole('radio', { name: 'Sticky note', exact: true }).click()
    await page.mouse.click(paper.x + paper.width * 0.78, paper.y + paper.height * 0.36)
    await expect(button(page, 'Save')).toBeVisible()
    await expect(button(page, 'Translate')).toBeHidden()
  }))

test('the whole flow works from the keyboard', () =>
  withBook(PDF, async (context) => {
    const { page, provider } = context

    // The copy must not reach the clipboard of the person at this computer
    await page.evaluate(() => {
      navigator.clipboard.writeText = async (text) => {
        document.body.dataset.copied = text
      }
    })

    await setUp(context)
    await openPdf(page)
    await selectLine(page)
    await button(page, 'Translate').focus()
    await page.keyboard.press('Enter')
    await expect(result(page)).toHaveText(`[Spanish] ${LINE}`)

    // The phrase stays selected on the page
    expect(await page.evaluate(() => getSelection()?.toString())).toBe(LINE)

    // The old language is selected, so typing replaces it
    await page.keyboard.press('Tab')
    await expect(to(page)).toBeFocused()
    await page.keyboard.type('Portuguese')
    await page.keyboard.press('Enter')
    await expect(result(page)).toHaveText(`[Portuguese] ${LINE}`)
    await expect(to(page)).toBeFocused()

    provider.reply = () => translated(Array(60).fill('Uma linha comprida.').join('\n'))
    await page.keyboard.press('Enter')
    await expect(result(page)).toContainText('Uma linha comprida.')

    const text = result(page).getByRole('paragraph')

    expect(await text.evaluate((element) => element.clientHeight)).toBeLessThanOrEqual(240)

    // The page keys scroll a long translation, and the book stays on its page
    await page.keyboard.press('Tab')
    await expect(text).toBeFocused()
    await page.keyboard.press('PageDown')
    await expect.poll(() => text.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
    await expect(page.locator('[data-current-page="1"]')).toBeVisible()

    await page.keyboard.press('Tab')
    await expect(button(page, 'Copy')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(button(page, 'Copied')).toBeFocused()
    await expect(view(page).getByRole('status').last()).toHaveText('The translation is copied.')
    expect(await page.evaluate(() => document.body.dataset.copied)).toContain('Uma linha comprida.')

    await page.keyboard.press('Escape')
    await expect(view(page)).toBeHidden()
  }))

// Missing steps and failures

test('each missing step says what to do, and Settings opens from the book', () =>
  withBook(PDF, async (context) => {
    const { data, page, provider, host } = context

    const translateLine = async (): Promise<void> => {
      await openPdf(page)
      await selectLine(page)
      await button(page, 'Translate').click()
    }

    await translateLine()
    await expect(problem(page)).toHaveText('Type a language, or set one in Settings.')
    await expect(to(page)).toBeFocused()
    await expect(to(page)).toHaveValue('')
    await page.keyboard.press('Enter')
    await expect(problem(page)).toHaveText('Type a language.')

    // A typed language is enough to go on, and the key is the next step
    await page.keyboard.type('Spanish')
    await page.keyboard.press('Enter')

    await expect(problem(page)).toHaveText(
      'To translate, choose an AI provider and add its API key.',
    )

    await expect(button(page, 'Open Settings')).toBeFocused()
    expect(storedLanguage(data)).toBeUndefined()

    await page.keyboard.press('Enter')
    await expect(section(page)).toBeVisible()

    await languageField(page).fill('Spanish')
    await saveCustomKey(page, host)
    await expect(section(page).getByRole('button', { name: /^Model:/ })).toBeVisible()
    await backToLibrary(page)

    await translateLine()
    await expect(problem(page)).toHaveText(`To translate with ${host}, choose a model.`)
    await button(page, 'Open Settings').click()
    await chooseModel(page)
    await backToLibrary(page)
    expect(provider.asked).toEqual([])

    await translateLine()
    await expect(result(page)).toHaveText(`[Spanish] ${LINE}`)
  }))

test('Settings closes the book as the library does, with the position and the running timer', () =>
  withBook(PDF, async (context) => {
    const { data, page } = context

    await openPdf(page)
    await page.getByRole('button', { name: 'Timer' }).click()
    await page.getByRole('button', { name: 'Start' }).click()
    await expect(page.getByRole('timer', { name: 'Reading time' })).toContainText('00:01')

    await page.getByRole('button', { name: 'Next page' }).click()
    await page.getByRole('button', { name: 'Next page' }).click()
    await expect(page.locator('[data-current-page="3"]')).toBeVisible()

    await selectWithMouse(page, page.locator('[data-page="3"] .textLayer').getByText(/^Pagina 3/))

    await button(page, 'Translate').click()

    // The timer goes on while the popover is open
    await expect(page.locator('.reading-timer')).toHaveAttribute('data-status', 'running')
    await button(page, 'Open Settings').click()
    await expect(section(page)).toBeVisible()

    await expect
      .poll(() => queryDb<{ seconds: number }>(data, 'SELECT seconds FROM reading_sessions'))
      .toEqual([{ seconds: expect.any(Number) }])

    await backToLibrary(page)
    await page.locator('.book-card').click()
    await expect(page.locator('[data-current-page="3"]')).toBeVisible()
  }))

test('each failure says why, and Try again asks again', () =>
  withBook(PDF, async (context) => {
    const { page, provider, host, stopProvider } = context

    await setUp(context)
    await openPdf(page)
    await selectLine(page)

    provider.reply = () => ({ status: 401, answer: { error: { message: 'Bad key' } } })
    await button(page, 'Translate').click()

    await expect(problem(page)).toHaveText(
      `${host} refused the saved API key. Replace it in Settings.`,
    )

    await expect(button(page, 'Open Settings')).toBeVisible()

    provider.reply = () => ({ status: 402, answer: { error: { message: 'Add credits.' } } })
    await button(page, 'Try again').click()
    await expect(problem(page)).toHaveText(`${host} says: Add credits.`)
    await expect(button(page, 'Open Settings')).toBeHidden()

    provider.reply = () => ({ status: 404, answer: { error: { message: 'No such model.' } } })
    await button(page, 'Try again').click()
    await expect(problem(page)).toHaveText(`${host} says: No such model.`)

    provider.reply = () => translated('')
    await button(page, 'Try again').click()
    await expect(problem(page)).toHaveText(`${host} did not answer with a whole translation.`)

    // Try again asks for the language that the field shows
    provider.reply = ({ language }) => translated(`In ${language}`)
    await to(page).fill('English')
    await button(page, 'Try again').focus()
    await page.keyboard.press('Enter')
    await expect(result(page)).toHaveText('In English')
    expect(provider.asked).toHaveLength(5)

    await stopProvider()
    await to(page).press('Enter')
    await expect(problem(page)).toHaveText(`Dogear could not reach ${host}.`)
  }))

test('a selection of more than 5,000 characters is never sent', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'dogear-long-'))
  const file = join(folder, 'long.pdf')
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.TimesRoman)
  const sheet = pdf.addPage([480, 640])

  for (let row = 0; row < 36; row++)
    sheet.drawText('palabra '.repeat(19).trim(), { x: 20, y: 620 - row * 6, size: 5, font })

  await writeFile(file, await pdf.save())

  try {
    await withBook({ file }, async (context) => {
      const { page, provider } = context

      await setUp(context)
      await openPdf(page)

      const spans = page.locator('[data-page="1"] .textLayer span')
      const first = await spans.first().boundingBox()
      const last = await spans.last().boundingBox()

      if (!first || !last) throw new Error('Text is not visible.')

      await page.mouse.move(first.x + 1, first.y + first.height / 2)
      await page.mouse.down()
      await page.mouse.move(last.x + last.width - 1, last.y + last.height / 2, { steps: 16 })
      await page.mouse.up()

      expect(await page.evaluate(() => getSelection()?.toString().trim().length)).toBeGreaterThan(
        5000,
      )

      await button(page, 'Translate').click()

      await expect(problem(page)).toHaveText(
        'Select less text. Dogear translates up to 5,000 characters at a time.',
      )

      await expect(to(page)).toBeHidden()
      await expect(button(page, 'Back')).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(button(page, 'Translate')).toBeFocused()
      expect(provider.asked).toEqual([])
    })
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})

// Cancel

test('leaving a translation that is on its way closes its connection', () =>
  withBook(PDF, async (context) => {
    const { page, provider } = context

    await setUp(context)
    await openPdf(page)
    provider.reply = null

    let asked = 0

    const start = async (): Promise<void> => {
      await selectLine(page)
      await button(page, 'Translate').click()
      await expect(result(page)).toHaveText('Translating…')
      await expect.poll(() => provider.asked.length).toBe(++asked)
      expect(provider.closed).toBe(asked - 1)
    }

    const expectClosed = (): Promise<void> => expect.poll(() => provider.closed).toBe(asked)

    await start()
    await page.keyboard.press('Escape')
    await expect(view(page)).toBeHidden()
    await expectClosed()

    await start()
    await button(page, 'Close').click()
    await expectClosed()

    await start()
    await button(page, 'Back').click()
    await expect(button(page, 'Translate')).toBeVisible()
    await expectClosed()
    await button(page, 'Close').click()

    // Another language takes the place of the first
    await start()
    await to(page).fill('English')
    await to(page).press('Enter')
    await expect.poll(() => provider.asked.length).toBe(++asked)
    await expect.poll(() => provider.closed).toBe(asked - 1)

    // Return that repeats asks for the same language once
    await to(page).press('Enter')
    await to(page).press('Enter')

    // Another selection
    const other = page.locator('[data-page="1"] .textLayer span').first()

    await selectWithMouse(page, other)
    await expect(button(page, 'Translate')).toBeVisible()
    await expectClosed()
    expect(provider.asked).toHaveLength(asked)
    await button(page, 'Close').click()

    // The library
    await start()
    await backToLibrary(page)
    await expect(bookCard(page, PDF.title)).toBeVisible()
    await expectClosed()
  }))

// Settings

test('the language is saved on Return and on leaving the field, and an empty one is none', () =>
  withBook(PDF, async ({ data, page }) => {
    await openSettings(page)
    await languageField(page).pressSequentially('  Spanish of Cuba ')
    expect(storedLanguage(data)).toBeUndefined()
    await page.keyboard.press('Enter')
    await expect.poll(() => storedLanguage(data)).toBe('Spanish of Cuba')
    await expect(languageField(page)).toHaveValue('Spanish of Cuba')

    // The click that leaves the field does its own work too
    await languageField(page).fill('French')
    await section(page).getByRole('radio', { name: 'OpenAI' }).click()
    await expect(section(page).getByRole('radio', { name: 'OpenAI' })).toBeChecked()

    await expect
      .poll(() =>
        queryDb<{ value: string }>(data, 'SELECT value FROM settings').map(
          ({ value }) => JSON.parse(value).translation,
        ),
      )
      .toEqual([{ language: 'French', provider: 'openai', choices: {} }])

    await languageField(page).fill('a'.repeat(61))
    await languageField(page).press('Tab')
    await expect(section(page).getByRole('alert')).toHaveText('Use 60 characters or fewer.')
    expect(storedLanguage(data)).toBe('French')

    await languageField(page).fill(' ')
    await languageField(page).press('Enter')
    await expect.poll(() => storedLanguage(data)).toBeNull()
    await expect(section(page).getByRole('alert')).toBeHidden()
  }))

// Themes

test('a translation and a failure are legible in the light and dark app themes', () =>
  withBook(PDF, async (context) => {
    const { page, provider } = context

    await useAppColorScheme(page)
    await setUp(context)

    for (const theme of ['Light', 'Dark']) {
      await page.getByRole('button', { name: 'Appearance' }).click()

      await page
        .getByRole('radiogroup', { name: 'App theme' })
        .getByRole('radio', { name: theme })
        .click()

      await page.keyboard.press('Escape')
      await expect(page.locator('[aria-label="Appearance settings"]')).toBeHidden()

      await openPdf(page)
      await selectLine(page)
      provider.reply = () => translated('Página 1: El jardín de las palabras')
      await button(page, 'Translate').click()

      const text = result(page).getByRole('paragraph')

      await expect(text).toBeVisible()

      const panel = await elementRgb(view(page), 'backgroundColor')

      expect(panel[0] > 128).toBe(theme === 'Light')
      expect(rgbDistance(await elementRgb(text, 'color'), panel)).toBeGreaterThan(120)

      await view(page).screenshot({
        path: `tests/e2e/screenshots/translate-${theme.toLowerCase()}.png`,
      })

      provider.reply = () => ({ status: 401, answer: {} })
      await to(page).press('Enter')
      await expect(problem(page)).toBeVisible()

      expect(
        rgbDistance(await elementRgb(problem(page).locator('div'), 'color'), panel),
      ).toBeGreaterThan(80)

      await view(page).screenshot({
        path: `tests/e2e/screenshots/translate-refused-${theme.toLowerCase()}.png`,
      })

      await page.keyboard.press('Escape')
      await backToLibrary(page)
    }
  }))
