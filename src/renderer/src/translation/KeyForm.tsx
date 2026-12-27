import { useCallback, useRef, useState, type FormEvent } from 'react'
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

  const keyProtection =
    window.dogear.platform === 'win32'
      ? 'Encrypted for your Windows account.'
      : 'Encrypted with a key in the macOS Keychain.'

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

  const form = useRef<HTMLFormElement>(null)
  // The key field or Replace, whichever shows.
  const control = useRef<HTMLElement | null>(null)

  // A control that goes away loses the focus, and the one that takes its place gets it. The ref of
  // the form is still empty when the form itself appears, so that moves no focus.
  const place = useCallback((element: HTMLElement | null) => {
    control.current = element

    if (form.current && document.activeElement === document.body) element?.focus()
  }, [])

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

    if (!input.success) return

    if (!(await onSave(input.data))) {
      // Unless the reader went somewhere else during the check
      if (form.current?.contains(document.activeElement)) control.current?.focus()

      return
    }

    setKey('')
    setEditedUrl(null)
    setReplacing(false)
  }

  const urlError = errors.baseUrl?.[0]

  const keyError = errors.key?.[0] ?? (attempt?.kind === 'failed' ? attempt.message : undefined)

  return (
    <form ref={form} noValidate aria-label={`${name} key`} className="divide-y" onSubmit={submit}>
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
            readOnly={saving}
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
                : keyProtection}
            </span>
          }
        >
          <span className="mr-2 tabular-nums">
            <span aria-hidden="true">•••• {saved.lastFour}</span>
            <span className="sr-only">Key that ends in {saved.lastFour}</span>
          </span>
          <Button
            ref={place}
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
                : keyProtection}{' '}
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
            ref={place}
            id="provider-key"
            type="password"
            autoComplete="off"
            placeholder="Paste a key"
            aria-describedby={
              keyError ? 'provider-key-hint provider-key-error' : 'provider-key-hint'
            }
            aria-invalid={keyError ? true : undefined}
            readOnly={saving}
            value={key}
            onChange={(event) => {
              setKey(event.target.value)
              setErrors({ ...errors, key: undefined })
              dismissFailure()
            }}
          />
          {/* A disabled button would lose the focus. `submit` ignores a click during the check. */}
          <Button type="submit" aria-disabled={saving} className="aria-disabled:opacity-50">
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
