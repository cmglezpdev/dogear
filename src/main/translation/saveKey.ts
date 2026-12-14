import type { SaveKey, SaveKeyResult } from '@shared/contracts'
import { providers } from '@shared/providers'
import { checkKey } from './checkKey'
import type { Cipher, KeyStore } from './keys'

export async function saveKey(
  input: SaveKey,
  { cipher, keys, check = checkKey }: { cipher: Cipher; keys: KeyStore; check?: typeof checkKey },
): Promise<SaveKeyResult> {
  if (!(await cipher.isAvailable())) return { status: 'unavailable' }

  const { provider, key } = input
  const baseUrl = input.provider === 'custom' ? input.baseUrl : providers[input.provider].baseUrl
  const result = await check(provider, baseUrl, key)

  if (result === 'refused') return { status: 'refused' }

  return {
    status: 'saved',
    checked: result === 'accepted',
    keys: await keys.save({ provider, baseUrl, key }),
  }
}
