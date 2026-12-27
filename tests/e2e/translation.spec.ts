import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  collectErrors,
  elementRgb,
  launch,
  queryDb,
  rgbDistance,
  useAppColorScheme,
} from './helpers'

const KEY = 'sk-e2e-secret-4f9c'
const OTHER_KEY = 'sk-e2e-second-77aa'

const MODELS = [
  { id: 'anthropic/claude-haiku-5.5', created: 100 },
  { id: 'openai/gpt-6.1', created: 200 },
  { id: 'morph/morph-v3-fast', created: 400 },
  { id: 'openai/gpt-6.1-sol', created: 300 },
]

// A provider on this computer. It accepts `accepts`, refuses every other key, and records the
// requests. `answer` is what it sends to an accepted key, and null makes it fail. `hold` keeps the
// answers back until the function it returns is called.
async function startProvider(accepts = [KEY, OTHER_KEY]) {
  const requests: string[] = []
  const state: { answer: unknown } = { answer: { data: MODELS } }
  let gate: Promise<void> = Promise.resolve()

  const server: Server = createServer(async ({ method, url, headers }, response) => {
    requests.push(`${method} ${url} ${headers.authorization}`)
    await gate

    const accepted = accepts.some((key) => headers.authorization === `Bearer ${key}`)

    const status = !accepted ? 401 : state.answer ? 200 : 500

    response.writeHead(status, { connection: 'close' }).end(JSON.stringify(state.answer))
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    requests,
    state,
    hold() {
      let release = (): void => undefined

      gate = new Promise((resolve) => (release = resolve))

      return () => release()
    },
    stop: () => new Promise((resolve) => server.close(resolve)),
  }
}

type Provider = Awaited<ReturnType<typeof startProvider>>

async function withProvider(
  run: (context: {
    app: () => ElectronApplication
    data: string
    provider: Provider
    page: Page
    relaunch: () => Promise<Page>
  }) => Promise<void>,
): Promise<void> {
  const data = await mkdtemp(join(tmpdir(), 'dogear-translation-'))
  const provider = await startProvider()
  let app = await launch(data)

  try {
    const page = await app.firstWindow()
    const errors = collectErrors(page)

    await openSettings(page)

    await run({
      app: () => app,
      data,
      provider,
      page,
      relaunch: async () => {
        await app.close()
        app = await launch(data)

        return app.firstWindow()
      },
    })

    expect(errors).toEqual([])
  } finally {
    await app.close()
    await provider.stop()
    await rm(data, { recursive: true, force: true })
  }
}

const openSettings = (page: Page) =>
  page.getByRole('button', { name: 'Settings', exact: true }).click()

const section = (page: Page) => page.getByRole('region', { name: 'Translation' })

const choose = (page: Page, name: string) =>
  section(page).getByRole('radio', { name, exact: true }).click()

const savedKey = (page: Page) => section(page).getByText(/^Key that ends in/)

async function saveCustom(page: Page, url: string, key: string): Promise<void> {
  await section(page).getByLabel('Base URL').fill(url)
  await section(page).getByLabel('API key').fill(key)
  await section(page).getByRole('button', { name: 'Save' }).click()
}

// Models

const modelButton = (page: Page) => section(page).getByRole('button', { name: /^Model:/ })
const modelList = (page: Page) => page.getByRole('dialog', { name: 'Choose a model' })
const modelRows = (page: Page) => modelList(page).getByRole('option')

// The list stays on the page while it fades out, and a click then gives it no focus.
async function openModels(page: Page): Promise<void> {
  await expect(modelList(page)).toBeHidden()
  await modelButton(page).click()
  await expect(modelList(page).getByRole('combobox')).toBeFocused()
}

const storedChoices = (data: string): unknown =>
  queryDb<{ value: string }>(data, 'SELECT value FROM settings').map(
    ({ value }) => JSON.parse(value).translation.choices,
  )[0]

// Answers for the providers on the internet, so no test leaves this computer.
async function answerProviders(app: ElectronApplication, ids: string[]): Promise<void> {
  await app.evaluate((_, models) => {
    const local = globalThis.fetch

    globalThis.fetch = async (input, init) =>
      String(input).startsWith('http://127.0.0.1')
        ? local(input, init)
        : new Response(JSON.stringify({ data: models.map((id) => ({ id })) }))
  }, ids)
}

// The function it returns waits until the page has drawn the answer to the next request of main.
async function followNextAnswer(
  app: ElectronApplication,
  page: Page,
): Promise<() => Promise<void>> {
  const read = await app.evaluateHandle(() => {
    const real = globalThis.fetch

    const answer = new Promise<void>((resolve) => {
      globalThis.fetch = async (input, init) => {
        globalThis.fetch = real

        const response = await real(input, init)
        const text = response.text.bind(response)

        response.text = () => text().finally(resolve)

        return response
      }
    })

    // In an object, or the handle would wait for it
    return { answer }
  })

  return async () => {
    await read.evaluate(({ answer }) => answer)

    await page.evaluate(async () => {
      // Main answers the page in order, so the list came before this
      await window.dogear.listKeys()

      // React draws what it got before the second frame
      for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame)
    })
  }
}

