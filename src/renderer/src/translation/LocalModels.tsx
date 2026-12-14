import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import type { LocalApp, ModelChoice } from '@shared/contracts'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { listedModel } from './findModels'
import { ModelPicker } from './ModelPicker'
import { SettingRow } from './SettingRow'

interface Props {
  choice: ModelChoice | null
  onChoose: (choice: ModelChoice) => void
}

// The apps on this Mac that run models. It asks each time it appears, because the reader starts and
// quits them outside Dogear.
export function LocalModels({ choice, onChoose }: Props) {
  const { apps, checking, check } = useLocalApps()
  const models = apps?.flatMap((app) => app.models ?? []) ?? []
  const gone = choice && models.length > 0 && !listedModel(models, choice.model)

  return (
    <>
      <SettingRow
        label="On this Mac"
        description={
          <div role="status" className="grid gap-1">
            {apps ? <Status apps={apps} /> : 'Looking for Ollama and LM Studio…'}
          </div>
        }
      >
        <Button variant="outline" size="sm" onClick={check}>
          {checking && <Spinner aria-hidden="true" />}
          Check again
        </Button>
      </SettingRow>

      {models.length > 0 && (
        <ModelPicker
          name="This Mac"
          result={{ status: 'listed', models }}
          choice={choice}
          error={
            gone ? `No app on this Mac has ${choice.model} now. Choose another model.` : undefined
          }
          onRetry={check}
          onChoose={onChoose}
        />
      )}
    </>
  )
}

function useLocalApps() {
  // Null until the first answer. A new check keeps the last answer on the page.
  const [apps, setApps] = useState<LocalApp[] | null>(null)
  const [checking, setChecking] = useState(true)

  const ask = useCallback(
    () =>
      window.dogear
        .findLocalApps()
        .then(setApps, (error) => toast.error(`Could not look for local models. ${String(error)}`))
        .finally(() => setChecking(false)),
    [],
  )

  useEffect(() => void ask(), [ask])

  return {
    apps,
    checking,
    check: () => {
      setChecking(true)
      void ask()
    },
  }
}

function Status({ apps }: { apps: LocalApp[] }) {
  if (apps.length === 0)
    return (
      <span>
        Nothing is running. Open <AppLink href="https://ollama.com/download">Ollama</AppLink>, or
        start the server in <AppLink href="https://lmstudio.ai/download">LM Studio</AppLink>, then
        check again.
      </span>
    )

  return (
    <>
      <span>
        {apps.map(({ name }) => name).join(' and ')} {apps.length > 1 ? 'are' : 'is'} running.{' '}
        Dogear sends the text only there.
      </span>

      {apps.map(({ name, models }) => (
        <Fragment key={name}>
          {models === null && (
            <span>{name} asks for an API token. Turn that off there, then check again.</span>
          )}
          {models?.length === 0 && (
            <span>{name} has no model that translates. Download one there, then check again.</span>
          )}
        </Fragment>
      ))}

      {apps.some(({ name }) => name === 'LM Studio') && (
        <span>With LM Link, LM Studio can run a model on another of your devices.</span>
      )}
    </>
  )
}

const AppLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <a
    href={href}
    target="_blank"
    rel="noreferrer"
    className="underline underline-offset-4 hover:text-foreground"
  >
    {children}
  </a>
)
