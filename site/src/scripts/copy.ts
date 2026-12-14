import { query } from '@/scripts/dom'
import { installCommand } from '@/site'

const feedbackTime = 1600

export function startCopy(): void {
  for (const block of document.querySelectorAll('[data-install]')) {
    const button = query('[data-copy]', HTMLButtonElement, block)
    const command = query('[data-command]', HTMLElement, block)
    const status = query('[data-copy-status]', HTMLElement, block)
    const label = button.textContent
    let resetting = 0

    button.addEventListener('click', async () => {
      const isCopied = await copy(installCommand)

      if (!isCopied) getSelection()?.selectAllChildren(command)

      button.textContent = isCopied ? 'Copied' : 'Press ⌘C'

      status.textContent = isCopied
        ? 'Install command copied. Paste it in Terminal'
        : 'Install command selected. Press Command C to copy it'

      clearTimeout(resetting)

      resetting = window.setTimeout(() => {
        button.textContent = label
        status.textContent = ''
      }, feedbackTime)
    })
  }
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)

    return true
  } catch {
    return false
  }
}
