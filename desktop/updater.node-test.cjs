const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { createDesktopUpdater } = require('./updater.cjs')

function setup() {
  const app = new EventEmitter()
  app.isPackaged = true
  app.getVersion = () => '1.1.0'
  const autoUpdater = new EventEmitter()
  let checks = 0, installs = 0, response = 1
  autoUpdater.checkForUpdates = async () => { checks++; return null }
  autoUpdater.quitAndInstall = () => { installs++ }
  const messages = []
  const dialog = { showMessageBox: async options => { messages.push(options); return { response } } }
  const Notification = { isSupported: () => false }
  const updates = createDesktopUpdater({ app, autoUpdater, dialog, Notification, getWindow: () => null })
  return { app, autoUpdater, updates, messages, setResponse: value => { response = value }, checks: () => checks, installs: () => installs }
}

test('downloads updates automatically and installs on normal exit', async () => {
  const t = setup()
  try {
    assert.equal(t.autoUpdater.autoDownload, true)
    assert.equal(t.autoUpdater.autoInstallOnAppQuit, true)
    await t.updates.check()
    assert.equal(t.checks(), 1)
    assert.equal(t.messages.length, 0)
    t.autoUpdater.emit('update-downloaded')
    assert.equal(t.installs(), 0)
    await t.updates.install()
    assert.equal(t.installs(), 0)
    t.setResponse(0)
    await t.updates.install()
    assert.equal(t.installs(), 1)
  } finally { t.app.emit('will-quit') }
})

test('manual failure is recoverable and does not stop the app', async () => {
  const t = setup()
  try {
    t.autoUpdater.checkForUpdates = async () => { throw new Error('offline') }
    await t.updates.check(true)
    assert.match(t.messages[0].message, /Could not check/)
    t.autoUpdater.checkForUpdates = async () => null
    await t.updates.check(true)
    assert.match(t.messages[1].message, /up to date/)
  } finally { t.app.emit('will-quit') }
})

test('background download failure is handled without an unhandled rejection', async () => {
  const t = setup()
  try {
    t.autoUpdater.checkForUpdates = async () => ({ downloadPromise: Promise.reject(new Error('offline')) })
    await t.updates.check()
    await new Promise(setImmediate)
    assert.equal(t.messages.length, 0)
  } finally { t.app.emit('will-quit') }
})
