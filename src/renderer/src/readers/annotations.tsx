import { useCallback, useEffect, useRef, useState } from 'react'
import type { Annotation, AnnotationColor, AnnotationDraft, BookId } from '@shared/contracts'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

export const colors: AnnotationColor[] = ['yellow', 'red', 'green', 'blue']

export const colorNames: Record<AnnotationColor, string> = {
  yellow: 'Amarillo',
  red: 'Rojo',
  green: 'Verde',
  blue: 'Azul',
}

export const colorValues: Record<AnnotationColor, string> = {
  yellow: '#f1cc43',
  red: '#ee7773',
  green: '#80bc79',
  blue: '#78a9e5',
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
      setError(`No se pudo guardar la nota. ${String(error)}`)
    }
  }, [])

  const update = useCallback(async (item: Annotation) => {
    try {
      const saved = await window.dogear.updateAnnotation(item)

      if (alive.current)
        setAnnotations((items) => items.map((item) => (item.id === saved.id ? saved : item)))

      return saved
    } catch (error) {
      setError(`No se pudo guardar la nota. ${String(error)}`)
    }
  }, [])

  const remove = useCallback(async (item: Annotation) => {
    try {
      await window.dogear.deleteAnnotation({ book_id: item.book_id, id: item.id })
      if (alive.current) setAnnotations((items) => items.filter((other) => other.id !== item.id))

      return true
    } catch (error) {
      setError(`No se pudo eliminar la nota. ${String(error)}`)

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
          Todos
        </ToggleGroupItem>
      )}
      {colors.map((color) => (
        <Tooltip key={color}>
          <TooltipTrigger asChild>
            <ToggleGroupItem
              value={color}
              className="size-7 rounded-full p-1.5 aria-checked:ring-2 aria-checked:ring-foreground aria-checked:ring-offset-2 aria-checked:ring-offset-background"
              aria-label={colorNames[color]}
            >
              <span
                className="size-4 shrink-0 rounded-full"
                style={{ background: colorValues[color] }}
              />
            </ToggleGroupItem>
          </TooltipTrigger>
          <TooltipContent>{colorNames[color]}</TooltipContent>
        </Tooltip>
      ))}
    </ToggleGroup>
  )
}

export function AnnotationPopover({
  selection,
  store,
  onClose,
}: {
  selection: PopoverSelection
  store: AnnotationStore
  onClose: () => void
}) {
  const [color, setColor] = useState(selection.value.color)
  const [body, setBody] = useState(selection.value.body)

  const [editing, setEditing] = useState(
    'id' in selection.value || selection.value.mark.type === 'note',
  )

  const [busy, setBusy] = useState(false)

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
        aria-label="Editar nota"
        className="w-80 rounded-[10px] p-3 text-xs"
        sideOffset={0}
        collisionPadding={12}
        onOpenAutoFocus={(event) => {
          if (!editing) event.preventDefault()
        }}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <ColorChoices
          label="Colores"
          value={color}
          onChange={(chosen) => {
            setColor(chosen)
            if (!editing && !busy) void save(chosen)
          }}
        />

        {editing ? (
          <>
            <Label htmlFor="annotation-comment" className="mt-3 text-xs text-muted-foreground">
              Comentario
            </Label>
            <Textarea
              id="annotation-comment"
              className="my-1.5 min-h-[82px] resize-y text-xs md:text-xs"
              autoFocus
              aria-label="Comentario"
              value={body}
              onChange={(event) => setBody(event.target.value)}
              maxLength={100000}
            />
            <div className="mt-2 flex gap-1">
              <Button disabled={busy} onClick={() => void save(color)}>
                Guardar
              </Button>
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
                  Eliminar
                </Button>
              )}
              <Button variant="ghost" disabled={busy} onClick={onClose}>
                Cerrar
              </Button>
            </div>
          </>
        ) : (
          <div className="mt-2 flex gap-1">
            <Button variant="ghost" onClick={() => setEditing(true)}>
              Comentar
            </Button>
            <Button variant="ghost" onClick={onClose}>
              Cerrar
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
