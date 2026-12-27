import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { DogearAPI, UpdateStatus } from '@shared/contracts'

const api: DogearAPI = {
  platform: process.platform,

  recordPageVisit: (input) => ipcRenderer.invoke('reading:visit', input),
  saveReadingSession: (input) => ipcRenderer.invoke('reading:session', input),
  discardReadingSession: (id) => ipcRenderer.invoke('reading:discard', id),
  getStats: () => ipcRenderer.invoke('reading:stats'),

  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (input) => ipcRenderer.invoke('settings:save', input),

  listKeys: () => ipcRenderer.invoke('keys:list'),
  saveKey: (input) => ipcRenderer.invoke('keys:save', input),
  removeKey: (provider) => ipcRenderer.invoke('keys:remove', provider),
  listModels: (provider) => ipcRenderer.invoke('models:list', provider),
  findLocalApps: () => ipcRenderer.invoke('models:local'),
  translate: (input) => ipcRenderer.invoke('translation:run', input),
  cancelTranslation: () => ipcRenderer.invoke('translation:cancel'),

  listAnnotations: (id) => ipcRenderer.invoke('annotations:list', id),
  createAnnotation: (input) => ipcRenderer.invoke('annotations:create', input),
  updateAnnotation: (input) => ipcRenderer.invoke('annotations:update', input),
  deleteAnnotation: (input) => ipcRenderer.invoke('annotations:delete', input),

  saveCover: (input) => ipcRenderer.invoke('books:cover', input),
  listBooks: () => ipcRenderer.invoke('books:list'),
  importBooks: () => ipcRenderer.invoke('books:import'),
  importDrop: (files) =>
    ipcRenderer.invoke(
      'books:drop',
      files.map((file) => webUtils.getPathForFile(file)),
    ),
  openBook: (id) => ipcRenderer.invoke('books:open', id),
  getBook: (id) => ipcRenderer.invoke('books:get', id),
  missingDetailsRead: () => ipcRenderer.invoke('books:missing-details'),
  saveDetails: (input) => ipcRenderer.invoke('books:details', input),
  saveProgress: (progress) => ipcRenderer.invoke('books:progress', progress),
  exportBook: (input) => ipcRenderer.invoke('books:export', input),

  getUpdate: () => ipcRenderer.invoke('updates:get'),
  checkForUpdate: () => ipcRenderer.invoke('updates:check'),
  downloadUpdate: () => ipcRenderer.invoke('updates:download'),
  installUpdate: () => ipcRenderer.invoke('updates:install'),
  onUpdate: (listener) => {
    const receive = (_event: unknown, status: UpdateStatus): void => listener(status)

    ipcRenderer.on('updates:status', receive)

    return () => ipcRenderer.off('updates:status', receive)
  },
}

contextBridge.exposeInMainWorld('dogear', api)
