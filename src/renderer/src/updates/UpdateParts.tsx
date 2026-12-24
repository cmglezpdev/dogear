import type { ComponentProps } from 'react'
import { toast } from 'sonner'
import type { Release, UpdateState } from '@shared/contracts'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { ScrollArea } from '@/components/ui/scroll-area'

const checkTime = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })

const megabytes = (bytes: number): string => (bytes / 1_000_000).toFixed(0)

interface View {
  status: string
  action: string
  run: (() => Promise<void>) | null
}

function viewOf(state: UpdateState): View {
  const check = { action: 'Check for updates', run: () => window.dogear.checkForUpdate() }
  const download = { action: 'Download update', run: () => window.dogear.downloadUpdate() }
  const install = { action: 'Restart to update', run: () => window.dogear.installUpdate() }

  switch (state.kind) {
    case 'unsupported':
      return {
        ...check,
        run: null,
        status:
          state.reason === 'development'
            ? 'Updates are off in a development build.'
            : 'Move Dogear to an Applications folder you can write to, then open it again to get updates.',
      }

    case 'idle':
      return {
        ...check,
        status: state.checkedAt
          ? `Dogear is up to date. Last checked ${checkTime.format(new Date(state.checkedAt))}.`
          : 'Not checked for updates yet.',
      }

    case 'checking':
      return { ...check, run: null, status: 'Checking for updates…' }

    case 'available':
      return { ...download, status: `Dogear ${state.release.version} is available.` }

    case 'downloading':
      return { ...download, run: null, status: `Downloading Dogear ${state.release.version}…` }

    case 'ready':
      return {
        ...install,
        status: `Dogear ${state.release.version} is ready. It installs when you restart or quit.`,
      }

    case 'installing':
      return { ...install, run: null, status: `Installing Dogear ${state.release.version}…` }

    case 'error':
      return {
        ...(state.retry === 'check' ? check : download),
        action: 'Try again',
        status: state.message,
      }
  }
}

export function UpdateMessage({ state }: { state: UpdateState }) {
  return (
    <p role="status" className={state.kind === 'error' ? 'text-destructive' : undefined}>
      {viewOf(state).status}
    </p>
  )
}

export function UpdateAction({
  state,
  ...props
}: { state: UpdateState } & ComponentProps<typeof Button>) {
  const { action, run } = viewOf(state)

  return (
    <Button
      {...props}
      disabled={!run}
      onClick={() => void run?.().catch((error) => toast.error(String(error)))}
    >
      {action}
    </Button>
  )
}

export function UpdateRelease({ state }: { state: UpdateState }) {
  return (
    <>
      {'release' in state && <ReleaseNotes notes={state.release.notes} />}

      {state.kind === 'downloading' && (
        <div className="flex items-center gap-4">
          <Progress
            aria-label="Update download"
            value={state.total ? (state.received / state.total) * 100 : null}
          />
          {state.total > 0 && (
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {megabytes(state.received)} of {megabytes(state.total)} MB
            </span>
          )}
        </div>
      )}
    </>
  )
}

function ReleaseNotes({ notes }: { notes: Release['notes'] }) {
  if (!notes.length) return null

  return (
    <ScrollArea
      role="region"
      aria-label="Release notes"
      className="[&>[data-slot=scroll-area-viewport]]:max-h-48"
    >
      <div className="grid gap-3 pr-4">
        {notes.map(({ title, items }, index) => (
          <div key={index} className="grid gap-1">
            <h3 className="text-muted-foreground">{title}</h3>
            <ul className="grid list-disc gap-1 pl-4 wrap-anywhere">
              {items.map((item, itemIndex) => (
                <li key={itemIndex}>{item}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </ScrollArea>
  )
}
