import appIcon from '@resources/icons/icon-256.png'
import { Button } from '@/components/ui/button'
import { useUpdate } from '@/updates/useUpdate'
import { versionLine } from './version'

export function AboutSection({ onOpen }: { onOpen: () => void }) {
  const update = useUpdate()

  return (
    <section aria-label="About" className="mt-12 grid max-w-2xl gap-4 text-sm">
      <h2 className="font-medium">About</h2>

      <div className="flex items-center justify-between gap-6 border-y py-3.5">
        <div className="flex items-center gap-3">
          <img src={appIcon} alt="" className="size-11" />
          <div className="grid gap-1">
            <span className="font-medium">Dogear</span>
            {update && <span className="text-muted-foreground">{versionLine(update.version)}</span>}
          </div>
        </div>

        <Button variant="outline" className="min-w-32" onClick={onOpen}>
          About Dogear
        </Button>
      </div>
    </section>
  )
}
