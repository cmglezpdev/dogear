import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { UpdateStatus } from '@shared/contracts'

export function useUpdate(): UpdateStatus | null {
  const [status, setStatus] = useState<UpdateStatus | null>(null)

  useEffect(() => {
    const stop = window.dogear.onUpdate(setStatus)

    void window.dogear.getUpdate().then(
      (loaded) => setStatus((current) => current ?? loaded),
      (error) => toast.error(`Could not load the update status. ${String(error)}`),
    )

    return stop
  }, [])

  return status
}
