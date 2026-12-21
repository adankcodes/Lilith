const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('lilithDesktop', {
  getSettings: () => ipcRenderer.invoke('lilith:get-settings'),
  updateSettings: (settings) => ipcRenderer.invoke('lilith:update-settings', settings),
  showWindow: () => ipcRenderer.invoke('lilith:show'),
  minimizeWindow: () => ipcRenderer.invoke('lilith:minimize-window'),
  quit: () => ipcRenderer.invoke('lilith:quit'),
  openExternal: (url) => ipcRenderer.invoke('lilith:open-external', url),
  setListenerStatus: (status) => ipcRenderer.send('lilith:listener-status', status),
  onSettingsChanged: (callback) => {
    const listener = (_event, settings) => callback(settings)
    ipcRenderer.on('lilith:settings-changed', listener)
    return () => ipcRenderer.removeListener('lilith:settings-changed', listener)
  },
  onWakeDetected: (callback) => {
    const listener = () => callback()
    ipcRenderer.on('lilith:wake-detected', listener)
    return () => ipcRenderer.removeListener('lilith:wake-detected', listener)
  },
})
