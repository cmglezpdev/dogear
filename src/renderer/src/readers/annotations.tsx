import { useCallback, useEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import type { Annotation, AnnotationColor, AnnotationDraft, BookId } from '@shared/contracts'
import { colorValues } from '@shared/annotationLook'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { RichTextEditor, bodyTooLong } from './RichText'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { TranslationView } from '@/translation/TranslationView'

export const colors: AnnotationColor[] = ['yellow', 'red', 'green', 'blue']

export const colorNames: Record<AnnotationColor, string> = {
  yellow: 'Yellow',
  red: 'Red',
  green: 'Green',
  blue: 'Blue',
}

export function useAnnotations(bookId: BookId) {
  const [annotations, setAnnotations] = useState<Annotation[]>([])
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)

  const alive = useRef(true)

  // Load annotations
  useEffect(() => {
    alive.current = true

    void window.dogear
      .listAnnotations(bookId)
      .then((items) => {
        if (alive.current) {
          setAnnotations(items)
          setLoaded(true)
        }
      })
      .catch((error) => {
        if (alive.current) setError(String(error))
      })

    return () => {
      alive.current = false
    }
  }, [bookId])

  // Mutations
  const create = useCallback(async (draft: AnnotationDraft) => {
    try {
      const item = await window.dogear.createAnnotation(draft)

      if (alive.current) setAnnotations((items) => [...items, item])

      return item
    } catch (error) {
      setError(`Could not save the note. ${String(error)}`)
    }
  }, [])

  const update = useCallback(async (item: Annotation) => {
    try {
      const saved = await window.dogear.updateAnnotation(item)

      if (alive.current)
        setAnnotations((items) => items.map((item) => (item.id === saved.id ? saved : item)))

      return saved
    } catch (error) {
      setError(`Could not save the note. ${String(error)}`)
    }
  }, [])

  const remove = useCallback(async (item: Annotation) => {
    try {
      await window.dogear.deleteAnnotation({ book_id: item.book_id, id: item.id })
      if (alive.current) setAnnotations((items) => items.filter((other) => other.id !== item.id))

      return true
    } catch (error) {
      setError(`Could not delete the note. ${String(error)}`)

      return false
    }
  }, [])

  return { annotations, create, update, remove, error, loaded }
}

export type AnnotationStore = ReturnType<typeof useAnnotations>

export interface PopoverSelection {
  value: AnnotationDraft | Annotation
  x: number
  y: number
}

// One colour of a ToggleGroup.
export function ColorCircle({ color, checked }: { color: AnnotationColor; checked: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <ToggleGroupItem
          value={color}
          className="size-5 min-w-5 rounded-full p-0 text-(--note-foreground) hover:text-(--note-foreground)"
          style={{ background: colorValues[color] }}
          aria-label={colorNames[color]}
        >
          {checked && <Check className="size-3" strokeWidth={3} />}
        </ToggleGroupItem>
      </TooltipTrigger>
      <TooltipContent>{colorNames[color]}</TooltipContent>
    </Tooltip>
  )
}

type ColorChoicesProps = { label: string } & (
  | {
      allowAll: true
      value: AnnotationColor | null
      onChange: (color: AnnotationColor | null) => void
    }
  | { allowAll?: false; value: AnnotationColor; onChange: (color: AnnotationColor) => void }
)

export function ColorChoices(props: ColorChoicesProps) {
  return (
    <ToggleGroup
      type="single"
      spacing={1.5}
      className="flex-wrap justify-start"
      aria-label={props.label}
      value={props.value ?? 'all'}
      onValueChange={(chosen) => {
        if (chosen === 'all' && props.allowAll) {
          props.onChange(null)

          return
        }

        const color = colors.find((color) => color === chosen) ?? props.value

        if (color) props.onChange(color)
      }}
    >
      {props.allowAll && (
        <ToggleGroupItem value="all" className="h-7 px-2 text-[11px]">
          All
        </ToggleGroupItem>
      )}
      {colors.map((color) => (
        <ColorCircle key={color} color={color} checked={props.value === color} />
      ))}
    </ToggleGroup>
  )
}

