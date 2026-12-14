import { logoPaths } from './logoPaths'

// Names of the makers that have a logo.
const names: Record<string, string> = {
  openai: 'OpenAI',
  google: 'Google',
  anthropic: 'Anthropic',
  meta: 'Meta',
  mistral: 'Mistral',
  deepseek: 'DeepSeek',
  xai: 'xAI',
  alibaba: 'Alibaba',
  groq: 'Groq',
  cohere: 'Cohere',
  minimax: 'MiniMax',
  moonshot: 'Moonshot AI',
  zai: 'Z.ai',
  amazon: 'Amazon',
  nvidia: 'NVIDIA',
  microsoft: 'Microsoft',
  tencent: 'Tencent',
  bytedance: 'ByteDance',
  xiaomi: 'Xiaomi',
  stepfun: 'StepFun',
  liquid: 'Liquid AI',
  inception: 'Inception',
  perplexity: 'Perplexity',
  vercel: 'Vercel',
  fireworks: 'Fireworks',
  openrouter: 'OpenRouter',
  huggingface: 'Hugging Face',
}

const aliases: Record<string, string> = {
  gateway: 'vercel',
  spacexai: 'xai',
  'x-ai': 'xai',
  grok: 'xai',
  moonshotai: 'moonshot',
  qwen: 'alibaba',
  'meta-llama': 'meta',
  mistralai: 'mistral',
  'deepseek-ai': 'deepseek',
  'bytedance-seed': 'bytedance',
  zhipu: 'zai',
  'z-ai': 'zai',
  aws: 'amazon',
}

// The maker of an ID that does not name one, such as `gpt-6-luna`.
const families: [RegExp, string][] = [
  [/whisper|gpt|codex|^o\d|^chat-latest/, 'openai'],
  [/llama/, 'meta'],
  [/qwen/, 'alibaba'],
  [/kimi/, 'moonshot'],
  [/gemma|gemini/, 'google'],
  [/mistral|voxtral|mixtral/, 'mistral'],
  [/claude/, 'anthropic'],
  [/deepseek/, 'deepseek'],
]

const paths = new Map<string, string | string[]>(Object.entries(logoPaths))

// The logo of a provider or a maker, by any of its names.
export function logoId(id: string): string {
  const key = id.toLowerCase()

  return Object.hasOwn(aliases, key) ? aliases[key] : key
}

// Undefined for a company without a logo.
export const logoOf = (id: string): string[] | undefined => {
  const path = paths.get(logoId(id))

  return path === undefined ? undefined : [path].flat()
}

export interface Lab {
  id: string
  // Null when neither the provider nor the ID tells the maker.
  name: string | null
}

// The company that made a model. Pass the one that the provider gave, when it gave one.
export function labOf(modelId: string, maker?: string | null): Lab {
  // OpenRouter marks an ID that follows the latest version with `~`.
  const model = modelId.toLowerCase().replace(/^~/, '')

  // Only `maker/model` names the maker. A longer path, as in Fireworks, starts with something else.
  const [prefix, name, ...rest] = model.split('/')
  const named = maker || (name && rest.length === 0 ? prefix : null)

  const id = logoId(named || (families.find(([family]) => family.test(model))?.[1] ?? 'generic'))

  return { id, name: Object.hasOwn(names, id) ? names[id] : (named ?? null) }
}
