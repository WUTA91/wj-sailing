const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fushanDesktop', {
  platform: process.platform,
  quit: () => ipcRenderer.send('app-quit'),
});
