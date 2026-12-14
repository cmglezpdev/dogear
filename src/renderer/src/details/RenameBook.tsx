import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { BookDetailsSchema, type Book } from '@shared/contracts'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

export function RenameBook({
  book,
  titleId,
  className,
  onRename,
  onAllDetails,
}: {
  book: Book
  titleId: string
  className: string
  onRename: (title: string) => Promise<boolean>
  onAllDetails: (title: string) => void
}) {
  const [open, setOpen] = useState(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              variant="secondary"
              size="icon-sm"
              aria-label="Rename"
              aria-describedby={titleId}
              className={className}
              data-open={open || undefined}
            >
              <Pencil />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Rename</TooltipContent>
      </Tooltip>

      <PopoverContent align="start" aria-label="Rename book">
        <RenameForm
          title={book.title}
          onSave={async (title) => {
            if (await onRename(title)) setOpen(false)
          }}
          onAllDetails={onAllDetails}
        />
      </PopoverContent>
    </Popover>
  )
}

function RenameForm({
  title: stored,
  onSave,
  onAllDetails,
}: {
  title: string
  onSave: (title: string) => Promise<void>
  onAllDetails: (title: string) => void
}) {
  // Null until the reader types, so the field follows a title that changes while it is open.
  const [draft, setDraft] = useState<string | null>(null)
  const title = draft ?? stored
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  return (
    <form
      noValidate
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()

        const result = BookDetailsSchema.shape.title.safeParse(title)

        setError(result.success ? '' : result.error.issues[0].message)

        if (!result.success || saving) return

        setSaving(true)
        void onSave(result.data).finally(() => setSaving(false))
      }}
    >
      <Field className="gap-1.5" data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor="rename-title">Title</FieldLabel>
        {/* The popover focuses this field and selects its text. */}
        <Input
          id="rename-title"
          value={title}
          aria-required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'rename-error' : undefined}
          onChange={(event) => {
            setDraft(event.target.value)
            setError('')
          }}
        />
        {error && <FieldError id="rename-error">{error}</FieldError>}
      </Field>

      <div className="flex items-center justify-between">
        <Button type="submit" size="sm" disabled={saving}>
          Save
        </Button>
        <Button type="button" variant="link" size="sm" onClick={() => onAllDetails(title)}>
          All details…
        </Button>
      </div>
    </form>
  )
}
