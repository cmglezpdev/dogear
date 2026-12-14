import type { DogearAPI } from '@shared/contracts'

declare global {
  const __BUILD_DATE__: string

  interface Window {
    dogear: DogearAPI
  }
}
