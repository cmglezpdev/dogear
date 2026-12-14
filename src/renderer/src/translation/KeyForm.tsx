import { useEffect, useRef, useState, type FormEvent } from 'react'
import { z } from 'zod'
import {
  BaseUrlSchema,
  SaveKeySchema,
  type KeyedProviderId,
  type SavedKey,
  type SaveKey,
} from '@shared/contracts'
import { providers } from '@shared/providers'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { SettingRow } from './SettingRow'
import type { SaveAttempt } from './useProviderKeys'

interface Props {
  provider: KeyedProviderId
  saved: SavedKey | undefined
  attempt: SaveAttempt | undefined
  // Tells whether the key was saved.
  onSave: (input: SaveKey) => Promise<boolean>
  onRemove: () => Promise<void>
  onDismiss: () => void
}

export function KeyForm({ provider, saved, attempt, onSave, onRemove, onDismiss }: Props) {
  const { name, keyPage } = providers[provider]
  const custom = provider === 'custom'

  const [key, setKey] = useState('')
  // Null while the reader has not edited the saved address.
  const [editedUrl, setEditedUrl] = useState<string | null>(null)
  const url = editedUrl ?? saved?.baseUrl ?? ''
  const [replacing, setReplacing] = useState(false)
  const [errors, setErrors] = useState<{ baseUrl?: string[]; key?: string[] }>({})

  const newUrl = custom && saved && BaseUrlSchema.safeParse(url).data !== saved.baseUrl
  const saving = attempt?.kind === 'saving'
  // A refusal also opens the form again after the reader left the page during the check.
  const refused = attempt?.kind === 'failed'
  const mode = saving ? 'saving' : !saved || replacing || newUrl || refused ? 'editing' : 'saved'

  // A control that goes away or turns off loses the focus. It moves to the one in its place.
  const control = useRef<HTMLElement | null>(null)
  const lastMode = useRef(mode)

  useEffect(() => {
    if (lastMode.current === mode) return

    lastMode.current = mode

    if (document.activeElement === document.body) control.current?.focus()
  }, [mode])

  const dismissFailure = (): void => {
    if (!refused) return

    setReplacing(true)
    onDismiss()
  }

  const reset = (): void => {
    setKey('')
    setEditedUrl(null)
    setReplacing(false)
    setErrors({})
    onDismiss()
  }

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()

    if (mode !== 'editing') return

    const input = SaveKeySchema.safeParse(
      custom ? { provider, baseUrl: url, key } : { provider, key },
    )

    setErrors(input.success ? {} : z.flattenError(input.error).fieldErrors)

    if (!input.success || !(await onSave(input.data))) return

    setKey('')
    setEditedUrl(null)
    setReplacing(false)
  }

  const urlError = errors.baseUrl?.[0]

  const keyError = errors.key?.[0] ?? (attempt?.kind === 'failed' ? attempt.message : undefined)

  return (
    <form noValidate aria-label={`${name} key`} className="divide-y" onSubmit={submit}>
      {custom && (
        <SettingRow
          label="Base URL"
          input="provider-url"
          description="Any OpenAI-compatible API."
          error={urlError}
        >
          <Input
            id="provider-url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://"
            aria-describedby={
              urlError ? 'provider-url-hint provider-url-error' : 'provider-url-hint'
            }
            aria-invalid={urlError ? true : undefined}
            disabled={saving}
            value={url}
            onChange={(event) => {
              setEditedUrl(event.target.value)
              setErrors({ ...errors, baseUrl: undefined })
              dismissFailure()
            }}
          />
        </SettingRow>
      )}

      {/* The keys give each row its own buttons. Without them, Replace turns into Save during its own
          click, and the click then submits the form. */}
      {mode === 'saved' && saved ? (
        <SettingRow
          key="saved"
          label="API key"
          description={
            <span role="status">
              {attempt?.kind === 'unchecked'
                ? 'The key is saved, but it could not be checked.'
                : 'Encrypted with a key in the macOS Keychain.'}
            </span>
          }
        >
          <span className="mr-2 tabular-nums">
            <span aria-hidden="true">•••• {saved.lastFour}</span>
            <span className="sr-only">Key that ends in {saved.lastFour}</span>
          </span>
          <Button
            ref={(button) => void (control.current = button)}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              onDismiss()
              setReplacing(true)
            }}
          >
            Replace
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={(event) => {
              // This button takes the place of Save and Cancel, so the second click of a double
              // click on them lands here.
              if (event.detail < 2) void onRemove()
            }}
          >
            Remove
          </Button>
        </SettingRow>
      ) : (
        <SettingRow
          key="editing"
          label="API key"
          input="provider-key"
          description={
            <>
              {newUrl
                ? 'Paste the key for the new URL. The saved key works only with the old one.'
                : 'Encrypted with a key in the macOS Keychain.'}{' '}
              {keyPage && (
                <a
                  href={keyPage}
                  target="_blank"
                  rel="noreferrer"
                  className="whitespace-nowrap underline underline-offset-4 hover:text-foreground"
                >
                  Get a key
                </a>
              )}
            </>
          }
          error={keyError}
        >
          <Input
            ref={(input) => void (control.current = input)}
            id="provider-key"
            type="password"
            autoComplete="off"
            placeholder="Paste a key"
            aria-describedby={
              keyError ? 'provider-key-hint provider-key-error' : 'provider-key-hint'
            }
            aria-invalid={keyError ? true : undefined}
            disabled={saving}
            value={key}
            onChange={(event) => {
              setKey(event.target.value)
              setErrors({ ...errors, key: undefined })
              dismissFailure()
            }}
          />
          <Button type="submit" disabled={saving}>
            {saving ? (
              <>
                <Spinner aria-hidden="true" /> Checking…
              </>
            ) : (
              'Save'
            )}
          </Button>
          {saved && !saving && (
            <Button type="button" variant="ghost" onClick={reset}>
              Cancel
            </Button>
          )}
        </SettingRow>
      )}
    </form>
  )
}
