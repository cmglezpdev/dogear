import { Fragment } from 'react'
import {
  ProviderIdSchema,
  type ModelChoice,
  type TranslationSettings as Translation,
} from '@shared/contracts'
import { modelInForce, providers } from '@shared/providers'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { KeyForm } from './KeyForm'
import { LanguageSetting } from './LanguageSetting'
import { LocalModels } from './LocalModels'
import { Logo } from './Logo'
import { ProviderModels } from './ModelPicker'
import { SettingRow } from './SettingRow'
import type { ProviderKeys } from './useProviderKeys'

interface Props {
  settings: Translation
  providerKeys: ProviderKeys
  onChange: (settings: Translation) => void
}

export function TranslationSettings({ settings, providerKeys, onChange }: Props) {
  const { provider } = settings
  const { keys, attempts, save, remove, dismiss } = providerKeys

  const model = {
    choice: modelInForce(settings),
    onChoose: (choice: ModelChoice) =>
      onChange({ ...settings, choices: { ...settings.choices, [provider]: choice } }),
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

        {provider === 'local' ? (
          <LocalModels {...model} />
        ) : (
          keys && (
            // The key makes a new form for each provider, so a typed key never stays for the next one.
            <Fragment key={provider}>
              <KeyForm
                provider={provider}
                saved={keys[provider]}
                attempt={attempts[provider]}
                onSave={save}
                onRemove={() => remove(provider)}
                onDismiss={() => dismiss(provider)}
              />

              {keys[provider] && (
                <ProviderModels provider={provider} saved={keys[provider]} {...model} />
              )}
            </Fragment>
          )
        )}
      </div>
    </section>
  )
}