const keyFile = async (data: string) => JSON.parse(await readFile(join(data, 'keys.json'), 'utf8'))

test('a saved key survives a restart, shows its last four characters and can be removed', () =>
  withProvider(async ({ data, provider, page, relaunch }) => {
    await choose(page, 'Custom')
    await saveCustom(page, `${provider.url}/`, KEY)

    await expect(savedKey(page)).toHaveText('Key that ends in 4f9c')
    await expect(section(page).getByLabel('Base URL')).toHaveValue(provider.url)
    await expect(section(page).getByLabel('API key')).toBeHidden()

    await expect(
      section(page).getByText(
        process.platform === 'win32'
          ? 'Encrypted for your Windows account.'
          : 'Encrypted with a key in the macOS Keychain.',
      ),
    ).toBeVisible()

    // The check of the key, then the list of models
    const request = `GET /v1/models Bearer ${KEY}`

    await expect.poll(() => provider.requests).toEqual([request, request])

    const restarted = await relaunch()

    await openSettings(restarted)
    await expect(section(restarted).getByRole('radio', { name: 'Custom' })).toBeChecked()
    await expect(savedKey(restarted)).toHaveText('Key that ends in 4f9c')
    await expect(section(restarted).getByLabel('Base URL')).toHaveValue(provider.url)

    // The other providers have no key of their own
    await choose(restarted, 'OpenAI')
    await expect(section(restarted).getByLabel('API key')).toBeVisible()
    await expect(savedKey(restarted)).toBeHidden()

    await choose(restarted, 'Custom')
    await section(restarted).getByRole('button', { name: 'Remove' }).click()
    await expect(section(restarted).getByLabel('API key')).toBeVisible()
    expect(await keyFile(data)).toEqual({})
  }))

test('a refused key is not saved, and an earlier key stays', () =>
  withProvider(async ({ data, provider, page }) => {
    const host = new URL(provider.url).host
    const refused = section(page).getByText(`${host} refused this key. Check it and try again.`)

    await choose(page, 'Custom')
    await saveCustom(page, provider.url, 'sk-wrong-0000')
    await expect(refused).toBeVisible()
    await expect(section(page).getByLabel('API key')).toBeFocused()
    expect(await readdir(data)).not.toContain('keys.json')

    await section(page).getByLabel('API key').fill(KEY)
    await expect(refused).toBeHidden()
    await page.keyboard.press('Enter')
    await expect(savedKey(page)).toHaveText('Key that ends in 4f9c')

    const before = await keyFile(data)

    await section(page).getByRole('button', { name: 'Replace' }).click()
    await expect(section(page).getByLabel('API key')).toBeFocused()
    await page.keyboard.type('sk-wrong-0000')
    await page.keyboard.press('Enter')
    await expect(refused).toBeVisible()
    expect(await keyFile(data)).toEqual(before)

    // Remove appears under the pointer after the first click
    await section(page).getByRole('button', { name: 'Cancel' }).dblclick()
    await expect(section(page).getByRole('button', { name: 'Remove' })).toBeVisible()
    await expect(savedKey(page)).toHaveText('Key that ends in 4f9c')
    await expect(refused).toBeHidden()
    expect(await keyFile(data)).toEqual(before)

    await section(page).getByRole('button', { name: 'Replace' }).click()
    await expect(section(page).getByLabel('API key')).toHaveValue('')
    await section(page).getByLabel('API key').fill(OTHER_KEY)
    await section(page).getByRole('button', { name: 'Save' }).click()
    await expect(savedKey(page)).toHaveText('Key that ends in 77aa')
  }))

