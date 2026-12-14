import { useState } from 'react'
import { LanguageSchema } from '@shared/contracts'
import { Input } from '@/components/ui/input'
import { SettingRow } from './SettingRow'

interface Props {
  language: string | null
  onChange: (language: string | null) => void
}

export function LanguageSetting({ language, onChange }: Props) {
  // Null while the reader has not edited the saved language.
  const [typed, setTyped] = useState<string | null>(null)
  const [error, setError] = useState<string>()

  const save = (): void => {
    if (typed === null) return

    const parsed = typed.trim() ? LanguageSchema.safeParse(typed) : null

    if (parsed && !parsed.success) {
      setError(parsed.error.issues[0].message)

      return
    }

    const next = parsed?.data ?? null

    setTyped(null)
    if (next !== language) onChange(next)
  }

  return (
    <SettingRow
      label="Translate to"
      input="translation-language"
      description="Type any language."
      error={error}
    >
      <Input
        id="translation-language"
        autoComplete="off"
        aria-describedby={
          error
            ? 'translation-language-hint translation-language-error'
            : 'translation-language-hint'
        }
        aria-invalid={error ? true : undefined}
        value={typed ?? language ?? ''}
        onChange={(event) => {
          setTyped(event.target.value)
          setError(undefined)
        }}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === 'Enter') save()
        }}
      />
    </SettingRow>
  )
}
