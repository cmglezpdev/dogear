import type { ProviderId } from './contracts'

interface ProviderInfo {
  name: string
  // The address of the API. The reader gives the one of `custom`.
  baseUrl: string | null
  // The page where the reader gets a key.
  keyPage: string | null
}

export const providers = {
  gateway: {
    name: 'Vercel AI Gateway',
    baseUrl: 'https://ai-gateway.vercel.sh/v1',
    keyPage: 'https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys',
  },
  openrouter: {
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyPage: 'https://openrouter.ai/settings/keys',
  },
  openai: {
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    keyPage: 'https://platform.openai.com/api-keys',
  },
  anthropic: {
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    keyPage: 'https://platform.claude.com/settings/keys',
  },
  custom: { name: 'Custom', baseUrl: null, keyPage: null },
} as const satisfies Record<ProviderId, ProviderInfo>
