import { query } from '@/scripts/dom'

interface ToastAction {
  label: string
  run: () => void
}

const visibleTime = 5000
let closing = 0

export function showToast(message: string, action?: ToastAction): void {
  const toast = query('[data-toast]', HTMLElement)
  const button = query('[data-toast-action]', HTMLButtonElement, toast)

  const close = () => {
    delete toast.dataset.open
    button.inert = true
  }

  query('[data-toast-message]', HTMLElement, toast).textContent = message
  button.hidden = !action
  button.inert = false
  button.textContent = action?.label ?? ''

  button.onclick = () => {
    action?.run()
    close()
  }

  toast.dataset.open = ''
  clearTimeout(closing)
  closing = window.setTimeout(close, visibleTime)
}
