import { useMemo, useState, type ReactNode } from 'react'
import { compare } from 'foliate-js/epubcfi.js'
import type { Annotation, AnnotationColor, ColorLabels } from '@shared/contracts'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { RichText, RichTextEditor } from './RichText'
import { colors, colorNames, colorValues, type AnnotationStore } from './annotations'

function position(item: Annotation): number {
  if (item.mark.type === 'highlight' && 'rects' in item.mark) return item.mark.rects[0].y
  if (item.mark.type === 'note' && 'point' in item.mark) return item.mark.point?.y ?? 0
  if (item.mark.type === 'ink') return item.mark.strokes[0].points[0].y

  return 0
}

export function NotesPanel({
  store,
  onJump,
  chapter,
  children,
}: {
  store: AnnotationStore
  onJump: (item: Annotation) => void
  chapter?: (item: Annotation) => string
  children?: ReactNode
}) {
  const [filter, setFilter] = useState<AnnotationColor | ''>('')
  const [settings, setSettings] = useState(false)

  const items = useMemo(
    () =>
      [...store.annotations]
        .sort((a, b) => {
          if (a.locator.kind === 'pdf' && b.locator.kind === 'pdf')
            return (
              a.locator.page - b.locator.page ||
              position(a) - position(b) ||
              a.created_at.localeCompare(b.created_at)
            )
          if (a.locator.kind === 'epub' && b.locator.kind === 'epub')
            return compare(a.locator.cfi, b.locator.cfi) || a.created_at.localeCompare(b.created_at)

          return 0
        })
        .filter((item) => !filter || item.color === filter),
    [store.annotations, filter],
  )

  return (
    <aside className="side-panel" aria-label="Panel de lectura">
      <Tabs defaultValue="notes" className="min-h-0 flex-1 gap-5">
        <TabsList
          variant="line"
          className="w-full shrink-0 border-b border-border"
          aria-label="Panel de lectura"
        >
          <TabsTrigger value="notes" className="text-[13px]">
            Notas{' '}
            <Badge variant="secondary" className="px-1.5 text-[10px]">
              {store.annotations.length}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="contents" className="text-[13px]">
            Contenido
          </TabsTrigger>
        </TabsList>

        <ScrollArea className="min-h-0 flex-1">
          <TabsContent value="contents">
            {children ?? <p>Usa el número de página para moverte por este PDF.</p>}
          </TabsContent>

          <TabsContent value="notes">
            <Label htmlFor="note-filter" className="text-[11px] text-muted-foreground">
              Color
            </Label>

            <Select
              value={filter || 'all'}
              onValueChange={(value) => setFilter(colors.find((color) => color === value) ?? '')}
            >
              <SelectTrigger
                id="note-filter"
                aria-label="Filtrar por color"
                className="mt-[5px] w-full text-[11px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos los colores</SelectItem>
                {colors.map((color) => (
                  <SelectItem key={color} value={color}>
                    {colorNames[color]}: {store.labels[color]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Collapsible open={settings} onOpenChange={setSettings}>
              <CollapsibleTrigger asChild>
                <Button
                  variant="link"
                  className="h-auto px-0 py-3 text-[11px] text-muted-foreground"
                >
                  Significado de los colores
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <LabelSettings
                  labels={store.labels}
                  onSave={(labels) => {
                    void store.saveLabels(labels)
                    setSettings(false)
                  }}
                />
              </CollapsibleContent>
            </Collapsible>

            {!items.length && (
              <p>
                {filter
                  ? 'No hay notas de este color.'
                  : 'Selecciona un pasaje para subrayarlo y comentar.'}
              </p>
            )}

            <div className="grid gap-[18px] pt-2">
              {items.map((item) => (
                <NoteItem
                  key={item.id}
                  item={item}
                  store={store}
                  onJump={onJump}
                  location={
                    item.locator.kind === 'pdf'
                      ? `Página ${item.locator.page}`
                      : chapter?.(item) || 'Posición en el EPUB'
                  }
                />
              ))}
            </div>
          </TabsContent>
        </ScrollArea>
      </Tabs>
    </aside>
  )
}

function LabelSettings({
  labels,
  onSave,
}: {
  labels: ColorLabels
  onSave: (labels: ColorLabels) => void
}) {
  const [values, setValues] = useState(labels)

  return (
    <form
      className="mb-[18px] grid gap-2.5 border-b border-border pb-[15px] text-[11px]"
      onSubmit={(event) => {
        event.preventDefault()
        onSave(values)
      }}
    >
      {colors.map((color) => (
        <div key={color}>
          <Label htmlFor={`color-label-${color}`} className="text-[11px]">
            {colorNames[color]}
          </Label>
          <Input
            id={`color-label-${color}`}
            className="mt-[5px] text-[11px] md:text-[11px]"
            aria-label={`Significado de ${colorNames[color].toLowerCase()}`}
            required
            maxLength={60}
            value={values[color]}
            onChange={(event) => setValues({ ...values, [color]: event.target.value })}
          />
        </div>
      ))}
      <Button type="submit" disabled={colors.some((color) => !values[color].trim())}>
        Guardar colores
      </Button>
    </form>
  )
}

function NoteItem({
  item,
  store,
  onJump,
  location,
}: {
  item: Annotation
  store: AnnotationStore
  onJump: (item: Annotation) => void
  location: string
}) {
  const [editing, setEditing] = useState(false)
  const [body, setBody] = useState(item.body)
  const [savedBody, setSavedBody] = useState(item.body)

  if (savedBody !== item.body) {
    setSavedBody(item.body)
    setBody(item.body)
  }

  return (
    <article
      className="note-item border-l-[3px] pl-3 text-xs"
      data-note-id={item.id}
      style={{ borderLeftColor: colorValues[item.color] }}
    >
      <Button
        variant="ghost"
        className="mb-3 h-auto w-full flex-col items-start gap-0 whitespace-normal rounded-none p-0 text-left text-xs leading-[1.7] hover:bg-transparent hover:[&_q]:underline"
        onClick={() => onJump(item)}
        aria-label={`Ir a ${location}: ${item.mark.type === 'highlight' ? item.mark.quote : item.mark.type === 'ink' ? 'Trazo a mano' : 'Nota adhesiva'}`}
      >
        <span className="mb-1.5 block text-[10px] text-muted-foreground">{location}</span>
        {item.mark.type === 'highlight' ? (
          <q className="block whitespace-pre-wrap font-serif text-sm font-normal">
            {item.mark.quote}
          </q>
        ) : (
          <span>{item.mark.type === 'ink' ? '〰 Trazo a mano' : '▣ Nota adhesiva'}</span>
        )}
      </Button>

      <Label htmlFor={`note-color-${item.id}`} className="text-[11px] text-muted-foreground">
        Color
      </Label>
      <Select
        value={item.color}
        onValueChange={(value) => {
          const color = colors.find((color) => color === value)

          if (color) void store.update({ ...item, color, body })
        }}
      >
        <SelectTrigger
          id={`note-color-${item.id}`}
          aria-label="Color de la nota"
          className="mt-[5px] w-full text-[11px]"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {colors.map((color) => (
            <SelectItem key={color} value={color}>
              {colorNames[color]}: {store.labels[color]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {editing ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()

            void store.update({ ...item, body }).then((saved) => {
              if (saved) setEditing(false)
            })
          }}
        >
          <RichTextEditor
            id={`note-comment-${item.id}`}
            className="mt-2.5"
            label="Comentario de la nota"
            autoFocus
            placeholder="Añadir comentario…"
            value={body}
            onChange={setBody}
          />
          <div className="flex flex-wrap [&_button]:h-7 [&_button]:px-1.5 [&_button]:py-1 [&_button]:text-[10px]">
            <Button variant="ghost" type="submit" disabled={body === item.body}>
              Guardar comentario
            </Button>
            <Button
              variant="ghost"
              type="button"
              onClick={() => {
                setBody(item.body)
                setEditing(false)
              }}
            >
              Cancelar
            </Button>
          </div>
        </form>
      ) : (
        <>
          {item.body ? (
            <RichText value={item.body} className="mt-2.5" />
          ) : (
            <p className="mt-2.5 text-muted-foreground">Sin comentario</p>
          )}
          <Button
            variant="ghost"
            className="h-7 px-1.5 text-[10px]"
            onClick={() => setEditing(true)}
          >
            Editar comentario
          </Button>
        </>
      )}
      <Button
        variant="ghost"
        className="h-7 px-1.5 text-[10px]"
        onClick={() => void store.remove(item)}
      >
        Eliminar nota
      </Button>
    </article>
  )
}
