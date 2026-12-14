import { Suspense, use } from 'react'
import {
  ProviderIdSchema,
  type ModelChoice,
  type TranslationSettings as Translation,
} from '@shared/contracts'
import { modelInForce, providers } from '@shared/providers'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { KeyForm } from './KeyForm'
import { LanguageSetting } from './LanguageSetting'
import { Logo } from './Logo'
import { ModelPicker } from './ModelPicker'
import { SettingRow } from './SettingRow'
import type { ProviderKeys } from './useProviderKeys'

interface Props {
  settings: Translation
  providerKeys: ProviderKeys
  onChange: (settings: Translation) => void
}

export function TranslationSettings({ settings, providerKeys, onChange }: Props) {
  const { provider } = settings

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
        <LanguageSetting
          language={settings.language}
          onChange={(language) => onChange({ ...settings, language })}
        />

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

        <Suspense>
          {/* The key makes a new form for each provider, so a typed key never stays for the next one. */}
          <ProviderSettings
            key={provider}
            settings={settings}
            providerKeys={providerKeys}
            onChange={onChange}
          />
        </Suspense>
      </div>
    </section>
  )
}

function ProviderSettings({ settings, providerKeys, onChange }: Props) {
  const { provider, choices } = settings
  const { listed, retry, changed, attempts, save, remove, dismiss } = providerKeys
  const keys = changed ?? use(listed)
  const saved = keys?.[provider]

  const choose = (choice: ModelChoice): void =>
    onChange({ ...settings, choices: { ...choices, [provider]: choice } })

  if (!keys)
    return (
      <SettingRow label="API key" description="Dogear could not read the saved keys.">
        <Button variant="outline" size="sm" onClick={retry}>
          Try again
        </Button>
      </SettingRow>
    )

  return (
    <>
      <KeyForm
        provider={provider}
        saved={saved}
        attempt={attempts[provider]}
        onSave={save}
        onRemove={() => remove(provider)}
        onDismiss={() => dismiss(provider)}
      />

      {saved && (
        <ModelPicker
          provider={provider}
          saved={saved}
          choice={modelInForce(settings)}
          onChoose={choose}
        />
      )}
    </>
  )
}
