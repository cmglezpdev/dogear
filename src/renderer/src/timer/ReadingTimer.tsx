import { useEffect, useEffectEvent, useState } from 'react'
import { Pause, Play, Square, Timer, Trash2 } from 'lucide-react'
import type { BookId, ReadingSession, Shortcut, TimerShortcuts } from '@shared/contracts'
import { formatDuration } from '@shared/format'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { isTyping, shortcutOf, shortcutText } from '@/settings/shortcuts'
import { clockText, customSeconds, type Plan, type TimerState } from './reducer'
import { useReadingTimer, type EndedSession } from './useReadingTimer'

const PRESETS = [15, 25, 30, 45]

const ACTIONS = ['start', 'pause', 'complete', 'discard'] as const

type TimerAction = (typeof ACTIONS)[number]

interface Props {
  bookId: BookId
  format: 'pdf' | 'epub'
  shortcuts: TimerShortcuts
  onSave: (session: ReadingSession) => void
  // Null means the timer ran for less than a second.
  onComplete: (completed: EndedSession | null) => void
  onDiscard: (discarded: EndedSession | null) => void
}

export function ReadingTimer({ bookId, format, shortcuts, onSave, onComplete, onDiscard }: Props) {
  const timer = useReadingTimer(bookId, onSave)

  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<Plan['mode']>('stopwatch')
  const [preset, setPreset] = useState<number | 'custom'>(25)
  const [custom, setCustom] = useState('')

  const customTarget = customSeconds(Number(custom.replace(',', '.')))
  const target = preset === 'custom' ? customTarget : preset * 60

  const { state } = timer

  const begin = (): void => {
    if (mode === 'countdown' && target === null) {
      setOpen(true)

      return
    }

    timer.start(
      mode === 'countdown' && target !== null
        ? { mode: 'countdown', targetSeconds: target }
        : { mode: 'stopwatch' },
    )

    setOpen(false)
  }

  const complete = (): void => onComplete(timer.stop())
  const discard = (): void => onDiscard(timer.discard())

  // Shortcuts
  const textOf = (shortcut: Shortcut): string => shortcutText(shortcut, window.dogear.platform)

  const accepted: Record<TimerState['status'], Partial<Record<TimerAction, () => void>>> = {
    idle: { start: begin },
    running: { pause: timer.pause, complete, discard },
    paused: { start: timer.resume, complete, discard },
    finished: { start: timer.keepReading, complete, discard },
  }

  const onKey = useEffectEvent((event: KeyboardEvent): void => {
    if (event.repeat || event.defaultPrevented || isTyping(event.target)) return

    const shortcut = shortcutOf(event)

    // An unset shortcut is null too, so a key that spells none must not match it.
    if (!shortcut) return

    const pressed = ACTIONS.filter((action) => shortcuts[action] === shortcut)

    if (!pressed.length) return

    event.preventDefault()

    for (const action of pressed) accepted[state.status][action]?.()
  })

  useEffect(() => {
    const listener = (event: KeyboardEvent): void => onKey(event)

    window.addEventListener('keydown', listener)

    return () => window.removeEventListener('keydown', listener)
  }, [])

  const discardButton = (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Discard" onClick={discard}>
          <Trash2 size={15} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        Discard {shortcuts.discard && <Kbd>{textOf(shortcuts.discard)}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )

  return (
    <section
      className="reading-timer"
      data-format={format}
      data-status={state.status}
      aria-label="Reading timer"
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
                  aria-label="Timer"
                  className="size-[34px] rounded-full bg-card text-muted-foreground opacity-[.82] shadow-md hover:opacity-100 data-[state=open]:opacity-100 dark:bg-card dark:hover:bg-card"
                >
                  <Timer size={15} />
                </Button>
              </TooltipTrigger>
            </PopoverTrigger>
            <TooltipContent>Timer</TooltipContent>
          </Tooltip>
          <PopoverContent
            onFocusOutside={(event) => event.preventDefault()}
            side="top"
            align="start"
            className="grid w-[250px] gap-2.5 rounded-xl p-3.5 text-xs"
            aria-label="Timer"
          >
            <ToggleGroup
              type="single"
              variant="outline"
              className="w-full"
              aria-label="Timer type"
              value={mode}
              onValueChange={(value) => {
                if (value === 'stopwatch' || value === 'countdown') setMode(value)
              }}
            >
              <ToggleGroupItem
                value="stopwatch"
                className="h-auto flex-1 px-1.5 py-[7px] text-[11px]"
              >
                Stopwatch
              </ToggleGroupItem>
              <ToggleGroupItem
                value="countdown"
                className="h-auto flex-1 px-1.5 py-[7px] text-[11px]"
              >
                Countdown
              </ToggleGroupItem>
            </ToggleGroup>

            {mode === 'countdown' && (
              <>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  spacing={1}
                  className="w-full flex-wrap"
                  aria-label="Duration"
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
                    Custom
                  </ToggleGroupItem>
                </ToggleGroup>

                {preset === 'custom' && (
                  <div className="flex items-center justify-between text-muted-foreground">
                    <Label htmlFor="timer-minutes" className="text-xs font-normal">
                      Minutes
                    </Label>
                    <Input
                      id="timer-minutes"
                      className="h-[30px] w-20 text-center text-xs md:text-xs"
                      aria-label="Countdown minutes"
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
              Start <Kbd>{textOf(shortcuts.start)}</Kbd>
            </Button>
          </PopoverContent>
        </Popover>
      )}

      {/* Running or paused */}
      {(state.status === 'running' || state.status === 'paused') && (
        <div
          className={`group inline-flex h-[34px] items-center rounded-full border px-2.5 shadow-md [&_button]:size-7 [&_button]:rounded-full ${
            state.status === 'paused'
              ? 'border-primary bg-primary text-primary-foreground [&_button]:hover:bg-primary-foreground/15 [&_button]:hover:text-primary-foreground [&_button]:focus-visible:ring-primary-foreground/60'
              : 'border-border bg-card'
          }`}
        >
          <span className="mr-1.5 flex w-2.5 justify-center" aria-hidden>
            {state.status === 'paused' ? (
              <Pause size={10} className="fill-current" />
            ) : (
              <span className="size-1.5 rounded-full bg-progress" />
            )}
          </span>
          <span
            role="timer"
            aria-label="Reading time"
            className="min-w-[42px] text-sm font-medium tabular-nums"
          >
            {clockText(timer.seconds)}
          </span>
          <div className="max-w-0 overflow-hidden opacity-0 transition-[max-width,opacity] duration-200 group-hover:max-w-[100px] group-hover:opacity-100 group-has-[:focus-visible]:max-w-[100px] group-has-[:focus-visible]:opacity-100 motion-reduce:transition-none">
            <div className="flex w-[100px] items-center gap-1 pl-2">
              {state.status === 'running' ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="Pause" onClick={timer.pause}>
                      <Pause size={15} />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    Pause <Kbd>{textOf(shortcuts.pause)}</Kbd>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="Resume" onClick={timer.resume}>
                      <Play size={15} />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    Resume <Kbd>{textOf(shortcuts.start)}</Kbd>
                  </TooltipContent>
                </Tooltip>
              )}

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label="Stop" onClick={complete}>
                    <Square size={14} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  Stop and save <Kbd>{textOf(shortcuts.complete)}</Kbd>
                </TooltipContent>
              </Tooltip>

              {discardButton}
            </div>
          </div>
        </div>
      )}

      {/* Countdown finished */}
      {state.status === 'finished' && (
        <Card className="grid w-[250px] gap-2.5 rounded-xl p-3.5 text-xs shadow-lg" role="status">
          <strong className="font-serif text-base font-normal">Time's up</strong>
          <p className="m-0 leading-[1.7] text-muted-foreground">
            Your {formatDuration(state.plan.targetSeconds)} countdown has ended. You can stop here
            or keep reading with the stopwatch.
          </p>
          <div className="flex gap-1 [&_button]:h-[34px] [&_button]:px-3 [&_button]:text-xs">
            <Button onClick={timer.keepReading}>Keep reading</Button>
            <Button variant="ghost" onClick={complete}>
              Close
            </Button>
            {discardButton}
          </div>
        </Card>
      )}
    </section>
  )
}
