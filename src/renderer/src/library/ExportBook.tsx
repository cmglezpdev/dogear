import { useCallback, useEffect, useId, useState } from 'react'
import { Download } from 'lucide-react'
import { toast } from 'sonner'
import type { Annotation, AnnotationColor, Book, ExportOptions } from '@shared/contracts'
import { plainText } from '@shared/markdown'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { ToggleGroup } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ColorCircle, colors } from '@/readers/annotations'

const formatNotes: Record<Book['format'], string> = {
  pdf: 'The marks go in as PDF annotations, so you can edit them in other PDF apps.',
  epub: 'Each note goes in as a link to a Notes chapter at the end of the book.',
}

// Electron puts the channel and the error's class in front of the sentence main wrote.
const reason = (error: unknown): string =>
  String(error).replace(/^Error: Error invoking remote method '[^']*': (\w*Error: )?/, '')

const unplacedSentence = (count: number): string =>
  count === 1
    ? '1 mark was not found in the text. It is listed in the Notes chapter.'
    : `${count} marks were not found in the text. They are listed in the Notes chapter.`

function OptionRow({
  label,
  count,
  checked,
  onChange,
}: {
  label: string
  // Absent for an option that does not depend on the marks of the book.
  count?: number
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const id = useId()
  const empty = count === 0

  return (
    <div className="flex items-center gap-2.5">
      <Checkbox
        id={id}
        aria-describedby={count === undefined ? undefined : `${id}-count`}
        disabled={empty}
        checked={checked && !empty}
        onCheckedChange={(checked) => onChange(checked === true)}
      />
      <Label htmlFor={id} className="flex-1 font-normal">
        {label}
      </Label>
      {count !== undefined && (
        <span id={`${id}-count`} className="text-xs text-muted-foreground tabular-nums">
          {count}
        </span>
      )}
    </div>
  )
}

function ExportForm({ book, onClose }: { book: Book; onClose: () => void }) {
  const [annotations, setAnnotations] = useState<Annotation[] | null>(null)
  const [busy, setBusy] = useState(false)

  const [options, setOptions] = useState<ExportOptions>({
    details: true,
    highlights: true,
    notes: true,
    drawings: true,
    colors,
  })

  const change = (next: Partial<ExportOptions>): void =>
    setOptions((options) => ({ ...options, ...next }))

  useEffect(() => {
    void window.dogear.listAnnotations(book.id).then(setAnnotations, (error) => {
      toast.error(`Could not read the notes of this book. ${reason(error)}`)
      onClose()
    })
  }, [book.id, onClose])

  const marks = annotations ?? []

  const ofType = (type: Annotation['mark']['type']): number =>
    marks.filter((item) => item.mark.type === type).length

  const notes = marks.filter((item) => item.mark.type === 'note' || plainText(item.body)).length

  const exportBook = async (): Promise<void> => {
    setBusy(true)

    try {
      const result = await window.dogear.exportBook({ id: book.id, options })

      if (result.status === 'canceled') return

      toast.success(`Exported ${result.file_name}.`, {
        description: result.unplaced ? unplacedSentence(result.unplaced) : undefined,
      })

      onClose()
    } catch (error) {
      toast.error(`Could not export the book. ${reason(error)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Export book</DialogTitle>
        <DialogDescription className="wrap-anywhere">{book.title}</DialogDescription>
      </DialogHeader>

      {/* What goes in */}
      <div className="grid gap-3">
        <OptionRow
          label="Title and author"
          checked={options.details}
          onChange={(details) => change({ details })}
        />
        <OptionRow
          label="Highlights"
          count={ofType('highlight')}
          checked={options.highlights}
          onChange={(highlights) => change({ highlights })}
        />
        <OptionRow
          label="Notes and comments"
          count={notes}
          checked={options.notes}
          onChange={(notes) => change({ notes })}
        />
        {book.format === 'pdf' && (
          <OptionRow
            label="Drawings"
            count={ofType('ink')}
            checked={options.drawings}
            onChange={(drawings) => change({ drawings })}
          />
        )}
      </div>

      {marks.length > 0 && (
        <ToggleGroup
          type="multiple"
          spacing={1.5}
          aria-label="Colors to export"
          value={options.colors}
          onValueChange={(chosen) =>
            change({
              colors: colors.filter((color: AnnotationColor) => chosen.includes(color)),
            })
          }
        >
          {colors.map((color) => (
            <ColorCircle key={color} color={color} checked={options.colors.includes(color)} />
          ))}
        </ToggleGroup>
      )}

      <p className="text-xs leading-relaxed text-muted-foreground">{formatNotes[book.format]}</p>

      <DialogFooter>
        <DialogClose asChild>
          <Button variant="outline">Cancel</Button>
        </DialogClose>
        <Button disabled={busy || !annotations} onClick={() => void exportBook()}>
          {busy ? 'Exporting…' : 'Export…'}
        </Button>
      </DialogFooter>
    </>
  )
}

// Sits on the card's cover, next to the card button, because a button cannot hold another.
export function ExportBook({ book }: { book: Book }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DialogTrigger asChild>
            <Button
              variant="secondary"
              size="icon-sm"
              aria-label={`Export ${book.title}`}
              className="absolute top-2.5 left-2.5 opacity-0 shadow-sm group-hover:opacity-100 hover:bg-secondary focus-visible:opacity-100"
            >
              <Download />
            </Button>
          </DialogTrigger>
        </TooltipTrigger>
        <TooltipContent>Export</TooltipContent>
      </Tooltip>

      <DialogContent className="sm:max-w-sm">
        <ExportForm book={book} onClose={close} />
      </DialogContent>
    </Dialog>
  )
}
