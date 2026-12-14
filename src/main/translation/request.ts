import type { KeyedProviderId } from '@shared/contracts'

const bearer = (key: string) => ({ authorization: `Bearer ${key}` })

const keyHeaders: Record<KeyedProviderId, (key: string) => HeadersInit> = {
  gateway: bearer,
  openrouter: bearer,
  openai: bearer,
  anthropic: (key) => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
  custom: bearer,
}

// A GET to a provider. The time limit covers the body too. Without a key, the request is anonymous.
export const get = (
  provider: KeyedProviderId,
  url: string,
  key: string | null,
): Promise<Response> =>
  fetch(url, {
    headers: key === null ? {} : keyHeaders[provider](key),
    // A redirect could take the key to another address.
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  })

export const refusesKey = ({ status }: Response): boolean => status === 401 || status === 403
