import { z } from 'zod'
import {
  EffortSchema,
  ModelIdSchema,
  type Effort,
  type ListModelsFailure,
  type ListModelsResult,
  type ModelInfo,
  type KeyedProviderId,
} from '@shared/contracts'
import type { Credential, KeyStore } from './keys'
import { get, refusesKey } from './request'

// Reasoning effort. A translation needs little or none, so each rule finds the least that a model
// allows. Null sends nothing.

// Ignores values outside the ranking, such as `instant`.
export const lowestEffort = (values: unknown): Effort | null =>
  EffortSchema.options.find((effort) => Array.isArray(values) && values.includes(effort)) ?? null

const FieldsSchema = z.record(z.string(), z.unknown())

export function gatewayEffort(reasoningOptions: unknown): Effort | null {
  const options = z.array(FieldsSchema).catch([]).parse(reasoningOptions)
  const lowest = lowestEffort(options.find(({ type }) => type === 'effort')?.values)

  return lowest ?? (options.some(({ type }) => type === 'toggle') ? 'none' : null)
}

export function openrouterEffort(reasoning: unknown): Effort | null {
  const known = FieldsSchema.nullable().catch(null).parse(reasoning)

  if (!known) return null

  return lowestEffort(known.supported_efforts) ?? (known.mandatory === true ? null : 'none')
}

// Fields. A value that makes no sense counts as one the provider did not say.

const text = z.string().trim().min(1).nullable().catch(null)

// From dollars per token, as text, to dollars per million. OpenRouter gives its routers -1.
const price = z
  .string()
  .trim()
  .min(1)
  .transform(Number)
  .pipe(z.number().nonnegative())
  .transform((dollars) => Math.round(dollars * 1e12) / 1e6)
  .nullable()
  .catch(null)

const unixTime = z.number().positive().nullable().catch(null)

// Anthropic gives the epoch when it does not know the date.
const isoTime = z.iso
  .datetime({ offset: true })
  .transform((date) => Date.parse(date) / 1000)
  .pipe(z.number().positive())
  .nullable()
  .catch(null)

const bareModel = { maker: null, inputPrice: null, outputPrice: null, effort: null }

// Catalogs

interface Catalog {
  path: string
  sendsKey: boolean
  // Reads one entry of the answer. Null for a model that cannot translate text.
  model: z.ZodType<ModelInfo | null>
}

// OpenAI does not say what a model does, so its name has to.
const notForText =
  /embedding|whisper|tts|transcribe|audio|realtime|\blive\b|image|dall-e|sora|moderation|davinci|babbage|instruct|deep-research|computer-use/

// A fine-tuned model has the name of its owner's choice in its ID: `ft:gpt-4.1-mini:team:name:id`.
const baseOf = (id: string): string => (id.startsWith('ft:') ? id.split(':')[1] : id)

