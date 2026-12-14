import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import {
  ProviderIdSchema,
  type ProviderId,
  type SavedKeys,
  type SaveKey,
  type TranslationSettings as Translation,
} from '@shared/contracts'
import { modelInForce, providerName, providers } from '@shared/providers'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { KeyForm, type SaveAttempt } from './KeyForm'
import { Logo } from './Logo'
import { ModelPicker } from './ModelPicker'
import { SettingRow } from './SettingRow'

interface Props {
  settings: Translation
  onChange: (settings: Translation) => void
}

export function TranslationSettings({ settings, onChange }: Props) {
  const { provider } = settings
  const [keys, setKeys] = useState<SavedKeys | null>(null)
  const saved = keys?.[provider]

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
          ? `${providerName(input)} refused this key. Check it and try again.`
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

              if (next.success) onChange({ ...settings, provider: next.data })
            }}
          >
            {ProviderIdSchema.options.map((id) => (
              <ToggleGroupItem key={id} value={id}>
                <Logo id={id} />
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
            saved={saved}
            attempt={attempts[provider]}
            onSave={save}
            onRemove={remove}
            onDismiss={() => setAttempt(provider)}
          />
        )}

        {saved && (
          <ModelPicker
            key={`${provider} model`}
            provider={provider}
            saved={saved}
            choice={modelInForce(settings)}
            onChoose={(choice) =>
              onChange({ ...settings, choices: { ...settings.choices, [provider]: choice } })
            }
          />
        )}
      </div>
    </section>
  )
}
