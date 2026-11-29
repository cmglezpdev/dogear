import { useState } from 'react'
import { Pause, Play, Square, Timer } from 'lucide-react'
import type { BookId, ReadingSession } from '@shared/contracts'
import { formatDuration } from '@shared/format'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { clockText, customSeconds, type Plan } from './reducer'
import { useReadingTimer } from './useReadingTimer'

const PRESETS = [15, 25, 30, 45]

interface Props {
  bookId: BookId
  format: 'pdf' | 'epub'
  onSave: (session: ReadingSession) => void
}

export function ReadingTimer({ bookId, format, onSave }: Props) {
  const timer = useReadingTimer(bookId, onSave)

  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<Plan['mode']>('stopwatch')
  const [preset, setPreset] = useState<number | 'custom'>(25)
  const [custom, setCustom] = useState('')

  const customTarget = customSeconds(Number(custom.replace(',', '.')))
  const target = preset === 'custom' ? customTarget : preset * 60

  const { state } = timer

  const begin = (): void => {
    if (mode === 'countdown' && target === null) return

    timer.start(
      mode === 'countdown' && target !== null
        ? { mode: 'countdown', targetSeconds: target }
        : { mode: 'stopwatch' },
    )

    setOpen(false)
  }

  return (
    <section
      className="reading-timer"
      data-format={format}
      data-status={state.status}
      aria-label="Temporizador de lectura"
    >
      {/* Start timer popover */}
      {state.status === 'idle' && (
        <Popover open={open} onOpenChange={setOpen}>
          <Tooltip>
            <PopoverTrigger asChild>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Temporizador"
                  className="size-[34px] rounded-full bg-card text-muted-foreground opacity-[.82] shadow-md hover:opacity-100 data-[state=open]:opacity-100 dark:bg-card dark:hover:bg-card"
                >
                  <Timer size={15} />
                </Button>
              </TooltipTrigger>
            </PopoverTrigger>
            <TooltipContent>Temporizador</TooltipContent>
          </Tooltip>
          <PopoverContent
            onFocusOutside={(event) => event.preventDefault()}
            side="top"
            align="start"
            className="grid w-[250px] gap-2.5 rounded-xl p-3.5 text-xs"
            aria-label="Temporizador"
          >
            <ToggleGroup
              type="single"
              variant="outline"
              className="w-full"
              aria-label="Tipo de temporizador"
              value={mode}
              onValueChange={(value) => {
                if (value === 'stopwatch' || value === 'countdown') setMode(value)
              }}
            >
              <ToggleGroupItem
                value="stopwatch"
                className="h-auto flex-1 px-1.5 py-[7px] text-[11px]"
              >
                Cronómetro
              </ToggleGroupItem>
              <ToggleGroupItem
                value="countdown"
                className="h-auto flex-1 px-1.5 py-[7px] text-[11px]"
              >
                Cuenta atrás
              </ToggleGroupItem>
            </ToggleGroup>

            {mode === 'countdown' && (
              <>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  spacing={1}
                  className="w-full flex-wrap"
                  aria-label="Duración"
                  value={String(preset)}
                  onValueChange={(value) => {
                    if (value === 'custom') setPreset('custom')
                    else {
                      const minutes = PRESETS.find((minutes) => String(minutes) === value)

                      if (minutes) setPreset(minutes)
                    }
                  }}
                >
                  {PRESETS.map((minutes) => (
                    <ToggleGroupItem
                      key={minutes}
                      value={String(minutes)}
                      className="h-auto flex-1 px-1.5 py-[7px] text-[11px]"
                    >
                      {minutes} min
                    </ToggleGroupItem>
                  ))}
                  <ToggleGroupItem
                    value="custom"
                    className="h-auto flex-1 px-1.5 py-[7px] text-[11px]"
                  >
                    Otra
                  </ToggleGroupItem>
                </ToggleGroup>

                {preset === 'custom' && (
                  <div className="flex items-center justify-between text-muted-foreground">
                    <Label htmlFor="timer-minutes" className="text-xs font-normal">
                      Minutos
                    </Label>
                    <Input
                      id="timer-minutes"
                      className="h-[30px] w-20 text-center text-xs md:text-xs"
                      aria-label="Minutos de la cuenta atrás"
                      inputMode="decimal"
                      placeholder="20"
                      value={custom}
                      onChange={(event) => setCustom(event.target.value)}
                    />
                  </div>
                )}
              </>
            )}

            <Button disabled={mode === 'countdown' && target === null} onClick={begin}>
              Empezar
            </Button>
          </PopoverContent>
        </Popover>
      )}

      {/* Running or paused */}
      {(state.status === 'running' || state.status === 'paused') && (
        <div className="group inline-flex h-[34px] items-center rounded-full border border-border bg-card px-2.5 shadow-md [&_button]:size-7 [&_button]:rounded-full">
          <span
            role="timer"
            aria-label="Tiempo de lectura"
            className={`min-w-[42px] text-sm font-medium tabular-nums ${state.status === 'paused' ? 'text-muted-foreground' : ''}`}
          >
            {clockText(timer.seconds)}
          </span>
          <div className="max-w-0 overflow-hidden opacity-0 transition-[max-width,opacity] duration-200 group-hover:max-w-[68px] group-hover:opacity-100 group-has-[:focus-visible]:max-w-[68px] group-has-[:focus-visible]:opacity-100 motion-reduce:transition-none">
            <div className="flex w-[68px] items-center gap-1 pl-2">
              {state.status === 'running' ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="Pausar" onClick={timer.pause}>
                      <Pause size={15} />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Pausar</TooltipContent>
                </Tooltip>
              ) : (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Reanudar"
                      onClick={timer.resume}
                    >
                      <Play size={15} />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Reanudar</TooltipContent>
                </Tooltip>
              )}

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label="Detener" onClick={timer.stop}>
                    <Square size={14} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Detener</TooltipContent>
              </Tooltip>
            </div>
          </div>
        </div>
      )}

      {/* Countdown finished */}
      {state.status === 'finished' && (
        <Card className="grid w-[250px] gap-2.5 rounded-xl p-3.5 text-xs shadow-lg" role="status">
          <strong className="font-serif text-base font-normal">Tiempo cumplido</strong>
          <p className="m-0 leading-[1.7] text-muted-foreground">
            Terminó tu cuenta atrás de {formatDuration(state.plan.targetSeconds)}. Puedes parar aquí
            o seguir leyendo con el cronómetro.
          </p>
          <div className="flex gap-1 [&_button]:h-[34px] [&_button]:px-3 [&_button]:text-xs">
            <Button onClick={timer.keepReading}>Seguir leyendo</Button>
            <Button variant="ghost" onClick={timer.stop}>
              Cerrar
            </Button>
          </div>
        </Card>
      )}
    </section>
  )
}
