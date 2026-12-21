const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, nativeImage, session, shell } = require('electron')
const { spawn } = require('node:child_process')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')

const UI_DIR = __dirname
const PROJECT_DIR = path.resolve(UI_DIR, '..')
const ENTRY_FILE = path.join(UI_DIR, 'electron.cjs')
const PYTHON = path.join(PROJECT_DIR, '.venv', 'Scripts', 'python.exe')
const VITE_CLI = path.join(UI_DIR, 'node_modules', 'vite', 'bin', 'vite.js')
const BACKEND_URL = 'http://127.0.0.1:8000/'
const UI_URL = 'http://127.0.0.1:5173/'

let mainWindow = null
let tray = null
let backendProcess = null
let viteProcess = null
let isQuitting = false
let settings = { wakeEnabled: false, startWithWindows: false }
let listenerStatus = 'Wake word is off'

const hasBackgroundFlag = process.argv.includes('--background')
const singleInstance = app.requestSingleInstanceLock()

if (!singleInstance) {
  app.quit()
} else {
  app.on('second-instance', () => showMainWindow())

  function settingsPath() {
    return path.join(app.getPath('userData'), 'settings.json')
  }

  function loadSettings() {
    try {
      const saved = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'))
      settings = {
        wakeEnabled: saved.wakeEnabled === true,
        startWithWindows: saved.startWithWindows === true,
      }
    } catch {
      settings = { wakeEnabled: false, startWithWindows: false }
    }
  }

  function applyLoginSetting() {
    if (process.platform !== 'win32') return
    app.setLoginItemSettings({
      openAtLogin: settings.startWithWindows,
      path: process.execPath,
      args: [ENTRY_FILE, '--background'],
      enabled: true,
      name: 'Lilith',
    })
  }

  function updateTray() {
    if (!tray || tray.isDestroyed()) return
    tray.setToolTip(`Lilith · ${listenerStatus}`)
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Lilith', click: showMainWindow },
      {
        label: 'Microphone listening',
        type: 'checkbox',
        checked: settings.wakeEnabled,
        click: (item) => updateSettings({ wakeEnabled: item.checked }),
      },
      {
        label: 'Start with Windows',
        type: 'checkbox',
        checked: settings.startWithWindows,
        click: (item) => updateSettings({ startWithWindows: item.checked }),
      },
      { type: 'separator' },
      { label: 'Quit Lilith', click: () => { isQuitting = true; app.quit() } },
    ]))
  }

  function updateSettings(patch) {
    if (typeof patch?.wakeEnabled === 'boolean') settings.wakeEnabled = patch.wakeEnabled
    if (typeof patch?.startWithWindows === 'boolean') settings.startWithWindows = patch.startWithWindows
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true })
    fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), 'utf8')
    applyLoginSetting()
    updateTray()
    mainWindow?.webContents.send('lilith:settings-changed', settings)
    return { ...settings }
  }

  function showMainWindow() {
    if (!mainWindow || mainWindow.isDestroyed()) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  }

  function probe(url) {
    return new Promise((resolve) => {
      const request = http.get(url, (response) => {
        let body = ''
        response.setEncoding('utf8')
        response.on('data', (chunk) => { body += chunk })
        response.on('end', () => resolve({ status: response.statusCode || 0, body }))
      })
      request.setTimeout(1000, () => request.destroy())
      request.on('error', () => resolve({ status: 0, body: '' }))
    })
  }

  async function waitForService(url, isReady, child, label) {
    const deadline = Date.now() + 30000
    while (Date.now() < deadline) {
      if (child?.exitCode !== null && child?.exitCode !== undefined) {
        throw new Error(`${label} stopped during startup (exit ${child.exitCode}).`)
      }
      const response = await probe(url)
      if (response.status >= 200 && response.status < 300 && isReady(response.body)) return
      await new Promise((resolve) => setTimeout(resolve, 350))
    }
    throw new Error(`${label} did not become ready. Check that Python 3.14 and Node.js are installed.`)
  }

  async function ensureBackend() {
    const inspectBackend = (body) => {
      try { return JSON.parse(body) } catch { return null }
    }
    const existing = inspectBackend((await probe(BACKEND_URL)).body)
    if (existing?.name === 'Lilith') {
      if (existing.memory_version >= 24 && existing.desktop_version >= 2) return
      if (process.platform !== 'win32') {
        throw new Error('An older Lilith backend is still running. Stop it, then start Lilith again to load the latest voice and web-search updates.')
      }
      const listeners = execFileSync('netstat.exe', ['-ano', '-p', 'tcp'], { encoding: 'utf8', windowsHide: true })
        .split(/\r?\n/)
        .map((line) => line.match(/^\s*TCP\s+127\.0\.0\.1:8000\s+\S+\s+LISTENING\s+(\d+)\s*$/i)?.[1])
        .filter(Boolean)
      const stalePids = [...new Set(listeners)]
      if (!stalePids.length) throw new Error('Lilith’s older backend is still answering on port 8000. Close it from Task Manager, then start Lilith again.')
      for (const pid of stalePids) execFileSync('taskkill.exe', ['/PID', pid, '/F'], { stdio: 'ignore', windowsHide: true })
      const stopDeadline = Date.now() + 5000
      while (Date.now() < stopDeadline && (await probe(BACKEND_URL)).status !== 0) {
        await new Promise((resolve) => setTimeout(resolve, 150))
      }
      if ((await probe(BACKEND_URL)).status !== 0) throw new Error('The old Lilith backend did not stop. Close it from Task Manager, then start Lilith again.')
    }
    if (!fs.existsSync(PYTHON)) throw new Error('Lilith’s .venv is missing. Follow the setup steps in README.md.')
    backendProcess = spawn(PYTHON, [
      '-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', '8000',
    ], { cwd: PROJECT_DIR, windowsHide: true, stdio: 'ignore' })
    backendProcess.on('error', (error) => console.error('Lilith backend:', error))
    await waitForService(BACKEND_URL, (body) => {
      const status = inspectBackend(body)
      return status?.name === 'Lilith' && status.memory_version >= 24 && status.desktop_version >= 2
    }, backendProcess, 'Lilith backend')
  }

  async function ensureVite() {
    const ready = (body) => body.includes('id="root"') && body.toLowerCase().includes('lilith')
    if (ready((await probe(UI_URL)).body)) return
    if (!fs.existsSync(VITE_CLI)) throw new Error('UI dependencies are missing. Run npm install in the ui folder.')
    const nodePath = process.env.PATH?.split(path.delimiter).find((entry) => {
      const candidate = path.join(entry, process.platform === 'win32' ? 'node.exe' : 'node')
      return fs.existsSync(candidate)
    })
    const nodeExecutable = nodePath ? path.join(nodePath, process.platform === 'win32' ? 'node.exe' : 'node') : 'node'
    viteProcess = spawn(nodeExecutable, [VITE_CLI, '--host', '127.0.0.1'], {
      cwd: UI_DIR,
      windowsHide: true,
      stdio: 'ignore',
    })
    viteProcess.on('error', (error) => console.error('Lilith UI:', error))
    await waitForService(UI_URL, ready, viteProcess, 'Lilith interface')
  }

  function createWindow() {
    mainWindow = new BrowserWindow({
      width: 900,
      height: 700,
      backgroundColor: '#0a0a0a',
      show: false,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: path.join(UI_DIR, 'preload.cjs'),
        backgroundThrottling: false,
      },
      titleBarStyle: 'hidden',
      frame: false,
      resizable: true,
    })

    mainWindow.loadURL(UI_URL)
    mainWindow.once('ready-to-show', () => {
      if (!hasBackgroundFlag) mainWindow.show()
    })
    mainWindow.on('close', (event) => {
      if (!isQuitting) {
        event.preventDefault()
        mainWindow.hide()
      }
    })
    mainWindow.on('closed', () => { mainWindow = null })
  }

  function configurePermissions() {
    const isLilithOrigin = (origin) => origin === 'http://localhost:5173' || origin === 'http://127.0.0.1:5173'
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
      let origin = ''
      try { origin = new URL(webContents.getURL()).origin } catch {}
      callback(permission === 'media' && isLilithOrigin(origin))
    })
    session.defaultSession.setPermissionCheckHandler((webContents, permission, origin) => {
      let checkedOrigin = origin
      if (!checkedOrigin) {
        try { checkedOrigin = new URL(webContents?.getURL() || 'about:blank').origin } catch {}
      }
      return permission === 'media' && isLilithOrigin(checkedOrigin)
    })
  }

  function registerIpc() {
    ipcMain.handle('lilith:get-settings', () => ({ ...settings }))
    ipcMain.handle('lilith:update-settings', (_event, patch) => updateSettings(patch))
    ipcMain.handle('lilith:show', () => showMainWindow())
    ipcMain.handle('lilith:minimize-window', () => mainWindow?.minimize())
    ipcMain.handle('lilith:quit', () => { isQuitting = true; app.quit() })
    ipcMain.handle('lilith:open-external', (_event, value) => {
      let target
      try { target = new URL(value) } catch { return false }
      if (target.protocol !== 'https:') return false
      return shell.openExternal(target.href)
    })
    ipcMain.on('lilith:listener-status', (_event, status) => {
      if (typeof status === 'string') {
        listenerStatus = status.slice(0, 80)
        updateTray()
      }
    })
    ipcMain.on('lilith:wake-detected', () => showMainWindow())
  }

  function stopChildProcesses() {
    for (const child of [backendProcess, viteProcess]) {
      if (child && child.exitCode === null) child.kill()
    }
  }

  registerIpc()
  app.on('before-quit', () => { isQuitting = true; stopChildProcesses() })
  app.on('window-all-closed', () => {})
  app.on('activate', () => {
    if (mainWindow) showMainWindow()
  })

  app.whenReady().then(async () => {
    app.setAppUserModelId('Lilith.LocalAssistant')
    loadSettings()
    configurePermissions()
    applyLoginSetting()
    tray = new Tray(nativeImage.createFromPath(path.join(UI_DIR, 'src', 'assets', 'hero.png')))
    updateTray()
    tray.on('double-click', showMainWindow)

    try {
      await ensureBackend()
      await ensureVite()
      createWindow()
    } catch (error) {
      dialog.showErrorBox('Lilith could not start', error.message || String(error))
      isQuitting = true
      app.quit()
    }
  })
}