const catalogs: Record<KeyedProviderId, Catalog> = {
  gateway: {
    path: '/models',
    sendsKey: false,
    model: z
      .object({
        id: ModelIdSchema,
        type: z.string(),
        name: text,
        owned_by: text,
        pricing: z.object({ input: price, output: price }).nullable().catch(null),
        reasoning_options: z.unknown().optional(),
        released: unixTime,
      })
      .transform(({ id, type, name, owned_by, pricing, reasoning_options, released }) =>
        type !== 'language' || id.endsWith('-batch')
          ? null
          : {
              id,
              name: name ?? id,
              maker: owned_by,
              inputPrice: pricing?.input ?? null,
              outputPrice: pricing?.output ?? null,
              effort: gatewayEffort(reasoning_options),
              releasedAt: released,
            },
      ),
  },
  openrouter: {
    path: '/models',
    sendsKey: false,
    model: z
      .object({
        id: ModelIdSchema,
        name: text,
        architecture: z.object({ output_modalities: z.array(z.string()) }),
        pricing: z.object({ prompt: price, completion: price }).nullable().catch(null),
        reasoning: z.unknown().optional(),
        created: unixTime,
      })
      .transform(({ id, name, architecture, pricing, reasoning, created }) =>
        !architecture.output_modalities.includes('text') || id.includes(':batch')
          ? null
          : {
              id,
              // "Anthropic: Claude Haiku 5.5". The icon and the ID already tell the maker.
              name: name?.replace(/^[^:]+: /, '') ?? id,
              maker: null,
              inputPrice: pricing?.prompt ?? null,
              outputPrice: pricing?.completion ?? null,
              effort: openrouterEffort(reasoning),
              releasedAt: created,
            },
      ),
  },
  // The AI SDK turns `none` into the lowest level of a model that always reasons.
  openai: {
    path: '/models',
    sendsKey: true,
    model: z
      .object({ id: ModelIdSchema, created: unixTime })
      .transform(({ id, created }) =>
        notForText.test(baseOf(id))
          ? null
          : { ...bareModel, id, name: id, effort: 'none', releasedAt: created },
      ),
  },
  anthropic: {
    // A page has 20 models unless the request asks for more.
    path: '/models?limit=1000',
    sendsKey: true,
    model: z
      .object({ id: ModelIdSchema, display_name: text, created_at: isoTime })
      .transform(({ id, display_name, created_at }) => ({
        ...bareModel,
        id,
        name: display_name ?? id,
        effort: 'none',
        releasedAt: created_at,
      })),
  },
  custom: {
    path: '/models',
    sendsKey: true,
    model: z
      .object({ id: ModelIdSchema, created: unixTime })
      .transform(({ id, created }) => ({ ...bareModel, id, name: id, releasedAt: created })),
  },
}

// Some OpenAI-compatible servers, such as Together, send the list without the object around it.
const AnswerSchema = z.union([
  z.array(z.unknown()),
  z.object({ data: z.array(z.unknown()) }).transform(({ data }) => data),
])

// The models of an answer, newest first. Null when it holds no list, or no entry that can be read.
export function parseModels(provider: KeyedProviderId, answer: unknown): ModelInfo[] | null {
  const entries = AnswerSchema.safeParse(answer).data

  if (!entries) return null

  // Each entry on its own, so a bad one does not empty the list.
  const read = entries
    .map((entry) => catalogs[provider].model.safeParse(entry))
    .filter((entry) => entry.success)

  if (entries.length > 0 && read.length === 0) return null

  const models = new Map<string, ModelInfo>()

  for (const { data } of read) if (data) models.set(data.id, data)

  return [...models.values()].sort((a, b) => (b.releasedAt ?? 0) - (a.releasedAt ?? 0))
}

// The list

const failed = (reason: ListModelsFailure): ListModelsResult => ({ status: 'failed', reason })

async function fetchModels({ provider, baseUrl, key }: Credential): Promise<ListModelsResult> {
  const { path, sendsKey } = catalogs[provider]
  let body: string

  try {
    const response = await get(provider, baseUrl + path, sendsKey ? key : null)

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)

      return failed(sendsKey && refusesKey(response) ? 'refused' : 'unusable')
    }

    body = await response.text()
  } catch {
    return failed('unreachable')
  }

  try {
    const models = parseModels(provider, JSON.parse(body))

    return models ? { status: 'listed', models } : failed('unusable')
  } catch {
    return failed('unusable')
  }
}

// Keeps the list of each provider until the app quits or its credential changes.
export class ModelLists {
  private readonly lists = new Map<
    KeyedProviderId,
    { credential: Credential; result: Promise<ListModelsResult> }
  >()

  constructor(private readonly keys: Pick<KeyStore, 'read'>) {}

  async list(provider: KeyedProviderId): Promise<ListModelsResult> {
    const credential = await this.keys.read(provider).catch(() => null)

    if (!credential) {
      this.lists.delete(provider)

      return failed('no-key')
    }

    const known = this.lists.get(provider)

    if (
      known &&
      known.credential.baseUrl === credential.baseUrl &&
      known.credential.key === credential.key
    )
      return known.result

    const entry = { credential, result: fetchModels(credential) }

    this.lists.set(provider, entry)

    const result = await entry.result

    // The next call asks again after a failure, and after an empty list, which a local server gives
    // until it loads a model.
    if (
      (result.status === 'failed' || result.models.length === 0) &&
      this.lists.get(provider) === entry
    )
      this.lists.delete(provider)

    return result
  }
}
