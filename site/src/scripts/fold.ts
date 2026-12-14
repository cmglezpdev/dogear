import { query } from '@/scripts/dom'
import { goToPlace, readPlace } from '@/scripts/progress'
import { showToast } from '@/scripts/toast'

const storageKey = 'dogear-fold'

export function startFold(): void {
  const corner = query('[data-fold]', HTMLButtonElement)
  const folded = loadFold()

  corner.addEventListener('click', () => {
    const isFolded = corner.getAttribute('aria-pressed') !== 'true'

    corner.setAttribute('aria-pressed', String(isFolded))
    saveFold(isFolded ? readPlace() : null)

    showToast(
      isFolded ? 'Corner folded. Close the tab, and come back to this spot.' : 'Corner unfolded.',
    )
  })

  if (folded === null) return

  corner.setAttribute('aria-pressed', 'true')

  setTimeout(() => {
    showToast('You folded this page.', { label: 'Go to it', run: () => goToPlace(folded) })
  }, 900)
}

// Storage throws when the browser blocks it, and anyone can edit what it holds.

function loadFold(): number | null {
  try {
    const place = Number.parseFloat(localStorage.getItem(storageKey) ?? '')

    return place >= 0 && place <= 1 ? place : null
  } catch {
    return null
  }
}

function saveFold(place: number | null): void {
  try {
    if (place === null) localStorage.removeItem(storageKey)
    else localStorage.setItem(storageKey, String(place))
  } catch {
    // The corner still folds for this visit.
  }
}
