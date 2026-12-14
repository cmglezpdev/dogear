import { safeStorage } from 'electron'
import type { Cipher } from './keys'

export const cipher: Cipher = {
  // `isAsyncEncryptionAvailable` answers true even when the Keychain gave no key, and encrypting an
  // empty text always works. Only encrypting some text tells.
  isAvailable: () =>
    safeStorage.encryptStringAsync('Dogear').then(
      () => true,
      () => false,
    ),
  encrypt: (text) => safeStorage.encryptStringAsync(text),
  decrypt: async (sealed) => (await safeStorage.decryptStringAsync(sealed)).result,
}
