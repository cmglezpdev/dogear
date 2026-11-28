import type { DogearAPI } from '../../shared/contracts'
declare global {
  interface Window {
    dogear: DogearAPI
  }
}
