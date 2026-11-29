import { useCallback, useEffect, useRef, useState } from 'react'
import {
  defaultColorLabels,
  type Annotation,
  type AnnotationColor,
  type AnnotationDraft,
  type BookId,
  type ColorLabels,
} from '@shared/contracts'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'

export const colors: AnnotationColor[] = ['yellow', 'red', 'green', 'blue']

export const colorNames: ColorLabels = {
  yellow: 'Amarillo',
  red: 'Rojo',
  green: 'Verde',
  blue: 'Azul',
}

export const colorValues: ColorLabels = {
  yellow: '#f1cc43',
  red: '#ee7773',
  green: '#80bc79',
  blue: '#78a9e5',
}

export function useAnnotations(bookId: BookId) {
  const [annotations, setAnnotations] = useState<Annotation[]>([])
  const [labels, setLabels] = useState(defaultColorLabels)
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)

  const alive = useRef(true)

  // Load annotations
  useEffect(() => {
    alive.current = true

    void Promise.all([window.dogear.listAnnotations(bookId), window.dogear.getColorLabels()])
      .then(([items, labels]) => {
        if (alive.current) {
          setAnnotations(items)
          setLabels(labels)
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

  const saveLabels = useCallback(async (labels: ColorLabels) => {
    try {
      setLabels(await window.dogear.saveColorLabels(labels))
    } catch (error) {
      setError(`No se pudieron guardar los colores. ${String(error)}`)
    }
  }, [])

  return { annotations, labels, create, update, remove, saveLabels, error, loaded }
}

export type AnnotationStore = ReturnType<typeof useAnnotations>

export interface PopoverSelection {
  value: AnnotationDraft | Annotation
  x: number
  y: number
}

export function ColorChoices({
  labels,
  value,
  onChange,
}: {
  labels: ColorLabels
  value: AnnotationColor
  onChange: (color: AnnotationColor) => void
}) {
  return (
    <ToggleGroup
      type="single"
      spacing={1.5}
      className="flex-wrap justify-start"
      aria-label="Colores"
      value={value}
      onValueChange={(chosen) => onChange(colors.find((color) => color === chosen) ?? value)}
    >
      {colors.map((color) => (
        <ToggleGroupItem
          key={color}
          value={color}
          className="h-auto gap-1.5 p-1.5 text-left text-[11px] data-[state=on]:ring-1 data-[state=on]:ring-muted-foreground"
          aria-label={`${colorNames[color]}: ${labels[color]}`}
        >
          <span
            className="size-[13px] shrink-0 rounded-full"
            style={{ background: colorValues[color] }}
          />
          <span>{labels[color]}</span>
        </ToggleGroupItem>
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
          labels={store.labels}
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
