import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ProviderIdSchema, type ProviderId, type SavedKeys, type SaveKey } from '@shared/contracts'
import { providers } from '@shared/providers'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { KeyForm, type SaveAttempt } from './KeyForm'
import { ProviderLogo } from './ProviderLogo'
import { SettingRow } from './SettingRow'

interface Props {
  provider: ProviderId
  onProvider: (provider: ProviderId) => void
}

export function TranslationSettings({ provider, onProvider }: Props) {
  const [keys, setKeys] = useState<SavedKeys | null>(null)

  // Per provider, so a save that ends after the reader chose another provider stays with its own.
  const [attempts, setAttempts] = useState<Partial<Record<ProviderId, SaveAttempt>>>({})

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

  const remove = async (): Promise<void> => {
    try {
      setKeys(await window.dogear.removeKey(provider))
      setAttempt(provider)
    } catch (error) {
      toast.error(`Could not remove the key. ${String(error)}`)
    }
  }

  return (
    <section aria-label="Translation" className="mt-12 grid max-w-2xl gap-4 text-sm">
      <div className="grid gap-1.5">
        <h2 className="font-medium">Translation</h2>
        <p className="text-muted-foreground">
          Dogear sends only the text you select to the provider you choose, and only when you choose
          Translate.
        </p>
      </div>

      <div className="divide-y border-y">
        <SettingRow label="Provider" description="Dogear keeps one key for each provider.">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            spacing={1}
            className="w-full flex-wrap justify-end"
            aria-label="Provider"
            value={provider}
            onValueChange={(value) => {
              const next = ProviderIdSchema.safeParse(value)

              if (next.success) onProvider(next.data)
            }}
          >
            {ProviderIdSchema.options.map((id) => (
              <ToggleGroupItem key={id} value={id}>
                <ProviderLogo provider={id} />
                {providers[id].name}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </SettingRow>

        {/* The key makes a new form for each provider, so a typed key never stays for the next one. */}
        {keys && (
          <KeyForm
            key={provider}
            provider={provider}
            saved={keys[provider]}
            attempt={attempts[provider]}
            onSave={save}
            onRemove={remove}
            onDismiss={() => setAttempt(provider)}
          />
        )}
      </div>
    </section>
  )
}

const nameOf = (input: SaveKey): string =>
  input.provider === 'custom' ? new URL(input.baseUrl).host : providers[input.provider].name
