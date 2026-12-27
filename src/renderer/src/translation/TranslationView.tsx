import { useEffect, useRef, useState } from 'react'
import { cn } from 'cn'
import { toast } from 'sonner'
import { LanguageSchema, maxTranslation, type TranslateResult } from '@shared/contracts'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'

interface Props {
  text: string
  // The language of the settings. Another one typed here does not change it.
  language: string | null
  onBack: () => void
  onClose: () => void
  onOpenSettings: () => void
}

// Why there is no translation, and what the reader can do about it.
interface Problem {
  message: string
  // A step that is missing, and not an error
  plain?: boolean
  settings?: boolean
  retry?: boolean
}

type Failed = Extract<TranslateResult, { status: 'failed' }>

function problemOf({ reason, provider, detail }: Failed): Problem {
  switch (reason) {
    case 'no-key':
      return {
        message: 'To translate, choose an AI provider and add its API key.',
        plain: true,
        settings: true,
      }
    case 'no-model':
      return {
        message: `To translate with ${provider}, choose a model.`,
        plain: true,
        settings: true,
      }
    case 'refused':
      return {
        message: `${provider} refused the saved API key. Replace it in Settings.`,
        settings: true,
        retry: true,
      }
    case 'limited':
      return {
        message: detail
          ? `${provider} says: ${detail}`
          : `${provider} says that there are no credits left, or too many requests.`,
        retry: true,
      }
    case 'unreachable':
      return { message: `Dogear could not reach ${provider}.`, retry: true }
    case 'timed-out':
      return { message: `${provider} did not answer in ${detail}.`, retry: true }
    case 'unusable':
      return { message: `${provider} did not answer with a whole translation.`, retry: true }
    case 'rejected':
      return {
        message: detail ? `${provider} says: ${detail}` : `${provider} rejected the request.`,
        settings: true,
        retry: true,
      }
    case 'not-running':
      return {
        message:
          'Neither Ollama nor LM Studio is running on this computer. Start one, then try again.',
        settings: true,
        retry: true,
      }
    case 'model-gone':
      return {
        message: `No app on this computer has the model ${detail} now. Choose another one in Settings.`,
        settings: true,
        retry: true,
      }
  }
}

const tooLong: Problem = {
  message: `Select less text. Dogear translates up to ${maxTranslation.toLocaleString('en-US')} characters at a time.`,
  plain: true,
}

const noLanguage: Problem = {
  message: 'Type a language, or set one in Settings.',
  plain: true,
  settings: true,
}

export function TranslationView({ text, language, onBack, onClose, onOpenSettings }: Props) {
  const fits = text.length <= maxTranslation

  const [typed, setTyped] = useState(language ?? '')
  const [invalid, setInvalid] = useState('')

  // Every new object asks again, even for the same language. Null while there is nothing to ask.
  const [request, setRequest] = useState(language && fits ? { language } : null)
  const [answer, setAnswer] = useState<TranslateResult | null>(null)
  const [copied, setCopied] = useState(false)

  // Takes the focus when its control goes away. The field would take the selection off the page.
  const view = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!view.current?.contains(document.activeElement)) view.current?.focus()
  }, [])

  // A new request, and leaving this view, cancel the one that is running.
  useEffect(() => {
    if (!request) return

    let current = true

    void window.dogear.translate({ text, language: request.language }).then(
      (result) => {
        if (current) setAnswer(result)
      },
      (error) => {
        if (!current) return

        setAnswer({ status: 'canceled' })
        toast.error(`Could not translate the text. ${String(error)}`)
      },
    )

    return () => {
      current = false
      void window.dogear.cancelTranslation()
    }
  }, [request, text])

  const waiting = request !== null && answer === null

  const ask = (): void => {
    const next = LanguageSchema.safeParse(typed)

    if (!next.success) {
      setInvalid(next.error.issues[0].message)

      return
    }

    // Return repeats while it is held down.
    if (waiting && request.language === next.data) return

    setAnswer(null)
    setCopied(false)
    setRequest({ language: next.data })
  }

  const copy = (translation: string): void =>
    void navigator.clipboard.writeText(translation).then(
      () => setCopied(true),
      (error) => toast.error(`Could not copy the translation. ${String(error)}`),
    )

  const failure = answer?.status === 'failed' ? answer : null

  const problem = !fits
    ? tooLong
    : invalid
      ? { message: invalid }
      : !request
        ? noLanguage
        : failure && problemOf(failure)

  const asksLanguage = fits && failure?.reason !== 'no-key' && failure?.reason !== 'no-model'
  const translation = !problem && answer?.status === 'translated' ? answer.text : null

  return (
    <div ref={view} tabIndex={-1} className="grid gap-3 text-sm outline-none">
      {asksLanguage && (
        <form
          noValidate
          className="flex items-center gap-2.5"
          onSubmit={(event) => {
            event.preventDefault()
            ask()
          }}
        >
          <Label htmlFor="translate-to" className="font-normal text-muted-foreground">
            To
          </Label>
          <Input
            id="translate-to"
            className="h-8"
            autoFocus={!language}
            autoComplete="off"
            aria-describedby={problem ? 'translation-problem' : undefined}
            aria-invalid={invalid ? true : undefined}
            value={typed}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => {
              setTyped(event.target.value)
              setInvalid('')
            }}
          />
        </form>
      )}

      {/* Stays on the page, so a screen reader hears what appears in it. */}
      <div role="status" className="empty:hidden">
        {waiting && !problem && (
          <>
            <span className="sr-only">Translating…</span>
            <span aria-hidden="true" className="grid gap-2 py-1">
              <Skeleton className="h-2.5 w-11/12" />
              <Skeleton className="h-2.5 w-2/3" />
            </span>
          </>
        )}
        {translation !== null && (
          <p
            dir="auto"
            className="max-h-60 overflow-y-auto font-serif text-base leading-relaxed wrap-anywhere whitespace-pre-wrap"
            // The page keys scroll the translation and not the PDF, which hears the keys too.
            onKeyDown={(event) => event.stopPropagation()}
          >
            {translation}
          </p>
        )}
      </div>

      {problem && (
        <Alert
          id="translation-problem"
          variant={problem.plain ? 'default' : 'destructive'}
          className={problem.plain ? 'border-0 bg-transparent p-0' : 'px-3 py-2'}
        >
          <AlertDescription className={cn('wrap-anywhere', problem.plain && 'text-foreground')}>
            {problem.message}
          </AlertDescription>
        </Alert>
      )}

      <div className="flex flex-wrap gap-1 *:px-2.5">
        {problem?.settings && (
          <Button
            size="sm"
            variant={problem.plain ? 'default' : 'outline'}
            autoFocus={!asksLanguage}
            onClick={onOpenSettings}
          >
            Open Settings
          </Button>
        )}
        {problem?.retry && (
          <Button
            size="sm"
            variant={problem.settings ? 'ghost' : 'outline'}
            onClick={() => {
              view.current?.focus()
              ask()
            }}
          >
            Try again
          </Button>
        )}
        {translation !== null && (
          <Button size="sm" variant="outline" onClick={() => copy(translation)}>
            {copied ? 'Copied' : 'Copy'}
          </Button>
        )}
        <Button size="sm" variant="ghost" autoFocus={!fits} onClick={onBack}>
          Back
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
        <span role="status" className="sr-only">
          {copied && 'The translation is copied.'}
        </span>
      </div>
    </div>
  )
}
