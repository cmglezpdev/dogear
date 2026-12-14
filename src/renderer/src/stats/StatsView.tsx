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
  `${plural(totals.pages, 'page', 'pages')} · ${formatDuration(totals.seconds)}`

// A new `revision` loads the statistics again. The old ones stay on screen until they arrive.
export function StatsView({ revision }: { revision: number }) {
  const [stats, setStats] = useState<Stats | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true

    window.dogear
      .getStats()
      .then((value) => {
        if (!alive) return

        setStats(value)
        setError('')
      })
      .catch((failure) => {
        if (alive) setError(String(failure))
      })

    return () => {
      alive = false
    }
  }, [revision])

  if (error)
    return (
      <main className="library stats">
        <Alert variant="destructive">
          <AlertDescription>Could not load statistics. {error}</AlertDescription>
        </Alert>
      </main>
    )
  if (!stats)
    return (
      <main className="library stats">
        <p className="flex items-center justify-center gap-2 p-12 text-muted-foreground">
          <Spinner aria-hidden="true" />
          Calculating…
        </p>
      </main>
    )

  const hasEpub = stats.books.some((book) => book.format === 'epub')

  return (
    <main className="library stats">
      <div className="library-heading">
        <div>
          <p className="eyebrow">YOUR READING</p>
          <h1>Statistics</h1>
        </div>
      </div>

      <div className="stat-cards">
        <StatCard label="Current streak">{plural(stats.streak.current, 'day', 'days')}</StatCard>
        <StatCard label="Longest streak">{plural(stats.streak.longest, 'day', 'days')}</StatCard>
        <StatCard label="Today">{amount(stats.totals.today)}</StatCard>
        <StatCard label="Last 7 days">{amount(stats.totals.week)}</StatCard>
        <StatCard label="All time">{amount(stats.totals.all)}</StatCard>
      </div>

      <Heatmap today={stats.today} activity={stats.heatmap} />

      <section className="stats-section" aria-label="Books">
        <h2>By book</h2>
        {stats.books.length ? (
          <Table className="text-[13px] [&_th]:py-[11px] [&_th]:pr-3 [&_th]:pl-0 [&_td]:py-[11px] [&_td]:pr-3 [&_td]:pl-0 [&_td]:tabular-nums">
            <TableHeader className="text-[11px] text-muted-foreground">
              <TableRow>
                <TableHead className="font-normal text-muted-foreground">Book</TableHead>
                <TableHead className="font-normal text-muted-foreground">Type</TableHead>
                <TableHead className="font-normal text-muted-foreground">Progress</TableHead>
                <TableHead className="font-normal text-muted-foreground">Pages read</TableHead>
                <TableHead className="font-normal text-muted-foreground">Time</TableHead>
                <TableHead className="font-normal text-muted-foreground">Last read</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stats.books.map((book) => (
                <TableRow key={book.id}>
                  <TableHead scope="row" className="font-medium">
                    {book.title}
                  </TableHead>
                  <TableCell>{book.format.toUpperCase()}</TableCell>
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
          <p className="stats-note">Your library is empty.</p>
        )}

        <p className="stats-note">
          A page counts as read after you stay on it for about 3 seconds.{' '}
          {hasEpub &&
            'An EPUB has no fixed pages: its pages are approximate positions in the book (≈). '}
          A day counts toward your streak if you read a page or save reading time.
        </p>
      </section>
    </main>
  )
}
