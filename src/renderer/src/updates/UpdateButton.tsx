import type { UpdateState } from '@shared/contracts'
import { Button } from '@/components/ui/button'
import { useUpdate } from './useUpdate'

const labels: Partial<Record<UpdateState['kind'], string>> = {
  available: 'Update available',
  downloading: 'Downloading update',
  ready: 'Update ready',
}

export function UpdateButton({ onOpen }: { onOpen: () => void }) {
  const update = useUpdate()
  const label = update && labels[update.state.kind]

  if (!label) return null

  return (
    <Button variant="outline" onClick={onOpen}>
      {label}
    </Button>
  )
}
