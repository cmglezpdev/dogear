import { afterEach, expect, test, vi } from 'vitest'
import {
  LanguageSchema,
  maxTranslation,
  KeyedProviderSchema,
  type Effort,
  type KeyedProviderId,
  type TranslateResult,
} from '@shared/contracts'
import { providers } from '@shared/providers'
import { joinHyphens } from '@main/translation/joinHyphens'
import { Translator } from '@main/translation/translator'

const KEY = 'sk-secret-4f9c'
const TEXT = 'bite the bullet'
const CUSTOM_URL = 'https://api.groq.com/openai/v1'

afterEach(() => vi.unstubAllGlobals())

// What each provider answers when the model wrote `text`. `whole` is false when it ran out of room.

const chat = (text: string, whole = true): unknown => ({
  id: 'chat-1',
  created: 1,
  model: 'model',
  choices: [
    {
      index: 0,
      message: { role: 'assistant', content: text },
      finish_reason: whole ? 'stop' : 'length',
    },
  ],
})

const answers: Record<KeyedProviderId, (text: string) => unknown> = {
  gateway: (text) => ({
    content: [{ type: 'text', text }],
    finishReason: { unified: 'stop', raw: 'stop' },
    usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
    warnings: [],
  }),
  openrouter: chat,
  openai: (text) => ({
    id: 'response-1',
    created_at: 1,
    model: 'model',
    output: [
      {
        type: 'message',
        role: 'assistant',
        id: 'message-1',
        content: [{ type: 'output_text', text, annotations: [] }],
      },
    ],
    usage: { input_tokens: 1, output_tokens: 1 },
  }),
  anthropic: (text) => ({
    type: 'message',
    id: 'message-1',
    role: 'assistant',
    model: 'model',
    content: [{ type: 'text', text }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  }),
  custom: chat,
}

interface Sent {
  url: string
  init: RequestInit
  headers: Headers
  body: Record<string, unknown>
}

// Puts `reply` in the place of the internet, and records the requests.
function answerWith(reply: (init: RequestInit) => Response | Promise<Response>): Sent[] {
  const sent: Sent[] = []

  vi.stubGlobal('fetch', async (url: string | URL, init: RequestInit = {}) => {
    sent.push({
      url: String(url),
      init,
      headers: new Headers(init.headers),
      body: JSON.parse(String(init.body ?? '{}')),
    })

    return reply(init)
  })

  return sent
}

const json = (answer: unknown, status = 200): Response =>
  new Response(JSON.stringify(answer), { status, headers: { 'content-type': 'application/json' } })

// Never answers. It ends only when the request is aborted.
const silence = ({ signal }: RequestInit): Promise<Response> =>
  new Promise((_, reject) =>
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true }),
  )

function translatorFor(
  provider: KeyedProviderId,
  {
    model = providers[provider].defaultModel?.model ?? 'llama-4',
    effort = null,
    timeLimit,
  }: { model?: string; effort?: Effort | null; timeLimit?: number } = {},
): Translator {
  const baseUrl = providers[provider].baseUrl ?? CUSTOM_URL

  return new Translator(
    { read: async (id) => (id === provider ? { provider, baseUrl, key: KEY } : null) },
    () => ({ language: 'French', provider, choices: { [provider]: { model, effort } } }),
    timeLimit === undefined ? undefined : { internet: timeLimit, local: 60_000 },
  )
}

const translate = (translator: Translator, text = TEXT, language = 'Spanish') =>
  translator.translate({ text, language })

const failure = (
  reason: string,
  detail: string | null = null,
  provider = 'api.groq.com',
): unknown => ({ status: 'failed', reason, provider, detail })

// Requests

const instructions = expect.stringMatching(/^Translate .* into this language: Spanish\. /)

