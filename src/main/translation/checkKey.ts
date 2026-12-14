import type { ProviderId } from '@shared/contracts'

export type KeyCheck = 'accepted' | 'refused' | 'unchecked'

const bearer = (key: string) => ({ authorization: `Bearer ${key}` })

// Requests that need a valid key and cost nothing.
const checks: Record<ProviderId, { path: string; headers: (key: string) => HeadersInit }> = {
  gateway: { path: '/credits', headers: bearer },
  openrouter: { path: '/key', headers: bearer },
  openai: { path: '/models', headers: bearer },
  anthropic: {
    path: '/models',
    headers: (key) => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
  },
  custom: { path: '/models', headers: bearer },
}

export async function checkKey(
  provider: ProviderId,
  baseUrl: string,
  key: string,
): Promise<KeyCheck> {
  const { path, headers } = checks[provider]

  try {
    const response = await fetch(baseUrl + path, {
      headers: headers(key),
      // A redirect could take the key to another address.
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    })

    // The status decides, even when the connection breaks before the body ends.
    await response.body?.cancel().catch(() => undefined)

    if (response.status === 401 || response.status === 403) return 'refused'

    return response.ok ? 'accepted' : 'unchecked'
  } catch {
    return 'unchecked'
  }
}
