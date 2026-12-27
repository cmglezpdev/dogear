import { useState, type KeyboardEvent } from 'react'
import { X } from 'lucide-react'
import {
  defaultSettings,
  shortcutTaken,
  TimerShortcutsSchema,
  type Settings,
  type TimerShortcuts,
} from '@shared/contracts'
import { AboutSection } from '@/about/AboutSection'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { TranslationSettings } from '@/translation/TranslationSettings'
import type { ProviderKeys } from '@/translation/useProviderKeys'
import { UpdateSection } from '@/updates/UpdateSection'
import { isTakenOffMac, shortcutOf, shortcutText } from './shortcuts'

const rows = [
  ['start', 'Start', 'Starts the timer, or resumes it when paused.'],
  ['pause', 'Pause', 'Pauses the timer.'],
  ['complete', 'Complete', 'Stops the timer and saves your reading time.'],
  ['discard', 'Discard', 'Stops the timer and deletes its reading time.'],
] as const

const modifiers = ['Control', 'Alt', 'Shift', 'Meta', 'CapsLock', 'Fn']

interface Props {
  settings: Settings
  providerKeys: ProviderKeys
  onChange: (settings: Settings) => void
  onAbout: () => void
}

export function SettingsView({ settings, providerKeys, onChange, onAbout }: Props) {
  const shortcuts = settings.timerShortcuts
  const defaults = defaultSettings.timerShortcuts
  const { platform } = window.dogear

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

    const pressed = shortcutOf(event.nativeEvent) ?? ''

    if (isTakenOffMac(pressed, platform)) {
      setRecording({ ...recording, rejection: shortcutTaken })

      return
    }

    const next = TimerShortcutsSchema.safeParse({ ...shortcuts, [recording.action]: pressed })

    if (!next.success) {
      setRecording({ ...recording, rejection: next.error.issues[0].message })

      return
    }

    onChange({ ...settings, timerShortcuts: next.data })
    setRecording(null)
  }

  return (
    <main className="library">
      <div className="mx-auto max-w-2xl">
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
              Shortcuts work while a book is open and are ignored while you type. Start and Pause
              can share one key.
            </p>
          </div>

          <div className="divide-y border-y">
            {rows.map(([action, label, description]) => {
              const active = recording?.action === action ? recording : null
              const shortcut = shortcuts[action]
              const text = shortcut && shortcutText(shortcut, platform)

              return (
                <div key={action} className="grid gap-3 py-3.5">
                  <div className="flex items-center justify-between gap-6">
                    <div className="grid gap-1">
                      <span className="font-medium">{label}</span>
                      <span className="text-muted-foreground">{description}</span>
                    </div>

                    <div className="flex items-center gap-1">
                      {action === 'discard' && shortcut && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Remove shortcut for Discard"
                              onClick={() =>
                                onChange({
                                  ...settings,
                                  timerShortcuts: { ...shortcuts, discard: null },
                                })
                              }
                            >
                              <X size={15} />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>Remove shortcut</TooltipContent>
                        </Tooltip>
                      )}

                      <Button
                        variant="outline"
                        className="min-w-32"
                        aria-label={
                          active
                            ? `Press keys for ${label}`
                            : `Change shortcut for ${label}, ${text ?? 'not set'}`
                        }
                        onClick={() => setRecording({ action, rejection: '' })}
                        onKeyDown={record}
                        onBlur={() => setRecording(null)}
                      >
                        {active ? (
                          'Press keys…'
                        ) : text ? (
                          <Kbd>{text}</Kbd>
                        ) : (
                          <span className="text-muted-foreground">Not set</span>
                        )}
                      </Button>
                    </div>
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

        <TranslationSettings
          settings={settings.translation}
          providerKeys={providerKeys}
          onChange={(translation) => onChange({ ...settings, translation })}
        />

        <UpdateSection />

        <AboutSection onOpen={onAbout} />
      </div>
    </main>
  )
}