test('the focus goes to what takes the place of a control, and stays during a check', () =>
  withProvider(async ({ provider, page }) => {
    const key = section(page).getByLabel('API key')
    const button = (name: string) => section(page).getByRole('button', { name })

    // A form that appears takes no focus
    await choose(page, 'Custom')
    await expect(section(page).getByRole('radio', { name: 'Custom' })).toBeFocused()

    const release = provider.hold()

    await section(page).getByLabel('Base URL').fill(provider.url)
    await key.fill(KEY)
    await key.press('Enter')
    await expect(button('Checking…')).toBeVisible()
    await expect(key).toBeFocused()
    // Nor does it send the key twice
    await page.keyboard.press('Enter')
    release()
    await expect(button('Replace')).toBeFocused()
    // The check of the key, then the list of models
    await expect.poll(() => provider.requests.length).toBe(2)

    await page.keyboard.press('Enter')
    await expect(key).toBeFocused()
    await button('Cancel').click()
    await expect(button('Replace')).toBeFocused()
    await button('Remove').click()
    await expect(key).toBeFocused()
  }))

test('keys that cannot be read leave the rest of the app working, and can be read again', () =>
  withProvider(async ({ data, relaunch }) => {
    await mkdir(join(data, 'keys.json'))

    const page = await relaunch()

    await expect(page.getByText('Dogear cannot read its saved keys.')).toBeVisible()
    await openSettings(page)
    await choose(page, 'OpenAI')
    await expect(section(page).getByRole('radio', { name: 'OpenAI' })).toBeChecked()
    await expect(section(page).getByLabel('API key')).toBeHidden()

    const tryAgain = section(page).getByRole('button', { name: 'Try again' })

    await tryAgain.click()
    await expect(tryAgain).toBeVisible()

    await rm(join(data, 'keys.json'), { recursive: true })
    await tryAgain.click()
    await expect(section(page).getByLabel('API key')).toBeEditable()
    await expect(tryAgain).toBeHidden()
  }))

test('a slow removal does not end the check of the key that replaces it', () =>
  withProvider(async ({ app, provider, page }) => {
    await choose(page, 'Custom')
    await saveCustom(page, provider.url, KEY)
    await expect(savedKey(page)).toHaveText('Key that ends in 4f9c')

    // Main removes the key when `finishRemoval` is called.
    await app().evaluate(({ ipcMain }) => {
      type Handler = (...args: unknown[]) => unknown

      const { _invokeHandlers: handlers } = ipcMain as unknown as {
        _invokeHandlers: Map<string, Handler>
      }

      const remove = handlers.get('keys:remove')!

      const gate = new Promise<void>((resolve) =>
        Object.assign(globalThis, { finishRemoval: resolve }),
      )

      handlers.set('keys:remove', async (...args) => {
        await gate

        return remove(...args)
      })
    })

    const button = (name: string) => section(page).getByRole('button', { name })
    const release = provider.hold()

    await button('Remove').click()
    await button('Replace').click()
    await section(page).getByLabel('API key').fill(OTHER_KEY)
    await button('Save').click()
    await expect(button('Checking…')).toBeVisible()

    await app().evaluate(() =>
      (globalThis as unknown as { finishRemoval: () => void }).finishRemoval(),
    )

    // The answer to this comes after the answer to the removal
    await expect.poll(() => page.evaluate(() => window.dogear.listKeys())).toEqual({})
    await expect(button('Checking…')).toBeVisible()
    await expect(section(page).getByLabel('API key')).not.toBeEditable()

    release()
    await expect(savedKey(page)).toHaveText('Key that ends in 77aa')
  }))

