import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ApiKeySchema, BaseUrlSchema, SaveKeySchema, type KeyedProviderId } from '@shared/contracts'
import { checkKey, type KeyCheck } from '@main/translation/checkKey'
import { KeyStore, type Cipher } from '@main/translation/keys'
import { saveKey } from '@main/translation/saveKey'

const KEY = 'sk-secret-4f9c'
const openai = { provider: 'openai' as const, baseUrl: 'https://api.openai.com/v1', key: KEY }

const groq = {
  provider: 'custom' as const,
  baseUrl: 'https://api.groq.com/openai/v1',
  key: 'gsk-other-77aa',
}

let folder: string
let file: string

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'dogear-keys-'))
  file = join(folder, 'keys.json')
})

afterEach(() => rm(folder, { recursive: true, force: true }))

// Hides the text from a search of the file, and refuses a text that it did not make.
function testCipher(available = true): Cipher {
  return {
    isAvailable: async () => available,
    async encrypt(text) {
      if (!available) throw new Error('No encryption.')

      const pad = randomBytes(1)[0] | 1

      return Buffer.from([0x76, pad, ...Buffer.from(text).map((byte) => byte ^ pad)])
    },
    async decrypt(sealed) {
      if (!available || sealed[0] !== 0x76) throw new Error('Cannot decrypt.')

      return sealed
        .subarray(2)
        .map((byte) => byte ^ sealed[1])
        .toString()
    },
  }
}

const open = (cipher = testCipher()): KeyStore => new KeyStore(folder, cipher)
const stored = async () => JSON.parse(await readFile(file, 'utf8'))

// Schemas

test('a base URL is https, or http on this computer, and loses its trailing slash', () => {
  const valid = {
    'https://api.groq.com/openai/v1': 'https://api.groq.com/openai/v1',
    '  https://API.groq.com/openai/v1//  ': 'https://api.groq.com/openai/v1',
    'https://example.com/': 'https://example.com',
    'http://localhost:1234/v1/': 'http://localhost:1234/v1',
    'http://127.0.0.1:1234': 'http://127.0.0.1:1234',
    'http://[::1]:1234/v1': 'http://[::1]:1234/v1',
  }

  for (const [text, address] of Object.entries(valid))
    expect(BaseUrlSchema.parse(text), text).toBe(address)
})

test('a base URL that could leak the key or go elsewhere is refused', () => {
  for (const text of [
    '',
    'api.groq.com/openai/v1',
    'ftp://example.com',
    'file:///etc/passwd',
    'http://example.com/v1',
    'http://192.168.1.20:1234',
    'http://localhost.example.com',
    'http://127.0.0.1.example.com',
    'https://user@example.com',
    'https://:password@example.com',
    'https://example.com/v1?key=1',
    'https://example.com/v1#part',
    `https://example.com/${'a'.repeat(2048)}`,
  ])
    expect(BaseUrlSchema.safeParse(text).success, text).toBe(false)
})

test('a key is trimmed and can only hold what a header can', () => {
  expect(ApiKeySchema.parse(` ${KEY}\n`)).toBe(KEY)
  expect(ApiKeySchema.parse('a'.repeat(512))).toHaveLength(512)

  for (const text of [
    '',
    'short-1',
    'a'.repeat(513),
    'sk-two words',
    'sk-line\nbreak',
    'sk-clavé-1',
  ])
    expect(ApiKeySchema.safeParse(text).success, text).toBe(false)
})

test('only Custom takes a base URL, and Local takes no key', () => {
  const { baseUrl, key } = groq

  expect(SaveKeySchema.parse({ provider: 'custom', baseUrl, key })).toEqual(groq)
  expect(SaveKeySchema.parse({ provider: 'openai', key })).toEqual({ provider: 'openai', key })

  for (const input of [
    { provider: 'custom', key },
    { provider: 'openai', baseUrl, key },
    { provider: 'local', key },
    { provider: 'groq', key },
    { key },
  ])
    expect(SaveKeySchema.safeParse(input).success).toBe(false)
})

test('a validation error never quotes the key', () => {
  const secret = 'sk-secret with-a-space'

  for (const input of [
    { provider: 'openai', key: secret },
    { provider: 'openai', baseUrl: 'https://example.com', key: secret },
    { provider: 'custom', baseUrl: `https://example.com?key=${secret}`, key: [secret] },
    { provider: secret, key: secret },
    { provider: 'openai', key: { secret } },
    secret,
  ]) {
    const { error } = SaveKeySchema.safeParse(input)

    expect(error).toBeDefined()
    expect(String(error) + JSON.stringify(error)).not.toContain('sk-secret')
  }
})

