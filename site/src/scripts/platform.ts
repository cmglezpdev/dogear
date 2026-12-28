// index.astro detects the platform before the page paints. A switch in each install block changes it
// for the whole page, so every switch shows the same choice.
export function startPlatform(): void {
  const root = document.documentElement
  const buttons = document.querySelectorAll<HTMLButtonElement>('[data-platform-choice]')

  const sync = () => {
    for (const button of buttons)
      button.setAttribute(
        'aria-pressed',
        String(button.dataset.platformChoice === root.dataset.platform),
      )
  }

  for (const button of buttons)
    button.addEventListener('click', () => {
      root.dataset.platform = button.dataset.platformChoice
      sync()
    })

  sync()
}
