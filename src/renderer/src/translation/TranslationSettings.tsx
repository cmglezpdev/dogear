import { ProviderIdSchema, type ProviderId } from '@shared/contracts'
import { providers } from '@shared/providers'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { KeyForm } from './KeyForm'
import { ProviderLogo } from './ProviderLogo'
import { SettingRow } from './SettingRow'
import type { ProviderKeys } from './useProviderKeys'

interface Props {
  provider: ProviderId
  providerKeys: ProviderKeys
  onProvider: (provider: ProviderId) => void
}

export function TranslationSettings({ provider, providerKeys, onProvider }: Props) {
  const { keys, attempts, save, remove, dismiss } = providerKeys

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
            onRemove={() => remove(provider)}
            onDismiss={() => dismiss(provider)}
          />
        )}
      </div>
    </section>
  )
}
