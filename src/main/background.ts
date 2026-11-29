import { app, type BrowserWindow } from 'electron'

// E2E runs set DOGEAR_BACKGROUND=1 so the app never takes focus, shows no Dock icon,
// and draws nothing on the desktop of the person using this Mac.
export const background = process.env.DOGEAR_BACKGROUND === '1'

export function startInBackground(): void {
  if (background) app.dock?.hide()
}

export function showWindow(window: BrowserWindow): void {
  if (!background) {
    window.show()

    return
  }

  // macOS moves an off-screen window back onto a display, so the window is made invisible instead.
  // It is still shown so Chromium keeps painting it for layout, IntersectionObserver and screenshots.
  window.setOpacity(0)
  window.setIgnoreMouseEvents(true)
  window.showInactive()
}