// Key store

test('a saved key is still there after a restart, in a file that only its owner can read', async () => {
  expect(await open().save(openai)).toEqual({
    openai: { lastFour: '4f9c', baseUrl: 'https://api.openai.com/v1' },
  })

  const restarted = open()

  expect(await restarted.list()).toEqual({
    openai: { lastFour: '4f9c', baseUrl: 'https://api.openai.com/v1' },
  })

  expect(await restarted.read('openai')).toEqual(openai)
  expect(await restarted.read('anthropic')).toBeNull()

  // Windows has no owner mode. There the user's profile folder keeps other accounts out.
  if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o600)

  expect(await readFile(file, 'utf8')).not.toContain('sk-secret')
  expect(await readdir(folder)).toEqual(['keys.json'])
})

test('a new key replaces the old one, and removing a key leaves the others', async () => {
  const store = open()

  await store.save(openai)
  await store.save(groq)
  await store.save({ ...openai, key: 'sk-newer-0001' })
  expect((await store.read('openai'))?.key).toBe('sk-newer-0001')

  expect(Object.keys(await store.remove('openai'))).toEqual(['custom'])
  expect(Object.keys(await store.remove('openai'))).toEqual(['custom'])
  expect(Object.keys(await stored())).toEqual(['custom'])
  expect(await store.read('openai')).toBeNull()
  expect(await store.read('custom')).toEqual(groq)
})

test('changes that start together are all kept', async () => {
  const store = open()
  const providers: KeyedProviderId[] = ['gateway', 'openrouter', 'openai', 'anthropic', 'custom']

  await store.save(groq)

  await Promise.all([
    ...providers.slice(0, 4).map((provider) => store.save({ ...openai, provider })),
    store.remove('custom'),
  ])

  expect(Object.keys(await open().list()).sort()).toEqual(providers.slice(0, 4).sort())
})

test('a damaged entry does not hide or break the others', async () => {
  const store = open()

  await store.save(openai)
  await store.save(groq)

  const entries = await stored()

  await writeFile(
    file,
    JSON.stringify({ ...entries, openai: { sealed: 7 }, gateway: null, unknown: entries.openai }),
  )

  expect(Object.keys(await store.list())).toEqual(['custom'])
  expect(await store.read('openai')).toBeNull()
  expect(await store.read('custom')).toEqual(groq)
  expect(Object.keys(await store.save(openai)).sort()).toEqual(['custom', 'openai'])
})

test('a damaged file counts as empty and takes a new key', async () => {
  for (const text of ['', 'not json', 'null', '[]', '"text"', '7']) {
    await writeFile(file, text)
    expect(await open().list(), text).toEqual({})
    expect(await open().read('openai'), text).toBeNull()
  }

  await open().save(openai)
  expect(await open().read('openai')).toEqual(openai)
})

test('a key that does not decrypt is not usable', async () => {
  await open().save(openai)

  const { openai: entry } = await stored()

  await writeFile(file, JSON.stringify({ openai: { ...entry, sealed: 'bm90IHNlYWxlZA==' } }))
  expect(await open().read('openai')).toBeNull()
})

test('a key never works for another provider or another address than it was saved for', async () => {
  await open().save(openai)

  const { openai: entry } = await stored()

  await writeFile(
    file,
    JSON.stringify({ openai: { ...entry, baseUrl: 'https://evil.example' }, custom: entry }),
  )

  expect(await open().read('custom')).toBeNull()
  expect(await open().read('openai')).toEqual(openai)
})

test('a save that cannot write its file keeps the old key and names no path', async () => {
  await open().save(openai)

  // A folder with the name of the temporary file makes the write fail
  await mkdir(`${file}.tmp`)

  const error = await open()
    .save({ ...openai, key: 'sk-newer-0001' })
    .catch((reason: unknown) => reason)

  expect(error).toBeInstanceOf(Error)
  expect(String(error)).not.toContain(folder)
  expect(await open().read('openai')).toEqual(openai)
})

// Key check

interface Received {
  method: string | undefined
  url: string | undefined
  headers: IncomingHttpHeaders
}

