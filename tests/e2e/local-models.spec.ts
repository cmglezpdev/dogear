import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { collectErrors, importThroughDialog, launch, queryDb, selectWithMouse } from './helpers'

const LINE = 'Pagina 1: El jardin de las palabras'

interface Asked {
  app: string
  key: string | undefined
  model: string
  text: string
}

// Ollama and LM Studio in one server. An app whose models are null does not run. The path starts
// with the port that Dogear asked.
async function startApps() {
  const state = {
    ollama: null as string[] | null,
    lmStudio: null as string[] | null,
    asked: [] as Asked[],
  }

  const server = createServer(async (request, response) => {
    const [, port, ...path] = (request.url ?? '').split('/')
    const app = port === '11434' ? 'ollama' : 'lmStudio'
    const models = state[app]

    if (!models) return void response.destroy()

    response.setHeader('connection', 'close')

    if (path.join('/') === 'api/tags')
      return void response.end(
        JSON.stringify({ models: models.map((name) => ({ name, capabilities: ['completion'] })) }),
      )

    if (path.join('/') === 'api/v1/models')
      return void response.end(
        JSON.stringify({
          models: models.map((key) => ({ key, type: 'llm', display_name: `The ${key}` })),
        }),
      )

    let body = ''

    for await (const part of request) body += part

    const { model, messages } = JSON.parse(body)
    const text = messages[1].content

    state.asked.push({ app, key: request.headers.authorization, model, text })

    response.end(
      JSON.stringify({
        choices: [
          { message: { role: 'assistant', content: `${app}: ${text}` }, finish_reason: 'stop' },
        ],
      }),
    )
  })

  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))

  return {
    state,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    stop: () => new Promise((done) => server.close(done)),
  }
}

// Sends what is for the ports of the two apps to the fake ones, so no test depends on what runs on
// this computer. Every other address is out of reach.
const redirectApps = (app: ElectronApplication, fake: string): Promise<void> =>
  app.evaluate((_, url) => {
    const real = globalThis.fetch

    globalThis.fetch = async (input, init) => {
      const to = new URL(String(input))

      if (to.hostname !== '127.0.0.1') throw new TypeError('fetch failed')

      return real(`${url}/${to.port}${to.pathname}`, init)
    }
  }, fake)

interface Context {
  app: ElectronApplication
  data: string
  page: Page
  apps: Awaited<ReturnType<typeof startApps>>['state']
}

async function withApps(run: (context: Context) => Promise<void>): Promise<void> {
  const data = await mkdtemp(join(tmpdir(), 'dogear-local-'))
  const fake = await startApps()
  const app = await launch(data)

  try {
    await redirectApps(app, fake.url)

    const page = await app.firstWindow()
    const errors = collectErrors(page)

    await run({ app, data, page, apps: fake.state })
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await fake.stop()
    await rm(data, { recursive: true, force: true })
  }
}

const section = (page: Page) => page.getByRole('region', { name: 'Translation' })
const status = (page: Page) => section(page).getByRole('status')
const modelButton = (page: Page) => section(page).getByRole('button', { name: /^Model:/ })
const modelList = (page: Page) => page.getByRole('dialog', { name: 'Choose a model' })
const modelRows = (page: Page) => modelList(page).getByRole('option')

const openSettings = (page: Page) =>
  page.getByRole('button', { name: 'Settings', exact: true }).click()

const choose = (page: Page, name: string) =>
  section(page).getByRole('radio', { name, exact: true }).click()

const checkAgain = (page: Page) =>
  section(page).getByRole('button', { name: 'Check again' }).click()

const stored = (data: string): unknown =>
  queryDb<{ value: string }>(data, 'SELECT value FROM settings').map(
    ({ value }) => JSON.parse(value).translation,
  )[0]

test('Settings tells which app runs, and how to start one', () =>
  withApps(async ({ page, apps }) => {
    await openSettings(page)
    await choose(page, 'Local')
    await expect(status(page)).toContainText(/^Nothing is running\. Open Ollama, .* check again\.$/)
    await expect(section(page).getByLabel('API key')).toBeHidden()
    await expect(modelButton(page)).toBeHidden()

    apps.ollama = []
    await checkAgain(page)
    await expect(status(page)).toContainText('Ollama is running.')
    await expect(status(page)).toContainText('Ollama has no model that translates.')
    await expect(status(page)).not.toContainText('LM Link')
    await expect(modelButton(page)).toBeHidden()

    apps.ollama = ['qwen3:4b']
    apps.lmStudio = ['google/gemma-4-12b']
    await checkAgain(page)
    await expect(status(page)).toContainText('Ollama and LM Studio are running.')
    await expect(status(page)).toContainText('LM Link')
    await expect(modelButton(page)).toContainText('Choose a model')

    // The page asks again when the reader comes back to it
    apps.ollama = null
    await page.getByRole('button', { name: 'Library', exact: true }).click()
    await openSettings(page)
    await expect(status(page)).toContainText('LM Studio is running.')
  }))

