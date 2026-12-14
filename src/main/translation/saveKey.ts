import { SaveKeySchema, type SaveKeyResult } from '@shared/contracts'
import { providers } from '@shared/providers'
import { checkKey } from './checkKey'
import type { Cipher, KeyStore } from './keys'

export async function saveKey(
  payload: unknown,
  { cipher, keys, check = checkKey }: { cipher: Cipher; keys: KeyStore; check?: typeof checkKey },
): Promise<SaveKeyResult> {
  const parsed = SaveKeySchema.safeParse(payload)

  // A zod message can quote a part of the payload, and the renderer gets it.
  if (!parsed.success) throw new Error('This is not a key that Dogear can save.')

  if (!(await cipher.isAvailable())) return { status: 'unavailable' }

  const input = parsed.data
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