// Answers each request with `status`, from a real server, and records what reached it.
async function withServer(
  status: number,
  run: (address: string, received: Received[]) => Promise<void>,
): Promise<void> {
  const received: Received[] = []

  const server = createServer(({ method, url, headers }, response) => {
    received.push({ method, url, headers })
    response.writeHead(status, { location: '/elsewhere' }).end('{}')
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, received)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

test('each provider is asked at its own path, with its own header', () =>
  withServer(200, async (address, received) => {
    for (const provider of ['gateway', 'openrouter', 'openai', 'anthropic', 'custom'] as const)
      expect(await checkKey(provider, address, KEY)).toBe('accepted')

    const bearer = { authorization: `Bearer ${KEY}` }

    expect(received).toMatchObject([
      { method: 'GET', url: '/v1/credits', headers: bearer },
      { method: 'GET', url: '/v1/key', headers: bearer },
      { method: 'GET', url: '/v1/models', headers: bearer },
      {
        method: 'GET',
        url: '/v1/models',
        headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01' },
      },
      { method: 'GET', url: '/v1/models', headers: bearer },
    ])

    expect(received[3].headers.authorization).toBeUndefined()
  }))

test('only 401 and 403 refuse a key, and a redirect is not followed', async () => {
  const results: Record<number, KeyCheck> = {
    200: 'accepted',
    401: 'refused',
    403: 'refused',
    302: 'unchecked',
    307: 'unchecked',
    400: 'unchecked',
    404: 'unchecked',
    429: 'unchecked',
    500: 'unchecked',
  }

  for (const [status, result] of Object.entries(results))
    await withServer(Number(status), async (address, received) => {
      expect(await checkKey('custom', address, KEY), status).toBe(result)
      expect(received, status).toHaveLength(1)
    })
})

test('a key stays refused when the connection breaks after the status', async () => {
  const body = new ReadableStream({ cancel: () => Promise.reject(new Error('reset')) })

  vi.stubGlobal('fetch', async () => new Response(body, { status: 401 }))

  try {
    expect(await checkKey('custom', groq.baseUrl, KEY)).toBe('refused')
  } finally {
    vi.unstubAllGlobals()
  }
})

test('a provider that cannot be reached leaves the key unchecked', async () => {
  let closed = ''

  await withServer(200, async (address) => void (closed = address))
  expect(await checkKey('custom', closed, KEY)).toBe('unchecked')
})

// Saving

test('a fixed provider is asked at its own address, and an accepted key is saved', async () => {
  const keys = open()
  const asked: string[] = []

  const result = await saveKey(
    { provider: 'openai', key: KEY },
    {
      cipher: testCipher(),
      keys,
      check: async (...input) => {
        asked.push(input.join(' '))

        return 'accepted'
      },
    },
  )

  expect(asked).toEqual([`openai https://api.openai.com/v1 ${KEY}`])

  expect(result).toEqual({
    status: 'saved',
    checked: true,
    keys: { openai: { lastFour: '4f9c', baseUrl: 'https://api.openai.com/v1' } },
  })

  expect(await keys.read('openai')).toEqual(openai)
})

test('an unchecked key is saved and says so, and a refused one leaves the earlier key', async () => {
  const keys = open()
  const cipher = testCipher()

  expect(await saveKey(groq, { cipher, keys, check: async () => 'unchecked' })).toMatchObject({
    status: 'saved',
    checked: false,
  })

  expect(
    await saveKey(
      { ...groq, key: 'gsk-wrong-0000' },
      { cipher, keys, check: async () => 'refused' },
    ),
  ).toEqual({ status: 'refused' })

  expect(await keys.read('custom')).toEqual(groq)
})

test('a payload that is not valid is refused without quoting it', async () => {
  const error = await saveKey(
    { provider: 'openai', key: KEY, [KEY]: true },
    { cipher: testCipher(), keys: open(), check: async () => 'accepted' },
  ).catch((reason: unknown) => reason)

  expect(error).toBeInstanceOf(Error)
  expect(String(error)).not.toContain(KEY)
  expect(await readdir(folder)).toEqual([])
})

test('without encryption nothing is sent or saved', async () => {
  const cipher = testCipher(false)
  let requests = 0

  const result = await saveKey(groq, {
    cipher,
    keys: open(cipher),
    check: async () => {
      requests++

      return 'accepted'
    },
  })

  expect(result).toEqual({ status: 'unavailable' })
  expect(requests).toBe(0)
  expect(await readdir(folder)).toEqual([])
})
