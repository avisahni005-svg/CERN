// The page's way to the Mac app (window.cosmicApp): saving postcards, and the menu's commands.

'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cosmicApp', {
  saveFile: (name, data) => ipcRenderer.invoke('save-file', name, data),
  onCommand: (fn) => ipcRenderer.on('command', (e, cmd) => fn(cmd)),
});