test('a key that cannot be checked is saved and says so', () =>
  withProvider(async ({ page }) => {
    const offline = await startProvider()

    await offline.stop()
    await choose(page, 'Custom')
    await saveCustom(page, offline.url, KEY)

    await expect(savedKey(page)).toHaveText('Key that ends in 4f9c')

    await expect(section(page).getByRole('status')).toHaveText(
      'The key is saved, but it could not be checked.',
    )
  }))

test('a computer that cannot encrypt saves nothing and asks no provider', () =>
  withProvider(async ({ app, data, provider, page }) => {
    await app().evaluate(({ safeStorage }) => {
      safeStorage.encryptStringAsync = () => Promise.reject(new Error('No key in the Keychain.'))
    })

    await choose(page, 'Custom')
    await saveCustom(page, provider.url, KEY)

    await expect(section(page).getByRole('alert')).toHaveText(
      'This computer cannot encrypt the key, so Dogear did not save it.',
    )

    expect(provider.requests).toEqual([])
    expect(await readdir(data)).not.toContain('keys.json')
  }))

test('a new URL asks for the key again, and the saved key never goes there', () =>
  withProvider(async ({ data, provider, page }) => {
    const other = await startProvider([OTHER_KEY])

    try {
      await choose(page, 'Custom')
      await saveCustom(page, provider.url, KEY)
      await expect(savedKey(page)).toBeVisible()

      const before = await keyFile(data)

      await section(page).getByLabel('Base URL').fill(other.url)
      await expect(savedKey(page)).toBeHidden()
      await expect(section(page).getByText('Paste the key for the new URL.')).toBeVisible()

      await section(page).getByRole('button', { name: 'Save' }).click()
      await expect(section(page).getByText('Paste the whole key.')).toBeVisible()
      expect(other.requests).toEqual([])
      expect(await keyFile(data)).toEqual(before)

      await section(page).getByRole('button', { name: 'Cancel' }).click()
      await expect(section(page).getByLabel('Base URL')).toHaveValue(provider.url)
      await expect(savedKey(page)).toHaveText('Key that ends in 4f9c')

      await saveCustom(page, other.url, OTHER_KEY)
      await expect(savedKey(page)).toHaveText('Key that ends in 77aa')
      expect((await keyFile(data)).custom.baseUrl).toBe(other.url)

      const request = `GET /v1/models Bearer ${OTHER_KEY}`

      await expect.poll(() => other.requests).toEqual([request, request])
    } finally {
      await other.stop()
    }
  }))

test('a URL that is not safe for a key is refused before anything is sent', () =>
  withProvider(async ({ data, provider, page }) => {
    await choose(page, 'Custom')
    await saveCustom(page, 'http://example.com/v1', KEY)
    await expect(section(page).getByText('works only for this computer')).toBeVisible()
    await expect(section(page).getByLabel('Base URL')).toHaveAttribute('aria-invalid', 'true')

    expect(provider.requests).toEqual([])
    expect(await readdir(data)).not.toContain('keys.json')
  }))

