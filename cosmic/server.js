#!/usr/bin/env node
// Cosmic Scale on more than one device: run this on the laptop, then
//   on the laptop:  http://localhost:8080/#slider
//   on the iPad:    http://<the laptop's address, printed below>:8080/#screen
// Both must be on the same Wi-Fi. The pages send what happens (the knob, +, −, a tap) here, and this
// passes it on to every other page it served. Nothing to install: Node.js only.
// It serves the folder it is in: this cosmic/ folder, or any folder where it sits next to the single-file
// cosmic-scale.html (which has the images and font inside).
//   PORT=9000 node server.js   to use another port

'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = +process.env.PORT || 8080;
const ROOT = __dirname;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.otf': 'font/otf', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};

const clients = new Set();
let state = {}; // the latest knob position, objects and phase, for a page that joins later

function broadcast(msg) {
  const line = `data: ${JSON.stringify(msg)}\n\n`;
  clients.forEach((res) => res.write(line));
}

function remember(msg) {
  if (msg.phase === 'intro') state = { phase: 'intro', t: state.t }; // back to the start clears the objects
  ['t', 'pinned', 'phase'].forEach((k) => { if (k in msg) state[k] = msg[k]; });
  delete state.drag;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('retry: 1000\n\n');
    if (Object.keys(state).length) res.write(`data: ${JSON.stringify({ ...state, from: 'server' })}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  if (url.pathname === '/send' && req.method === 'POST') {
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 100000) req.destroy(); });
    req.on('end', () => {
      try {
        const msg = JSON.parse(body);
        if (msg && typeof msg === 'object') { remember(msg); broadcast(msg); }
      } catch (e) { /* not a message */ }
      res.writeHead(204);
      res.end();
    });
    return;
  }

  // the page itself, its scripts, images and font
  let p = decodeURIComponent(url.pathname);
  if (p === '/' && !fs.existsSync(path.join(ROOT, 'index.html'))) p = '/cosmic-scale.html';
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(ROOT, path.normalize(p));
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// keep the connections open through Wi-Fi routers that drop quiet ones
setInterval(() => clients.forEach((res) => res.write(': ping\n\n')), 20000);

server.listen(PORT, '0.0.0.0', () => {
  const ips = Object.values(os.networkInterfaces()).flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
  console.log('\nCosmic Scale is running.\n');
  console.log(`  Slider, on this computer:   http://localhost:${PORT}/#slider`);
  ips.forEach((ip) => console.log(`  Screen, on the iPad:        http://${ip}:${PORT}/#screen`));
  if (!ips.length) console.log('  (no network found: connect this computer to the same Wi-Fi as the iPad)');
  console.log('\nLeave this window open. Ctrl+C stops it.\n');
});