export interface Translation {
  // The language of the settings
  language: string | null
  openSettings: () => void
}

export function AnnotationPopover({
  selection,
  store,
  translation,
  onClose,
}: {
  selection: PopoverSelection
  store: AnnotationStore
  translation: Translation
  onClose: () => void
}) {
  const [color, setColor] = useState(selection.value.color)
  const [body, setBody] = useState(selection.value.body)

  const [editing, setEditing] = useState(
    'id' in selection.value || selection.value.mark.type === 'note',
  )

  const [busy, setBusy] = useState(false)
  const focusEditor = selection.value.mark.type !== 'ink'

  // A colour and a comment that are not saved wait here while the translation is open.
  const { mark } = selection.value
  const quote = mark.type === 'highlight' ? mark.quote : null
  const [translating, setTranslating] = useState(false)
  const [returned, setReturned] = useState(false)

  const translate = quote !== null && (
    <Button
      variant="ghost"
      // Back goes away under the focus. The comment editor takes it when it is open.
      autoFocus={returned && !editing}
      disabled={busy}
      onClick={() => setTranslating(true)}
    >
      Translate
    </Button>
  )

  const save = async (chosen: AnnotationColor): Promise<void> => {
    setBusy(true)
    const value = { ...selection.value, color: chosen, body }
    const saved = 'id' in value ? await store.update(value) : await store.create(value)

    setBusy(false)
    if (saved) onClose()
  }

  return (
    <Popover
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <PopoverAnchor asChild>
        <span className="fixed size-0" style={{ left: selection.x, top: selection.y }} />
      </PopoverAnchor>

      <PopoverContent
        aria-label={translating ? 'Translation' : 'Edit note'}
        className="w-90 rounded-[10px] p-3 text-xs"
        sideOffset={0}
        collisionPadding={12}
        // Radix would focus a colour, whose tooltip then consumes Escape.
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onMouseDown={(event) => event.stopPropagation()}
      >
        {translating && quote !== null ? (
          <TranslationView
            text={quote}
            language={translation.language}
            onBack={() => {
              setTranslating(false)
              setReturned(true)
            }}
            onClose={onClose}
            onOpenSettings={translation.openSettings}
          />
        ) : (
          <>
            <ColorChoices
              label="Colors"
              value={color}
              onChange={(chosen) => {
                setColor(chosen)
                if (!editing && !busy) void save(chosen)
              }}
            />

            {editing ? (
              <>
                <Label
                  className="mt-3 text-xs text-muted-foreground"
                  onClick={() => document.getElementById('annotation-comment')?.focus()}
                >
                  Comment
                </Label>
                <RichTextEditor
                  id="annotation-comment"
                  className="my-1.5"
                  autoFocus={focusEditor}
                  label="Comment"
                  value={body}
                  onChange={setBody}
                />
                <div className="mt-2 flex gap-1">
                  <Button disabled={busy || bodyTooLong(body)} onClick={() => void save(color)}>
                    Save
                  </Button>
                  {translate}
                  {'id' in selection.value && (
                    <Button
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        const item = selection.value

                        if ('id' in item)
                          void store.remove(item).then((removed) => {
                            if (removed) onClose()
                          })
                      }}
                    >
                      Delete
                    </Button>
                  )}
                  <Button variant="ghost" disabled={busy} onClick={onClose}>
                    Close
                  </Button>
                </div>
              </>
            ) : (
              <div className="mt-2 flex gap-1">
                {translate}
                <Button variant="ghost" onClick={() => setEditing(true)}>
                  Add comment
                </Button>
                <Button variant="ghost" onClick={onClose}>
                  Close
                </Button>
              </div>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}
