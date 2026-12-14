import type { UpdateState } from '@shared/contracts'
import { Button } from '@/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover'
import { UpdateAction, UpdateMessage, UpdateRelease } from './UpdateParts'
import { useUpdate } from './useUpdate'

const labels: Partial<Record<UpdateState['kind'], string>> = {
  available: 'Update available',
  downloading: 'Downloading update',
  ready: 'Update ready',
  installing: 'Installing update',
  error: 'Update failed',
}

export function UpdateButton() {
  const update = useUpdate()

  // Without a release there is nothing to offer. A failed check shows only in Settings and
  // on the About page, so being offline never nags.
  if (!update || !('release' in update.state)) return null

  const { version, state } = update

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">{labels[state.kind]}</Button>
      </PopoverTrigger>

      <PopoverContent align="end" aria-label="Dogear update" className="grid w-80 gap-3 text-sm">
        <PopoverHeader>
          <PopoverTitle>
            <UpdateMessage state={state} />
          </PopoverTitle>
          <PopoverDescription>You have {version}.</PopoverDescription>
        </PopoverHeader>

        <UpdateRelease state={state} />
        <UpdateAction state={state} />
      </PopoverContent>
    </Popover>
  )
}
