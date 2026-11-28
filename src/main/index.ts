import { app, BrowserWindow } from 'electron'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
if (process.env.DOGEAR_USER_DATA) app.setPath('userData', process.env.DOGEAR_USER_DATA)
const check = new DatabaseSync(':memory:')
check.exec('SELECT 1')
check.close()
function createWindow(): void {
  const win = new BrowserWindow({ width: 1200, height: 850, webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false } })
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'))
}
void app.whenReady().then(createWindow)
app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow() })
app.on('window-all-closed', () => app.quit())
