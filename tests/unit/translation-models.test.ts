import { readFile } from 'node:fs/promises'
import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test } from 'vitest'
import {
  EffortSchema,
  SettingsSchema,
  TranslationSettingsSchema,
  type ModelInfo,
  type ProviderId,
} from '@shared/contracts'
import { modelInForce } from '@shared/providers'
import type { Credential } from '@main/translation/keys'
import {
  gatewayEffort,
  lowestEffort,
  ModelLists,
  openrouterEffort,
  parseModels,
} from '@main/translation/models'

const KEY = 'sk-secret-4f9c'

// Shortened answers of the two public catalogs on 2026-12-13, and answers in the shape that the API
// references of OpenAI and Anthropic give. Each one has an entry that cannot be read.
const recorded = async (provider: ProviderId): Promise<unknown> =>
  JSON.parse(
    await readFile(new URL(`../fixtures/models/${provider}.json`, import.meta.url), 'utf8'),
  )

const model = (id: string, more: Partial<ModelInfo> = {}): ModelInfo => ({
  id,
  name: id,
  maker: null,
  inputPrice: null,
  outputPrice: null,
  effort: null,
  releasedAt: null,
  ...more,
})

// Reasoning effort

test('the lowest effort ignores the order and the values outside the ranking', () => {
  expect(lowestEffort(['max', 'high', 'low'])).toBe('low')
  expect(lowestEffort(['low', 'medium', 'none'])).toBe('none')
  expect(lowestEffort(['high', 'minimal'])).toBe('minimal')
  expect(lowestEffort(['xhigh', 'max'])).toBe('xhigh')
  expect(lowestEffort(['instant', 'medium'])).toBe('medium')

  for (const values of [['instant'], [], null, undefined, 'low', [7, null]])
    expect(lowestEffort(values)).toBeNull()

  for (const effort of EffortSchema.options) expect(lowestEffort([effort])).toBe(effort)
})

test('the gateway takes the lowest effort, or none when there is only a toggle', () => {
  const toggle = { type: 'toggle' }
  const budget = { type: 'budget_tokens', min: 1024 }

  expect(gatewayEffort([toggle, { type: 'effort', values: ['none', 'low'] }])).toBe('none')
  expect(gatewayEffort([toggle, { type: 'effort', values: ['low', 'medium'] }])).toBe('low')
  expect(gatewayEffort([{ type: 'effort', values: ['xhigh', 'high'] }, budget])).toBe('high')
  expect(gatewayEffort([toggle])).toBe('none')
  expect(gatewayEffort([toggle, budget])).toBe('none')
  expect(gatewayEffort([budget])).toBeNull()

  for (const options of [[], undefined, null, 'toggle', [null]])
    expect(gatewayEffort(options)).toBeNull()
})

test('OpenRouter takes the lowest effort, or turns reasoning off unless it is mandatory', () => {
  expect(openrouterEffort({ supported_efforts: ['max', 'low'], mandatory: true })).toBe('low')
  expect(openrouterEffort({ supported_efforts: ['high', 'none'], mandatory: false })).toBe('none')
  expect(openrouterEffort({ mandatory: false })).toBe('none')
  expect(openrouterEffort({ supported_efforts: null })).toBe('none')
  expect(openrouterEffort({ supported_efforts: [], mandatory: true })).toBeNull()
  expect(openrouterEffort({ mandatory: true })).toBeNull()

  for (const reasoning of [undefined, null, 'on']) expect(openrouterEffort(reasoning)).toBeNull()
})

// Answers

test('the gateway lists language models with their price, without batch versions', async () => {
  const models = parseModels('gateway', await recorded('gateway'))

  expect(models?.map(({ id, effort }) => [id, effort])).toEqual([
    ['inception/mercury-3', 'low'],
    ['callstack/apex', 'none'],
    ['anthropic/claude-haiku-5.5', 'none'],
    ['sakana/fugu-max', 'high'],
    ['alibaba/qwen3-coder-30b-a3b', null],
    ['alibaba/qwen-3-14b', 'none'],
  ])

  expect(models?.[2]).toEqual({
    id: 'anthropic/claude-haiku-5.5',
    name: 'Claude Haiku 5.5',
    maker: 'anthropic',
    inputPrice: 0.1,
    outputPrice: 0.5,
    effort: 'none',
    releasedAt: 1791331200,
  })
})

test('OpenRouter lists text models without batch versions, and a router has no price', async () => {
  const models = parseModels('openrouter', await recorded('openrouter'))

  expect(models?.map(({ id, effort }) => [id, effort])).toEqual([
    ['meta/muse-ember-1.1:free', 'minimal'],
    ['~recursive/flint-latest:free', null],
    ['scaledown/toolcall:free', null],
    ['inclusionai/lingsante-3.1-air-vl', 'none'],
    ['openrouter/auto', null],
    ['anthropic/claude-haiku-5.5', 'none'],
    ['~anthropic/claude-haiku-latest', 'none'],
  ])

  expect(models?.find(({ id }) => id === 'anthropic/claude-haiku-5.5')).toMatchObject({
    name: 'Claude Haiku 5.5',
    inputPrice: 0.1,
    outputPrice: 0.5,
  })

  expect(models?.find(({ id }) => id === 'openrouter/auto')).toMatchObject({
    name: 'Auto Router',
    inputPrice: null,
    outputPrice: null,
  })

  const image = { id: 'a/image', architecture: { output_modalities: ['image'] } }

  expect(parseModels('openrouter', { data: [image] })).toEqual([])
})