test('a save that ends after another provider is chosen stays with its own', () =>
  withProvider(async ({ provider, page }) => {
    const release = provider.hold()

    await choose(page, 'Custom')
    await saveCustom(page, provider.url, 'sk-wrong-0000')
    await expect(section(page).getByRole('button', { name: 'Checking…' })).toBeDisabled()
    await expect(section(page).getByLabel('API key')).not.toBeEditable()
    await expect(section(page).getByLabel('Base URL')).not.toBeEditable()

    await choose(page, 'OpenAI')
    await expect(section(page).getByLabel('API key')).toBeEditable()
    await expect(section(page).getByLabel('API key')).toHaveValue('')

    await choose(page, 'Custom')
    await expect(section(page).getByRole('button', { name: 'Checking…' })).toBeDisabled()

    await choose(page, 'OpenAI')
    release()
    await expect.poll(() => provider.requests.length).toBe(1)
    await expect(section(page).getByRole('alert')).toBeHidden()

    await choose(page, 'Custom')
    await expect(section(page).getByRole('alert')).toContainText('refused this key')
    await expect(section(page).getByLabel('API key')).toHaveValue('')

    // A click on the chosen provider keeps it
    await choose(page, 'Custom')
    await expect(section(page).getByRole('radio', { name: 'Custom' })).toBeChecked()
  }))

test('the list has the newest model first, and a model found by a search survives a restart', () =>
  withProvider(async ({ data, provider, page, relaunch }) => {
    await choose(page, 'Custom')
    await expect(modelButton(page)).toBeHidden()
    await saveCustom(page, provider.url, KEY)

    await expect(modelButton(page)).toHaveText(/Choose a model/)
    await openModels(page)

    await expect(modelRows(page)).toHaveText([
      /morph\/morph-v3-fast/,
      /openai\/gpt-6\.1-sol/,
      /openai\/gpt-6\.1/,
      /anthropic\/claude-haiku-5\.5/,
    ])

    // A maker without a logo shows its initials
    await expect(modelRows(page).first().locator('svg text')).toHaveText('Mo')
    await expect(modelRows(page).nth(1).locator('svg text')).toHaveCount(0)

    await page.keyboard.type('haiku')
    await expect(modelRows(page).first()).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Enter')

    await expect(modelList(page)).toBeHidden()
    await expect(modelButton(page)).toContainText('anthropic/claude-haiku-5.5')
    await expect(modelButton(page)).toBeFocused()

    const choices = { custom: { model: 'anthropic/claude-haiku-5.5', effort: null } }

    await expect.poll(() => storedChoices(data)).toEqual(choices)

    const restarted = await relaunch()

    await openSettings(restarted)
    await expect(modelButton(restarted)).toContainText('anthropic/claude-haiku-5.5')
    await openModels(restarted)

    await expect(modelRows(restarted).filter({ hasText: 'in use' })).toHaveText(
      /anthropic\/claude-haiku-5\.5/,
    )
  }))

test('an ID that is not in the list can be typed, and a whole ID picks its own model', () =>
  withProvider(async ({ data, provider, page }) => {
    await choose(page, 'Custom')
    await saveCustom(page, provider.url, KEY)

    await openModels(page)
    await page.keyboard.type('not an id')
    await expect(modelList(page).getByText('No models found.')).toBeVisible()
    await expect(modelRows(page)).toHaveCount(0)

    // The newer gpt-6.1-sol matches too
    await modelList(page).getByRole('combobox').fill('openai/gpt-6.1')
    await expect(modelRows(page)).toHaveCount(2)
    await page.keyboard.press('Enter')

    await expect
      .poll(() => storedChoices(data))
      .toEqual({ custom: { model: 'openai/gpt-6.1', effort: null } })

    const long = `llama-${'x'.repeat(194)}`
    const width = (await modelButton(page).boundingBox())?.width

    await openModels(page)
    await modelList(page).getByRole('combobox').fill(long)
    await expect(modelRows(page)).toHaveText([`Use "${long}"`])
    expect(await modelList(page).evaluate((list) => list.scrollWidth - list.clientWidth)).toBe(0)
    await modelRows(page).click()

    await expect(modelButton(page)).toContainText(long)
    expect((await modelButton(page).boundingBox())?.width).toBe(width)
    await expect.poll(() => storedChoices(data)).toEqual({ custom: { model: long, effort: null } })
  }))

