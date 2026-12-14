import type { KeyedProviderId } from '@shared/contracts'
import { get, refusesKey } from './request'

export type KeyCheck = 'accepted' | 'refused' | 'unchecked'

// Requests that need a valid key and cost nothing.
const paths: Record<KeyedProviderId, string> = {
  gateway: '/credits',
  openrouter: '/key',
  openai: '/models',
  anthropic: '/models',
  custom: '/models',
}

export async function checkKey(
  provider: KeyedProviderId,
  baseUrl: string,
  key: string,
): Promise<KeyCheck> {
  try {
    const response = await get(provider, baseUrl + paths[provider], key)

    // The status decides, even when the connection breaks before the body ends.
    await response.body?.cancel().catch(() => undefined)

    if (refusesKey(response)) return 'refused'

    return response.ok ? 'accepted' : 'unchecked'
  } catch {
    return 'unchecked'
  }
}
