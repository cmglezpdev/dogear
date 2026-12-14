import { useState, type ComponentProps } from 'react'
import { ChevronRight } from 'lucide-react'
import { z } from 'zod'
import { detailsOf, type Book, type BookDetails } from '@shared/contracts'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { draftChanges, fieldText, parseDraft, type DetailName, type DetailsDraft } from './draft'

const bookOnly: DetailName[] = ['series', 'series_number', 'isbn']

export function DetailsForm({
  book,
  draft,
  onDraft,
  onSave,
}: {
  book: Book
  draft: DetailsDraft
  onDraft: (draft: DetailsDraft) => void
  onSave: (details: BookDetails) => Promise<void>
}) {
  const details = detailsOf(book)
  const changed = draftChanges(draft, details)
  const result = parseDraft(draft, details)

  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)

  const errors =
    tried && changed && !result.success ? z.flattenError(result.error).fieldErrors : undefined

  const [showBook, setShowBook] = useState(() =>
    bookOnly.some((name) => draft[name] ?? fieldText(details, name)),
  )

  const field = (name: DetailName) => ({
    name,
    value: draft[name] ?? fieldText(details, name),
    error: errors?.[name]?.[0],
    onChange: (value: string) => onDraft({ ...draft, [name]: value }),
  })

  return (
    <form
      noValidate
      aria-label="Book details"
      className="flex flex-col gap-4 pr-3 pl-1"
      onSubmit={(event) => {
        event.preventDefault()

        if (!changed || saving) return

        setTried(!result.success)

        if (!result.success) return

        setSaving(true)
        void onSave(result.data).finally(() => setSaving(false))
      }}
    >
      <TextField
        {...field('title')}
        label="Title"
        hint={`Imported from ${book.file_name}`}
        aria-required
      />
      <TextField {...field('author')} label="Authors" />
      <TextField {...field('description')} label="Description" multiline />
      <TextField {...field('publisher')} label="Publisher or site" />
      <TextField
        {...field('published')}
        label="Published"
        placeholder="YYYY-MM-DD"
        hint="A year alone is fine."
      />
      <TextField {...field('language')} label="Language" placeholder="en" />
      <TextField {...field('source_url')} label="Source link" placeholder="https://" />

      {/* Only for books */}
      <Collapsible
        open={showBook || bookOnly.some((name) => errors?.[name])}
        onOpenChange={setShowBook}
      >
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" type="button" className="group -ml-2">
            <ChevronRight className="transition-transform group-data-[state=open]:rotate-90" />
            Book details
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="flex flex-col gap-4 pt-3">
          <TextField {...field('series')} label="Series" />
          <TextField {...field('series_number')} label="Number" inputMode="decimal" />
          <TextField {...field('isbn')} label="ISBN" />
        </CollapsibleContent>
      </Collapsible>

      {/* Actions */}
      <div className="sticky bottom-0 flex gap-2 border-t bg-card py-3">
        <Button type="submit" size="sm" disabled={!changed || saving}>
          Save
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!changed || saving}
          onClick={() => {
            onDraft({})
            setTried(false)
          }}
        >
          Cancel
        </Button>
      </div>
    </form>
  )
}

function TextField({
  name,
  label,
  hint,
  error,
  multiline = false,
  onChange,
  ...input
}: {
  name: DetailName
  label: string
  hint?: string
  error?: string
  multiline?: boolean
  value: string
  onChange: (value: string) => void
} & Pick<ComponentProps<'input'>, 'placeholder' | 'inputMode' | 'aria-required'>) {
  const id = `details-${name}`

  const control = {
    ...input,
    id,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' '),
  }

  return (
    <Field className="gap-1.5" data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>
        {label}
        {input['aria-required'] && (
          <span aria-hidden="true" className="text-destructive">
            *
          </span>
        )}
      </FieldLabel>
      {multiline ? (
        <Textarea
          {...control}
          className="max-h-60"
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <Input {...control} onChange={(event) => onChange(event.target.value)} />
      )}
      {hint && (
        <FieldDescription id={`${id}-hint`} className="break-words">
          {hint}
        </FieldDescription>
      )}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </Field>
  )
}