test('OpenAI lists only the models that can translate', async () => {
  expect(parseModels('openai', await recorded('openai'))).toEqual([
    model('gpt-6-luna', { effort: 'none', releasedAt: 1788800000 }),
    model('gpt-5.4-mini', { effort: 'none', releasedAt: 1773100000 }),
  ])
})

test('a fine-tuned model of OpenAI counts by its base model, not by its name', () => {
  const data = [
    { id: 'ft:gpt-4.1-mini-2025-04-14:team:image-translator:abc123' },
    { id: 'ft:davinci-002:team:translator:abc123' },
  ]

  expect(parseModels('openai', { data })?.map(({ id }) => id)).toEqual([data[0].id])
})

test('Anthropic lists every model, and one with the epoch as its date goes last', async () => {
  expect(parseModels('anthropic', await recorded('anthropic'))).toEqual([
    model('claude-haiku-5-5', {
      name: 'Claude Haiku 5.5',
      effort: 'none',
      releasedAt: Date.UTC(2026, 9, 7) / 1000,
    }),
    model('claude-opus-5-5', {
      name: 'Claude Opus 5.5',
      effort: 'none',
      releasedAt: Date.UTC(2026, 8, 21) / 1000,
    }),
    model('claude-unknown-date', { name: 'Claude Unknown', effort: 'none' }),
  ])
})

test('a custom server lists every ID once, in either shape, with unknown dates last', () => {
  const entries = [
    { id: 'no-date' },
    { id: 'old', created: 100 },
    { id: 'an id with spaces' },
    null,
    { id: 'new', created: 200 },
    { id: 'new', created: 200 },
    { id: 'zero', created: 0 },
  ]

  const models = [
    model('new', { releasedAt: 200 }),
    model('old', { releasedAt: 100 }),
    model('no-date'),
    model('zero'),
  ]

  expect(parseModels('custom', { object: 'list', data: entries })).toEqual(models)
  expect(parseModels('custom', entries)).toEqual(models)
})

test('a price that makes no sense is unknown, and the model stays', () => {
  const price = (input: unknown) =>
    parseModels('gateway', [{ id: 'a/b', type: 'language', pricing: { input } }])?.[0].inputPrice

  expect(price('0.000000049800000000000004')).toBe(0.0498)
  expect(price('0.00002')).toBe(20)
  expect(price('0')).toBe(0)

  for (const odd of ['-1', '', ' ', 'free', 'Infinity', 'NaN', null, undefined, {}])
    expect(price(odd), String(odd)).toBeNull()

  expect(parseModels('gateway', [{ id: 'a/b', type: 'language', pricing: 7 }])).toEqual([
    model('a/b'),
  ])
})

test('an answer without a readable list is no list, and an empty list is one', () => {
  for (const answer of [null, 'text', {}, { data: null }, { data: [{ name: 'x' }, 7] }])
    expect(parseModels('custom', answer)).toBeNull()

  expect(parseModels('custom', { data: [] })).toEqual([])
})

// Requests

interface Received {
  url: string | undefined
  headers: IncomingHttpHeaders
}

