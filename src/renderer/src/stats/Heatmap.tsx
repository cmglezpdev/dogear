import { useMemo, useState } from 'react'
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { Day, DayActivity } from '@shared/contracts'
import { formatDuration } from '@shared/format'
import { buildHeatmap, type HeatmapCell, type HeatmapMetric } from '@shared/stats'
import { longDate, monthName, monthOf, plural } from './dates'

const ROW_LABELS = ['Lun', '', 'Mié', '', 'Vie', '', '']

const describe = (cell: HeatmapCell): string =>
  `${longDate(cell.day)}: ${plural(cell.pages, 'página', 'páginas')}, ${formatDuration(cell.seconds)}`

export function Heatmap({ today, activity }: { today: Day; activity: DayActivity[] }) {
  const [metric, setMetric] = useState<HeatmapMetric>('pages')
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
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label="Medir por"
          value={metric}
          onValueChange={(value) => {
            if (value === 'pages' || value === 'seconds') setMetric(value)
          }}
        >
          <ToggleGroupItem value="pages" className="h-auto px-3 py-1.5 text-[11px]">
            Páginas
          </ToggleGroupItem>
          <ToggleGroupItem value="seconds" className="h-auto px-3 py-1.5 text-[11px]">
            Minutos
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      <ScrollArea className="heat-scroll">
        <div className="heat-frame">
          <div className="heat-months" aria-hidden="true">
            {labels.map((label, index) => (
              <span key={weeks[index][0].day}>{label}</span>
            ))}
          </div>
          <div className="heat-body">
            <div className="heat-rows" aria-hidden="true">
              {ROW_LABELS.map((label, index) => (
                <span key={index}>{label}</span>
              ))}
            </div>
            <div className="heat-grid" role="group" aria-label="Últimas 53 semanas">
              {weeks.flat().map((cell) =>
                cell.future ? (
                  <div
                    key={cell.day}
                    className="heat-cell"
                    data-day={cell.day}
                    data-level={cell.level}
                    data-future
                  />
                ) : (
                  <Tooltip key={cell.day} delayDuration={75}>
                    <TooltipTrigger asChild>
                      <div
                        className="heat-cell"
                        data-day={cell.day}
                        data-level={cell.level}
                        role="img"
                        aria-label={describe(cell)}
                        tabIndex={0}
                      />
                    </TooltipTrigger>
                    <TooltipContent className="border border-border bg-card px-2.5 py-1.5 text-[11px] text-card-foreground shadow-md data-[state=closed]:hidden [&_svg]:hidden!">
                      {describe(cell)}
                    </TooltipContent>
                  </Tooltip>
                ),
              )}
            </div>
          </div>
        </div>
        <ScrollBar orientation="horizontal" />
      </ScrollArea>

      <div className="heat-legend" aria-hidden="true">
        Menos{' '}
        {[0, 1, 2, 3, 4].map((level) => (
          <span key={level} className="heat-cell" data-level={level} />
        ))}{' '}
        Más
      </div>
    </section>
  )
}
