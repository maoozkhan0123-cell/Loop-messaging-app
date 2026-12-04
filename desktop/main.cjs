const { app, BrowserWindow, Menu, shell, session, ipcMain, dialog, Notification } = require('electron')
const { autoUpdater } = require('electron-updater')
const { createDesktopUpdater } = require('./updater.cjs')
const path = require('path')
const fs = require('fs')

const APP_URL = process.env.LOOP_APP_URL || process.env.BYSYNC_APP_URL || 'https://loop-messaging-app-silk.vercel.app'
const APP_ORIGIN = new URL(APP_URL).origin

// Reuse an existing profile so renaming the app does not discard login cookies.
const legacyProfile = ['BySync', 'bysync-desktop', 'bysync-app']
  .map((name) => path.join(app.getPath('appData'), name))
  .find((directory) => fs.existsSync(directory))
if (!fs.existsSync(app.getPath('userData')) && legacyProfile) {
  app.setPath('userData', legacyProfile)
}

let mainWindow = null

function isTrustedUrl(rawUrl) {
  try {
    return new URL(rawUrl).origin === APP_ORIGIN
  } catch {
    return false
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    title: 'Loop',
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: '#F4F8FC',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: true,
    },
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isTrustedUrl(url)) return { action: 'allow' }
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isTrustedUrl(url)) return
    event.preventDefault()
    void shell.openExternal(url)
  })

  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault())

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason !== 'clean-exit') mainWindow?.reload()
  })

  // Revalidate the entry document on launch without clearing login or draft data.
  void mainWindow.loadURL(APP_URL, { extraHeaders: 'Cache-Control: no-cache\n' })
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.whenReady().then(() => {
    app.setAppUserModelId('com.bytechsol.bysync')
    ipcMain.handle('loop:app-version', () => app.getVersion())
    const updates = createDesktopUpdater({ app, autoUpdater, dialog, Notification, getWindow: () => mainWindow })

    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
      const trusted = isTrustedUrl(webContents.getURL()) && isTrustedUrl(details.requestingUrl)
      if (permission === 'media') {
        callback(trusted && details.mediaTypes?.length > 0 && details.mediaTypes.every(type => type === 'audio'))
        return
      }
      callback(trusted && ['notifications', 'clipboard-sanitized-write'].includes(permission))
    })

    session.defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
      const trusted = !!webContents && isTrustedUrl(webContents.getURL()) && isTrustedUrl(requestingOrigin)
      if (permission === 'media') return trusted && details.mediaType === 'audio'
      return trusted && ['notifications', 'clipboard-sanitized-write'].includes(permission)
    })

    Menu.setApplicationMenu(Menu.buildFromTemplate([
      {
        label: 'Loop',
        submenu: [
          { label: 'Refresh app', role: 'reload', accelerator: 'CmdOrCtrl+R' },
          { label: 'Refresh with latest version', role: 'forceReload', accelerator: 'CmdOrCtrl+Shift+R' },
          { label: 'Check for updates', click: () => { void updates.check(true) } },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
      { role: 'editMenu' },
    ]))
    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
