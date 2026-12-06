// Cosmic Scale for the Mac: the control panel and the screen in one app, and the screen sent to MadMapper
// (or any Syphon app) as the Syphon source "Cosmic Scale".
//
// The panel window is index.html?panel (the hub: links and QR codes for the iPad and phones, the postcards,
// the font). The screen window is the screen, joined to the panel like any other screen: every frame it
// shows is published over Syphon (node-syphon, Metal), cropped to the screen itself (no bars around it).
// The pages are the ones in web/ (a copy of cosmic/), served from app://cosmic so they work like a website.
// Postcards are saved as PNGs in a folder chosen in the panel (Pictures/Cosmic Scale Postcards at first).

'use strict';

const { app, BrowserWindow, protocol, ipcMain, dialog, shell, session, systemPreferences, Menu, screen: displays, powerSaveBlocker } = require('electron');
const path = require('path');
const fs = require('fs');

app.setName('Cosmic Scale');
// the screen keeps drawing, and sending to Syphon, when it is behind another window or not in front
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,MacWebContentsOcclusion');

// the pages: web/ in the app, or cosmic/ itself when run from the repository (npm start)
const WEB = [path.join(__dirname, 'web'), path.join(__dirname, '..')].find((d) => fs.existsSync(path.join(d, 'index.html')));
const ORIGIN = 'app://cosmic';
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.otf': 'font/otf', '.ttf': 'font/ttf',
  '.woff': 'font/woff', '.woff2': 'font/woff2',
};
protocol.registerSchemesAsPrivileged([{
  scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true },
}]);

/* ---------- settings, kept between runs ---------- */

const SETTINGS = path.join(app.getPath('userData'), 'settings.json');
const settings = {
  folder: path.join(app.getPath('pictures'), 'Cosmic Scale Postcards'),
  syphon: true, flip: false,
  raw: false, // true: send the frames as they come (blue first), not turned into red first
  screen: null, screenFull: false,
};
try { Object.assign(settings, JSON.parse(fs.readFileSync(SETTINGS, 'utf8'))); } catch (e) { /* first run */ }
delete settings.swap; // the first version's setting: red and blue are now right by default
let saveTimer = null;
function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.mkdirSync(path.dirname(SETTINGS), { recursive: true }); fs.writeFileSync(SETTINGS, JSON.stringify(settings, null, 1)); } catch (e) { /* not this time */ }
  }, 300);
}

/* ---------- Syphon ---------- */

let Syphon = null, syphonError = '';
try { Syphon = require('node-syphon'); } catch (e) { syphonError = String(e.message).split('\n')[0]; }

const out = { server: null, subscribed: false, crop: null, buf: null, last: 0, frames: 0, fps: 0, fpsT: Date.now(), w: 0, h: 0 };

function startSyphon() {
  if (!screenWin || !settings.syphon || out.subscribed || !Syphon) return;
  try {
    out.server = out.server || new Syphon.SyphonMetalServer('Cosmic Scale');
  } catch (e) { syphonError = e.message; return; }
  out.subscribed = true;
  screenWin.webContents.beginFrameSubscription(false, onFrame);
  measure();
}

function stopSyphon() {
  if (out.subscribed && screenWin && !screenWin.isDestroyed()) screenWin.webContents.endFrameSubscription();
  out.subscribed = false;
  if (out.server) { try { out.server.dispose(); } catch (e) { /* gone */ } out.server = null; }
}

// where the screen is in the window (CSS pixels): only that is sent, not the bars around it
function measure() {
  if (!screenWin || screenWin.isDestroyed()) return;
  screenWin.webContents.executeJavaScript(
    '(() => { const c = document.getElementById("screen"); if (!c) return null; const r = c.getBoundingClientRect(); return [r.left, r.top, r.width, r.height, innerWidth, innerHeight]; })()',
  ).then((r) => { out.crop = r; }).catch(() => {});
}

