import type { ProviderId } from '@shared/contracts'
import { get, refusesKey } from './request'

export type KeyCheck = 'accepted' | 'refused' | 'unchecked'

// Requests that need a valid key and cost nothing.
const paths: Record<ProviderId, string> = {
  gateway: '/credits',
  openrouter: '/key',
  openai: '/models',
  anthropic: '/models',
  custom: '/models',
}

export async function checkKey(
  provider: ProviderId,
  baseUrl: string,
  key: string,
): Promise<KeyCheck> {
  try {
    const response = await get(provider, baseUrl + paths[provider], key)

    await response.body?.cancel()

    if (refusesKey(response)) return 'refused'

    return response.ok ? 'accepted' : 'unchecked'
  } catch {
    return 'unchecked'
  }
}
