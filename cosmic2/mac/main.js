// The Cosmic Scale for the Mac: screen 1 (the laptop window) in a window of any size, and that window sent
// to MadMapper (or any Syphon app) as the Syphon source "Cosmic Scale". The iPad joins it with the QR code
// that shows on 1.1 (or menu Screen → Show the iPad's QR Code).
//
// The page is index.html?laptop from web/ (a copy of cosmic2/), served from app://cosmic so it works like a
// website. Postcards are saved as PNGs (front and back) in a folder (Pictures/Cosmic Scale Postcards at first).

'use strict';

const { app, BrowserWindow, protocol, ipcMain, dialog, shell, session, systemPreferences, Menu, screen: displays, powerSaveBlocker } = require('electron');
const path = require('path');
const fs = require('fs');

app.setName('Cosmic Scale');
// it keeps drawing, and sending to Syphon, when it is behind another window or not in front
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required'); // the sound, with nobody clicking
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,MacWebContentsOcclusion');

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
const FONT_COPY = path.join(app.getPath('userData'), 'fonts', 'AkkuratMonoLL-Regular.otf');
const settings = {
  folder: path.join(app.getPath('pictures'), 'Cosmic Scale Postcards'),
  syphon: true, flip: false, raw: false,
  bounds: null, full: false,
};
try { Object.assign(settings, JSON.parse(fs.readFileSync(SETTINGS, 'utf8'))); } catch (e) { /* first run */ }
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
const out = { server: null, subscribed: false, buf: null, last: 0, frames: 0, fps: 0, fpsT: Date.now(), w: 0, h: 0 };

function startSyphon() {
  if (!win || !settings.syphon || out.subscribed || !Syphon) return;
  try { out.server = out.server || new Syphon.SyphonMetalServer('Cosmic Scale'); } catch (e) { syphonError = e.message; return; }
  out.subscribed = true;
  win.webContents.beginFrameSubscription(false, onFrame);
}
function stopSyphon() {
  if (out.subscribed && win && !win.isDestroyed()) win.webContents.endFrameSubscription();
  out.subscribed = false;
  if (out.server) { try { out.server.dispose(); } catch (e) { /* gone */ } out.server = null; }
}

// every frame the window shows (the whole page: the screen fills it), in real pixels
function onFrame(image) {
  const server = out.server;
  if (!server) return;
  const now = Date.now();
  let watching = true;
  try { watching = server.hasClients; } catch (e) { /* assume so */ }
  if (!watching && now - out.last < 1000) return; // nobody watching: once a second keeps it listed
  out.last = now;
  const sf = Math.max(1, ...(typeof image.getScaleFactors === 'function' ? image.getScaleFactors() : [1]));
  const bmp = image.toBitmap({ scaleFactor: sf });
  let { width: w, height: h } = image.getSize(sf);
  if (bmp.length !== w * h * 4) {
    const s = image.getSize();
    const k = Math.sqrt(bmp.length / (s.width * s.height * 4));
    w = Math.round(s.width * k); h = Math.round(s.height * k);
    if (bmp.length !== w * h * 4) return;
  }
  let data = bmp;
  if (bmp.byteOffset % 4) {
    if (!out.buf || out.buf.length !== bmp.length) out.buf = Buffer.allocUnsafe(bmp.length);
    bmp.copy(out.buf);
    data = out.buf;
  }
  // the frame is blue, green, red (BGRA); Syphon reads red, green, blue: swap red and blue
  if (!settings.raw) {
    const px = new Uint32Array(data.buffer, data.byteOffset, data.length >> 2);
    for (let i = 0; i < px.length; i++) {
      const p = px[i];
      px[i] = (p & 0xff00ff00) | ((p & 0xff) << 16) | ((p >>> 16) & 0xff);
    }
  }
  try {
    server.publishImageData(new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), { x: 0, y: 0, width: w, height: h }, { width: w, height: h }, settings.flip);
  } catch (e) { syphonError = e.message; return; }
  out.w = w; out.h = h;
  out.frames++;
  if (now - out.fpsT >= 1000) { out.fps = Math.round(out.frames * 1000 / (now - out.fpsT)); out.frames = 0; out.fpsT = now; }
}

function syphonStatus() {
  if (!Syphon) return 'Syphon is not available: ' + syphonError;
  if (!settings.syphon) return 'Syphon is off';
  if (!out.server) return 'Syphon: ' + (syphonError || 'starting…');
  let clients = false;
  try { clients = out.server.hasClients; } catch (e) { /* unknown */ }
  return `Sending “Cosmic Scale” · ${out.w} × ${out.h}` + (clients ? ` · ${out.fps} fps · received` : ' · no app receiving it yet');
}

/* ---------- the window ---------- */

let win = null;

function guard(wc) {
  wc.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  wc.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN)) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
}

function openWindow() {
  if (win) { win.show(); win.focus(); return; }
  const b = settings.bounds || { width: 1260, height: 967 };
  win = new BrowserWindow({
    ...b, minWidth: 320, minHeight: 246, show: false,
    title: 'Cosmic Scale', backgroundColor: '#000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
  });
  guard(win.webContents);
  win.loadURL(ORIGIN + '/index.html?laptop');
  win.once('ready-to-show', () => { win.show(); if (settings.full) win.setFullScreen(true); });
  const keep = () => {
    if (!win) return;
    settings.full = win.isFullScreen();
    if (!settings.full && !win.isMinimized()) settings.bounds = win.getBounds();
    saveSettings();
  };
  ['resize', 'move', 'enter-full-screen', 'leave-full-screen'].forEach((ev) => win.on(ev, keep));
  win.on('closed', () => { stopSyphon(); win = null; });
  startSyphon();
}