test('a list that cannot load says why, still takes an ID, and loads on another try', () =>
  withProvider(async ({ provider, page }) => {
    provider.state.answer = null

    await choose(page, 'Custom')
    await saveCustom(page, provider.url, KEY)
    await openModels(page)

    const failure = modelList(page).getByRole('alert')
    const { host } = new URL(provider.url)

    await expect(failure).toHaveText(`${host} did not answer with a list of models.`)
    await page.keyboard.type('llama-4')
    await expect(modelRows(page)).toHaveText(['Use "llama-4"'])
    await page.keyboard.press('Enter')
    await expect(modelButton(page)).toContainText('llama-4')

    await openModels(page)
    await expect(failure).toBeVisible()

    const release = provider.hold()

    provider.state.answer = { data: MODELS }
    await page.keyboard.press('Tab')
    await expect(modelList(page).getByRole('button', { name: 'Try again' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(modelList(page).getByRole('status')).toHaveText('Loading models…')
    await expect(failure).toBeHidden()

    release()
    await expect(modelRows(page)).toHaveCount(4)

    // The focus is back in the search
    await page.keyboard.type('haiku')
    await page.keyboard.press('Enter')
    await expect(modelButton(page)).toContainText('anthropic/claude-haiku-5.5')
  }))

test('a new key has a model already, and each provider keeps its own', () =>
  withProvider(async ({ app, data, provider, page }) => {
    await answerProviders(app(), ['gpt-6-luna', 'gpt-6.1-sol'])

    await choose(page, 'OpenAI')
    await section(page).getByLabel('API key').fill(KEY)
    await section(page).getByRole('button', { name: 'Save' }).click()
    await expect(modelButton(page)).toContainText('gpt-6-luna')
    expect(storedChoices(data)).toEqual({})

    await openModels(page)
    await page.keyboard.type('sol')
    await page.keyboard.press('Enter')
    await expect(modelButton(page)).toContainText('gpt-6.1-sol')

    await choose(page, 'Custom')
    await saveCustom(page, provider.url, KEY)
    await openModels(page)
    await page.keyboard.type('haiku')
    await page.keyboard.press('Enter')
    await expect(modelButton(page)).toContainText('anthropic/claude-haiku-5.5')

    await choose(page, 'OpenAI')
    await expect(modelButton(page)).toContainText('gpt-6.1-sol')
    await choose(page, 'Custom')
    await expect(modelButton(page)).toContainText('anthropic/claude-haiku-5.5')

    await expect
      .poll(() => storedChoices(data))
      .toEqual({
        openai: { model: 'gpt-6.1-sol', effort: 'none' },
        custom: { model: 'anthropic/claude-haiku-5.5', effort: null },
      })
  }))

test('a list that arrives late never shows for another provider or address', () =>
  withProvider(async ({ app, provider, page }) => {
    const other = await startProvider([OTHER_KEY])

    try {
      await answerProviders(app(), ['gpt-6-luna'])
      other.state.answer = { data: [{ id: 'other-model' }] }

      await choose(page, 'OpenAI')
      await section(page).getByLabel('API key').fill(KEY)
      await section(page).getByRole('button', { name: 'Save' }).click()
      await expect(savedKey(page)).toBeVisible()

      provider.state.answer = null
      await choose(page, 'Custom')
      await saveCustom(page, provider.url, KEY)
      await openModels(page)

      const release = provider.hold()
      const lateAnswer = await followNextAnswer(app(), page)

      provider.state.answer = { data: MODELS }
      await modelList(page).getByRole('button', { name: 'Try again' }).click()
      await expect(modelList(page).getByRole('status')).toBeVisible()
      await page.keyboard.press('Escape')

      await choose(page, 'OpenAI')
      await openModels(page)
      await expect(modelRows(page)).toHaveText([/gpt-6-luna/])
      await page.keyboard.press('Escape')

      await choose(page, 'Custom')
      await saveCustom(page, other.url, OTHER_KEY)
      await expect(savedKey(page)).toHaveText('Key that ends in 77aa')
      await openModels(page)
      await expect(modelRows(page)).toHaveText([/other-model/])

      // The list that was on its way ends now
      release()
      await lateAnswer()
      await expect(modelRows(page)).toHaveText([/other-model/])
    } finally {
      await other.stop()
    }
  }))

test('a list goes on loading after the reader leaves Settings, and is asked for once', () =>
  withProvider(async ({ provider, page }) => {
    provider.state.answer = null

    await choose(page, 'Custom')
    await saveCustom(page, provider.url, KEY)
    await openModels(page)
    await expect(modelList(page).getByRole('alert')).toBeVisible()

    const before = provider.requests.length
    const release = provider.hold()

    provider.state.answer = { data: MODELS }
    await modelList(page).getByRole('button', { name: 'Try again' }).click()
    await expect.poll(() => provider.requests.length).toBe(before + 1)
    await page.keyboard.press('Escape')

    await page.getByRole('button', { name: 'Library', exact: true }).click()
    await openSettings(page)
    await openModels(page)
    await expect(modelList(page).getByRole('status')).toBeVisible()

    release()
    await expect(modelRows(page)).toHaveCount(4)
    expect(provider.requests).toHaveLength(before + 1)
  }))

test('a save goes on after the reader leaves Settings or chooses another provider', () =>
  withProvider(async ({ provider, page }) => {
    const releaseFirst = provider.hold()

    await choose(page, 'Custom')
    await saveCustom(page, provider.url, KEY)
    await choose(page, 'OpenAI')
    await choose(page, 'Custom')
    await expect(section(page).getByRole('button', { name: 'Checking…' })).toBeDisabled()
    releaseFirst()
    await expect(savedKey(page)).toHaveText('Key that ends in 4f9c')
    await expect(section(page).getByLabel('Base URL')).toHaveValue(provider.url)

    const releaseSecond = provider.hold()

    await section(page).getByRole('button', { name: 'Replace' }).click()
    await section(page).getByLabel('API key').fill(OTHER_KEY)
    await section(page).getByRole('button', { name: 'Save' }).click()
    await page.getByRole('button', { name: 'Library', exact: true }).click()
    await openSettings(page)
    await expect(section(page).getByRole('button', { name: 'Checking…' })).toBeDisabled()
    await expect(section(page).getByRole('button', { name: 'Remove' })).toBeHidden()
    releaseSecond()
    await expect(savedKey(page)).toHaveText('Key that ends in 77aa')

    const releaseThird = provider.hold()

    await section(page).getByRole('button', { name: 'Replace' }).click()
    await section(page).getByLabel('API key').fill('sk-wrong-0000')
    await section(page).getByRole('button', { name: 'Save' }).click()
    await page.getByRole('button', { name: 'Library', exact: true }).click()
    await openSettings(page)
    releaseThird()
    await expect(section(page).getByRole('alert')).toContainText('refused this key')

    // Typing hides the refusal and keeps the form open
    await section(page).getByLabel('API key').fill('sk')
    await expect(section(page).getByRole('alert')).toBeHidden()
    await expect(section(page).getByLabel('API key')).toHaveValue('sk')
    await section(page).getByRole('button', { name: 'Cancel' }).click()
    await expect(savedKey(page)).toHaveText('Key that ends in 77aa')
  }))

test('the key is in no file and in no answer from main', () =>
  withProvider(async ({ app, data, provider, page }) => {
    // Every answer passes through Electron's table of handlers, and so do the rejected ones.
    await app().evaluate(({ ipcMain }) => {
      type Handler = (...input: unknown[]) => unknown

      const { _invokeHandlers: handlers } = ipcMain as unknown as {
        _invokeHandlers: Map<string, Handler>
      }

      const answers: string[] = []

      Object.assign(globalThis, { answers })

      for (const [channel, handler] of handlers)
        handlers.set(channel, async (...input) => {
          try {
            const answer = await handler(...input)

            answers.push(`${channel} ${JSON.stringify(answer)}`)

            return answer
          } catch (error) {
            answers.push(`${channel} ${String(error)}`)

            throw error
          }
        })
    })

    await choose(page, 'Custom')
    await saveCustom(page, provider.url, KEY)
    await expect(savedKey(page)).toBeVisible()

    // The form never sends these, so they go to main directly
    const rejected = await page.evaluate(
      (key) =>
        Promise.all(
          [
            { provider: 'openai', key: `${key} with spaces` },
            { provider: 'custom', baseUrl: `https://example.com?key=${key}`, key },
          ].map((input) =>
            window.dogear.saveKey(input as never).then(
              () => 'saved',
              (error) => String(error),
            ),
          ),
        ),
      KEY,
    )

    for (const error of rejected) {
      expect(error).toContain('keys:save')
      expect(error).not.toContain(KEY)
    }

    // The window lists the keys when it loads
    await page.reload()
    await openSettings(page)
    await expect(savedKey(page)).toBeVisible()

    const answers = await app().evaluate(
      () => (globalThis as unknown as { answers: string[] }).answers,
    )

    const channels = answers.map((answer) => answer.split(' ')[0])

    expect(channels.filter((channel) => channel === 'keys:save')).toHaveLength(3)
    expect(channels).toContain('keys:list')
    expect(channels).toContain('models:list')
    expect(channels).toContain('settings:save')
    expect(answers.join('\n')).not.toContain(KEY)

    const files = await readdir(data, { recursive: true, withFileTypes: true })
    const read: string[] = []

    for (const file of files.filter((entry) => entry.isFile())) {
      const bytes = await readFile(join(file.parentPath, file.name)).catch(() => Buffer.alloc(0))

      read.push(file.name)
      expect(bytes.includes(KEY), file.name).toBe(false)
    }

    expect(read).toEqual(expect.arrayContaining(['dogear.db', 'keys.json']))

    expect(
      queryDb<{ value: string }>(data, 'SELECT value FROM settings').map(
        ({ value }) => JSON.parse(value).translation,
      ),
    ).toEqual([{ language: null, provider: 'custom', choices: {} }])
  }))

test('every provider has a clear icon in the light and dark app themes', () =>
  withProvider(async ({ provider, page }) => {
    await useAppColorScheme(page)
    await choose(page, 'Custom')
    await saveCustom(page, provider.url, KEY)
    await openModels(page)
    await page.keyboard.type('haiku')
    await page.keyboard.press('Enter')
    await expect(modelButton(page)).toContainText('anthropic/claude-haiku-5.5')

    for (const theme of ['Light', 'Dark']) {
      await page.getByRole('button', { name: 'Appearance' }).click()
      await page.getByRole('radio', { name: theme, exact: true }).click()
      await page.keyboard.press('Escape')
      await expect(page.locator('[aria-label="Appearance settings"]')).toBeHidden()

      const background = await elementRgb(page.locator('body'), 'backgroundColor')
      const icons = section(page).getByRole('radio').locator('svg')

      expect(background[0] > 128).toBe(theme === 'Light')
      await expect(icons).toHaveCount(6)

      for (const icon of await icons.all())
        expect(rgbDistance(await elementRgb(icon, 'color'), background)).toBeGreaterThan(120)

      await section(page).screenshot({
        path: `tests/e2e/screenshots/translation-${theme.toLowerCase()}.png`,
      })

      await openModels(page)
      await expect(modelRows(page)).toHaveCount(4)

      const panel = await elementRgb(modelList(page), 'backgroundColor')

      for (const row of await modelRows(page).all())
        expect(
          rgbDistance(await elementRgb(row.locator('svg').last(), 'color'), panel),
        ).toBeGreaterThan(120)

      await modelList(page).screenshot({
        path: `tests/e2e/screenshots/translation-models-${theme.toLowerCase()}.png`,
      })

      await page.keyboard.press('Escape')
      await expect(modelList(page)).toBeHidden()
    }
  }))
