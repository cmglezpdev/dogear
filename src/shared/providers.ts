import type { ModelChoice, ProviderId, TranslationSettings } from './contracts'

interface ProviderInfo {
  name: string
  // The address of the API. The reader gives the one of `custom`, and Dogear finds the one of `local`.
  baseUrl: string | null
  // The page where the reader gets a key.
  keyPage: string | null
  // The model that translates until the reader chooses one.
  defaultModel: ModelChoice | null
}

export const providers = {
  gateway: {
    name: 'Vercel AI Gateway',
    baseUrl: 'https://ai-gateway.vercel.sh/v1',
    keyPage: 'https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys',
    defaultModel: { model: 'anthropic/claude-haiku-5.5', effort: 'none' },
  },
  openrouter: {
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyPage: 'https://openrouter.ai/settings/keys',
    defaultModel: { model: 'anthropic/claude-haiku-5.5', effort: 'none' },
  },
  openai: {
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    keyPage: 'https://platform.openai.com/api-keys',
    defaultModel: { model: 'gpt-6-luna', effort: 'none' },
  },
  anthropic: {
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    keyPage: 'https://platform.claude.com/settings/keys',
    defaultModel: { model: 'claude-haiku-5-5', effort: 'none' },
  },
  local: { name: 'Local', baseUrl: null, keyPage: null, defaultModel: null },
  custom: { name: 'Custom', baseUrl: null, keyPage: null, defaultModel: null },
} as const satisfies Record<ProviderId, ProviderInfo>

// A custom provider goes by the host of its address.
export const providerName = (of: { provider: ProviderId; baseUrl?: string }): string =>
  (of.provider === 'custom' && URL.parse(of.baseUrl ?? '')?.host) || providers[of.provider].name

// The model that translates with the chosen provider. Null when the reader has to choose one.
export const modelInForce = ({ provider, choices }: TranslationSettings): ModelChoice | null =>
  choices[provider] ?? providers[provider].defaultModel
