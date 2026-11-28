import { useCallback, useEffect, useRef, useState } from 'react'
import { defaultColorLabels, type Annotation, type AnnotationColor, type AnnotationDraft, type BookId, type ColorLabels } from '../../../shared/contracts'
import { Button } from '../components/ui/button'
export const colors: AnnotationColor[] = ['yellow', 'red', 'green', 'blue']
export const colorNames: ColorLabels = { yellow: 'Amarillo', red: 'Rojo', green: 'Verde', blue: 'Azul' }
export const colorValues: ColorLabels = { yellow: '#f1cc43', red: '#ee7773', green: '#80bc79', blue: '#78a9e5' }
export function useAnnotations(bookId: BookId) {
  const [annotations, setAnnotations] = useState<Annotation[]>([])
  const [labels, setLabels] = useState(defaultColorLabels)
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    void Promise.all([window.dogear.listAnnotations(bookId), window.dogear.getColorLabels()])
      .then(([items, labels]) => { if (alive.current) { setAnnotations(items); setLabels(labels); setLoaded(true) } })
      .catch(error => { if (alive.current) setError(String(error)) })
    return () => { alive.current = false }
  }, [bookId])
  const create = useCallback(async (draft: AnnotationDraft) => {
    try {
      const item = await window.dogear.createAnnotation(draft)
      if (alive.current) setAnnotations(items => [...items, item])
      return item
    } catch (error) { setError(`No se pudo guardar la nota. ${String(error)}`) }
  }, [])
  const update = useCallback(async (item: Annotation) => {
    try {
      const saved = await window.dogear.updateAnnotation(item)
      if (alive.current) setAnnotations(items => items.map(item => item.id === saved.id ? saved : item))
      return saved
    } catch (error) { setError(`No se pudo guardar la nota. ${String(error)}`) }
  }, [])
  const remove = useCallback(async (item: Annotation) => {
    try {
      await window.dogear.deleteAnnotation({ book_id: item.book_id, id: item.id })
      if (alive.current) setAnnotations(items => items.filter(other => other.id !== item.id))
      return true
    } catch (error) { setError(`No se pudo eliminar la nota. ${String(error)}`); return false }
  }, [])
  const saveLabels = useCallback(async (labels: ColorLabels) => {
    try { setLabels(await window.dogear.saveColorLabels(labels)) }
    catch (error) { setError(`No se pudieron guardar los colores. ${String(error)}`) }
  }, [])
  return { annotations, labels, create, update, remove, saveLabels, error, loaded }
}
export type AnnotationStore = ReturnType<typeof useAnnotations>
export interface PopoverSelection { value: AnnotationDraft | Annotation; x: number; y: number }
export function ColorChoices({ labels, value, onChange }: { labels: ColorLabels; value: AnnotationColor; onChange: (color: AnnotationColor) => void }) {
  return <div className="color-choices" aria-label="Colores">
    {colors.map(color => <button key={color} type="button" className="color-choice" aria-label={`${colorNames[color]}: ${labels[color]}`} title={`${colorNames[color]}: ${labels[color]}`} aria-pressed={value === color} onClick={() => onChange(color)}>
      <span style={{ background: colorValues[color] }} /><span>{labels[color]}</span>
    </button>)}
  </div>
}
export function AnnotationPopover({ selection, store, onClose }: { selection: PopoverSelection; store: AnnotationStore; onClose: () => void }) {
  const [color, setColor] = useState(selection.value.color)
  const [body, setBody] = useState(selection.value.body)
  const [editing, setEditing] = useState('id' in selection.value || selection.value.mark.type === 'note')
  const [busy, setBusy] = useState(false)
  const save = async (chosen: AnnotationColor): Promise<void> => {
    setBusy(true)
    const value = { ...selection.value, color: chosen, body }
    const saved = 'id' in value ? await store.update(value) : await store.create(value)
    setBusy(false)
    if (saved) onClose()
  }
  return <div role="dialog" aria-label="Editar nota" className="annotation-popover" style={{ left: Math.max(12, Math.min(window.innerWidth - 332, selection.x - 150)), top: Math.max(90, Math.min(window.innerHeight - (editing ? 330 : 160), selection.y)) }} onKeyDown={event => { if (event.key === 'Escape') onClose() }} onMouseDown={event => event.stopPropagation()}>
    <ColorChoices labels={store.labels} value={color} onChange={chosen => { setColor(chosen); if (!editing && !busy) void save(chosen) }} />
    {editing ? <>
      <label className="comment-label">Comentario<textarea autoFocus aria-label="Comentario" value={body} onChange={event => setBody(event.target.value)} maxLength={100000} /></label>
      <div className="popover-actions"><Button disabled={busy} onClick={() => void save(color)}>Guardar</Button>
        {'id' in selection.value && <Button variant="ghost" disabled={busy} onClick={() => { const item = selection.value; if ('id' in item) void store.remove(item).then(removed => { if (removed) onClose() }) }}>Eliminar</Button>}
        <Button variant="ghost" disabled={busy} onClick={onClose}>Cerrar</Button></div>
    </> : <div className="popover-actions"><Button variant="ghost" onClick={() => setEditing(true)}>Comentar</Button><Button variant="ghost" onClick={onClose}>Cerrar</Button></div>}
  </div>
}
