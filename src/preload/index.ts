import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { JobEvent, SquishApi } from '../shared/types'

const api: SquishApi = {
  pickFiles: () => ipcRenderer.invoke('squish:pick'),
  pathForFile: (file) => webUtils.getPathForFile(file),
  probe: (paths) => ipcRenderer.invoke('squish:probe', paths),
  gpu: () => ipcRenderer.invoke('squish:gpu'),
  getSettings: () => ipcRenderer.invoke('squish:getSettings'),
  saveSettings: (s) => ipcRenderer.invoke('squish:saveSettings', s),
  start: (req) => ipcRenderer.invoke('squish:start', req),
  cancel: () => ipcRenderer.invoke('squish:cancel'),
  openLicenses: () => ipcRenderer.invoke('squish:openLicenses'),
  openFolder: (path) => ipcRenderer.invoke('squish:openFolder', path),
  onEvent: (cb) => {
    const h = (_: unknown, e: JobEvent): void => cb(e)
    ipcRenderer.on('squish:event', h)
    return () => ipcRenderer.removeListener('squish:event', h)
  }
}

contextBridge.exposeInMainWorld('squish', api)
