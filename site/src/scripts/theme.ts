import { clickedButton, query } from '@/scripts/dom'

export function startTheme(): void {
  const root = document.documentElement
  const group = query('[data-themes]', HTMLElement)
  const browserColor = query('meta[name="theme-color"]', HTMLMetaElement)

  group.addEventListener('click', (event) => {
    const chosen = clickedButton(event, '[data-theme-id]')

    if (!chosen) return

    root.dataset.theme = chosen.dataset.themeId
    browserColor.content = getComputedStyle(root).getPropertyValue('--bar').trim()

    for (const button of group.querySelectorAll('button'))
      button.setAttribute('aria-pressed', String(button === chosen))
  })
}