test('only a model of the list can be chosen, and each provider keeps its own', () =>
  withApps(async ({ data, page, apps }) => {
    apps.ollama = ['qwen3:4b', 'llama3.2']
    // Ollama comes first, so it translates with the model that both have.
    apps.lmStudio = ['llama3.2', 'google/gemma-4-12b']

    await openSettings(page)
    await choose(page, 'Local')
    await modelButton(page).click()
    await expect(modelRows(page)).toHaveText([/qwen3:4b/, /llama3\.2/, /The google\/gemma-4-12b/])
    await page.keyboard.type('gpt-6')
    await expect(modelRows(page)).toHaveCount(0)
    await expect(modelList(page)).toContainText('No models found.')

    await modelList(page).getByRole('combobox').fill('llama')
    await page.keyboard.press('Enter')
    await expect(modelButton(page)).toContainText('llama3.2')

    await choose(page, 'OpenAI')
    await expect(section(page).getByLabel('API key')).toBeVisible()
    await choose(page, 'Local')
    await expect(modelButton(page)).toContainText('llama3.2')

    await expect
      .poll(() => stored(data))
      .toMatchObject({
        provider: 'local',
        choices: { local: { model: 'llama3.2', effort: 'none' } },
      })

    // The reader deletes the model from both apps
    apps.ollama = ['qwen3:4b']
    apps.lmStudio = ['google/gemma-4-12b']
    await checkAgain(page)

    await expect(section(page).getByRole('alert')).toHaveText(
      'No app on this computer has llama3.2 now. Choose another model.',
    )
  }))

test('a phrase is translated without a key, and the popover tells when no app can do it', () =>
  withApps(async ({ app, page, apps }) => {
    apps.ollama = ['qwen3:4b']

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await expect(page.locator('.book-card')).toBeVisible()
    await openSettings(page)
    await section(page).getByLabel('Translate to').fill('Spanish')
    await choose(page, 'Local')
    await modelButton(page).click()
    await modelRows(page).click()
    await expect(modelButton(page)).toContainText('qwen3:4b')
    await page.getByRole('button', { name: 'Library', exact: true }).click()

    await page.locator('.book-card').click()

    await selectWithMouse(
      page,
      page.locator('[data-page="1"] .textLayer').getByText(LINE, { exact: true }),
    )

    const view = page.getByRole('dialog', { name: 'Translation' })
    const button = (name: string) => view.getByRole('button', { name, exact: true })

    await page.getByRole('dialog').getByRole('button', { name: 'Translate', exact: true }).click()
    await expect(view.getByRole('status').first()).toHaveText(`ollama: ${LINE}`)
    expect(apps.asked).toEqual([{ app: 'ollama', key: undefined, model: 'qwen3:4b', text: LINE }])

    // The reader quits the app, opens the other one, and opens the first one again
    apps.ollama = null
    await view.getByRole('textbox', { name: 'To' }).press('Enter')

    await expect(view.getByRole('alert')).toHaveText(
      'Neither Ollama nor LM Studio is running on this computer. Start one, then try again.',
    )

    apps.lmStudio = ['google/gemma-4-12b']
    await button('Try again').click()

    await expect(view.getByRole('alert')).toHaveText(
      'No app on this computer has the model qwen3:4b now. Choose another one in Settings.',
    )

    expect(apps.asked).toHaveLength(1)

    apps.ollama = ['qwen3:4b']
    await button('Try again').click()
    await expect(view.getByRole('status').first()).toHaveText(`ollama: ${LINE}`)

    apps.ollama = null
    await view.getByRole('textbox', { name: 'To' }).press('Enter')
    await button('Open Settings').click()
    await expect(status(page)).toContainText('LM Studio is running.')
    await expect(section(page).getByRole('alert')).toContainText('has qwen3:4b now')
  }))
