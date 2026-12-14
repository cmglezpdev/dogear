import { Laptop, Plug } from 'lucide-react'
import { logoId, logoOf } from './logos'
import { nonzero } from './logoPaths'

function initials(id: string): string {
  const [first = '?', second] = id.split(/[^A-Za-z0-9]+/).filter(Boolean)
  const text = second ? first.charAt(0) + second.charAt(0) : first.slice(0, 2)

  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase()
}

// The logo of a provider or a maker in the text colour, or the initials of a company without one.
export function Logo({ id }: { id: string }) {
  if (id === 'local') return <Laptop aria-hidden="true" className="text-current" />
  if (id === 'custom') return <Plug aria-hidden="true" className="text-current" />

  const paths = logoOf(id)

  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      fillRule={nonzero.includes(logoId(id)) ? undefined : 'evenodd'}
      aria-hidden="true"
      className="text-current"
    >
      {paths ? (
        paths.map((path) => <path key={path} d={path} />)
      ) : (
        <>
          <rect
            x="1.5"
            y="1.5"
            width="21"
            height="21"
            rx="6"
            fill="none"
            stroke="currentColor"
            strokeOpacity=".55"
            strokeWidth="1.5"
          />
          <text x="12" y="16" textAnchor="middle" fontSize="10.5" fontWeight="600">
            {initials(id)}
          </text>
        </>
      )}
    </svg>
  )
}
