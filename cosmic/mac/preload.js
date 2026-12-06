// The control panel's way to the Mac app (window.cosmicApp, used by panel.js): saving the postcards in a
// folder, opening the screen window, and how Syphon is doing.

'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cosmicApp', {
  folder: () => ipcRenderer.invoke('folder'),
  chooseFolder: () => ipcRenderer.invoke('choose-folder'),
  saveFile: (name, data) => ipcRenderer.invoke('save-file', name, data),
  setRoom: (room) => ipcRenderer.invoke('set-room', room),
  openScreen: () => ipcRenderer.invoke('open-screen'),
  status: () => ipcRenderer.invoke('status'),
});
