import { afterEach, expect, test, vi } from 'vitest'
import { findLocalApps } from '@main/translation/local'
import { Translator } from '@main/translation/translator'

const OLLAMA = 'http://127.0.0.1:11434'
const LM_STUDIO = 'http://127.0.0.1:1234'

afterEach(() => vi.unstubAllGlobals())

const json = (answer: unknown, status = 200): Response =>
  new Response(JSON.stringify(answer), { status })

type Reply = (init: RequestInit) => Response | Promise<Response>

// Puts these answers on the ports of this computer. Nothing listens at any other address.
function listen(replies: Record<string, Reply>) {
  const sent: { url: string; init: RequestInit }[] = []

  vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
    const url = String(input)

    sent.push({ url, init })

    if (!(url in replies)) throw new TypeError('fetch failed')

    return replies[url](init)
  })

  return sent
}

const ollamaLists = (...models: unknown[]) => ({
  [`${OLLAMA}/api/tags`]: () => json({ models }),
})

const lmStudioLists = (...models: unknown[]) => ({
  [`${LM_STUDIO}/api/v1/models`]: () => json({ models }),
})

const qwen = {
  name: 'qwen3:4b',
  model: 'qwen3:4b',
  details: { family: 'qwen3' },
  capabilities: ['completion', 'tools', 'thinking'],
}

const gemma = {
  type: 'llm',
  publisher: 'google',
  key: 'google/gemma-4-12b',
  display_name: 'Gemma 4 12B',
}

const silence: Reply = ({ signal }) =>
  new Promise((_, reject) =>
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true }),
  )

const found = async (timeLimit?: number) =>
  (await findLocalApps(timeLimit)).map(({ name, models }) => ({
    name,
    models: models?.map(({ id }) => id) ?? null,
  }))

// Finding the apps

test('each app is found only while it runs, with its models', async () => {
  listen({})
  expect(await found()).toEqual([])

  listen(ollamaLists(qwen))
  expect(await found()).toEqual([{ name: 'Ollama', models: ['qwen3:4b'] }])

  listen(lmStudioLists(gemma))
  expect(await found()).toEqual([{ name: 'LM Studio', models: ['google/gemma-4-12b'] }])

  listen({ ...ollamaLists(qwen), ...lmStudioLists(gemma) })

  expect(await found()).toEqual([
    { name: 'Ollama', models: ['qwen3:4b'] },
    { name: 'LM Studio', models: ['google/gemma-4-12b'] },
  ])

  listen(ollamaLists())
  expect(await found()).toEqual([{ name: 'Ollama', models: [] }])
})

test('only this computer is asked, and no redirect is followed', async () => {
  const sent = listen({ ...ollamaLists(qwen), ...lmStudioLists(gemma) })

  await findLocalApps()

  expect(sent.map(({ url }) => url).sort()).toEqual([
    `${OLLAMA}/api/tags`,
    `${LM_STUDIO}/api/v1/models`,
  ])

  for (const { init } of sent) expect(init.redirect).toBe('manual')
})

test('an app that hangs does not hide the other one', async () => {
  listen({ [`${OLLAMA}/api/tags`]: silence, ...lmStudioLists(gemma) })

  expect(await found(30)).toEqual([{ name: 'LM Studio', models: ['google/gemma-4-12b'] }])
})

test.each<[string, Reply]>([
  ['a page', () => new Response('<html>My site</html>')],
  ['an error', () => json({ error: 'Unexpected endpoint.' })],
  ['another shape', () => json({ models: 'none' })],
  ['a redirect', () => json({}, 302)],
])('another program on the port, which answers with %s, is no app', async (_, reply) => {
  listen({
    [`${OLLAMA}/api/tags`]: reply,
    [`${LM_STUDIO}/api/v1/models`]: reply,
    [`${LM_STUDIO}/api/v0/models`]: reply,
  })

  expect(await found()).toEqual([])
})

test('LM Studio before version 0.4 lists its models too', async () => {
  listen({
    // It answers 200 at addresses that it does not know.
    [`${LM_STUDIO}/api/v1/models`]: () => json({ error: 'Unexpected endpoint or method.' }),
    [`${LM_STUDIO}/api/v0/models`]: () =>
      json({
        data: [
          { id: 'qwen2-vl-7b', type: 'vlm' },
          { id: 'llama-3.1-8b', type: 'llm' },
          { id: 'nomic-embed', type: 'embeddings' },
        ],
      }),
  })

  expect(await found()).toEqual([{ name: 'LM Studio', models: ['qwen2-vl-7b', 'llama-3.1-8b'] }])
})

test('LM Studio that asks for a token runs, without a list', async () => {
  listen({ [`${LM_STUDIO}/api/v1/models`]: () => json({ error: 'No token.' }, 401) })

  expect(await found()).toEqual([{ name: 'LM Studio', models: null }])
})

// The models

