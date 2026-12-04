function createDesktopUpdater({ app, autoUpdater, dialog, Notification, getWindow }) {
  let ready = false
  let checking = false
  let timer
  let initial
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.allowPrerelease = false

  const show = (options) => {
    const window = getWindow()
    return window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options)
  }
  autoUpdater.on('error', error => console.warn('Loop update check failed:', error.message))
  autoUpdater.on('update-downloaded', () => {
    ready = true
    if (Notification.isSupported()) new Notification({
      title: 'Loop update ready',
      body: 'The update will install when you close Loop. You can also restart from the Loop menu.',
    }).show()
  })

  async function install() {
    if (!ready) return
    const { response } = await show({
      type: 'info', title: 'Update Loop',
      message: 'Restart Loop to install the update?',
      detail: 'Finish sending any unsent messages and files before restarting.',
      buttons: ['Restart and update', 'Later'], defaultId: 1, cancelId: 1,
    })
    if (response === 0) autoUpdater.quitAndInstall(false, true)
  }

  async function check(manual = false) {
    if (ready) { if (manual) await install(); return }
    if (checking || !app.isPackaged) return
    checking = true
    try {
      const result = await autoUpdater.checkForUpdates()
      // Download failures also emit 'error'; consume the promise to avoid an
      // unhandled rejection terminating a running chat session.
      if (result?.downloadPromise) void result.downloadPromise.catch(() => undefined)
      if (manual) await show({ type: 'info', title: 'Loop updates',
        message: result?.downloadPromise ? 'A Loop update is downloading.' : 'Loop is up to date.',
        detail: result?.downloadPromise ? 'You can keep working. The update installs when you close Loop.' : `Installed version: ${app.getVersion()}`,
      })
    } catch {
      if (manual) await show({ type: 'error', title: 'Loop updates', message: 'Could not check for updates. Please check your connection and try again.' })
    } finally { checking = false }
  }

  if (app.isPackaged) {
    initial = setTimeout(() => { void check() }, 10_000)
    timer = setInterval(() => { void check() }, 4 * 60 * 60 * 1000)
    app.once('will-quit', () => { clearTimeout(initial); clearInterval(timer) })
  }
  return { check, install }
}

module.exports = { createDesktopUpdater }
