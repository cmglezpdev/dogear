import { z } from 'zod'
import {
  TranslateSchema,
  type ModelChoice,
  type TranslateFailure,
  type TranslateResult,
  type TranslationSettings,
} from '@shared/contracts'
import { modelInForce, providerName, providers } from '@shared/providers'
import type { Destination } from './generate'
import { joinHyphens } from './joinHyphens'
import type { KeyStore } from './keys'
import { findLocalApps } from './local'

interface Failure {
  reason: TranslateFailure
  detail: string | null
}

// Where a translation goes, or why it cannot go anywhere. `provider` is the name to show.
type Route =
  | { provider: string; destination: Destination; choice: ModelChoice }
  | { provider: string; failure: Failure }

// An app on this computer loads the model into memory before its first answer. `fetch` itself gives
// up after 5 minutes.
const limits = { internet: 60_000, local: 4 * 60_000 }

const limitText = (limit: number): string =>
  limit < 120_000 ? `${limit / 1000} seconds` : `${limit / 60_000} minutes`

// The shapes in which providers put their sentence about an error
const ErrorSchema = z.union([
  z.object({ error: z.object({ message: z.string() }) }).transform(({ error }) => error.message),
  z.object({ error: z.string() }).transform(({ error }) => error),
  z.object({ message: z.string() }).transform(({ message }) => message),
])

const maxDetail = 300

// Some providers quote the key they got.
function detailOf(body: string, key: string | null): string | null {
  let answer: unknown

  try {
    answer = JSON.parse(body)
  } catch {
    return null
  }

  const said = ErrorSchema.safeParse(answer).data ?? ''
  const safe = key === null ? said : said.replaceAll(key, '[API key]')
  const sentence = safe.replace(/\s+/g, ' ').trim()

  return sentence.length > maxDetail ? `${sentence.slice(0, maxDetail - 1)}…` : sentence || null
}

function failureOf(response: Response, body: string, key: string | null): Failure {
  if (response.ok) return { reason: 'unusable', detail: null }
  if (response.status === 401 && key !== null) return { reason: 'refused', detail: null }

  // A 403 can be about the account or the model and not the key, so the provider's reason shows.
  return {
    reason: [402, 429].includes(response.status) ? 'limited' : 'rejected',
    detail: detailOf(body, key),
  }
}

// Only a model that the app lists gets the text. Ollama also takes the names of models in its cloud.
async function routeToApp(choice: ModelChoice | null): Promise<Route> {
  const provider = providers.local.name

  if (!choice) return { provider, failure: { reason: 'no-model', detail: null } }

  const apps = await findLocalApps()

  if (apps.length === 0) return { provider, failure: { reason: 'not-running', detail: null } }

  for (const { name, baseUrl, models } of apps) {
    const model = models?.find(({ id }) => id === choice.model)

    if (model)
      return {
        provider: name,
        destination: { provider: 'local', baseUrl, key: null },
        choice: { model: model.id, effort: model.effort },
      }
  }

  return { provider, failure: { reason: 'model-gone', detail: choice.model } }
}

// Runs one translation at a time. An error of the SDK holds the text of the request, so none leaves
// this class.
export class Translator {
  private running: AbortController | null = null

  constructor(
    private readonly keys: Pick<KeyStore, 'read'>,
    private readonly settings: () => TranslationSettings,
    private readonly timeLimits = limits,
  ) {}

  cancel(): void {
    this.running?.abort()
  }

  async translate(payload: unknown): Promise<TranslateResult> {
    const input = TranslateSchema.safeParse(payload)

    // A zod message can quote a part of the payload, and the renderer gets it.
    if (!input.success) throw new Error('This is not a text that Dogear can translate.')

    this.cancel()

    const canceled = new AbortController()

    this.running = canceled

    const route = await this.route(this.settings())
    const { provider } = route

    const failed = ({ reason, detail }: Failure): TranslateResult =>
      canceled.signal.aborted
        ? { status: 'canceled' }
        : { status: 'failed', reason, provider, detail }

    if (canceled.signal.aborted) return { status: 'canceled' }
    if ('failure' in route) return failed(route.failure)

    const { destination, choice } = route
    const limit = this.timeLimits[destination.provider === 'local' ? 'local' : 'internet']
    const timeout = AbortSignal.timeout(limit)

    // What an error means depends on how far the request got.
    let failure: Failure = { reason: 'unreachable', detail: null }

    const send: typeof fetch = async (url, init) => {
      // A redirect could take the key and the text to another address.
      const response = await fetch(url, { ...init, redirect: 'manual' })
      const body = await response.text()

      failure = failureOf(response, body, destination.key)

      return new Response(body, response)
    }

    try {
      // The AI SDK loads with the first translation, so it does not slow the start of the app.
      const { generate } = await import('./generate')

      const text = await generate({
        destination,
        choice,
        text: joinHyphens(input.data.text),
        language: input.data.language,
        fetch: send,
        signal: AbortSignal.any([canceled.signal, timeout]),
      })

      return text && !canceled.signal.aborted ? { status: 'translated', text } : failed(failure)
    } catch {
      return failed(timeout.aborted ? { reason: 'timed-out', detail: limitText(limit) } : failure)
    }
  }

  private async route(settings: TranslationSettings): Promise<Route> {
    const choice = modelInForce(settings)

    if (settings.provider === 'local') return routeToApp(choice)

    const destination = await this.keys.read(settings.provider).catch(() => null)
    const provider = providerName(destination ?? settings)

    if (!destination) return { provider, failure: { reason: 'no-key', detail: null } }
    if (!choice) return { provider, failure: { reason: 'no-model', detail: null } }

    return { provider, destination, choice }
  }
}
