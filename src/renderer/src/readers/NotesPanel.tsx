import { useMemo, useState, type ReactNode } from 'react'
import { compare } from 'foliate-js/epubcfi.js'
import type { Annotation, AnnotationColor } from '@shared/contracts'
import { colorValues } from '@shared/annotationLook'
import { matchesSearch, noteSearchText } from '@shared/search'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { RichText, RichTextEditor, bodyTooLong } from './RichText'
import { ColorChoices, type AnnotationStore } from './annotations'

function position(item: Annotation): number {
  if (item.mark.type === 'highlight' && 'rects' in item.mark) return item.mark.rects[0].y
  if (item.mark.type === 'note' && 'point' in item.mark) return item.mark.point?.y ?? 0
  if (item.mark.type === 'ink') return item.mark.strokes[0].points[0].y

  return 0
}

const panelTabs = ['notes', 'contents', 'details'] as const

export type PanelTab = (typeof panelTabs)[number]

export interface ReaderPanel {
  tab: PanelTab
  onTab: (tab: PanelTab) => void
  details: ReactNode
}

export function NotesPanel({
  tab,
  onTab,
  details,
  store,
  onJump,
  chapter,
  children,
}: ReaderPanel & {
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
    ? 'Select a passage to highlight it and add a comment.'
    : query.trim()
      ? 'No notes match your search.'
      : 'No notes in this color.'

  return (
    <aside className="side-panel" aria-label="Reading panel">
      <Tabs
        value={tab}
        onValueChange={(value) => onTab(panelTabs.find((name) => name === value) ?? 'notes')}
        className="min-h-0 flex-1 gap-5"
      >
        <TabsList
          variant="line"
          className="w-full shrink-0 border-b border-border"
          aria-label="Reading panel"
        >
          <TabsTrigger value="notes" className="text-[13px]">
            Notes{' '}
            <Badge variant="secondary" className="px-1.5 text-[10px]">
              {items.length}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="contents" className="text-[13px]">
            Contents
          </TabsTrigger>
          <TabsTrigger value="details" className="text-[13px]">
            Details
          </TabsTrigger>
        </TabsList>

        <ScrollArea className="min-h-0 flex-1">
          <TabsContent value="contents">
            {children ?? <p>Use the page number to navigate this PDF.</p>}
          </TabsContent>

          <TabsContent value="details">{details}</TabsContent>

          <TabsContent value="notes">
            <Input
              type="search"
              aria-label="Search notes"
              placeholder="Search notes…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="mb-3"
            />

            <div className="pb-3">
              <ColorChoices label="Filter by color" allowAll value={filter} onChange={setFilter} />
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
                      ? `Page ${item.locator.page}`
                      : chapter?.(item) || 'EPUB position'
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
        aria-label={`Go to ${location}: ${item.mark.type === 'highlight' ? item.mark.quote : item.mark.type === 'ink' ? 'Freehand stroke' : 'Sticky note'}`}
      >
        <span className="mb-1.5 block text-[10px] text-muted-foreground">{location}</span>
        {item.mark.type === 'highlight' ? (
          <q className="block whitespace-pre-wrap font-serif text-sm font-normal">
            {item.mark.quote}
          </q>
        ) : (
          <span>{item.mark.type === 'ink' ? '〰 Freehand stroke' : '▣ Sticky note'}</span>
        )}
      </Button>

      <ColorChoices
        label="Note color"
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
            label="Note comment"
            autoFocus
            placeholder="Add a comment…"
            value={body}
            onChange={setBody}
          />
          <div className="flex flex-wrap [&_button]:h-7 [&_button]:px-1.5 [&_button]:py-1 [&_button]:text-[10px]">
            <Button
              variant="ghost"
              type="submit"
              disabled={body === item.body || bodyTooLong(body)}
            >
              Save comment
            </Button>
            <Button
              variant="ghost"
              type="button"
              onClick={() => {
                setBody(item.body)
                setEditing(false)
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <>
          {item.body ? (
            <RichText value={item.body} className="mt-2.5" />
          ) : (
            <p className="mt-2.5 text-muted-foreground">No comment</p>
          )}
          <Button
            variant="ghost"
            className="h-7 px-1.5 text-[10px]"
            onClick={() => setEditing(true)}
          >
            Edit comment
          </Button>
        </>
      )}
      <Button
        variant="ghost"
        className="h-7 px-1.5 text-[10px]"
        onClick={() => void store.remove(item)}
      >
        Delete note
      </Button>
    </article>
  )
}
