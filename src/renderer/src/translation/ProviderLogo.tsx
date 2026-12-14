import { Plug } from 'lucide-react'
import type { ProviderId } from '@shared/contracts'
import { logoPaths } from './logoPaths'

const marks = {
  gateway: logoPaths.vercel,
  openrouter: logoPaths.openrouter,
  openai: logoPaths.openai,
  anthropic: logoPaths.anthropic,
} as const satisfies Record<Exclude<ProviderId, 'custom'>, string>

export function ProviderLogo({ provider }: { provider: ProviderId }) {
  if (provider === 'custom') return <Plug aria-hidden="true" />

  return (
    <svg viewBox="0 0 24 24" fill="currentColor" fillRule="evenodd" aria-hidden="true">
      <path d={marks[provider]} />
    </svg>
  )
}
