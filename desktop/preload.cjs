const { contextBridge } = require('electron')

const desktopInfo = Object.freeze({
  isDesktop: true,
  platform: process.platform,
  version: process.versions.electron,
})
contextBridge.exposeInMainWorld('loopDesktop', desktopInfo)
// Keep the bridge available to older deployed renderer versions during rollout.
contextBridge.exposeInMainWorld('bySyncDesktop', desktopInfo)
