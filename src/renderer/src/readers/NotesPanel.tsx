import { useMemo, useState, type ReactNode } from 'react'
import { compare } from 'foliate-js/epubcfi.js'
import type { Annotation, AnnotationColor } from '@shared/contracts'
import { matchesSearch, noteSearchText } from '@shared/search'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { RichText, RichTextEditor, bodyTooLong } from './RichText'
import { ColorChoices, colorValues, type AnnotationStore } from './annotations'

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
  const [filter, setFilter] = useState<AnnotationColor | null>(null)
  const [query, setQuery] = useState('')

  const searchableItems = useMemo(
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
        .map((item) => ({ item, searchText: noteSearchText(item) })),
    [store.annotations],
  )

  const items = useMemo(
    () =>
      searchableItems
        .filter(
          ({ item, searchText }) =>
            (!filter || item.color === filter) && matchesSearch(searchText, query),
        )
        .map(({ item }) => item),
    [searchableItems, filter, query],
  )

  const emptyMessage = !store.annotations.length
    ? 'Selecciona un pasaje para subrayarlo y comentar.'
    : query.trim()
      ? 'Ninguna nota coincide con la búsqueda.'
      : 'No hay notas de este color.'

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
              {items.length}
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
            <Input
              type="search"
              aria-label="Buscar en las notas"
              placeholder="Buscar en las notas…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="mb-3"
            />

            <div className="pb-3">
              <ColorChoices
                label="Filtrar por color"
                allowAll
                value={filter}
                onChange={setFilter}
              />
            </div>

            {!items.length && <p>{emptyMessage}</p>}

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

      <ColorChoices
        label="Color de la nota"
        value={item.color}
        onChange={(color) => void store.update({ ...item, color })}
      />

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
            <Button
              variant="ghost"
              type="submit"
              disabled={body === item.body || bodyTooLong(body)}
            >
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