// A provider that gives each request the next answer, and the last one from then on.
async function withProvider(
  answers: { status?: number; body?: string }[],
  run: (context: { address: string; received: Received[] }) => Promise<void>,
): Promise<void> {
  const received: Received[] = []

  const server = createServer(({ url, headers }, response) => {
    const { status = 200, body = '{"data":[{"id":"llama-4"}]}' } =
      answers[Math.min(received.length, answers.length - 1)]

    received.push({ url, headers })
    response.writeHead(status, { location: '/elsewhere', connection: 'close' }).end(body)
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

  try {
    await run({
      address: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
      received,
    })
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

// Saved keys that a test can change.
function listsWith(saved: Partial<Record<ProviderId, { baseUrl: string; key: string }>>) {
  const lists = new ModelLists({
    read: async (provider): Promise<Credential | null> => {
      const entry = saved[provider]

      return entry ? { provider, ...entry } : null
    },
  })

  return { lists, saved }
}

const listed = { status: 'listed', models: [model('llama-4')] }

test('the key goes only to the providers that need it, each at its own path', () =>
  withProvider([{}], async ({ address, received }) => {
    const credential = { baseUrl: address, key: KEY }

    const { lists } = listsWith({
      gateway: credential,
      openrouter: credential,
      openai: credential,
      anthropic: credential,
      custom: credential,
    })

    for (const provider of ['gateway', 'openrouter', 'openai', 'anthropic', 'custom'] as const)
      await lists.list(provider)

    const [gateway, openrouter, openai, anthropic, custom] = received

    for (const { url, headers } of [gateway, openrouter]) {
      expect(url).toBe('/v1/models')
      expect(JSON.stringify(headers)).not.toContain(KEY)
    }

    for (const { url, headers } of [openai, custom]) {
      expect(url).toBe('/v1/models')
      expect(headers.authorization).toBe(`Bearer ${KEY}`)
    }

    expect(anthropic.url).toBe('/v1/models?limit=1000')
    expect(anthropic.headers).toMatchObject({ 'x-api-key': KEY, 'anthropic-version': '2023-06-01' })
    expect(anthropic.headers.authorization).toBeUndefined()
  }))

test('a list is asked for once, also by two calls at the same time', () =>
  withProvider([{}], async ({ address, received }) => {
    const { lists } = listsWith({ custom: { baseUrl: address, key: KEY } })

    expect(await Promise.all([lists.list('custom'), lists.list('custom')])).toEqual([
      listed,
      listed,
    ])

    expect(await lists.list('custom')).toEqual(listed)
    expect(received).toHaveLength(1)
  }))

test('a new address or key gets its own list, and no key gets none', () =>
  withProvider([{}], async (first) =>
    withProvider([{ body: '{"data":[{"id":"other"}]}' }], async (second) => {
      const { lists, saved } = listsWith({ custom: { baseUrl: first.address, key: KEY } })

      expect(await lists.list('custom')).toEqual(listed)

      saved.custom = { baseUrl: second.address, key: KEY }
      expect(await lists.list('custom')).toEqual({ status: 'listed', models: [model('other')] })

      saved.custom = { baseUrl: second.address, key: 'sk-newer-0001' }
      await lists.list('custom')

      expect(second.received.map(({ headers }) => headers.authorization)).toEqual([
        `Bearer ${KEY}`,
        'Bearer sk-newer-0001',
      ])

      delete saved.custom
      expect(await lists.list('custom')).toEqual({ status: 'failed', reason: 'no-key' })
      expect(first.received).toHaveLength(1)
      expect(second.received).toHaveLength(2)
    }),
  ))

test('a failure says why, and the next call asks again', async () => {
  const failures = [
    [{ status: 401 }, 'refused'],
    [{ status: 403 }, 'refused'],
    [{ status: 302 }, 'unusable'],
    [{ status: 404 }, 'unusable'],
    [{ status: 500 }, 'unusable'],
    [{ body: '<html>' }, 'unusable'],
    [{ body: '{"models":[]}' }, 'unusable'],
  ] as const

  for (const [answer, reason] of failures)
    await withProvider([answer, {}], async ({ address, received }) => {
      const { lists } = listsWith({ custom: { baseUrl: address, key: KEY } })

      expect(await lists.list('custom'), JSON.stringify(answer)).toEqual({
        status: 'failed',
        reason,
      })

      expect(received).toHaveLength(1)
      expect(await lists.list('custom')).toEqual(listed)
    })
})

test('a provider that cannot be reached and keys that cannot be read are failures', async () => {
  let closed = ''

  await withProvider([{}], async ({ address }) => void (closed = address))

  expect(await listsWith({ custom: { baseUrl: closed, key: KEY } }).lists.list('custom')).toEqual({
    status: 'failed',
    reason: 'unreachable',
  })

  const unreadable = new ModelLists({ read: () => Promise.reject(new Error('No file.')) })

  expect(await unreadable.list('custom')).toEqual({ status: 'failed', reason: 'no-key' })
})

test('an empty list is asked for again, because a local server can load a model later', () =>
  withProvider([{ body: '{"data":[]}' }, {}], async ({ address }) => {
    const { lists } = listsWith({ custom: { baseUrl: address, key: KEY } })

    expect(await lists.list('custom')).toEqual({ status: 'listed', models: [] })
    expect(await lists.list('custom')).toEqual(listed)
  }))

// The model in force

test('each provider starts with its default model, and a choice replaces only its own', () => {
  const force = (provider: ProviderId, choices = {}) =>
    modelInForce(TranslationSettingsSchema.parse({ provider, choices }))

  expect(force('gateway')).toEqual({ model: 'anthropic/claude-haiku-5.5', effort: 'none' })
  expect(force('openrouter')).toEqual({ model: 'anthropic/claude-haiku-5.5', effort: 'none' })
  expect(force('openai')).toEqual({ model: 'gpt-6-luna', effort: 'none' })
  expect(force('anthropic')).toEqual({ model: 'claude-haiku-5-5', effort: 'none' })
  expect(force('custom')).toBeNull()

  const choices = { openai: { model: 'gpt-6.1-sol', effort: 'low' } }

  expect(force('openai', choices)).toEqual(choices.openai)
  expect(force('anthropic', choices)).toEqual({ model: 'claude-haiku-5-5', effort: 'none' })
})

test('settings from before the choice of a model still parse, and store no default', () => {
  expect(SettingsSchema.parse({ translation: { provider: 'openai' } }).translation).toEqual({
    language: null,
    provider: 'openai',
    choices: {},
  })
})
