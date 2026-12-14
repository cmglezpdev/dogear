import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { ProviderId, SavedKeys, SaveKey } from '@shared/contracts'
import { providers } from '@shared/providers'

export type SaveAttempt =
  { kind: 'saving' } | { kind: 'failed'; message: string } | { kind: 'unchecked' }

export interface ProviderKeys {
  // Null until main lists them.
  keys: SavedKeys | null
  attempts: Partial<Record<ProviderId, SaveAttempt>>
  // Tells whether the key was saved.
  save: (input: SaveKey) => Promise<boolean>
  remove: (provider: ProviderId) => Promise<void>
  dismiss: (provider: ProviderId) => void
}

// Belongs to the app and not to the Settings page, because a save goes on in main after the reader
// leaves the page.
export function useProviderKeys(): ProviderKeys {
  const [keys, setKeys] = useState<SavedKeys | null>(null)

  // Per provider, so a save that ends after the reader chose another provider stays with its own.
  const [attempts, setAttempts] = useState<ProviderKeys['attempts']>({})

  useEffect(() => {
    window.dogear.listKeys().then(setKeys, (error) => toast.error(String(error)))
  }, [])

  const setAttempt = (id: ProviderId, attempt?: SaveAttempt): void =>
    setAttempts((current) => ({ ...current, [id]: attempt }))

  const save = async (input: SaveKey): Promise<boolean> => {
    setAttempt(input.provider, { kind: 'saving' })

    try {
      const result = await window.dogear.saveKey(input)

      if (result.status === 'saved') {
        setKeys(result.keys)
        setAttempt(input.provider, result.checked ? undefined : { kind: 'unchecked' })

        return true
      }

      const message =
        result.status === 'refused'
          ? `${nameOf(input)} refused this key. Check it and try again.`
          : 'This Mac cannot encrypt the key, so Dogear did not save it.'

      setAttempt(input.provider, { kind: 'failed', message })
    } catch (error) {
      setAttempt(input.provider)
      toast.error(`Could not save the key. ${String(error)}`)
    }

    return false
  }

  const remove = async (provider: ProviderId): Promise<void> => {
    try {
      setKeys(await window.dogear.removeKey(provider))
      setAttempt(provider)
    } catch (error) {
      toast.error(`Could not remove the key. ${String(error)}`)
    }
  }

  return { keys, attempts, save, remove, dismiss: setAttempt }
}

const nameOf = (input: SaveKey): string =>
  input.provider === 'custom' ? new URL(input.baseUrl).host : providers[input.provider].name
