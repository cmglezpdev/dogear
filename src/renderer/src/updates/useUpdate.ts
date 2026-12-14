import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { UpdateStatus } from '@shared/contracts'

export function useUpdate(): UpdateStatus | null {
  const [status, setStatus] = useState<UpdateStatus | null>(null)

  useEffect(() => {
    const stop = window.dogear.onUpdate(setStatus)

    void window.dogear.getUpdate().then(
      (loaded) => setStatus((current) => current ?? loaded),
      // The fixed id keeps the failures of two sections on one page in a single toast.
      (error) =>
        toast.error(`Could not load the update status. ${String(error)}`, {
          id: 'update-status-failed',
        }),
    )

    return stop
  }, [])

  return status
}
