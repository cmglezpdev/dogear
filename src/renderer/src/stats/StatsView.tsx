import { useEffect, useState } from 'react'
import type { Stats, Totals } from '../../../shared/contracts'
import { formatDuration } from '../../../shared/format'
import { Heatmap } from './Heatmap'
import { plural, shortDate } from './dates'
const amount = (totals: Totals): string => `${plural(totals.pages, 'página', 'páginas')} · ${formatDuration(totals.seconds)}`
export function StatsView() {
  const [stats, setStats] = useState<Stats | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    window.dogear.getStats().then(value => { if (alive) setStats(value) }).catch(failure => { if (alive) setError(String(failure)) })
    return () => { alive = false }
  }, [])
  if (error) return <main className="library stats"><p role="alert" className="reader-error">No se pudieron leer las estadísticas. {error}</p></main>
  if (!stats) return <main className="library stats"><p className="loading">Calculando…</p></main>
  const hasEpub = stats.books.some(book => book.format === 'epub')
  return (
    <main className="library stats">
      <div className="library-heading">
        <div>
          <p className="eyebrow">TU LECTURA</p>
          <h1>Estadísticas</h1>
        </div>
      </div>
      <div className="stat-cards">
        <div className="stat-card" role="group" aria-label="Racha actual"><span>Racha actual</span><strong>{plural(stats.streak.current, 'día', 'días')}</strong></div>
        <div className="stat-card" role="group" aria-label="Mejor racha"><span>Mejor racha</span><strong>{plural(stats.streak.longest, 'día', 'días')}</strong></div>
        <div className="stat-card" role="group" aria-label="Hoy"><span>Hoy</span><strong>{amount(stats.totals.today)}</strong></div>
        <div className="stat-card" role="group" aria-label="Últimos 7 días"><span>Últimos 7 días</span><strong>{amount(stats.totals.week)}</strong></div>
        <div className="stat-card" role="group" aria-label="Total"><span>Total</span><strong>{amount(stats.totals.all)}</strong></div>
      </div>
      <Heatmap today={stats.today} activity={stats.heatmap} />
      <section className="stats-section" aria-label="Libros">
        <h2>Por libro</h2>
        {stats.books.length ? (
          <table className="book-stats">
            <thead><tr><th>Libro</th><th>Progreso</th><th>Páginas leídas</th><th>Tiempo</th><th>Última lectura</th></tr></thead>
            <tbody>
              {stats.books.map(book => (
                <tr key={book.id}>
                  <th scope="row">{book.title}</th>
                  <td>{Math.round(book.progress * 100)}%</td>
                  <td>{book.format === 'epub' ? '≈ ' : ''}{book.pages_read}</td>
                  <td>{formatDuration(book.seconds)}</td>
                  <td>{book.last_read ? shortDate(book.last_read) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="stats-note">Aún no hay libros en tu biblioteca.</p>}
        <p className="stats-note">Una página cuenta cuando te quedas en ella unos 3 segundos. {hasEpub && 'Un EPUB no tiene páginas fijas: sus páginas son posiciones aproximadas del libro (≈). '}Un día cuenta para la racha si leíste alguna página o guardaste tiempo.</p>
      </section>
    </main>
  )
}
