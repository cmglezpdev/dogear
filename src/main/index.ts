import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeTheme,
  protocol,
  shell,
  type TitleBarOverlayOptions,
} from 'electron'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import {
  AnnotationDraftSchema,
  AnnotationSchema,
  AnnotationKeySchema,
  CoverSchema,
  BookIdSchema,
  ExportRequestSchema,
  PageVisitSchema,
  ProgressSchema,
  KeyedProviderSchema,
  ReadingSessionSchema,
  SaveDetailsSchema,
  SessionIdSchema,
  SettingsSchema,
  type ExportResult,
  type LocalApp,
} from '@shared/contracts'
import { clockFromEnv } from './clock'
import { dataFolder } from './dataFolder'
import { LibraryDatabase } from './database'
import { exportFileName } from './export/fileName'
import { Library } from './library'
import { isExternalLink } from './links'
import { serveBook } from './protocol'
import { background, icon, showDockIcon, showWindow, startInBackground } from './background'
import { ProgressWriter } from './progress'
import { cipher } from './translation/cipher'
import { KeyStore } from './translation/keys'
import { findLocalApps } from './translation/local'
import { ModelLists } from './translation/models'
import { saveKey } from './translation/saveKey'
import { Translator } from './translation/translator'
import { createUpdater } from './updater'

// The main bundle is `<checkout>/out/main/index.js`.
const userData = dataFolder(process.env, app.isPackaged, resolve(import.meta.dirname, '../..'))

if (userData) app.setPath('userData', userData)

// macOS opens an app only once. Elsewhere a second launch would open the same database and profile
// again, so it hands over to the running app and ends. The lock belongs to the data folder.
if (process.platform !== 'darwin' && !app.requestSingleInstanceLock()) app.exit()

// A development run encrypts with a fixed key, so it never touches the Keychain item of the
// installed app. A packaged app always uses the real one. Windows ignores the switch: it keeps the
// key in the data folder, protected for the Windows account.
if (!app.isPackaged) {
  app.commandLine.appendSwitch('use-mock-keychain')
  if (process.platform === 'linux') app.commandLine.appendSwitch('password-store', 'basic')
}

// Privileged book protocol

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'dogear',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
])

startInBackground()

let db: LibraryDatabase
let progress: ProgressWriter

// Window

// The renderer's olive --background in each scheme, so a dark app does not flash light.
const windowBackground = (): string => (nativeTheme.shouldUseDarkColors ? '#20221e' : '#f8f7f3')

// Windows draws its window buttons over the header, down to its border. They have no background,
// because the header follows the app colour. The glyphs are the olive --foreground.
const windowButtons = (): TitleBarOverlayOptions => ({
  height: 75,
  color: '#00000000',
  symbolColor: nativeTheme.shouldUseDarkColors ? '#e2e5dc' : '#292b26',
})

nativeTheme.on('updated', () => {
  for (const win of BrowserWindow.getAllWindows()) {
    win.setBackgroundColor(windowBackground())

    if (process.platform === 'win32') win.setTitleBarOverlay(windowButtons())
  }
})

function createWindow(): void {
  const win = new BrowserWindow({
    title: 'Dogear',
    icon,
    width: 1200,
    height: 850,
    minWidth: 760,
    minHeight: 560,
    backgroundColor: windowBackground(),
    ...(process.platform === 'darwin' && {
      titleBarStyle: 'hidden',
      titleBarOverlay: { height: 76 },
      trafficLightPosition: { x: 24, y: 31 },
    }),
    ...(process.platform === 'win32' && {
      titleBarStyle: 'hidden',
      titleBarOverlay: windowButtons(),
    }),
    show: false,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: !background,
    },
  })

  win.once('ready-to-show', () => showWindow(win))

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalLink(url, win.webContents.getURL()))
      void shell.openExternal(url).catch(() => undefined)

    return { action: 'deny' }
  })

  win.webContents.on('will-navigate', (event) => event.preventDefault())

  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'))
}

// App startup

