import { useMemo, useState } from 'react'
import type { Day, DayActivity } from '../../../shared/contracts'
import { formatDuration } from '../../../shared/format'
import { buildHeatmap, type HeatmapCell, type HeatmapMetric } from '../../../shared/stats'
import { longDate, monthName, monthOf, plural } from './dates'
const ROW_LABELS = ['Lun', '', 'Mié', '', 'Vie', '', '']
const describe = (cell: HeatmapCell): string =>
  `${longDate(cell.day)}: ${plural(cell.pages, 'página', 'páginas')}, ${formatDuration(cell.seconds)}`
export function Heatmap({ today, activity }: { today: Day; activity: DayActivity[] }) {
  const [metric, setMetric] = useState<HeatmapMetric>('pages')
  const [hover, setHover] = useState<{ cell: HeatmapCell; left: number; top: number } | null>(null)
  const weeks = useMemo(() => buildHeatmap(today, activity, metric), [today, activity, metric])
  const labels = weeks.map((week, index) => {
    const current = monthOf(week[0].day)
    if (index === 0) return monthOf(weeks[2][0].day) === current ? monthName(week[0].day) : ''
    return monthOf(weeks[index - 1][0].day) === current ? '' : monthName(week[0].day)
  })
  return (
    <section className="stats-section" aria-label="Mapa de calor">
      <div className="stats-section-head">
        <h2>Días de lectura</h2>
        <div className="timer-choices heat-toggle" role="group" aria-label="Medir por">
          <button aria-pressed={metric === 'pages'} onClick={() => setMetric('pages')}>Páginas</button>
          <button aria-pressed={metric === 'seconds'} onClick={() => setMetric('seconds')}>Minutos</button>
        </div>
      </div>
      <div className="heat-scroll">
        <div className="heat-frame" onPointerLeave={() => setHover(null)}>
          <div className="heat-months" aria-hidden="true">
            {labels.map((label, index) => <span key={weeks[index][0].day}>{label}</span>)}
          </div>
          <div className="heat-body">
            <div className="heat-rows" aria-hidden="true">{ROW_LABELS.map((label, index) => <span key={index}>{label}</span>)}</div>
            <div
              className="heat-grid"
              role="group"
              aria-label="Últimas 53 semanas"
              onPointerOver={event => {
                const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-day]') : null
                const cell = target ? weeks.flat().find(item => item.day === target.dataset.day) : undefined
                if (!target || !cell || cell.future) return setHover(null)
                const frame = event.currentTarget.getBoundingClientRect()
                const box = target.getBoundingClientRect()
                setHover({ cell, left: box.left - frame.left + box.width / 2, top: box.top - frame.top })
              }}
            >
              {weeks.flat().map(cell => (
                <div
                  key={cell.day}
                  className="heat-cell"
                  data-day={cell.day}
                  data-level={cell.level}
                  data-future={cell.future || undefined}
                  role={cell.future ? undefined : 'img'}
                  aria-label={cell.future ? undefined : describe(cell)}
                />
              ))}
              {hover && <div className="heat-tooltip" role="tooltip" style={{ left: hover.left, top: hover.top }}>{describe(hover.cell)}</div>}
            </div>
          </div>
        </div>
      </div>
      <div className="heat-legend" aria-hidden="true">
        Menos {[0, 1, 2, 3, 4].map(level => <span key={level} className="heat-cell" data-level={level} />)} Más
      </div>
    </section>
  )
}
