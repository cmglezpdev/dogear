import { useMemo, useState, type ReactNode } from 'react'
import { compare } from 'foliate-js/epubcfi.js'
import type { Annotation, AnnotationColor, ColorLabels } from '../../../shared/contracts'
import { Button } from '../components/ui/button'
import { colors, colorNames, colorValues, type AnnotationStore } from './annotations'
function position(item: Annotation): number {
  if (item.mark.type === 'highlight' && 'rects' in item.mark) return item.mark.rects[0].y
  if (item.mark.type === 'note' && 'point' in item.mark) return item.mark.point?.y ?? 0
  if (item.mark.type === 'ink') return item.mark.strokes[0].points[0].y
  return 0
}
export function NotesPanel({ store, onJump, chapter, children }: {
  store: AnnotationStore; onJump: (item: Annotation) => void; chapter?: (item: Annotation) => string; children?: ReactNode
}) {
  const [tab, setTab] = useState<'notes' | 'contents'>('notes')
  const [filter, setFilter] = useState<AnnotationColor | ''>('')
  const [settings, setSettings] = useState(false)
  const items = useMemo(() => [...store.annotations].sort((a, b) => {
    if (a.locator.kind === 'pdf' && b.locator.kind === 'pdf')
      return a.locator.page - b.locator.page || position(a) - position(b) || a.created_at.localeCompare(b.created_at)
    if (a.locator.kind === 'epub' && b.locator.kind === 'epub') return compare(a.locator.cfi, b.locator.cfi) || a.created_at.localeCompare(b.created_at)
    return 0
  }).filter(item => !filter || item.color === filter), [store.annotations, filter])
  return <aside className="side-panel" aria-label="Panel de lectura">
    <div className="panel-tabs" role="tablist" aria-label="Panel de lectura">
      <button role="tab" aria-selected={tab === 'notes'} onClick={() => setTab('notes')}>Notas <span>{store.annotations.length}</span></button>
      <button role="tab" aria-selected={tab === 'contents'} onClick={() => setTab('contents')}>Contenido</button>
    </div>
    {tab === 'contents' ? children ?? <p>Usa el número de página para moverte por este PDF.</p> : <>
      <label className="filter-label">Color<select aria-label="Filtrar por color" value={filter} onChange={event => {
        const value = event.target.value
        setFilter(colors.find(color => color === value) ?? '')
      }}><option value="">Todos los colores</option>{colors.map(color => <option key={color} value={color}>{colorNames[color]}: {store.labels[color]}</option>)}</select></label>
      <button className="color-settings-toggle" onClick={() => setSettings(!settings)} aria-expanded={settings}>Significado de los colores</button>
      {settings && <LabelSettings labels={store.labels} onSave={labels => { void store.saveLabels(labels); setSettings(false) }} />}
      {!items.length && <p>{filter ? 'No hay notas de este color.' : 'Selecciona un pasaje para subrayarlo y comentar.'}</p>}
      <div className="note-list">{items.map(item => <NoteItem key={item.id} item={item} store={store} onJump={onJump} location={item.locator.kind === 'pdf' ? `Página ${item.locator.page}` : chapter?.(item) || 'Posición en el EPUB'} />)}</div>
    </>}
  </aside>
}
function LabelSettings({ labels, onSave }: { labels: ColorLabels; onSave: (labels: ColorLabels) => void }) {
  const [values, setValues] = useState(labels)
  return <form className="color-settings" onSubmit={event => { event.preventDefault(); onSave(values) }}>
    {colors.map(color => <label key={color}>{colorNames[color]}<input aria-label={`Significado de ${colorNames[color].toLowerCase()}`} required maxLength={60} value={values[color]} onChange={event => setValues({ ...values, [color]: event.target.value })} /></label>)}
    <Button type="submit" disabled={colors.some(color => !values[color].trim())}>Guardar colores</Button>
  </form>
}
function NoteItem({ item, store, onJump, location }: { item: Annotation; store: AnnotationStore; onJump: (item: Annotation) => void; location: string }) {
  const [body, setBody] = useState(item.body)
  const [savedBody, setSavedBody] = useState(item.body)
  if (savedBody !== item.body) { setSavedBody(item.body); setBody(item.body) }
  return <article className="note-item" data-note-id={item.id} style={{ borderLeftColor: colorValues[item.color] }}>
    <button className="note-jump" onClick={() => onJump(item)} aria-label={`Ir a ${location}: ${item.mark.type === 'highlight' ? item.mark.quote : item.mark.type === 'ink' ? 'Trazo a mano' : 'Nota adhesiva'}`}>
      <span className="note-location">{location}</span>
      {item.mark.type === 'highlight' ? <q>{item.mark.quote}</q> : <span>{item.mark.type === 'ink' ? '〰 Trazo a mano' : '▣ Nota adhesiva'}</span>}
    </button>
    <label className="note-color-label">Color<select aria-label="Color de la nota" value={item.color} onChange={event => {
      const color = colors.find(color => color === event.target.value)
      if (color) void store.update({ ...item, color, body })
    }}>{colors.map(color => <option key={color} value={color}>{colorNames[color]}: {store.labels[color]}</option>)}</select></label>
    <form onSubmit={event => { event.preventDefault(); void store.update({ ...item, body }) }}>
      <textarea aria-label="Comentario de la nota" placeholder="Añadir comentario…" maxLength={100000} value={body} onChange={event => setBody(event.target.value)} />
      <div className="note-actions"><Button variant="ghost" type="submit" disabled={body === item.body}>Guardar comentario</Button><Button variant="ghost" type="button" onClick={() => void store.remove(item)}>Eliminar nota</Button></div>
    </form>
  </article>
}
