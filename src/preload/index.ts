import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { DogearAPI } from '../shared/contracts'
const api: DogearAPI = {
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