function onFrame(image) {
  const server = out.server;
  if (!server) return;
  const now = Date.now();
  let watching = true;
  try { watching = server.hasClients; } catch (e) { /* assume so */ }
  if (!watching && now - out.last < 1000) return; // nobody watching: once a second keeps it listed
  out.last = now;

  // the frame in real pixels (twice the window's size on a Retina display)
  const sfs = typeof image.getScaleFactors === 'function' ? image.getScaleFactors() : [1];
  const sf = Math.max(1, ...sfs);
  let bmp = image.toBitmap({ scaleFactor: sf });
  let { width: w, height: h } = image.getSize(sf);
  if (bmp.length !== w * h * 4) {
    const s = image.getSize();
    const k = Math.sqrt(bmp.length / (s.width * s.height * 4));
    w = Math.round(s.width * k); h = Math.round(s.height * k);
    if (bmp.length !== w * h * 4) return;
  }

  // cropped to the screen
  let x0 = 0, y0 = 0, cw = w, ch = h;
  const c = out.crop;
  if (c && c[4] > 0) {
    const k = w / c[4];
    // a frame taller than the page (a menu bar in the window) has the page at its bottom
    const extra = Math.max(0, h - Math.round(c[5] * k));
    x0 = Math.max(0, Math.round(c[0] * k)); y0 = Math.max(0, Math.round(c[1] * k)) + extra;
    cw = Math.min(w - x0, Math.round(c[2] * k)); ch = Math.min(h - y0, Math.round(c[3] * k));
    if (cw < 16 || ch < 16) { x0 = 0; y0 = 0; cw = w; ch = h; }
  }
  let data = bmp;
  if (x0 || y0 || cw !== w || ch !== h || bmp.byteOffset % 4) {
    const need = cw * ch * 4;
    if (!out.buf || out.buf.length !== need) out.buf = Buffer.allocUnsafe(need);
    for (let y = 0; y < ch; y++) {
      const from = ((y0 + y) * w + x0) * 4;
      bmp.copy(out.buf, y * cw * 4, from, from + cw * 4);
    }
    data = out.buf;
  }
  // the frame is blue, green, red (BGRA); Syphon reads red, green, blue (RGBA): swap red and blue, four bytes at a time
  if (!settings.raw) {
    const px = new Uint32Array(data.buffer, data.byteOffset, data.length >> 2);
    for (let i = 0; i < px.length; i++) {
      const p = px[i];
      px[i] = (p & 0xff00ff00) | ((p & 0xff) << 16) | ((p >>> 16) & 0xff);
    }
  }
  try {
    server.publishImageData(new Uint8ClampedArray(data.buffer, data.byteOffset, data.length),
      { x: 0, y: 0, width: cw, height: ch }, { width: cw, height: ch }, settings.flip);
  } catch (e) { syphonError = e.message; return; }
  out.w = cw; out.h = ch;
  out.frames++;
  if (now - out.fpsT >= 1000) { out.fps = Math.round(out.frames * 1000 / (now - out.fpsT)); out.frames = 0; out.fpsT = now; }
}

function syphonStatus() {
  if (!Syphon) return { syphon: 'SYPHON IS NOT AVAILABLE: ' + syphonError, publishing: false };
  if (!settings.syphon) return { syphon: 'SYPHON IS OFF (MENU: SYPHON)', publishing: false };
  if (!screenWin) return { syphon: 'SYPHON: OPEN THE SCREEN WINDOW TO SEND IT', publishing: false };
  if (!out.server) return { syphon: 'SYPHON: ' + (syphonError || 'STARTING…'), publishing: false };
  let clients = false;
  try { clients = out.server.hasClients; } catch (e) { /* unknown */ }
  return {
    syphon: `SYPHON: SENDING “Cosmic Scale” · ${out.w} × ${out.h}` + (clients ? ` · ${out.fps} FPS · AN APP IS RECEIVING IT` : ' · NO APP RECEIVING IT YET'),
    publishing: true,
  };
}

/* ---------- windows ---------- */

let panelWin = null, screenWin = null, room = null;

function guard(wc) {
  // links to the website open in the browser; the windows themselves stay on the app's pages
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN)) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
}

function createPanel() {
  panelWin = new BrowserWindow({
    width: 1180, height: 880, minWidth: 640, minHeight: 480,
    title: 'Cosmic Scale · Control Panel', backgroundColor: '#000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false },
  });
  guard(panelWin.webContents);
  panelWin.loadURL(ORIGIN + '/index.html?panel');
  // the panel is the hub: without it nothing is linked, so closing it closes the app
  panelWin.on('closed', () => { panelWin = null; app.quit(); });
}

function openScreen() {
  if (screenWin) { screenWin.show(); screenWin.focus(); return; }
  if (!room) return;
  let b = settings.screen;
  if (!b) {
    // the first time: on a second display if there is one, else a window beside the panel
    const others = displays.getAllDisplays().filter((d) => d.id !== displays.getPrimaryDisplay().id);
    const d = others[0];
    b = d ? { x: d.workArea.x + 40, y: d.workArea.y + 40, width: 1200, height: 921 } : { width: 1200, height: 921 };
    if (d) settings.screenFull = true;
  }
  screenWin = new BrowserWindow({
    ...b, minWidth: 320, minHeight: 246, show: false,
    title: 'Cosmic Scale · Screen', backgroundColor: '#000000',
    webPreferences: { backgroundThrottling: false },
  });
  guard(screenWin.webContents);
  screenWin.loadURL(`${ORIGIN}/index.html?join=${room}#screen`);
  screenWin.once('ready-to-show', () => {
    screenWin.show();
    if (settings.screenFull) screenWin.setFullScreen(true);
  });
  const keep = () => {
    if (!screenWin) return;
    settings.screenFull = screenWin.isFullScreen();
    if (!settings.screenFull && !screenWin.isMinimized()) settings.screen = screenWin.getBounds();
    saveSettings();
    setTimeout(measure, 250);
  };
  ['resize', 'move', 'enter-full-screen', 'leave-full-screen'].forEach((ev) => screenWin.on(ev, keep));
  screenWin.webContents.on('did-finish-load', () => { measure(); setTimeout(measure, 1500); });
  screenWin.on('closed', () => { stopSyphon(); screenWin = null; });
  startSyphon();
}

