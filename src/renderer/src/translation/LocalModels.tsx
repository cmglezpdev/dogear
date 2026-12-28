import { Fragment, Suspense, use, useState, useTransition, type ReactNode } from 'react'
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

const findApps = (): Promise<LocalApp[]> =>
  window.dogear.findLocalApps().catch((error) => {
    toast.error(`Could not look for local models. ${String(error)}`)

    return []
  })

// The apps on this computer that run models. It asks each time it appears, because the reader
// starts and quits them outside Dogear.
export function LocalModels({ choice, onChoose }: Props) {
  const [apps, setApps] = useState(findApps)
  // The last answer stays on the page during a new check.
  const [checking, startCheck] = useTransition()
  const check = (): void => startCheck(() => setApps(findApps()))

  return (
    <>
      <SettingRow
        label="On this computer"
        description={
          <div role="status" className="grid gap-1">
            <Suspense fallback="Looking for Ollama and LM Studio…">
              <Status found={apps} />
            </Suspense>
          </div>
        }
      >
        <Button variant="outline" size="sm" onClick={check}>
          {checking && <Spinner aria-hidden="true" />}
          Check again
        </Button>
      </SettingRow>

      <Suspense>
        <Models found={apps} choice={choice} onRetry={check} onChoose={onChoose} />
      </Suspense>
    </>
  )
}

interface ModelsProps extends Props {
  found: Promise<LocalApp[]>
  onRetry: () => void
}

function Models({ found, choice, onRetry, onChoose }: ModelsProps) {
  // When both apps have a model, the first one translates, so only its entry shows.
  const models = use(found)
    .flatMap((app) => app.models ?? [])
    .filter((model, _, all) => listedModel(all, model.id) === model)

  if (models.length === 0) return null

  const gone = choice && !listedModel(models, choice.model)

  return (
    <ModelPicker
      name="This computer"
      result={{ status: 'listed', models }}
      choice={choice}
      error={
        gone ? `No app on this computer has ${choice.model} now. Choose another model.` : undefined
      }
      onRetry={onRetry}
      onChoose={onChoose}
    />
  )
}

function Status({ found }: { found: Promise<LocalApp[]> }) {
  const apps = use(found)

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
