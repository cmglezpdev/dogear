import { startTransition, useState } from 'react'
import { toast } from 'sonner'
import type { ProviderId, SavedKeys, SaveKey } from '@shared/contracts'
import { providers } from '@shared/providers'

export type SaveAttempt =
  { kind: 'saving' } | { kind: 'failed'; message: string } | { kind: 'unchecked' }

export interface ProviderKeys {
  // The keys when the app started or after `retry`, for `use`. It holds null when main could not
  // read them.
  listed: Promise<SavedKeys | null>
  retry: () => void
  // The keys after the last change. Null until the reader changes one.
  changed: SavedKeys | null
  attempts: Partial<Record<ProviderId, SaveAttempt>>
  // Tells whether the key was saved.
  save: (input: SaveKey) => Promise<boolean>
  remove: (provider: ProviderId) => Promise<void>
  dismiss: (provider: ProviderId) => void
}

// `use` throws what a promise rejects with, and that would take the whole app off the screen.
const listKeys = (): Promise<SavedKeys | null> =>
  window.dogear.listKeys().catch((error) => {
    toast.error(String(error))

    return null
  })

// Belongs to the app and not to the Settings page, because a save goes on in main after the reader
// leaves the page.
export function useProviderKeys(): ProviderKeys {
  const [listed, setListed] = useState(listKeys)
  const [changed, setChanged] = useState<SavedKeys | null>(null)

  // Per provider, so a save that ends after the reader chose another provider stays with its own.
  const [attempts, setAttempts] = useState<ProviderKeys['attempts']>({})

  const setAttempt = (id: ProviderId, attempt?: SaveAttempt): void =>
    setAttempts((current) => ({ ...current, [id]: attempt }))

  // The transition keeps the page as it is until main answers.
  const retry = (): void => startTransition(() => setListed(listKeys()))

  const save = async (input: SaveKey): Promise<boolean> => {
    setAttempt(input.provider, { kind: 'saving' })

    try {
      const result = await window.dogear.saveKey(input)

      if (result.status === 'saved') {
        setChanged(result.keys)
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
    // Before the removal, because the reader can save another key while it runs.
    setAttempt(provider)

    try {
      setChanged(await window.dogear.removeKey(provider))
    } catch (error) {
      toast.error(`Could not remove the key. ${String(error)}`)
    }
  }

  return { listed, retry, changed, attempts, save, remove, dismiss: setAttempt }
}

const nameOf = (input: SaveKey): string =>
  input.provider === 'custom' ? new URL(input.baseUrl).host : providers[input.provider].name