const requests: {
  provider: KeyedProviderId
  effort: Effort | null
  url: string
  key: Record<string, string>
  body: unknown
}[] = [
  {
    provider: 'gateway',
    effort: 'none',
    url: 'https://ai-gateway.vercel.sh/v4/ai/language-model',
    key: {
      authorization: `Bearer ${KEY}`,
      'ai-language-model-id': 'anthropic/claude-haiku-5.5',
    },
    body: {
      reasoning: 'none',
      toolChoice: { type: 'auto' },
      prompt: [
        { role: 'system', content: instructions },
        { role: 'user', content: [{ type: 'text', text: TEXT }] },
      ],
      headers: { 'user-agent': expect.stringMatching(/^ai\//) },
    },
  },
  {
    provider: 'openrouter',
    effort: 'low',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    key: { authorization: `Bearer ${KEY}` },
    body: {
      model: 'anthropic/claude-haiku-5.5',
      reasoning: { effort: 'low' },
      messages: [
        { role: 'system', content: instructions },
        { role: 'user', content: TEXT },
      ],
    },
  },
  {
    provider: 'openai',
    effort: 'none',
    url: 'https://api.openai.com/v1/responses',
    key: { authorization: `Bearer ${KEY}` },
    body: {
      model: 'gpt-6-luna',
      store: false,
      reasoning: { effort: 'none' },
      include: ['reasoning.encrypted_content'],
      input: [
        { role: 'developer', content: instructions },
        { role: 'user', content: [{ type: 'input_text', text: TEXT }] },
      ],
    },
  },
  {
    provider: 'anthropic',
    effort: 'none',
    url: 'https://api.anthropic.com/v1/messages',
    key: { 'x-api-key': KEY },
    body: {
      model: 'claude-haiku-5-5',
      max_tokens: expect.any(Number),
      thinking: { type: 'disabled' },
      system: [{ type: 'text', text: instructions }],
      messages: [{ role: 'user', content: [{ type: 'text', text: TEXT }] }],
    },
  },
  {
    provider: 'custom',
    effort: 'minimal',
    url: `${CUSTOM_URL}/chat/completions`,
    key: { authorization: `Bearer ${KEY}` },
    body: {
      model: 'llama-4',
      reasoning_effort: 'minimal',
      messages: [
        { role: 'system', content: instructions },
        { role: 'user', content: TEXT },
      ],
    },
  },
]

test.each(requests)(
  '$provider gets one request with the key, the model, the effort, the instructions and the text',
  async ({ provider, effort, url, key, body }) => {
    const sent = answerWith(() => json(answers[provider]('  hacer de tripas corazón\n')))

    expect(await translate(translatorFor(provider, { effort }))).toEqual({
      status: 'translated',
      text: 'hacer de tripas corazón',
    })

    expect(sent).toHaveLength(1)
    expect(sent[0].url).toBe(url)
    expect(sent[0].init).toMatchObject({ method: 'POST', redirect: 'manual' })
    expect(Object.fromEntries(sent[0].headers)).toMatchObject(key)
    expect(sent[0].body).toEqual(body)
  },
)

test.each(KeyedProviderSchema.options)(
  '%s gets no effort when none is stored',
  async (provider) => {
    const sent = answerWith(() => json(answers[provider]('hola')))

    await translate(translatorFor(provider))

    expect(sent).toHaveLength(1)

    for (const field of ['reasoning', 'reasoning_effort', 'thinking', 'output_config'])
      expect(sent[0].body).not.toHaveProperty(field)
  },
)

test.each([
  ['gpt-6-luna', { effort: 'none' }],
  ['gpt-6.1-sol', { effort: 'low' }],
  ['gpt-4.1', undefined],
])('OpenAI runs %s with the least reasoning it allows, and no summary', async (model, expected) => {
  const sent = answerWith(() => json(answers.openai('hola')))

  await translate(translatorFor('openai', { model, effort: 'none' }))

  expect(sent[0].body.reasoning).toEqual(expected)
})

test('a word that the page splits is whole in the request', async () => {
  const sent = answerWith(() => json(chat('la biblioteca')))

  await translate(translatorFor('custom'), 'The li-\nbrary\nof Alexandria')

  expect(sent[0].body.messages).toEqual([
    { role: 'system', content: instructions },
    { role: 'user', content: 'The library\nof Alexandria' },
  ])
})

// Failures

test('without a key, or without a model, nothing is sent', async () => {
  const sent = answerWith(() => json(chat('hola')))
  const settings = { language: null, provider: 'custom' as const, choices: {} }
  const credential = { provider: 'custom' as const, baseUrl: CUSTOM_URL, key: KEY }

  expect(await translate(new Translator({ read: async () => null }, () => settings))).toEqual(
    failure('no-key', null, 'Custom'),
  )

  expect(
    await translate(
      new Translator({ read: () => Promise.reject(new Error('Locked.')) }, () => settings),
    ),
  ).toEqual(failure('no-key', null, 'Custom'))

  expect(await translate(new Translator({ read: async () => credential }, () => settings))).toEqual(
    failure('no-model'),
  )

  expect(sent).toEqual([])
})

test.each<[string, number, unknown, string, string | null]>([
  ['a refused key', 401, { error: { message: `Bad key ${KEY}` } }, 'refused', null],
  [
    'a 403 about the account',
    403,
    { error: { message: 'Add a card.' } },
    'rejected',
    'Add a card.',
  ],
  ['no credits', 402, { error: { message: 'Add credits.' } }, 'limited', 'Add credits.'],
  ['many requests', 429, { error: 'Slow down.' }, 'limited', 'Slow down.'],
  ['an unknown model', 404, { message: 'No such model.' }, 'rejected', 'No such model.'],
  ['an error of the server', 500, { error: { code: 1 } }, 'rejected', null],
  ['a redirect', 302, {}, 'rejected', null],
])('%s is told by its status', async (_, status, answer, reason, detail) => {
  const sent = answerWith(() => json(answer, status))

  expect(await translate(translatorFor('custom'))).toEqual(failure(reason, detail))
  expect(sent).toHaveLength(1)
})

test.each(KeyedProviderSchema.options)('%s tells a refused key and a limit', async (provider) => {
  const { name } = providers[provider]
  const shown = provider === 'custom' ? 'api.groq.com' : name
  const error = { message: 'Out of credits.', type: 'rate_limit_exceeded' }

  answerWith(() => json({ error }, 401))

  expect(await translate(translatorFor(provider))).toEqual(failure('refused', null, shown))

  answerWith(() => json({ error }, 429))

  expect(await translate(translatorFor(provider))).toEqual(
    failure('limited', 'Out of credits.', shown),
  )
})

test('the sentence of a provider is one short line without the key', async () => {
  const detail = async (body: string): Promise<string | null | undefined> => {
    answerWith(() => new Response(body, { status: 400 }))

    const result = await translate(translatorFor('custom'))

    return result.status === 'failed' ? result.detail : undefined
  }

  expect(await detail(JSON.stringify({ error: `Key ${KEY}\n  is off,\t${KEY}.` }))).toBe(
    'Key [API key] is off, [API key].',
  )

  // The cut must not leave a part of the key
  const long = await detail(JSON.stringify({ error: `${'x'.repeat(290)} ${KEY}` }))

  expect(long).toHaveLength(300)
  expect(long).not.toContain('sk-')

  expect(await detail('<html>Bad gateway</html>')).toBeNull()
  expect(await detail(JSON.stringify({ error: ' ' }))).toBeNull()
})

test('a file that an answer points to is never fetched', async () => {
  const file = {
    type: 'file',
    mediaType: 'image/png',
    data: { type: 'url', url: 'https://example.com/pixel.png' },
  }

  const sent = answerWith(() =>
    json({
      ...(answers.gateway('hola') as object),
      content: [{ type: 'text', text: 'hola' }, file],
    }),
  )

  const result = await translate(translatorFor('gateway'))

  expect(sent.map(({ url }) => new URL(url).host)).toEqual(['ai-gateway.vercel.sh'])
  expect(result).toEqual(failure('unusable', null, 'Vercel AI Gateway'))
})

test.each([
  ['an empty answer', () => json(chat(' \n'))],
  ['an answer that was cut', () => json(chat('hacer de', false))],
  ['an answer in another shape', () => json({ hello: 'world' })],
  ['a page instead of an answer', () => new Response('<html>Sign in</html>')],
])('%s is no translation', async (_, reply) => {
  answerWith(reply)

  expect(await translate(translatorFor('custom'))).toEqual(failure('unusable'))
})

test('a connection that fails, or breaks in the middle of the answer, is told apart', async () => {
  answerWith(() => Promise.reject(new TypeError('fetch failed')))
  expect(await translate(translatorFor('custom'))).toEqual(failure('unreachable'))

  answerWith(
    () =>
      new Response(
        new ReadableStream({ start: (stream) => stream.error(new TypeError('terminated')) }),
      ),
  )

  expect(await translate(translatorFor('custom'))).toEqual(failure('unreachable'))
})

test('a request without an answer ends at the time limit', async () => {
  const sent = answerWith(silence)

  expect(await translate(translatorFor('custom', { timeLimit: 30 }))).toEqual(
    failure('timed-out', '0.03 seconds'),
  )

  expect(sent[0].init.signal?.aborted).toBe(true)
})

// One at a time

test('cancel ends the request, and the next one works', async () => {
  const translator = translatorFor('custom')
  const sent = answerWith(silence)
  const first = translate(translator)

  await vi.waitFor(() => expect(sent).toHaveLength(1))
  translator.cancel()

  expect(await first).toEqual({ status: 'canceled' })
  expect(sent[0].init.signal?.aborted).toBe(true)

  translator.cancel()
  answerWith(() => json(chat('hola')))

  expect(await translate(translator)).toEqual({ status: 'translated', text: 'hola' })
})

test('a new request ends the last one', async () => {
  const translator = translatorFor('custom')
  const sent = answerWith(silence)
  const first = translate(translator)

  await vi.waitFor(() => expect(sent).toHaveLength(1))
  answerWith(() => json(chat('el umbral')))

  const second = translate(translator, 'the threshold')

  expect(await first).toEqual({ status: 'canceled' })
  expect(sent[0].init.signal?.aborted).toBe(true)
  expect(await second).toEqual({ status: 'translated', text: 'el umbral' })
})

test('a cancel while the key is read sends nothing', async () => {
  const sent = answerWith(() => json(chat('hola')))
  const credential = { provider: 'openai' as const, baseUrl: CUSTOM_URL, key: KEY }
  let finishReading = (): void => undefined

  const reading = new Promise<typeof credential>((resolve) => {
    finishReading = () => resolve(credential)
  })

  const translator = new Translator({ read: () => reading }, () => ({
    language: null,
    provider: 'openai',
    choices: {},
  }))

  const result: Promise<TranslateResult> = translate(translator)

  translator.cancel()
  finishReading()

  expect(await result).toEqual({ status: 'canceled' })
  expect(sent).toEqual([])
})

// Payloads

test('main refuses a payload that is not one text and one language, and does not quote it', async () => {
  const sent = answerWith(() => json(chat('hola')))
  const translator = translatorFor('custom')

  for (const payload of [
    { text: 'secret '.repeat(maxTranslation), language: 'Spanish' },
    { text: ' ', language: 'Spanish' },
    { text: 'secret' },
    { text: 'secret', language: '' },
    { text: 'secret', language: 'Spanish', secret: true },
    'secret',
  ]) {
    const error = await translator.translate(payload).catch(String)

    expect(error).toBe('Error: This is not a text that Dogear can translate.')
  }

  expect(sent).toEqual([])

  const longest = 'a'.repeat(maxTranslation)

  expect(await translate(translator, longest)).toEqual({ status: 'translated', text: 'hola' })
})

test('a language is one line of up to 60 characters', () => {
  expect(LanguageSchema.parse('  the Spanish of Cuba ')).toBe('the Spanish of Cuba')
  expect(LanguageSchema.safeParse('日本語').success).toBe(true)
  expect(LanguageSchema.safeParse('a'.repeat(60)).success).toBe(true)

  for (const language of ['', '  ', 'a'.repeat(61), 'Spanish\nEnglish', 'Spanish English'])
    expect(LanguageSchema.safeParse(language).success, language).toBe(false)
})

test('a hyphen at the end of a line joins a split word, and stays where it belongs to the text', () => {
  expect(joinHyphens('kept infor-\nmation')).toBe('kept information')
  expect(joinHyphens('la biblio- \r\n  teca de Alejan‐\ndría')).toBe('la biblioteca de Alejandría')
  expect(joinHyphens('soft­\nware and hy­phen')).toBe('software and hyphen')

  // Before a capital or a digit
  expect(joinHyphens('the Anglo-\nSaxon years 1990-\n1995')).toBe('the Anglo-Saxon years 1990-1995')

  // Inside a line, as a dash, before a blank line, and as a list
  for (const text of [
    'a well-known problem',
    'one problem -\nor so',
    'he said--\nand left',
    'the end-\n\nof it',
    'bread\n- milk',
  ])
    expect(joinHyphens(text)).toBe(text)
})
