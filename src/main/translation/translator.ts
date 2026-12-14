import { z } from 'zod'
import {
  TranslateSchema,
  type TranslateFailure,
  type TranslateResult,
  type TranslationSettings,
} from '@shared/contracts'
import { modelInForce, providerName } from '@shared/providers'
import { joinHyphens } from './joinHyphens'
import type { KeyStore } from './keys'

interface Failure {
  reason: TranslateFailure
  detail: string | null
}

// The shapes in which providers put their sentence about an error
const ErrorSchema = z.union([
  z.object({ error: z.object({ message: z.string() }) }).transform(({ error }) => error.message),
  z.object({ error: z.string() }).transform(({ error }) => error),
  z.object({ message: z.string() }).transform(({ message }) => message),
])

const maxDetail = 300

// Some providers quote the key they got.
function detailOf(body: string, key: string): string | null {
  let answer: unknown

  try {
    answer = JSON.parse(body)
  } catch {
    return null
  }

  const said = ErrorSchema.safeParse(answer).data ?? ''
  const sentence = said.replaceAll(key, '[API key]').replace(/\s+/g, ' ').trim()

  return sentence.length > maxDetail ? `${sentence.slice(0, maxDetail - 1)}…` : sentence || null
}

function failureOf(response: Response, body: string, key: string): Failure {
  if (response.ok) return { reason: 'unusable', detail: null }
  if (response.status === 401) return { reason: 'refused', detail: null }

  // A 403 can be about the account or the model and not the key, so the provider's reason shows.
  return {
    reason: [402, 429].includes(response.status) ? 'limited' : 'rejected',
    detail: detailOf(body, key),
  }
}

// Runs one translation at a time. An error of the SDK holds the text of the request, so none leaves
// this class.
export class Translator {
  private running: AbortController | null = null

  constructor(
    private readonly keys: Pick<KeyStore, 'read'>,
    private readonly settings: () => TranslationSettings,
    private readonly timeLimit = 60_000,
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

    const settings = this.settings()
    const choice = modelInForce(settings)
    const credential = await this.keys.read(settings.provider).catch(() => null)
    const provider = providerName(credential ?? settings)

    const failed = ({ reason, detail }: Failure): TranslateResult =>
      canceled.signal.aborted
        ? { status: 'canceled' }
        : { status: 'failed', reason, provider, detail }

    if (canceled.signal.aborted) return { status: 'canceled' }
    if (!credential) return failed({ reason: 'no-key', detail: null })
    if (!choice) return failed({ reason: 'no-model', detail: null })

    const timeout = AbortSignal.timeout(this.timeLimit)

    // What an error means depends on how far the request got.
    let failure: Failure = { reason: 'unreachable', detail: null }

    const send: typeof fetch = async (url, init) => {
      // A redirect could take the key and the text to another address.
      const response = await fetch(url, { ...init, redirect: 'manual' })
      const body = await response.text()

      failure = failureOf(response, body, credential.key)

      return new Response(body, response)
    }

    try {
      // The AI SDK loads with the first translation, so it does not slow the start of the app.
      const { generate } = await import('./generate')

      const text = await generate({
        credential,
        choice,
        text: joinHyphens(input.data.text),
        language: input.data.language,
        fetch: send,
        signal: AbortSignal.any([canceled.signal, timeout]),
      })

      return text && !canceled.signal.aborted ? { status: 'translated', text } : failed(failure)
    } catch {
      return failed(timeout.aborted ? { reason: 'timed-out', detail: null } : failure)
    }
  }
}
