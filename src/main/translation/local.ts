import { z } from 'zod'
import { ModelIdSchema, type LocalApp, type ModelInfo } from '@shared/contracts'

const text = z.string().trim().min(1).nullable().catch(null)

const models = z.object({ models: z.array(z.unknown()) }).transform((answer) => answer.models)
const data = z.object({ data: z.array(z.unknown()) }).transform((answer) => answer.data)

const bareModel = { maker: null, inputPrice: null, outputPrice: null, releasedAt: null }

const OllamaModelSchema = z
  .object({
    name: ModelIdSchema,
    remote_host: z.unknown().optional(),
    remote_model: z.unknown().optional(),
    // Older versions do not say what a model does, so its name and family have to.
    capabilities: z.array(z.string()).nullable().catch(null),
    details: z.object({ family: z.string() }).nullable().catch(null),
  })
  .transform(({ name, remote_host, remote_model, capabilities, details }): ModelInfo | null => {
    // These run in Ollama's cloud, which would take the text off this computer.
    const inCloud = Boolean(remote_host || remote_model) || /[:-]cloud$/.test(name)

    const writes =
      capabilities?.includes('completion') ?? !/embed|bert/.test(`${name} ${details?.family}`)

    // `none` also works for a model that never reasons, but Ollama before 0.12.4 refuses it. Those
    // versions list no capabilities.
    const effort = capabilities ? 'none' : null

    return inCloud || !writes ? null : { ...bareModel, id: name, name, effort }
  })

// Its OpenAI-compatible API documents no reasoning effort, so Dogear sends none.
const LmStudioModelSchema = z
  .object({ key: ModelIdSchema, type: z.string(), display_name: text })
  .transform(({ key, type, display_name }): ModelInfo | null =>
    type === 'llm' ? { ...bareModel, id: key, name: display_name ?? key, effort: null } : null,
  )

// Before version 0.4
const OldLmStudioModelSchema = z
  .object({ id: ModelIdSchema, type: z.string() })
  .transform(({ id, type }): ModelInfo | null =>
    ['llm', 'vlm'].includes(type) ? { ...bareModel, id, name: id, effort: null } : null,
  )

interface App {
  name: string
  address: string
  // The first of these that answers with a list counts.
  lists: { path: string; entries: z.ZodType<unknown[]>; model: z.ZodType<ModelInfo | null> }[]
}

// The addresses that the apps use until their owner changes them. Dogear contacts no other for
// `local`.
const apps: App[] = [
  {
    name: 'Ollama',
    address: 'http://127.0.0.1:11434',
    lists: [{ path: '/api/tags', entries: models, model: OllamaModelSchema }],
  },
  {
    name: 'LM Studio',
    address: 'http://127.0.0.1:1234',
    lists: [
      { path: '/api/v1/models', entries: models, model: LmStudioModelSchema },
      { path: '/api/v0/models', entries: data, model: OldLmStudioModelSchema },
    ],
  },
]

// Only main knows the address.
export interface RunningApp extends LocalApp {
  // The address of its OpenAI-compatible API.
  baseUrl: string
}

// Null when the app does not run. Another program can use the same port, and its answer holds no
// list of models.
async function ask({ name, address, lists }: App, timeLimit: number): Promise<RunningApp | null> {
  const signal = AbortSignal.timeout(timeLimit)
  const running = { name, baseUrl: `${address}/v1` }

  try {
    for (const { path, entries, model } of lists) {
      const response = await fetch(address + path, { redirect: 'manual', signal })
      const body = await response.text()

      if (response.status === 401) return { ...running, models: null }

      const answer = entries.safeParse(parseJson(body)).data

      if (!answer) continue

      // Each entry on its own, so a bad one does not empty the list.
      const read = answer.map((entry) => model.safeParse(entry).data ?? null)

      return { ...running, models: read.filter((entry) => entry !== null) }
    }
  } catch {
    // Nothing listens there, or it hangs.
  }

  return null
}

function parseJson(body: string): unknown {
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}

// Asks every time, because the reader starts and quits these apps and downloads models in them.
export async function findLocalApps(timeLimit = 3000): Promise<RunningApp[]> {
  const found = await Promise.all(apps.map((app) => ask(app, timeLimit)))

  return found.filter((app) => app !== null)
}
