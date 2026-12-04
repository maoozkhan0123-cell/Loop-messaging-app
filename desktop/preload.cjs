const { contextBridge, ipcRenderer } = require('electron')

const desktopInfo = Object.freeze({
  isDesktop: true,
  platform: process.platform,
  version: process.versions.electron,
  getAppVersion: () => ipcRenderer.invoke('loop:app-version'),
})
contextBridge.exposeInMainWorld('loopDesktop', desktopInfo)
// Keep the bridge available to older deployed renderer versions during rollout.
contextBridge.exposeInMainWorld('bySyncDesktop', desktopInfo)
