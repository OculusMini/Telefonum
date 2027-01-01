import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Api } from '../shared/types.ts'

const api: Api = {
  onEvent: (cb) => { ipcRenderer.on('event', (_e, data) => cb(data)) },
  ready: () => ipcRenderer.invoke('ready'),
  connect: (id) => ipcRenderer.invoke('connect', id),
  disconnect: () => ipcRenderer.invoke('disconnect'),
  setupWifi: (id) => ipcRenderer.invoke('setupWifi', id),
  pair: (address, code) => ipcRenderer.invoke('pair', address, code),
  input: (c) => ipcRenderer.send('input', c),
  screenshot: (png) => ipcRenderer.invoke('screenshot', png),
  apps: (refresh) => ipcRenderer.invoke('apps', refresh),
  startApp: (id) => ipcRenderer.send('startApp', id),
  files: (dir) => ipcRenderer.invoke('files', dir),
  pull: (dir, names) => ipcRenderer.invoke('pull', dir, names),
  setMini: (on) => ipcRenderer.invoke('mini', on),
  recordStart: (ext) => ipcRenderer.invoke('recordStart', ext),
  recordChunk: (data) => ipcRenderer.send('recordChunk', data),
  recordStop: () => ipcRenderer.invoke('recordStop'),
  installHelper: () => ipcRenderer.invoke('installHelper'),
  dropFiles: (files) => ipcRenderer.invoke('drop', files.map((f) => webUtils.getPathForFile(f))),
  saveSettings: (s) => ipcRenderer.invoke('settings', s),
  copyReport: () => ipcRenderer.invoke('report'),
}
contextBridge.exposeInMainWorld('api', api)