test('models in the cloud, models that write no text and entries without a name are left out', async () => {
  listen({
    ...ollamaLists(
      { ...qwen, name: 'gpt-oss:120b-cloud' },
      { ...qwen, name: 'kimi-k2:cloud' },
      { ...qwen, name: 'mine', remote_host: 'https://ollama.com:443', remote_model: 'gpt-oss' },
      { name: 'embeddinggemma', capabilities: ['embedding'] },
      { name: 'nomic-embed-text', details: { family: 'nomic-bert' } },
      { name: 'bge-m3', details: { family: 'bert' } },
      { capabilities: ['completion'] },
      { name: 'llama3.2', details: { family: 'llama' } },
      qwen,
    ),
    ...lmStudioLists({ ...gemma, key: 'embed', type: 'embedding' }, gemma),
  })

  expect(await found()).toEqual([
    { name: 'Ollama', models: ['llama3.2', 'qwen3:4b'] },
    { name: 'LM Studio', models: ['google/gemma-4-12b'] },
  ])
})

test('LM Studio gives a model its name, and only a newer Ollama is told not to reason', async () => {
  const old = { name: 'llama3.2', details: { family: 'llama' } }

  listen({ ...ollamaLists(qwen, old), ...lmStudioLists(gemma) })

  const [ollama, lmStudio] = await findLocalApps()

  expect(ollama.models).toMatchObject([
    { id: 'qwen3:4b', name: 'qwen3:4b', effort: 'none' },
    { id: 'llama3.2', name: 'llama3.2', effort: null },
  ])

  expect(lmStudio.models).toMatchObject([
    { id: 'google/gemma-4-12b', name: 'Gemma 4 12B', effort: null },
  ])
})

// Translating

const chat = (content: string): unknown => ({
  id: 'chat-1',
  created: 1,
  model: 'model',
  choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
})

const ollamaChat = `${OLLAMA}/v1/chat/completions`
const lmStudioChat = `${LM_STUDIO}/v1/chat/completions`

// The stored effort is wrong on purpose. The app that has the model decides it.
const translateWith = (model: string | null, limits?: { internet: number; local: number }) =>
  new Translator(
    { read: () => Promise.reject(new Error('Local has no key.')) },
    () => ({
      language: 'Spanish',
      provider: 'local',
      choices: model ? { local: { model, effort: 'high' } } : {},
    }),
    limits,
  ).translate({ text: 'the threshold', language: 'Spanish' })

const failure = (reason: string, provider = 'Local', detail: string | null = null): unknown => ({
  status: 'failed',
  reason,
  provider,
  detail,
})

test.each([
  ['qwen3:4b', ollamaChat, 'none'],
  ['google/gemma-4-12b', lmStudioChat, undefined],
])('%s translates in the app that has it, without a key', async (model, url, effort) => {
  const sent = listen({
    ...ollamaLists(qwen),
    ...lmStudioLists(gemma),
    [ollamaChat]: () => json(chat('el umbral')),
    [lmStudioChat]: () => json(chat('el umbral')),
  })

  expect(await translateWith(model)).toEqual({ status: 'translated', text: 'el umbral' })

  const [request, ...others] = sent.filter(({ init }) => init.method === 'POST')
  const body = JSON.parse(String(request.init.body))

  expect(others).toEqual([])
  expect(request.url).toBe(url)
  expect(new Headers(request.init.headers).has('authorization')).toBe(false)

  expect(body).toMatchObject({
    model,
    messages: [{ role: 'system' }, { content: 'the threshold' }],
  })

  expect(body.reasoning_effort).toBe(effort)
})

test('the reasoning that a model writes in its answer is left out', async () => {
  listen({
    ...lmStudioLists(gemma),
    [lmStudioChat]: () => json(chat('<think>\nA threshold is…\n</think>\n\nel umbral')),
  })

  expect(await translateWith(gemma.key)).toEqual({ status: 'translated', text: 'el umbral' })
})

test('the text is sent only to a model that an app lists', async () => {
  const cloud = { ...qwen, name: 'gpt-oss:120b-cloud' }

  const sent = listen({ ...ollamaLists(qwen, cloud), [ollamaChat]: () => json(chat('el umbral')) })

  expect(await translateWith(null)).toEqual(failure('no-model'))

  for (const model of ['llama3.2', 'gpt-oss:120b-cloud'])
    expect(await translateWith(model)).toEqual(failure('model-gone', 'Local', model))

  expect(sent.filter(({ init }) => init.method === 'POST')).toEqual([])

  listen({})
  expect(await translateWith('qwen3:4b')).toEqual(failure('not-running'))
})

test('a failure names the app', async () => {
  const error = 'model requires more system memory'

  listen({ ...ollamaLists(qwen), [ollamaChat]: () => json({ error: { message: error } }, 500) })
  expect(await translateWith('qwen3:4b')).toEqual(failure('rejected', 'Ollama', error))

  // There is no key to replace
  listen({ ...lmStudioLists(gemma), [lmStudioChat]: () => json({ error: 'No token.' }, 401) })
  expect(await translateWith(gemma.key)).toEqual(failure('rejected', 'LM Studio', 'No token.'))

  listen(ollamaLists(qwen))
  expect(await translateWith('qwen3:4b')).toEqual(failure('unreachable', 'Ollama'))
})

test('an app on this computer has its own time limit', async () => {
  listen({ ...ollamaLists(qwen), [ollamaChat]: silence })

  expect(await translateWith('qwen3:4b', { internet: 60_000, local: 30 })).toEqual(
    failure('timed-out', 'Ollama', '0.03 seconds'),
  )
})
