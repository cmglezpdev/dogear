import { useEffect, useRef, useState } from 'react'
import { cn } from 'cn'
import { Check, ChevronsUpDown } from 'lucide-react'
import {
  ModelIdSchema,
  type ListModelsFailure,
  type ListModelsResult,
  type ModelChoice,
  type ModelInfo,
  type KeyedProviderId,
  type SavedKey,
} from '@shared/contracts'
import { providerName } from '@shared/providers'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Spinner } from '@/components/ui/spinner'
import { findModels, listedModel } from './findModels'
import { Logo } from './Logo'
import { labOf } from './logos'
import { SettingRow } from './SettingRow'

interface Choice {
  // Null until the reader chooses a model for a provider without a default.
  choice: ModelChoice | null
  onChoose: (choice: ModelChoice) => void
}

interface KeyedProps extends Choice {
  provider: KeyedProviderId
  saved: SavedKey
}

// The models of a provider with a saved key. The reader can also type the ID of one.
export function ProviderModels({ provider, saved, choice, onChoose }: KeyedProps) {
  const { result, retry } = useModels(provider, saved)

  return (
    <ModelPicker
      name={providerName({ provider, baseUrl: saved.baseUrl })}
      result={result}
      choice={choice}
      takesId
      onRetry={retry}
      onChoose={onChoose}
    />
  )
}

interface Props extends Choice {
  // Who lists the models.
  name: string
  // Null while the list loads.
  result: ListModelsResult | null
  // Whether the reader can use a model that is not in the list.
  takesId?: boolean
  error?: string
  onRetry: () => void
}

export function ModelPicker({ name, result, choice, takesId, error, onRetry, onChoose }: Props) {
  const [open, setOpen] = useState(false)

  const listed =
    choice && result?.status === 'listed' ? listedModel(result.models, choice.model) : undefined

  const price = listed && priceOf(listed)

  return (
    <SettingRow
      label="Model"
      description={
        price
          ? 'Price per million tokens, input / output.'
          : 'It translates the text that you select.'
      }
      error={error}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" className="w-full min-w-0 shrink font-normal">
            <span className="sr-only">Model:</span>
            {choice ? (
              <>
                <Logo id={labOf(choice.model, listed?.maker).id} />
                <span className="min-w-0 flex-1 truncate text-left">
                  {listed?.name ?? choice.model}
                </span>
              </>
            ) : (
              <span className="flex-1 text-left text-muted-foreground">Choose a model</span>
            )}
            {price && <span className="text-muted-foreground tabular-nums">{price}</span>}
            <ChevronsUpDown aria-hidden="true" className="opacity-50" />
          </Button>
        </PopoverTrigger>

        <PopoverContent align="end" aria-label="Choose a model" className="w-115 p-0">
          <ModelList
            name={name}
            result={result}
            current={choice?.model}
            takesId={takesId}
            onRetry={onRetry}
            onChoose={(next) => {
              onChoose(next)
              setOpen(false)
            }}
          />
        </PopoverContent>
      </Popover>
    </SettingRow>
  )
}

// The list of the saved key, or null while it loads. `saved` is a new object after every change of
// a key, so an answer never shows for another provider, key or address than it came from.
function useModels(provider: KeyedProviderId, saved: SavedKey) {
  const [attempt, setAttempt] = useState(0)

  const [answer, setAnswer] = useState<{
    saved: SavedKey
    attempt: number
    result: ListModelsResult
  } | null>(null)

  useEffect(() => {
    let current = true

    void window.dogear.listModels(provider).then((result) => {
      if (current) setAnswer({ saved, attempt, result })
    })

    return () => {
      current = false
    }
  }, [provider, saved, attempt])

  return {
    result: answer?.saved === saved && answer.attempt === attempt ? answer.result : null,
    retry: () => setAttempt(attempt + 1),
  }
}

interface ListProps {
  name: string
  result: ListModelsResult | null
  current: string | undefined
  takesId: boolean | undefined
  onRetry: () => void
  onChoose: (choice: ModelChoice) => void
}

function ModelList({ name, result, current, takesId, onRetry, onChoose }: ListProps) {
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)

  const models = result?.status === 'listed' ? result.models : []
  const typed = takesId ? ModelIdSchema.safeParse(query).data : undefined
  const prompt = takesId ? 'Search models or type an ID' : 'Search models'

  return (
    <>
      <Command shouldFilter={false} label={prompt} defaultValue={current}>
        <CommandInput ref={input} placeholder={prompt} value={query} onValueChange={setQuery} />

        {/* A long list keeps its height while a search shortens it. Above the button, the field
            would move under the reader's typing. */}
        <CommandList label="Models" className={cn(models.length > 6 && 'h-75')}>
          {result?.status === 'listed' && (
            <CommandEmpty>
              {models.length > 0 ? 'No models found.' : `${name} lists no models. Type an ID.`}
            </CommandEmpty>
          )}

          <CommandGroup>
            {findModels(models, query).map((model) => (
              <ModelRow
                key={model.id}
                model={model}
                checked={model.id === current}
                onSelect={() => onChoose({ model: model.id, effort: model.effort })}
              />
            ))}

            {typed && !listedModel(models, typed) && (
              <CommandItem value={typed} onSelect={() => onChoose({ model: typed, effort: null })}>
                <span className="truncate">Use &quot;{typed}&quot;</span>
              </CommandItem>
            )}
          </CommandGroup>
        </CommandList>
      </Command>

      {!result && (
        <p role="status" className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
          <Spinner aria-hidden="true" /> Loading models…
        </p>
      )}

      {/* Outside Command, which takes Enter for the list and would keep it from the button. */}
      {result?.status === 'failed' && (
        <div className="grid justify-items-start gap-2 p-3">
          <Alert variant="destructive" className="px-3 py-2">
            <AlertDescription>{failureText(result.reason, name)}</AlertDescription>
          </Alert>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              // The button goes away while the list loads.
              input.current?.focus()
              onRetry()
            }}
          >
            Try again
          </Button>
        </div>
      )}
    </>
  )
}

interface RowProps {
  model: ModelInfo
  checked: boolean
  onSelect: () => void
}

function ModelRow({ model, checked, onSelect }: RowProps) {
  const lab = labOf(model.id, model.maker)
  const price = priceOf(model)

  return (
    <CommandItem value={model.id} className="items-start" onSelect={onSelect}>
      <Check aria-hidden="true" className={cn('mt-0.5', !checked && 'invisible')} />
      <span className="mt-0.5">
        <Logo id={lab.id} />
      </span>
      <span className="grid min-w-0 flex-1">
        <span className="truncate">
          {model.name}
          {lab.name && <span className="sr-only"> by {lab.name}</span>}
        </span>
        {model.name !== model.id && (
          <span className="truncate text-xs text-muted-foreground">{model.id}</span>
        )}
      </span>
      {price && (
        <span className="text-xs leading-5 text-muted-foreground tabular-nums">{price}</span>
      )}
      {checked && <span className="sr-only">, in use</span>}
    </CommandItem>
  )
}

const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 4,
})

const priceOf = ({ inputPrice, outputPrice }: ModelInfo): string | null =>
  inputPrice === null || outputPrice === null
    ? null
    : `${dollars.format(inputPrice)} / ${dollars.format(outputPrice)}`

const failureText = (reason: ListModelsFailure, name: string): string =>
  ({
    'no-key': 'Dogear cannot read the saved key. Replace it.',
    refused: `${name} refused the saved key. Replace it, or try again.`,
    unreachable: `Dogear could not reach ${name}.`,
    unusable: `${name} did not answer with a list of models.`,
  })[reason]