void app.whenReady().then(() => {
  const data = app.getPath('userData')

  showDockIcon()
  mkdirSync(data, { recursive: true })
  // DOGEAR_NOW starts the app's clock at a chosen instant. Automated tests use it to read on different days.
  const clock = clockFromEnv(process.env.DOGEAR_NOW)

  db = new LibraryDatabase(join(data, 'dogear.db'), clock)
  const library = new Library(db, data)

  progress = new ProgressWriter(db)
  protocol.handle('dogear', (request) => serveBook(request, library))

  const coversChecked = library.checkCovers()

  // Quitting closes the database in the middle of this. The next launch goes on where it stopped.
  const missingDetailsRead = library.readMissingDetails().catch(() => true)

  nativeTheme.themeSource = db.settings().appTheme

  // IPC handlers
  const register = (channel: string, handler: (input: unknown) => unknown): void => {
    ipcMain.handle(channel, (event, input: unknown) => {
      if (event.senderFrame !== event.sender.mainFrame) throw new Error('Origin not allowed.')

      return handler(input)
    })
  }

  register('books:list', async () => {
    progress.flush()
    await coversChecked

    return db.list()
  })

  register('books:import', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Books', extensions: ['pdf', 'epub'] }],
    })

    const books = []

    for (const path of result.canceled ? [] : result.filePaths)
      books.push(await library.importFile(path))

    return books
  })

  register('books:drop', async (input) => {
    const books = []

    for (const path of z.array(z.string().min(1)).max(100).parse(input))
      books.push(await library.importFile(path))

    return books
  })

  register('books:open', async (input) => {
    const { id } = await library.book(BookIdSchema.parse(input))

    progress.flush()

    return db.open(id)
  })

  register('books:get', (input) => library.book(BookIdSchema.parse(input)))

  register('books:missing-details', () => missingDetailsRead)

  register('books:details', (input) => {
    const { id, details } = SaveDetailsSchema.parse(input)

    return library.saveDetails(id, details)
  })

  register('books:cover', (input) => {
    const cover = CoverSchema.parse(input)

    return library.saveCover(cover.id, cover.image)
  })

  register('books:progress', (input) => progress.schedule(ProgressSchema.parse(input)))

  register('books:export', async (input): Promise<ExportResult> => {
    const { id, options } = ExportRequestSchema.parse(input)
    const book = db.require(id)

    const result = await dialog.showSaveDialog({
      defaultPath: exportFileName(book),
      filters: [{ name: book.format.toUpperCase(), extensions: [book.format] }],
    })

    if (result.canceled) return { status: 'canceled' }

    return library.exportBook(id, options, result.filePath)
  })

  register('annotations:list', (input) => db.listAnnotations(BookIdSchema.parse(input)))
  register('annotations:create', (input) => db.createAnnotation(AnnotationDraftSchema.parse(input)))
  register('annotations:update', (input) => db.updateAnnotation(AnnotationSchema.parse(input)))

  register('annotations:delete', (input) => {
    const key = AnnotationKeySchema.parse(input)

    db.deleteAnnotation(key.book_id, key.id)
  })

  register('settings:get', () => db.settings())

  register('settings:save', (input) => {
    const settings = db.saveSettings(SettingsSchema.parse(input))

    // Main owns the app theme. prefers-color-scheme in the renderer follows it.
    nativeTheme.themeSource = settings.appTheme

    return settings
  })

  // Translation
  const keys = new KeyStore(data, cipher)
  const models = new ModelLists(keys)
  const translator = new Translator(keys, () => db.settings().translation)

  register('keys:list', () => keys.list())
  register('keys:save', (input) => saveKey(input, { cipher, keys }))
  register('keys:remove', (input) => keys.remove(KeyedProviderSchema.parse(input)))
  register('models:list', (input) => models.list(KeyedProviderSchema.parse(input)))

  register('models:local', async (): Promise<LocalApp[]> =>
    (await findLocalApps()).map(({ name, models }) => ({ name, models })),
  )

  register('translation:run', (input) => translator.translate(input))
  register('translation:cancel', () => translator.cancel())

  register('reading:visit', (input) => db.reading.recordPageVisit(PageVisitSchema.parse(input)))
  register('reading:session', (input) => db.reading.saveSession(ReadingSessionSchema.parse(input)))
  register('reading:discard', (input) => db.reading.discardSession(SessionIdSchema.parse(input)))
  register('reading:stats', () => db.reading.stats())

  // Updates
  const updater = createUpdater({
    clock,
    publish: (status) => {
      for (const win of BrowserWindow.getAllWindows())
        win.webContents.send('updates:status', status)
    },
  })

  register('updates:get', () => updater.status())
  register('updates:check', () => updater.check())
  register('updates:download', () => updater.download())
  register('updates:install', () => updater.install())
  app.on('browser-window-focus', () => updater.checkIfDue())

  createWindow()
})

// App lifecycle

app.on('activate', () => {
  if (!BrowserWindow.getAllWindows().length) createWindow()
})

app.on('second-instance', () => {
  const [win] = BrowserWindow.getAllWindows()

  if (!win || background) return
  if (win.isMinimized()) win.restore()

  win.focus()
})

app.on('window-all-closed', () => app.quit())

app.on('will-quit', () => {
  progress?.flush()
  db?.close()
})
