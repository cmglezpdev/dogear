import { UpdateAction, UpdateMessage, UpdateRelease } from './UpdateParts'
import { useUpdate } from './useUpdate'

export function UpdateSection() {
  const update = useUpdate()

  if (!update) return null

  const { version, state } = update

  return (
    <section aria-label="Updates" className="mt-12 grid max-w-2xl gap-4 text-sm">
      <div className="grid gap-1.5">
        <h2 className="font-medium">Updates</h2>
        <p className="text-muted-foreground">New versions of Dogear come from GitHub.</p>
      </div>

      <div className="grid gap-3 border-y py-3.5">
        <div className="flex items-center justify-between gap-6">
          <div className="grid gap-1">
            <span className="font-medium">Dogear {version}</span>
            <div className="text-muted-foreground">
              <UpdateMessage state={state} />
            </div>
          </div>

          <UpdateAction state={state} variant="outline" className="min-w-32" />
        </div>

        <UpdateRelease state={state} />
      </div>
    </section>
  )
}
