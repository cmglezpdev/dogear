import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { DogearAPI } from '@shared/contracts'

const api: DogearAPI = {
  recordPageVisit: (input) => ipcRenderer.invoke('reading:visit', input),
  saveReadingSession: (input) => ipcRenderer.invoke('reading:session', input),
  getStats: () => ipcRenderer.invoke('reading:stats'),

  listAnnotations: (id) => ipcRenderer.invoke('annotations:list', id),
  createAnnotation: (input) => ipcRenderer.invoke('annotations:create', input),
  updateAnnotation: (input) => ipcRenderer.invoke('annotations:update', input),
  deleteAnnotation: (input) => ipcRenderer.invoke('annotations:delete', input),
  getColorLabels: () => ipcRenderer.invoke('colors:get'),
  saveColorLabels: (labels) => ipcRenderer.invoke('colors:save', labels),

  saveCover: (input) => ipcRenderer.invoke('books:cover', input),
  listBooks: () => ipcRenderer.invoke('books:list'),
  importBooks: () => ipcRenderer.invoke('books:import'),
  importDrop: (files) =>
    ipcRenderer.invoke(
      'books:drop',
      files.map((file) => webUtils.getPathForFile(file)),
    ),
  openBook: (id) => ipcRenderer.invoke('books:open', id),
  saveProgress: (progress) => ipcRenderer.invoke('books:progress', progress),
}

contextBridge.exposeInMainWorld('dogear', api)
