import { useState, type KeyboardEvent } from 'react'
import {
  defaultSettings,
  TimerShortcutsSchema,
  type Settings,
  type TimerShortcuts,
} from '@shared/contracts'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { shortcutOf, shortcutText } from './shortcuts'

const rows = [
  ['start', 'Start', 'Starts the timer, or resumes it when paused.'],
  ['pause', 'Pause', 'Pauses the timer.'],
  ['complete', 'Complete', 'Stops the timer and saves your reading time.'],
] as const

const modifiers = ['Control', 'Alt', 'Shift', 'Meta', 'CapsLock', 'Fn']

interface Props {
  settings: Settings
  onChange: (settings: Settings) => void
}

export function SettingsView({ settings, onChange }: Props) {
  const shortcuts = settings.timerShortcuts
  const defaults = defaultSettings.timerShortcuts

  const [recording, setRecording] = useState<{
    action: keyof TimerShortcuts
    rejection: string
  } | null>(null)

  const record = (event: KeyboardEvent): void => {
    if (!recording || event.key === 'Tab') return

    event.preventDefault()

    if (event.repeat || modifiers.includes(event.key)) return

    if (event.key === 'Escape') {
      setRecording(null)

      return
    }

    const next = TimerShortcutsSchema.safeParse({
      ...shortcuts,
      [recording.action]: shortcutOf(event.nativeEvent) ?? '',
    })

    if (!next.success) {
      setRecording({ ...recording, rejection: next.error.issues[0].message })

      return
    }

    onChange({ ...settings, timerShortcuts: next.data })
    setRecording(null)
  }

  return (
    <main className="library mx-auto w-full max-w-[1180px]">
      <div className="library-heading">
        <div>
          <p className="eyebrow">YOUR APP</p>
          <h1>Settings</h1>
        </div>
      </div>

      <section aria-label="Timer shortcuts" className="grid max-w-2xl gap-4 text-sm">
        <div className="grid gap-1.5">
          <h2 className="font-medium">Timer shortcuts</h2>
          <p className="text-muted-foreground">
            Shortcuts work while a book is open and are ignored while you type. Start and Pause can
            share one key.
          </p>
        </div>

        <div className="divide-y border-y">
          {rows.map(([action, label, description]) => {
            const active = recording?.action === action ? recording : null
            const text = shortcutText(shortcuts[action])

            return (
              <div key={action} className="grid gap-3 py-3.5">
                <div className="flex items-center justify-between gap-6">
                  <div className="grid gap-1">
                    <span className="font-medium">{label}</span>
                    <span className="text-muted-foreground">{description}</span>
                  </div>

                  <Button
                    variant="outline"
                    className="min-w-32"
                    aria-label={
                      active ? `Press keys for ${label}` : `Change shortcut for ${label}, ${text}`
                    }
                    onClick={() => setRecording({ action, rejection: '' })}
                    onKeyDown={record}
                    onBlur={() => setRecording(null)}
                  >
                    {active ? 'Press keys…' : <Kbd>{text}</Kbd>}
                  </Button>
                </div>

                {active?.rejection && (
                  <Alert variant="destructive" className="px-3 py-2">
                    <AlertDescription>{active.rejection}</AlertDescription>
                  </Alert>
                )}
              </div>
            )
          })}
        </div>

        <Button
          variant="outline"
          className="justify-self-start"
          disabled={rows.every(([action]) => shortcuts[action] === defaults[action])}
          onClick={() => onChange({ ...settings, timerShortcuts: defaults })}
        >
          Reset to defaults
        </Button>
      </section>
    </main>
  )
}