// the window's inside at exactly 1680 × 1289 real pixels (MadMapper gets the design's size)
function designPixels() {
  if (!win) return;
  if (win.isFullScreen()) win.setFullScreen(false);
  const sf = displays.getDisplayMatching(win.getBounds()).scaleFactor || 1;
  win.setContentSize(Math.round(1680 / sf), Math.round(1289 / sf));
}

const command = (cmd) => { if (win) win.webContents.send('command', cmd); };

/* ---------- what the page asks for ---------- */

const fromWin = (e) => win && e.sender === win.webContents;
ipcMain.handle('save-file', async (e, name, data) => {
  if (!fromWin(e)) throw new Error('not allowed');
  const safe = path.basename(String(name)).replace(/[^\w.\- ]+/g, '_') || 'postcard.png';
  await fs.promises.mkdir(settings.folder, { recursive: true });
  await fs.promises.writeFile(path.join(settings.folder, safe), Buffer.from(data));
  return safe;
});

async function chooseFolder() {
  const r = await dialog.showOpenDialog(win, { title: 'Where the postcards go', properties: ['openDirectory', 'createDirectory'], defaultPath: settings.folder });
  if (!r.canceled && r.filePaths[0]) { settings.folder = r.filePaths[0]; saveSettings(); }
}
async function chooseFont() {
  const r = await dialog.showOpenDialog(win, { title: 'The font: AkkuratMonoLL-Regular.otf', properties: ['openFile'], filters: [{ name: 'Fonts', extensions: ['otf', 'ttf', 'woff', 'woff2'] }] });
  if (r.canceled || !r.filePaths[0]) return;
  fs.mkdirSync(path.dirname(FONT_COPY), { recursive: true });
  fs.copyFileSync(r.filePaths[0], FONT_COPY);
  if (win) win.webContents.reload();
}

/* ---------- the menu ---------- */

function menu() {
  const toggle = (key, after) => (item) => { settings[key] = item.checked; saveSettings(); if (after) after(item.checked); };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'editMenu' },
    {
      label: 'Screen',
      submenu: [
        { label: 'Open the Window', accelerator: 'CmdOrCtrl+1', click: openWindow },
        { label: 'Full Screen', accelerator: 'Ctrl+CmdOrCtrl+F', click: () => win && win.setFullScreen(!win.isFullScreen()) },
        { label: 'Window at 1680 × 1289 Pixels', click: designPixels },
        { type: 'separator' },
        { label: 'Show or Hide the iPad’s QR Code', accelerator: 'CmdOrCtrl+K', click: () => command('qr') },
        { label: 'Back to the Start', accelerator: 'CmdOrCtrl+Shift+0', click: () => command('restart') },
        { label: 'Reload', accelerator: 'CmdOrCtrl+Shift+R', click: () => win && win.webContents.reload() },
      ],
    },
    {
      label: 'Postcards',
      submenu: [
        { label: 'Show the Postcards Folder', click: () => { fs.mkdirSync(settings.folder, { recursive: true }); shell.openPath(settings.folder); } },
        { label: 'Choose Another Folder…', click: chooseFolder },
        { label: 'Save the Last One Again', click: () => command('save-last') },
        { type: 'separator' },
        { label: 'Choose the Font File…', click: chooseFont },
      ],
    },
    {
      label: 'Syphon',
      submenu: [
        { label: 'Send the Window over Syphon', type: 'checkbox', checked: settings.syphon, click: toggle('syphon', (on) => (on ? startSyphon() : stopSyphon())) },
        { label: 'Flip Upside Down', type: 'checkbox', checked: settings.flip, click: toggle('flip') },
        { label: 'Swap Red and Blue', type: 'checkbox', checked: settings.raw, click: toggle('raw') },
        { type: 'separator' },
        { label: 'Status…', click: () => dialog.showMessageBox(win, { message: syphonStatus(), detail: 'Postcards: ' + settings.folder }) },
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
    let file = path.normalize(path.join(WEB, p));
    if (!file.startsWith(WEB + path.sep)) return new Response('Not allowed', { status: 403 });
    // the font: in the app if it was built with it, else the copy chosen in the menu
    if (p === '/fonts/AkkuratMonoLL-Regular.otf' && !fs.existsSync(file)) file = FONT_COPY;
    try {
      const data = await fs.promises.readFile(file);
      return new Response(data, { headers: { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' } });
    } catch (e) {
      return new Response('Not found', { status: 404 });
    }
  });

  // the camera (hands at the postcards) and full screen are allowed; nothing else is asked for
  const allowed = ['media', 'fullscreen', 'clipboard-sanitized-write'];
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(allowed.includes(permission)));
  session.defaultSession.setPermissionCheckHandler((wc, permission) => allowed.includes(permission));
  if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('camera') !== 'granted') {
    try { await systemPreferences.askForMediaAccess('camera'); } catch (e) { /* works without it */ }
  }
  powerSaveBlocker.start('prevent-display-sleep');
  menu();
  openWindow();
});

app.on('window-all-closed', () => app.quit());
app.on('before-quit', stopSyphon);
