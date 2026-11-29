import { useEffect, useState } from 'react'
import type { Stats, Totals } from '@shared/contracts'
import { formatDuration } from '@shared/format'
import { Heatmap } from './Heatmap'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Card } from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { plural, shortDate } from './dates'

function StatCard({ label, children }: { label: string; children: string }) {
  return (
    <Card
      className="grid gap-2 rounded-[10px] px-[18px] py-4 shadow-none"
      role="group"
      aria-label={label}
    >
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <strong className="font-serif text-lg leading-[1.4] font-normal">{children}</strong>
    </Card>
  )
}

const amount = (totals: Totals): string =>
  `${plural(totals.pages, 'página', 'páginas')} · ${formatDuration(totals.seconds)}`

export function StatsView() {
  const [stats, setStats] = useState<Stats | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true

    window.dogear
      .getStats()
      .then((value) => {
        if (alive) setStats(value)
      })
      .catch((failure) => {
        if (alive) setError(String(failure))
      })

    return () => {
      alive = false
    }
  }, [])

  if (error)
    return (
      <main className="library stats">
        <Alert variant="destructive">
          <AlertDescription>No se pudieron leer las estadísticas. {error}</AlertDescription>
        </Alert>
      </main>
    )
  if (!stats)
    return (
      <main className="library stats">
        <p className="flex items-center justify-center gap-2 p-12 text-muted-foreground">
          <Spinner aria-hidden="true" />
          Calculando…
        </p>
      </main>
    )

  const hasEpub = stats.books.some((book) => book.format === 'epub')

  return (
    <main className="library stats">
      <div className="library-heading">
        <div>
          <p className="eyebrow">TU LECTURA</p>
          <h1>Estadísticas</h1>
        </div>
      </div>

      <div className="stat-cards">
        <StatCard label="Racha actual">{plural(stats.streak.current, 'día', 'días')}</StatCard>
        <StatCard label="Mejor racha">{plural(stats.streak.longest, 'día', 'días')}</StatCard>
        <StatCard label="Hoy">{amount(stats.totals.today)}</StatCard>
        <StatCard label="Últimos 7 días">{amount(stats.totals.week)}</StatCard>
        <StatCard label="Total">{amount(stats.totals.all)}</StatCard>
      </div>

      <Heatmap today={stats.today} activity={stats.heatmap} />

      <section className="stats-section" aria-label="Libros">
        <h2>Por libro</h2>
        {stats.books.length ? (
          <Table className="text-[13px] [&_th]:py-[11px] [&_th]:pr-3 [&_th]:pl-0 [&_td]:py-[11px] [&_td]:pr-3 [&_td]:pl-0 [&_td]:tabular-nums">
            <TableHeader className="text-[11px] text-muted-foreground">
              <TableRow>
                <TableHead className="font-normal text-muted-foreground">Libro</TableHead>
                <TableHead className="font-normal text-muted-foreground">Progreso</TableHead>
                <TableHead className="font-normal text-muted-foreground">Páginas leídas</TableHead>
                <TableHead className="font-normal text-muted-foreground">Tiempo</TableHead>
                <TableHead className="font-normal text-muted-foreground">Última lectura</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stats.books.map((book) => (
                <TableRow key={book.id}>
                  <TableHead scope="row" className="font-medium">
                    {book.title}
                  </TableHead>
                  <TableCell>{Math.round(book.progress * 100)}%</TableCell>
                  <TableCell>
                    {book.format === 'epub' ? '≈ ' : ''}
                    {book.pages_read}
                  </TableCell>
                  <TableCell>{formatDuration(book.seconds)}</TableCell>
                  <TableCell>{book.last_read ? shortDate(book.last_read) : '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="stats-note">Aún no hay libros en tu biblioteca.</p>
        )}

        <p className="stats-note">
          Una página cuenta cuando te quedas en ella unos 3 segundos.{' '}
          {hasEpub &&
            'Un EPUB no tiene páginas fijas: sus páginas son posiciones aproximadas del libro (≈). '}
          Un día cuenta para la racha si leíste alguna página o guardaste tiempo.
        </p>
      </section>
    </main>
  )
}