function screenPixels() {
  // the screen window's inside at 1680 × 1289 real pixels (MadMapper gets exactly the design's size)
  if (!screenWin) return;
  if (screenWin.isFullScreen()) screenWin.setFullScreen(false);
  const sf = displays.getDisplayMatching(screenWin.getBounds()).scaleFactor || 1;
  screenWin.setContentSize(Math.round(1680 / sf), Math.round(1289 / sf));
}

/* ---------- what the panel asks for ---------- */

const fromPanel = (e) => panelWin && e.sender === panelWin.webContents;
ipcMain.handle('folder', () => settings.folder);
ipcMain.handle('choose-folder', async (e) => {
  if (!fromPanel(e)) return settings.folder;
  const r = await dialog.showOpenDialog(panelWin, {
    title: 'Where the postcards go', properties: ['openDirectory', 'createDirectory'], defaultPath: settings.folder,
  });
  if (!r.canceled && r.filePaths[0]) { settings.folder = r.filePaths[0]; saveSettings(); }
  return settings.folder;
});
ipcMain.handle('save-file', async (e, name, data) => {
  if (!fromPanel(e)) throw new Error('not allowed');
  const safe = path.basename(String(name)).replace(/[^\w.\- ]+/g, '_') || 'postcard.png';
  await fs.promises.mkdir(settings.folder, { recursive: true });
  await fs.promises.writeFile(path.join(settings.folder, safe), Buffer.from(data));
  return path.basename(settings.folder);
});
ipcMain.handle('set-room', (e, r) => {
  if (!fromPanel(e) || !/^[a-z0-9]{3,24}$/.test(String(r))) return;
  const first = !room;
  room = r;
  if (first) openScreen();
});
ipcMain.handle('open-screen', (e) => { if (fromPanel(e)) openScreen(); });
ipcMain.handle('status', () => syphonStatus());

/* ---------- the menu ---------- */

function menu() {
  const toggle = (key, after) => (item) => { settings[key] = item.checked; saveSettings(); if (after) after(item.checked); };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'editMenu' },
    {
      label: 'Screen',
      submenu: [
        { label: 'Open the Screen Window', accelerator: 'CmdOrCtrl+1', click: openScreen },
        { label: 'Control Panel', accelerator: 'CmdOrCtrl+0', click: () => panelWin && (panelWin.show(), panelWin.focus()) },
        { type: 'separator' },
        { label: 'Screen Full Screen', accelerator: 'Ctrl+CmdOrCtrl+F', click: () => screenWin && screenWin.setFullScreen(!screenWin.isFullScreen()) },
        { label: 'Screen Window at 1680 × 1289 Pixels', click: screenPixels },
        { label: 'Reload the Screen', accelerator: 'CmdOrCtrl+Shift+R', click: () => screenWin && screenWin.webContents.reload() },
      ],
    },
    {
      label: 'Syphon',
      submenu: [
        { label: 'Send the Screen over Syphon', type: 'checkbox', checked: settings.syphon, click: toggle('syphon', (on) => (on ? startSyphon() : stopSyphon())) },
        { label: 'Flip Upside Down', type: 'checkbox', checked: settings.flip, click: toggle('flip') },
        { label: 'Swap Red and Blue', type: 'checkbox', checked: settings.raw, click: toggle('raw') },
      ],
    },
    { role: 'windowMenu' },
  ]));
}

/* ---------- start ---------- */

app.whenReady().then(async () => {
  protocol.handle('app', async (req) => {
    const u = new URL(req.url);
    let p = decodeURIComponent(u.pathname);
    if (p === '/' || !p) p = '/index.html';
    const file = path.normalize(path.join(WEB, p));
    if (!file.startsWith(WEB + path.sep)) return new Response('Not allowed', { status: 403 });
    try {
      const data = await fs.promises.readFile(file);
      return new Response(data, { headers: { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' } });
    } catch (e) {
      return new Response('Not found', { status: 404 });
    }
  });

  // the camera (hands on the plot), full screen and the clipboard are allowed; nothing else is asked for
  const allowed = ['media', 'fullscreen', 'clipboard-sanitized-write', 'clipboard-read'];
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(allowed.includes(permission)));
  session.defaultSession.setPermissionCheckHandler((wc, permission) => allowed.includes(permission));
  if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('camera') !== 'granted') {
    try { await systemPreferences.askForMediaAccess('camera'); } catch (e) { /* the plot works without it */ }
  }
  powerSaveBlocker.start('prevent-display-sleep'); // an exhibit: the display stays on

  menu();
  createPanel();
});

app.on('window-all-closed', () => app.quit());
app.on('before-quit', stopSyphon);
