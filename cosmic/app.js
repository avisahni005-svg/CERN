// Cosmic Scale: a start screen, then a screen + slider (Figma "Start.1–3", "Screen 1.x", "Slider").
//
// Start:  "LOOK WITHIN TO GO BEYOND" rolls in ticker-tape style (Start.1), the two halves move apart to
//         the red dots (Start.2), then two rings draw in around "Tap to Start" (Start.3). A tap anywhere,
//         on the screen or the slider, starts.
// Screen: the object under the slider knob fills the top; between two objects the next one grows out of
//         the centre of the current one in halftone dots. + puts that object on the screen, − takes the
//         biggest one away again (9 at most). They are laid out like the poster: smallest first, in rows
//         that hold more, smaller pictures the further down they go. Tapping one of them brings it up to be
//         the big one, and the slider carries on from it (+ puts it back).
//
// Views:  index.html          both, stacked
//         index.html#screen   only the screen (e.g. on a monitor)
//         index.html#slider   only the slider (e.g. on a touch screen); windows on one computer stay in sync
//         index.html?panel    the control panel (panel.js), to install as an app on the laptop: links and QR
//                             codes that open the screen and the slider on any device, over the internet
//                             (see Link below); it keeps the postcards and saves them on the laptop
// Postcard: P → it comes up on the screen to be signed and uploaded (flow.js, Figma 2.2, 2.3); UPLOAD → the
//         plot on the screen (plot.js): every postcard uploaded, moved by hand (camera). Enter → the start
//         QR code             without the panel, on the screen: it opens the slider on a phone
//         node server.js      or: serves it on the network, so the screen and the slider can be on different devices
//                             (e.g. the screen on an iPad, the slider on a laptop): they follow each other through it
// Keys:   ← → step · + add · − remove the biggest · P postcard · R back to the start · F fullscreen · Esc close the postcard
//         on the plot: ← → move · Space turn over · V camera · Enter back to the start
//         Q shows the QR code for the slider
// Tap:    a small picture on the screen to make it the big one

'use strict';

const SW = 1680, SH = 1289;   // screen (Figma "Screen 1.x", landscape)
const SLW = 1680, SLH = 213;  // slider (Figma "Slider")
const BG = [0, 0, 0];
const CREAM = '#faf9ed';
const RED = '#ff0000';
const FONT = '"Akkurat Mono", "IBM Plex Mono", ui-monospace, Menlo, monospace';
const IMAGE_DIR = 'images/';
const MAX_ITEMS = 9;
const ASPECT = 1540 / 819;    // every picture on the screen has the shape of the big one in Screen 1.1
const MOVE = 1.0;             // seconds for a picture to glide to its new place

const font = (px) => `${px}px ${FONT}`;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (p) => p * p * (3 - 2 * p);
const easeIO = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const smooth = (a, b, x) => ease(clamp((x - a) / (b - a), 0, 1));
// a critically damped spring from 0 to 1: it sets off softly, moves, and settles without a bump (how things
// move here: the pictures, the postcard, the plot)
const GLIDE_W = 7, GLIDE_N = 1 - (1 + GLIDE_W) * Math.exp(-GLIDE_W);
const glide = (p) => (p <= 0 ? 0 : p >= 1 ? 1 : (1 - (1 + GLIDE_W * p) * Math.exp(-GLIDE_W * p)) / GLIDE_N);
const mix = (a, b, k) => a + (b - a) * k;
const mixRect = (a, b, k) => a.map((v, i) => mix(v, b[i], k));
const hash = (x, y) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/* ---------- the objects ---------- */

function parseSize(s) {
  const m = s.match(/^([\d.]+) × 10\^(-?\d+)$/);
  return m ? parseFloat(m[1]) * Math.pow(10, +m[2]) : parseFloat(s.replace(/,/g, ''));
}
const ITEMS = ITEM_DATA.map(([slug, name, size], i) => {
  const value = parseSize(size);
  return { i, slug, name: name.toUpperCase(), size, value, log: Math.log10(value) };
});
const N = ITEMS.length;
const BY_SLUG = new Map(ITEMS.map((it) => [it.slug, it]));

/* ---------- layout (Figma coordinates) ---------- */

// Screen 1.1: nothing added yet, the object fills the screen
const FULL = {
  img: [66, 136, 1540, 819],
  title: [92, 966], titleBox: { w: 870, h: SH - 966 - 20 }, titlePx: 93,
  desc: [1044, 974], descW: 526,
  dots: [[71.5, 983.5], [1015.5, 983.5], [1600.5, 983.5]],
};
// with things added: poster layout, inside this area
const AREA = { x: 66, y: 136, w: 1540, bottom: 1258 };
const HERO = { frac: 0.6, titlePx: 64 };          // the slider's object: first row, title + text to its right
const ROW_GAP = 30, COL_GAP = 26;
const LABEL_PX = { 2: 31, 3: 22, 4: 17, 5: 14 };  // titles of the added objects, by how many share the row
const TITLE_LH = 88 / 93;
const DESC = { px: 19, lh: 23 };

// start screens
const START = {
  px: 46.5, baseline: 648,
  left: 97, right: 1572,                 // Start.2: where "LOOK WITHIN" starts and "TO GO BEYOND" ends
  dots: [[70.5, 617], [1600.5, 617]],
  ring: { x: 840, y: 645, r: [208.5, 142.5] },
  qr: { y: 551, size: 150 },             // in the inner ring, above Tap to Start
  tap: { px: 19, lh: 23, text: 'Tap to Start' },
};

/* ---------- state ---------- */

const App = {
  view: 'both',
  phase: 'intro',  // intro → leaving → main → card (the postcard) → plot → intro
  introT0: 0, leaveT0: 0, mainT0: 0,
  tTarget: 14,     // platelet, as in the design
  tShown: 14,
  dragging: false,
  ready: false,
  inbox: [],
  remoteDrag: false, // the knob is being dragged in another window or on another device
  pinned: [],      // slugs of the added objects, smallest first
  layoutKey: null,
  hero: { from: FULL.img, to: FULL.img, cur: FULL.img, t0: 0, layout: null, textKey: null, title: null, desc: null, dots: [] },
  tiles: new Map(),
  intro: null,
  ghost: null,     // the big picture fading out when a small one is tapped
  k: 1,
  pixelsOk: true,
};

const canvas = document.getElementById('screen');
const ctx = canvas.getContext('2d');
const slider = document.getElementById('slider');
const knob = document.getElementById('knob');
const sg = document.getElementById('sg');
const btn = { add: document.getElementById('add'), remove: document.getElementById('remove'), print: document.getElementById('print') };

/* ---------- images ---------- */

function loadImage(src) {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = src;
  });
}

function cover(w, h, aspect) {
  if (w / h > aspect) { const sw = h * aspect; return [(w - sw) / 2, 0, sw, h]; }
  const sh = w / aspect;
  return [0, (h - sh) / 2, w, sh];
}

function loadItem(item) {
  if (!item.loading) {
    const src = (window.IMAGE_DATA && window.IMAGE_DATA[item.slug]) || IMAGE_DIR + item.slug + '.jpg';
    item.loading = loadImage(src).then((im) => { if (im) item.img = im; return item; });
  }
  return item.loading;
}

// all of them, nearest the knob first (a slider on its own, e.g. a phone, loads only what a postcard needs)
function loadItems() {
  ITEMS.slice().sort((a, b) => Math.abs(a.i - App.tTarget) - Math.abs(b.i - App.tTarget)).forEach(loadItem);
}

// object-fit: cover crop of an item's photo for a frame of this shape (cached per shape)
function cropOf(item, aspect) {
  item.crops = item.crops || {};
  const key = aspect.toFixed(3);
  if (!item.crops[key]) item.crops[key] = cover(item.img.naturalWidth || item.img.width, item.img.naturalHeight || item.img.height, aspect);
  return item.crops[key];
}

function drawItemImage(c, item, x, y, w, h) {
  if (w < 0.5 || h < 0.5) return;
  if (item.img) c.drawImage(item.img, ...cropOf(item, w / h), x, y, w, h);
  else { c.fillStyle = 'rgba(250,249,237,0.06)'; c.fillRect(x, y, w, h); }
}

// plain black, for the picture to grow out of when the screen first appears
const VOID = (() => {
  const cv = document.createElement('canvas');
  cv.width = 32; cv.height = 17;
  const c = cv.getContext('2d');
  c.fillStyle = '#000';
  c.fillRect(0, 0, 32, 17);
  return { img: cv };
})();

/* ---------- text ---------- */

const baselines = {};
// distance from the top of a line box to its baseline, the way CSS and Figma centre glyphs in a line height
function baseline(c, px, lh) {
  const key = px + '/' + lh;
  if (!(key in baselines)) {
    c.font = font(px);
    const m = c.measureText('Hg');
    const a = m.fontBoundingBoxAscent ?? px * 0.8, d = m.fontBoundingBoxDescent ?? px * 0.2;
    baselines[key] = (lh - (a + d)) / 2 + a;
  }
  return baselines[key];
}
function capHeight(c, px) {
  c.font = font(px);
  return c.measureText('H').actualBoundingBoxAscent || px * 0.7;
}

function wrap(c, text, maxW) {
  const lines = [];
  text.split('\n').forEach((para) => {
    let line = '';
    para.split(' ').forEach((w) => {
      const test = line ? line + ' ' + w : w;
      if (line && c.measureText(test).width > maxW) { lines.push(line); line = w; } else line = test;
    });
    lines.push(line);
  });
  return lines;
}

/* Text is laid out as character cells (it's a monospace face), so a change can roll each character
   through other letters before it lands, sweeping left to right like ticker tape. */

const TITLE_SPEED = { c: 0.032, r: 0.075 }; // seconds of sweep per column / per row
const DESC_SPEED = { c: 0.011, r: 0.03 };
const LABEL_SPEED = { c: 0.022, r: 0.05 };
const OUT_SPEED = { c: 0.012, r: 0.03 };
const ROLL = 0.26;                          // how long each character rolls before it lands

function pushCells(c, cells, str, x, y, px, r, c0) {
  c.font = font(px);
  for (let k = 0; k < str.length; k++) {
    cells.push({ ch: str[k], x: x + c.measureText(str.slice(0, k)).width, y, px, r, c: c0 + k });
  }
  return x + c.measureText(str).width;
}

// "1.6 × 10^-9" + " NM", the exponent raised and smaller
function sizeCells(c, cells, str, x, y, px, r) {
  const m = str.match(/^(.*10)\^(-?\d+)$/);
  if (!m) { pushCells(c, cells, str + ' NM', x, y, px, r, 0); return; }
  let cx = pushCells(c, cells, m[1], x, y, px, r, 0);
  const e = m[2].replace('-', '−');
  cx = pushCells(c, cells, e, cx + px * 0.04, y - px * 0.36, px * 0.58, r, m[1].length);
  pushCells(c, cells, ' NM', cx, y, px, r, m[1].length + e.length);
}

function sizeWidth(c, str, px) {
  const cells = [];
  sizeCells(c, cells, str, 0, 0, px, 0);
  const last = cells[cells.length - 1];
  c.font = font(last.px);
  return last.x + c.measureText(last.ch).width;
}

// name, then size; the largest size up to maxPx that keeps it inside the box
function titleCells(c, item, x, y, box, maxPx) {
  for (let px = maxPx; px >= 8; px -= px > 20 ? 1 : 0.5) {
    const lh = px * TITLE_LH;
    c.font = font(px);
    const lines = wrap(c, TITLE_LINES[item.slug] || item.name, box.w);
    c.font = font(px);
    const wide = lines.some((l) => c.measureText(l).width > box.w) || sizeWidth(c, item.size, px) > box.w;
    if (wide || (lines.length + 1) * lh > box.h) continue;
    const bl = baseline(c, px, lh);
    const cells = [];
    lines.forEach((l, r) => pushCells(c, cells, l, x, y + r * lh + bl, px, r, 0));
    sizeCells(c, cells, item.size, x, y + lines.length * lh + bl, px, lines.length);
    return { cells, px, lh, h: (lines.length + 1) * lh, capTop: y + bl - capHeight(c, px) };
  }
  return { cells: [], px: 8, lh: 8, h: 0, capTop: y };
}

function descCells(c, item, x, y, w) {
  const text = DESCRIPTIONS[item.slug] || '';
  const bl = baseline(c, DESC.px, DESC.lh);
  c.font = font(DESC.px);
  const cells = [];
  const lines = wrap(c, text, w);
  lines.forEach((l, r) => pushCells(c, cells, l, x, y + r * DESC.lh + bl, DESC.px, r, 0));
  return { cells, h: lines.length * DESC.lh };
}

function drawCell(c, cell, ch) {
  if (ch === ' ') return;
  if (c._px !== cell.px) { c.font = font(cell.px); c._px = cell.px; }
  c.fillText(ch, cell.x, cell.y);
}

function drawCells(c, cells, color) {
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
  c.fillStyle = color;
  c._px = null;
  cells.forEach((cell) => drawCell(c, cell, cell.ch));
}

const SETS = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
  lower: 'abcdefghijklmnopqrstuvwxyz',
  digit: '0123456789',
  other: '+-=×/#%*<>.,:',
};
function rollChar(base, key, now, seed) {
  const set = /[A-Z]/.test(base) ? SETS.upper : /[a-z]/.test(base) ? SETS.lower : /\d/.test(base) ? SETS.digit : SETS.other;
  return set[Math.floor(hash(key + seed, Math.floor(now / 55)) * set.length)];
}

// a tape rolls the characters of `from` over into those of `to`, starting `delay` seconds from now
function makeTape(to, from, speed, now = performance.now(), delay = 0) {
  const tape = { to, from: from || [], speed, seed: (Math.random() * 1e6) | 0, t0: now + delay * 1000, end: 0 };
  const key = (cell) => cell.r * 1000 + cell.c;
  tape.toMap = new Map(to.map((cell) => [key(cell), cell]));
  tape.delay = (cell) => 0.05 + cell.c * speed.c + cell.r * speed.r + hash(key(cell), tape.seed) * 0.12;
  tape.key = key;
  [...to, ...tape.from].forEach((cell) => { tape.end = Math.max(tape.end, tape.delay(cell)); });
  return tape;
}

// draw a tape at time now: old characters, rolling ones, then the new ones, column by column
function drawTape(c, tape, now, color) {
  if (!tape) return;
  const el = (now - tape.t0) / 1000;
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
  c.fillStyle = color;
  c._px = null;
  const fromMap = new Map();
  tape.from.forEach((cell) => {
    const k = tape.key(cell), d = tape.delay(cell);
    fromMap.set(k, cell);
    if (el < d - ROLL) drawCell(c, cell, cell.ch);
    else if (el < d && !tape.toMap.has(k) && cell.ch !== ' ') drawCell(c, cell, rollChar(cell.ch, k, now, tape.seed));
  });
  tape.to.forEach((cell) => {
    const k = tape.key(cell), d = tape.delay(cell);
    if (el >= d) drawCell(c, cell, cell.ch);
    else if (el >= d - ROLL) {
      const old = fromMap.get(k);
      const base = cell.ch !== ' ' ? cell.ch : old ? old.ch : ' ';
      if (base !== ' ') drawCell(c, cell, rollChar(base, k, now, tape.seed));
    }
  });
}

const tapeDone = (tape, now) => !tape || (now - tape.t0) / 1000 > tape.end + 0.02;

function drawDot(c, x, y, r = 5.5) {
  c.fillStyle = RED;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}

/* ---------- the ruler across the top ---------- */

// a thin axis, a tick at every power of ten, a longer one with its label every five, a tiny tick at each
// of the 55 objects, a brighter one at each object on the screen, and the red marker at the slider's object
const TL = {
  x0: 66, x1: 1610, y: 71.7, xAt: (L) => 212.99 + 36.655 * (L + 5), line: [60, 94],
  axis: 'rgb(188,188,184)', decade: 'rgb(200,200,193)', major: 'rgb(192,192,186)', label: 'rgb(140,141,139)',
  labelPx: 13, supPx: 8, labelBase: 60,
};
function drawTimeline(c, L, pinned) {
  const y = TL.y;
  c.fillStyle = TL.axis;
  c.fillRect(TL.x0, y - 0.97, TL.x1 - TL.x0, 1.94);
  for (let n = -9; n <= 33; n++) {
    const x = TL.xAt(n);
    if (x < TL.x0 || x > TL.x1) continue;
    const major = n % 5 === 0;
    c.fillStyle = major ? TL.major : TL.decade;
    c.fillRect(x - 0.48, y + 1, 0.97, major ? 13.6 : 5.8);
  }
  c.fillStyle = TL.axis;
  ITEMS.forEach((it) => c.fillRect(TL.xAt(it.log) - 0.48, y - 2.9, 0.97, 5.8));
  c.fillStyle = CREAM;
  pinned.forEach((it) => c.fillRect(TL.xAt(it.log) - 1, y - 9, 2, 18));

  c.fillStyle = TL.label;
  c.textBaseline = 'alphabetic';
  c.textAlign = 'left';
  for (let n = -5; n <= 30; n += 5) {
    const e = String(n).replace('-', '−');
    c.font = font(TL.labelPx);
    const wBase = c.measureText('10').width;
    c.font = font(TL.supPx);
    const wSup = c.measureText(e).width;
    const x = TL.xAt(n) - (wBase + 1 + wSup) / 2;
    c.font = font(TL.labelPx);
    c.fillText('10', x, TL.labelBase);
    c.font = font(TL.supPx);
    c.fillText(e, x + wBase + 1, TL.labelBase - TL.labelPx * 0.42);
  }

  const x = clamp(TL.xAt(L), TL.x0, TL.x1);
  c.fillStyle = RED;
  c.fillRect(x - 1, TL.line[0], 2, TL.line[1] - TL.line[0]);
}

/* ---------- halftone merge between two objects ---------- */

const mk = () => { const c = document.createElement('canvas'); return { c, x: c.getContext('2d', { willReadFrequently: true }) }; };
const buf = { a: mk(), b: mk(), full: mk() };

// A fills the frame, B grows out of its centre; both break into dots that merge, sharpening at the ends
function merge(c, A, B, p, fx, fy, fw, fh, k) {
  const pw = Math.max(1, Math.round(fw * k)), ph = Math.max(1, Math.round(fh * k));
  const maxBlock = Math.max(6, pw / 20);
  const b = 2 + (maxBlock - 2) * Math.pow(Math.sin(Math.PI * p), 1.2);
  const cols = Math.max(1, Math.round(pw / b)), rows = Math.max(1, Math.round(ph / b));
  [buf.a, buf.b].forEach((s) => { if (s.c.width !== cols || s.c.height !== rows) { s.c.width = cols; s.c.height = rows; } });

  const s = Math.max(0.002, ease(p));
  buf.a.x.drawImage(A.img, ...cropOf(A, fw / fh), 0, 0, cols, rows);
  buf.b.x.clearRect(0, 0, cols, rows);
  const bw = cols * s, bh = rows * s;
  buf.b.x.drawImage(B.img, ...cropOf(B, fw / fh), (cols - bw) / 2, (rows - bh) / 2, bw, bh);
  const da = buf.a.x.getImageData(0, 0, cols, rows).data;
  const db = buf.b.x.getImageData(0, 0, cols, rows).data;
  const o = new Uint8ClampedArray(cols * rows * 4);

  const hx = cols / 2, hy = rows / 2;
  const rag = 0.4 * (1 - p);   // how ragged B's growing edge is
  const fill = 0.25 + p * 1.5; // how much of B's area has merged in so far
  for (let y = 0; y < rows; y++) {
    const ny = Math.floor(((y + 0.5) / rows) * 60);
    const dy = Math.abs(y + 0.5 - hy) / (hy * s);
    for (let x = 0; x < cols; x++) {
      const i = (y * cols + x) * 4;
      const nx = Math.floor(((x + 0.5) / cols) * 76); // noise on a fixed grid, so the pattern holds still
      const d = Math.max(Math.abs(x + 0.5 - hx) / (hx * s), dy);
      const useB = db[i + 3] > 128 && d < 1.0001 - rag * hash(nx, ny) && hash(ny + 911, nx + 37) < fill;
      const src = useB ? db : da;
      o[i] = src[i]; o[i + 1] = src[i + 1]; o[i + 2] = src[i + 2]; o[i + 3] = 255;
    }
  }
  halftone(c, o, cols, rows, pw / cols, ph / rows, pw, ph, fx, fy, fw, fh);
}

// each cell becomes a round dot of its colour on the black of the screen, brighter = bigger.
// Only while cells are a couple of pixels wide does a pixel layer underneath keep the picture solid.
function halftone(c, cells, cols, rows, bx, by, pw, ph, fx, fy, fw, fh) {
  const n = cols * rows;
  const cell = Math.min(bx, by);
  const maxR = Math.max(0.5, cell / 2 - 0.3);
  const rad = new Float32Array(n);
  for (let q = 0; q < n; q++) {
    const j = q * 4;
    const lum = (cells[j] * 0.299 + cells[j + 1] * 0.587 + cells[j + 2] * 0.114) / 255;
    rad[q] = Math.min(maxR, cell * 0.5 * (0.8 + 0.22 * lum));
  }
  const under = 1 - smooth(2, 4.5, cell);
  const f = buf.full;
  if (f.c.width !== pw || f.c.height !== ph) { f.c.width = pw; f.c.height = ph; f.img = null; }
  if (!f.img) f.img = f.x.createImageData(pw, ph);
  const o = f.img.data;
  const [cr, cg, cb] = BG;
  for (let py = 0; py < ph; py++) {
    const cy = Math.min(rows - 1, (py / by) | 0);
    const dy = py + 0.5 - (cy + 0.5) * by;
    const row = cy * cols;
    for (let px = 0; px < pw; px++) {
      const cx = Math.min(cols - 1, (px / bx) | 0);
      const dx = px + 0.5 - (cx + 0.5) * bx;
      const q = row + cx;
      const cov = clamp(rad[q] - Math.sqrt(dx * dx + dy * dy) + 0.5, 0, 1);
      const m = cov + under * (1 - cov);
      const j = q * 4, i = (py * pw + px) * 4;
      o[i] = cr + (cells[j] - cr) * m; o[i + 1] = cg + (cells[j + 1] - cg) * m; o[i + 2] = cb + (cells[j + 2] - cb) * m; o[i + 3] = 255;
    }
  }
  f.x.putImageData(f.img, 0, 0);
  c.drawImage(f.c, fx, fy, fw, fh);
}

// one picture changing into another; falls back to a crossfade where pixels can't be read (file://)
function drawMerge(c, A, B, p, rect, k) {
  const [x, y, w, h] = rect;
  if (p < 0.015) { drawItemImage(c, A, x, y, w, h); return; }
  if (p > 0.985) { drawItemImage(c, B, x, y, w, h); return; }
  if (A.img && B.img && App.pixelsOk) {
    try { merge(c, A, B, p, x, y, w, h, Math.min(k, 1)); return; }
    catch (e) { App.pixelsOk = false; }
  }
  drawItemImage(c, A, x, y, w, h);
  c.globalAlpha = ease(p);
  drawItemImage(c, B, x, y, w, h);
  c.globalAlpha = 1;
}

/* ---------- layout of the main screen ---------- */

// Nothing added: Screen 1.1. Otherwise, like the poster: the slider's object first, on a row of its own
// with its title and text to the right; then the added objects, smallest first, 2 to a row, then 3, then 4,
// each picture with its title to its right. Everything shrinks together if it would run off the bottom.
function computeLayout(c, n) {
  if (n === 0) return { mode: 'full', hero: { img: FULL.img }, tiles: [] };
  const build = (s) => {
    const heroW = AREA.w * HERO.frac * s, heroH = heroW / ASPECT;
    const hero = { img: [AREA.x, AREA.y, heroW, heroH] };
    const tiles = [];
    let y = AREA.y + heroH + ROW_GAP;
    let i = 0;
    for (let k = 2; i < n; k++) {
      const cellW = (AREA.w - (k - 1) * COL_GAP) / k;
      const px = LABEL_PX[k] || 12;
      const labelW = px * 0.6 * 12 + 36;     // room for "5,000,000 NM"
      const imgW = (cellW - labelW) * s, imgH = imgW / ASPECT;
      for (let j = 0; j < k && i < n; j++, i++) {
        const x = AREA.x + j * (cellW + COL_GAP);
        tiles.push({ img: [x, y, imgW, imgH], right: x + cellW, px });
      }
      y += imgH + ROW_GAP;
    }
    return { mode: 'poster', hero, tiles, h: y - ROW_GAP - AREA.y };
  };
  const avail = AREA.bottom - AREA.y;
  let L = build(1);
  if (L.h > avail) {
    let lo = 0.3, hi = 1;
    for (let q = 0; q < 24; q++) { const m = (lo + hi) / 2; if (build(m).h > avail) hi = m; else lo = m; }
    L = build(lo);
  }
  return L;
}

// title (and, for the slider's object, its text) beside a picture; no red dots once the pictures are smaller
function sideLabel(c, item, geo, maxPx, withDesc) {
  const [x, y, w, h] = geo.img;
  const tx = x + w + Math.max(14, maxPx * 0.55);
  const right = geo.right;
  let desc = null, descH = 0;
  const descW = Math.min(526, right - tx);
  if (withDesc) descH = descCells(c, item, tx, 0, descW).h;
  const title = titleCells(c, item, tx, y, { w: right - tx, h: withDesc ? h - descH - 34 : h }, maxPx);
  if (withDesc) desc = descCells(c, item, tx, y + title.h + 34, descW);
  return { title: title.cells, desc: desc ? desc.cells : [], dots: [] };
}

function heroText(c, item, L) {
  if (L.mode === 'full') {
    return {
      title: titleCells(c, item, ...FULL.title, FULL.titleBox, FULL.titlePx).cells,
      desc: descCells(c, item, ...FULL.desc, FULL.descW).cells,
      dots: FULL.dots.map(([x, y]) => [x, y, 5.5]),
    };
  }
  return sideLabel(c, item, { img: L.hero.img, right: AREA.x + AREA.w }, HERO.titlePx, true);
}

/* ---------- the things on the screen: update, then draw ---------- */

function moveTo(o, rect, now) {
  o.from = o.cur;
  o.to = rect;
  o.t0 = now;
}
function stepRect(o, now) {
  const p = glide(clamp((now - o.t0) / 1000 / MOVE, 0, 1));
  o.cur = mixRect(o.from, o.to, p);
  return p;
}

function relayout(now) {
  const n = App.pinned.length;
  const L = computeLayout(ctx, n);
  App.layout = L;
  const hero = App.hero;
  moveTo(hero, L.hero.img, now);

  App.pinned.forEach((slug, idx) => {
    const item = BY_SLUG.get(slug);
    const geo = L.tiles[idx];
    const label = sideLabel(ctx, item, geo, geo.px, false);
    let t = App.tiles.get(slug);
    if (!t || t.out) {
      // new (or coming back): flies out of the big picture, then its title rolls in
      const start = t ? t.cur : hero.cur;
      t = { item, cur: start, ref: geo.img };
      t.tape = makeTape(label.title, [], LABEL_SPEED, now, MOVE * 0.7);
      App.tiles.set(slug, t);
    } else {
      t.tape = makeTape(label.title, [], LABEL_SPEED, -1e9);
    }
    t.ref = geo.img;
    t.right = geo.right;
    t.out = false;
    moveTo(t, geo.img, now);
  });

  App.tiles.forEach((t, slug) => {
    if (App.pinned.includes(slug) || t.out) return;
    // taken away: the title rolls out and the picture closes up into its centre
    t.out = true;
    t.tape = makeTape([], t.tape.to, OUT_SPEED, now);
    const [x, y, w, h] = t.cur;
    moveTo(t, [x + w / 2, y + h / 2, 0, 0], now);
  });
}

function heroItemIndex() { return clamp(Math.round(App.tShown), 0, N - 1); }

function update(now, dt) {
  const rate = App.dragging || App.remoteDrag ? 16 : 6; // follows a finger closely, settles gently
  const d = App.tTarget - App.tShown;
  App.tShown = Math.abs(d) < 0.0008 ? App.tTarget : App.tShown + d * (1 - Math.exp(-dt * rate));

  if (App.phase === 'leaving' && now - App.leaveT0 > LEAVE * 1000) enterMain(now);
  // the plot with no one there for a while: back to the start
  if (App.phase === 'plot' && hasScreen() && window.Plot && Plot.idle(now) > Plot.IDLE) { restart(); return; }
  if (App.phase !== 'main') return;

  const key = App.pinned.join(',');
  if (key !== App.layoutKey) { App.layoutKey = key; relayout(now); }

  const hero = App.hero;
  stepRect(hero, now);
  // the slider's object's title and text: roll over when the object or the layout changes
  const item = ITEMS[heroItemIndex()];
  const textKey = item.slug + '|' + App.layoutKey;
  if (textKey !== hero.textKey) {
    const tx = heroText(ctx, item, App.layout);
    const first = !hero.textKey;
    const delay = first ? Math.max(0, 0.5 - (now - App.mainT0) / 1000) : 0;
    hero.title = makeTape(tx.title, hero.title && hero.title.to, TITLE_SPEED, now, delay);
    hero.desc = makeTape(tx.desc, hero.desc && hero.desc.to, DESC_SPEED, now, delay + (first ? 0.3 : 0));
    hero.dots = tx.dots;
    hero.textKey = textKey;
  }

  App.tiles.forEach((t, slug) => {
    const p = stepRect(t, now);
    if (t.out && p >= 1 && tapeDone(t.tape, now)) App.tiles.delete(slug);
  });
}

function drawScreen(c, k, now) {
  c.setTransform(k, 0, 0, k, 0, 0);
  c.fillStyle = `rgb(${BG})`;
  c.fillRect(-2, -2, SW + 4, SH + 4); // past the edges: no half-covered pixels there
  if (App.phase === 'card') {
    // the postcard (Figma 2.2, 2.3): the screen stays underneath while the cream comes in
    if (Flow.showsMain(now)) drawMain(c, k, now);
    Flow.draw(c, now);
    return;
  }
  if (App.phase === 'plot') {
    // uploaded: the plot, with the last of the postcard's boxes going on top
    if (window.Plot) Plot.draw(c, now);
    Flow.draw(c, now);
    return;
  }
  if (App.phase !== 'main') { drawStart(c, now); return; }
  drawMain(c, k, now);
}

function drawMain(c, k, now) {
  const hero = App.hero;
  const since = (now - App.mainT0) / 1000;
  const t = clamp(App.tShown, 0, N - 1);
  const i = Math.min(N - 1, Math.floor(t)), p = i === N - 1 ? 0 : t - i;
  const A = ITEMS[i], B = ITEMS[Math.min(N - 1, i + 1)];
  const rect = hero.cur;

  c.globalAlpha = smooth(0, 0.9, since);
  drawTimeline(c, mix(A.log, B.log, p), App.pinned.map((s) => BY_SLUG.get(s)));
  c.globalAlpha = 1;

  // the big picture that was there before a small one was tapped, fading out under it
  if (App.ghost) {
    const g = App.ghost, a = 1 - (now - g.t0) / 400;
    if (a > 0) { c.globalAlpha = ease(a); drawItemImage(c, g.item, ...g.rect); c.globalAlpha = 1; } else App.ghost = null;
  }

  // the picture: on first showing it grows out of the black, then it follows the slider
  const reveal = since / 1.5;
  if (reveal < 1) drawMerge(c, VOID, A, ease(clamp(reveal, 0, 1)), rect, k);
  else drawMerge(c, A, B, p, rect, k);

  c.globalAlpha = smooth(0.2, 0.7, since);
  hero.dots.forEach(([x, y, r]) => drawDot(c, x, y, r));
  c.globalAlpha = 1;
  drawTape(c, hero.title, now, CREAM);
  drawTape(c, hero.desc, now, RED);

  // the added objects
  App.tiles.forEach((tile) => {
    const [x, y, w, h] = tile.cur;
    drawItemImage(c, tile.item, x, y, w, h);
    // the title moves and scales with its picture
    const [rx, ry, rw, rh] = tile.ref;
    c.save();
    c.translate(x, y);
    c.scale(w / rw, h / rh);
    c.translate(-rx, -ry);
    drawTape(c, tile.tape, now, CREAM);
    c.restore();
  });

  // the QR code, bottom right: while a screen on its own has no slider yet, or when asked for (Q)
  const wantQR = !Link.guest && (App.showQR || (App.view === 'screen' && Link.sliders === 0));
  App.qrAlpha = mix(App.qrAlpha || 0, wantQR ? 1 : 0, 0.12);
  if (App.qrAlpha > 0.01) {
    const size = 128, x = 1606 - size, y = 1258 - size;
    c.globalAlpha = App.qrAlpha;
    c.fillStyle = '#000';
    c.fillRect(x - 24, y - 50, size + 24, size + 50);
    c.font = font(DESC.px);
    c.fillStyle = RED;
    c.textAlign = 'right';
    c.fillText('SLIDER', x + size, y - 14);
    c.textAlign = 'left';
    c.globalAlpha = 1;
    drawQR(c, x, y, size, App.qrAlpha);
  }
}

/* ---------- start screens ---------- */

const INTRO = { text: 0.5, split: 2.7, splitDur: 1.3, rings: 4.05, ringDur: 0.9, tap: 4.7 };
const LEAVE = 0.9;

function buildIntro(now) {
  const c = ctx;
  const { px, baseline: by } = START;
  const A = [], B = [];
  pushCells(c, A, 'LOOK WITHIN', 0, by, px, 0, 0);
  pushCells(c, B, 'TO GO BEYOND', 0, by, px, 0, 12);
  c.font = font(px);
  const wA = c.measureText('LOOK WITHIN').width, wS = c.measureText(' ').width, wB = c.measureText('TO GO BEYOND').width;
  const x0 = START.ring.x - (wA + wS + wB) / 2;
  const T = START.tap;
  c.font = font(T.px);
  const tapCells = [];
  // with a QR code in the rings (to open the slider on a phone), "Tap to Start" goes under it
  const ty = Link.guest ? START.ring.y : START.qr.y + START.qr.size + 12 + T.lh / 2;
  pushCells(c, tapCells, T.text, START.ring.x - c.measureText(T.text).width / 2, ty - T.lh / 2 + baseline(c, T.px, T.lh), T.px, 0, 0);
  const seed = (Math.random() * 1e6) | 0;
  const tapeA = makeTape(A, [], TITLE_SPEED, now, INTRO.text);
  const tapeB = makeTape(B, [], TITLE_SPEED, now, INTRO.text);
  tapeA.seed = tapeB.seed = seed; // one sweep across both halves
  return {
    A: tapeA, B: tapeB, tap: makeTape(tapCells, [], LABEL_SPEED, now, INTRO.tap),
    ax: [x0, START.left], bx: [x0 + wA + wS, START.right - wB],
    tapDy: START.ring.y - ty, // how far "Tap to Start" moves down to the centre once the QR code has gone
  };
}

function enterIntro(now) {
  if (window.Flow) Flow.reset();
  closeCard();
  App.phase = 'intro';
  App.introT0 = now;
  App.intro = buildIntro(now);
  App.pinned = [];
  App.tiles.clear();
  App.ghost = null;
  App.layoutKey = null;
  App.layout = computeLayout(ctx, 0);
  Object.assign(App.hero, { from: FULL.img, to: FULL.img, cur: FULL.img, textKey: null, title: null, desc: null, dots: [] });
  updateButtons();
}

function leaveIntro(now) {
  if (App.phase !== 'intro') return;
  const I = App.intro;
  App.phase = 'leaving';
  App.leaveT0 = now;
  I.leftAt = (now - App.introT0) / 1000;
  I.A = makeTape([], I.A.to, OUT_SPEED, now);
  I.B = makeTape([], I.B.to, OUT_SPEED, now);
  I.tap = makeTape([], I.tap.to, OUT_SPEED, now);
}

function enterMain(now) {
  App.phase = 'main';
  App.mainT0 = now;
  App.hero.textKey = null;
  updateButtons();
}

function drawStart(c, now) {
  const I = App.intro;
  const leaving = App.phase === 'leaving';
  const t = leaving ? I.leftAt : (now - App.introT0) / 1000;  // the start screen holds still once tapped
  const out = leaving ? clamp((now - App.leaveT0) / 1000 / LEAVE, 0, 1) : 0;

  // Start.1 → Start.2: the two halves move apart to the dots
  const sp = easeIO(clamp((t - INTRO.split) / INTRO.splitDur, 0, 1));
  c.globalAlpha = smooth(0, 0.5, t) * (1 - smooth(0.3, 1, out));
  START.dots.forEach(([x, y]) => drawDot(c, x, y));
  c.globalAlpha = 1;
  [[I.A, I.ax], [I.B, I.bx]].forEach(([tape, xs]) => {
    c.save();
    c.translate(mix(xs[0], xs[1], sp), 0);
    drawTape(c, tape, now, CREAM);
    c.restore();
  });

  // Start.3: two rings draw in around "Tap to Start", then breathe; tapped, they open out and fade
  const { x, y, r } = START.ring;
  c.strokeStyle = CREAM;
  c.lineWidth = 1;
  r.forEach((R, j) => {
    const p = easeIO(clamp((t - INTRO.rings - j * 0.25) / INTRO.ringDur, 0, 1));
    if (p <= 0) return;
    const breathe = leaving ? 0 : Math.sin((now / 1000 - App.introT0 / 1000 - INTRO.rings) * 1.6 - j * 0.9) * 3 * smooth(0, 1, t - INTRO.rings - 1);
    const rr = (R + breathe) * (1 + 0.6 * easeIO(out) * (1 + j * 0.4));
    c.globalAlpha = 1 - out;
    c.beginPath();
    c.arc(x, y, rr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
    c.stroke();
  });
  c.globalAlpha = 1;
  // the QR code shows until a slider has joined (or while Q asks for it); then "Tap to Start" moves to the centre
  const wantQR = !Link.guest && (App.showQR || Link.sliders === 0);
  App.startQR = mix(App.startQR ?? (wantQR ? 1 : 0), wantQR ? 1 : 0, 0.08);
  if (App.startQR > 0.01) {
    const q = START.qr;
    drawQR(c, START.ring.x - q.size / 2, q.y, q.size, App.startQR * smooth(INTRO.tap - 0.3, INTRO.tap + 0.5, t) * (1 - out));
  }
  c.save();
  c.translate(0, I.tapDy * easeIO(1 - App.startQR));
  drawTape(c, I.tap, now, RED);
  c.restore();
}

/* ---------- actions ---------- */

function addCurrent() {
  if (App.phase !== 'main') return;
  const item = ITEMS[clamp(Math.round(App.tTarget), 0, N - 1)];
  if (App.pinned.includes(item.slug)) { toast(item.name + ' IS ALREADY ON THE SCREEN'); return; }
  if (App.pinned.length >= MAX_ITEMS) { toast('NINE AT MOST · − TAKES THE BIGGEST AWAY'); return; }
  setPinned([...App.pinned, item.slug]);
  send({ pinned: App.pinned });
}

function removeBiggest() {
  if (App.phase !== 'main' || !App.pinned.length) return;
  setPinned(App.pinned.slice(0, -1)); // smallest first, so the biggest is last
  send({ pinned: App.pinned });
}

// a tapped small picture moves up to be the big one, and the slider carries on from it
function pickUp(slug, now = performance.now()) {
  const item = BY_SLUG.get(slug);
  if (App.phase !== 'main' || !item) return;
  const hero = App.hero, tile = App.tiles.get(slug);
  App.ghost = { item: ITEMS[heroItemIndex()], rect: hero.cur, t0: now };
  if (tile && !tile.out) hero.cur = tile.cur; // the big picture starts from where the small one was
  App.tiles.delete(slug);
  App.tTarget = App.tShown = item.i;
  setPinned(App.pinned.filter((s) => s !== slug));
}

function setPinned(list) {
  const seen = new Set();
  App.pinned = list.filter((s) => BY_SLUG.has(s) && !seen.has(s) && seen.add(s))
    .sort((a, b) => BY_SLUG.get(a).i - BY_SLUG.get(b).i)
    .slice(0, MAX_ITEMS);
  updateButtons();
}

function updateButtons() {
  const main = App.phase === 'main' && !App.flowOn;
  const item = ITEMS[clamp(Math.round(App.tTarget), 0, N - 1)];
  btn.add.classList.toggle('off', !main || App.pinned.length >= MAX_ITEMS || App.pinned.includes(item.slug));
  btn.remove.classList.toggle('off', !main || !App.pinned.length);
  btn.print.classList.toggle('off', !main);
}

function start() {
  if (App.phase !== 'intro') return;
  leaveIntro(performance.now());
  send({ phase: 'main' });
}

function restart() {
  enterIntro(performance.now());
  send({ phase: 'intro' });
}

/* ---------- postcard: 4 × 6 in (Figma "Print 1.x", 860 × 1289) ---------- */

// The slider's object and the ones added to the screen. With 1–3 of them: the first big with its title
// (and, alone, its text), the others small underneath (Print 1.1–1.3). With more, like the poster: the
// first on a row of its own, then rows of 2, 3 and 4, each picture smaller than the row above, titles
// underneath as in the Print frames. The pictures' shape is chosen so the rows fill the card.
const CARD = { w: 860, h: 1289, inW: 4, inH: 6, dpi: 300 };
const PRINT = {
  logo: [58, 45, 295, 31],
  head: { right: 802, top: 58, text: 'THE COSMIC SCALE' },
  big: [58, 104, 744, 396],
  title: [49, 520], titlePx: 93,
  desc: [276, 786], descW: 526,
  small: { y: 712, xs: [58, 445], w: 357, h: 190, label: 17, px: 46.5 },
  poster: { y: 104, bottom: 1249, colGap: 26, rowGap: 26, aspect: [1.6, 2.4] },
};
const assets = { logo: null };

function cardItems(t = App.tTarget, pinned = App.pinned) {
  const hero = ITEMS[clamp(Math.round(t), 0, N - 1)];
  return [hero, ...pinned.filter((s) => s !== hero.slug).map((s) => BY_SLUG.get(s)).filter(Boolean)];
}

function drawCard(c, items) {
  c.fillStyle = '#000';
  c.fillRect(0, 0, CARD.w, CARD.h);
  if (assets.logo) c.drawImage(assets.logo, ...PRINT.logo);
  c.font = font(DESC.px);
  c.fillStyle = CREAM;
  c.textAlign = 'right';
  c.textBaseline = 'alphabetic';
  c.fillText(PRINT.head.text, PRINT.head.right, PRINT.head.top + baseline(c, DESC.px, DESC.lh));
  c.textAlign = 'left';

  const S = PRINT.small;
  const small = (item, x, y, w, h, px) => {
    drawItemImage(c, item, x, y, w, h);
    drawCells(c, titleCells(c, item, x, y + h + S.label * (w / S.w), { w, h: 3 * px * TITLE_LH }, px).cells, CREAM);
  };

  if (items.length <= 3) {
    const [first, ...rest] = items;
    drawItemImage(c, first, ...PRINT.big);
    const [tx, ty] = PRINT.title;
    const titleBottom = rest.length ? S.y - 16 : PRINT.desc[1] - 20;
    drawCells(c, titleCells(c, first, tx, ty, { w: PRINT.big[2] + 9, h: titleBottom - ty }, PRINT.titlePx).cells, CREAM);
    if (!rest.length) drawCells(c, descCells(c, first, ...PRINT.desc, PRINT.descW).cells, RED);
    // one: on the right, as in Print 1.2; two: side by side, as in Print 1.3
    const xs = rest.length === 1 ? [S.xs[1]] : S.xs;
    rest.forEach((item, j) => small(item, xs[j], S.y, S.w, S.h, S.px));
    return;
  }

  posterCard(c, items);
}

function posterCard(c, items) {
  const P = PRINT.poster, S = PRINT.small;
  const X = PRINT.big[0], W = PRINT.big[2];
  const rows = [];
  for (let k = 1, i = 0; i < items.length; i += k, k++) rows.push({ k, items: items.slice(i, i + k) });

  // the text takes what it needs (shrinking a little if it must); the pictures get the rest
  let a = P.aspect[0];
  for (let fs = 1; fs >= 0.5; fs -= 0.05) {
    let text = 0, widths = 0;
    rows.forEach((r) => {
      r.w = (W - (r.k - 1) * P.colGap) / r.k;
      const big = r.k === 1;
      r.px = (big ? PRINT.titlePx : S.px * (r.w / S.w)) * fs;
      r.gap = big ? 14 : S.label * (r.w / S.w);
      const box = { w: big ? W + 9 : r.w, h: big ? 2 * r.px * TITLE_LH : 3 * r.px * TITLE_LH };
      r.textH = Math.max(...r.items.map((it) => titleCells(c, it, 0, 0, box, r.px).h));
      r.box = box;
      text += r.gap + r.textH;
      widths += r.w;
    });
    a = widths / (P.bottom - P.y - text - P.rowGap * (rows.length - 1));
    if (a > 0 && a <= P.aspect[1]) break;
  }
  a = clamp(a, P.aspect[0], P.aspect[1]);

  let y = P.y;
  rows.forEach((r) => {
    const h = r.w / a;
    r.items.forEach((item, j) => {
      const x = X + (r.k - r.items.length + j) * (r.w + P.colGap); // a short row sits on the right
      drawItemImage(c, item, x, y, r.w, h);
      const tx = r.k === 1 ? PRINT.title[0] : x; // the big title sits a little left, as in Figma
      drawCells(c, titleCells(c, item, tx, y + h + r.gap, r.box, r.px).cells, CREAM);
    });
    y += h + r.gap + r.textH + P.rowGap;
  });
}

// PNGs carry no size of their own: add a pHYs chunk so the file opens and prints at 4 × 6 in
function pngWithDpi(buf, dpi) {
  const crcTable = pngWithDpi.t || (pngWithDpi.t = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  }));
  const crc = (bytes) => { let c = 0xffffffff; for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const v = new DataView(chunk.buffer);
  v.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  v.setUint32(8, ppm); v.setUint32(12, ppm); chunk[16] = 1;
  v.setUint32(17, crc(chunk.subarray(4, 17)));
  const src = new Uint8Array(buf), at = 8 + 25; // after the signature and IHDR
  const out = new Uint8Array(src.length + chunk.length);
  out.set(src.subarray(0, at)); out.set(chunk, at); out.set(src.subarray(at), at + chunk.length);
  return new Blob([out], { type: 'image/png' });
}

// P (the slider's button, or the key): the postcard comes up on the screen to be signed and uploaded
// (Figma 2.2, 2.3); it is saved on the laptop once uploaded
const hasScreen = () => App.view === 'screen' || App.view === 'both';
function printCard() {
  if (App.phase !== 'main' || App.flowOn) return;
  const p = { t: Math.round(App.tTarget), pinned: App.pinned.slice() };
  send({ card: p });
  openCard(p);
}
function openCard(p) {
  App.flowOn = true;
  if (hasScreen() && App.phase === 'main') Flow.begin(p);
  // a slider with no screen to finish the postcard on doesn't wait forever
  clearTimeout(App.flowTimer);
  if (!hasScreen()) App.flowTimer = setTimeout(() => { App.flowOn = false; updateButtons(); }, 150000);
  updateButtons();
}
function closeCard() {
  App.flowOn = false;
  clearTimeout(App.flowTimer);
  updateButtons();
}

// a postcard saved straight away, on this device (no screen to sign it on)
let saving = false;
function savePostcard() {
  if (saving || App.phase !== 'main') return;
  saving = true;
  btn.print.classList.add('off');
  makePostcard(cardItems())
    .then(({ blob, name }) => App.saveFile(blob, name))
    .then(() => toast('POSTCARD SAVED · 4 × 6 IN'), (e) => toast(e && e.message === 'tainted'
      // a page opened straight from disk can't export pictures it loaded from other files
      ? 'OPEN THROUGH A LOCAL SERVER OR USE THE SINGLE-FILE VERSION TO SAVE' : 'COULD NOT SAVE'))
    .finally(() => { saving = false; updateButtons(); });
}

// the postcard as a 1200 × 1800 PNG that says 300 dpi, and a file name for it
function makePostcard(items) {
  return Promise.all(items.map(loadItem)).then(() => new Promise((resolve, reject) => {
    const cv = document.createElement('canvas');
    cv.width = CARD.inW * CARD.dpi;   // 1200 × 1800 px
    cv.height = CARD.inH * CARD.dpi;
    const c = cv.getContext('2d');
    const s = cv.height / CARD.h;
    c.setTransform(s, 0, 0, s, (cv.width - CARD.w * s) / 2, 0);
    drawCard(c, items);
    const d = new Date(), z = (v) => String(v).padStart(2, '0');
    const name = `cosmic-scale-postcard-${items[0].slug}-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.png`;
    try {
      cv.toBlob(async (blob) => {
        if (!blob) { reject(new Error('blob')); return; }
        resolve({ blob: pngWithDpi(await blob.arrayBuffer(), CARD.dpi), name });
      }, 'image/png');
    } catch (e) { reject(new Error('tainted')); }
  }));
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
// where a postcard goes: the browser's downloads (the control panel saves into a folder of its own)
App.saveFile = (blob, name) => { download(blob, name); return Promise.resolve(name); };

// a font handed over (the panel's, or a file picked there): use it, and set the text again with it
async function useFont(buf) {
  try {
    const face = new FontFace('Akkurat Mono', buf);
    await face.load();
    document.fonts.add(face);
  } catch (e) { return false; }
  if (App.phase === 'intro' && App.intro) App.intro = buildIntro(App.introT0);
  App.layoutKey = null;
  App.hero.textKey = null;
  if (window.Plot) Plot.refresh();
  return true;
}

let toastTimer = 0;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 2600);
}

/* ---------- sync: between windows on one computer, and between devices through server.js ---------- */

// server.js relays every message to every page it served (Server-Sent Events down, POST up).
// Opened any other way, /events isn't there and this stays quiet.
// the knob moving sends a lot: at most ~30 messages a second, always ending on the latest
function throttled(post) {
  let pending = null, timer = 0;
  const flush = () => { clearTimeout(timer); timer = 0; if (pending) { post(pending); pending = null; } };
  return (msg) => {
    if (Object.keys(msg).every((k) => k === 't' || k === 'drag')) {
      pending = msg;
      if (!timer) timer = setTimeout(flush, 33);
      return;
    }
    flush();
    post(msg);
  };
}

const Net = (() => {
  const id = Math.random().toString(36).slice(2);
  let ok = false;
  if (/^https?:$/.test(location.protocol) && 'EventSource' in window) {
    const es = new EventSource('/events');
    es.onopen = () => { ok = true; };
    es.onerror = () => { ok = false; if (es.readyState === 2) es.close(); };
    es.onmessage = (e) => {
      let m = null;
      try { m = JSON.parse(e.data); } catch (err) { return; }
      if (m && m.from !== id) receive(m);
    };
  }
  const post = throttled((msg) => fetch('/send', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...msg, from: id }), keepalive: true,
  }).catch(() => {}));
  return { send(msg) { if (ok) post(msg); } };
})();

/* Devices join each other over the internet: WebRTC, through the free PeerJS service to find each other.
   With the control panel (index.html?panel, installed on the laptop), the panel is the hub: the screen
   (?join=<room>#screen) and the sliders (?join=<room>#slider) all connect to it, it passes everything on,
   it makes and saves the postcards, and it can hand its font to the screens.
   Without it, the screen is the hub: its QR code opens the slider on a phone. */

const SITE = 'https://avisahni005-svg.github.io/CERN/cosmic/'; // the page on the web (GitHub Pages)

const Link = (() => {
  const params = new URLSearchParams(location.search);
  const join = (params.get('join') || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const guest = !!join;
  const panel = !guest && params.has('panel');
  const ID = (r) => 'cosmic-scale-' + r;
  let room = join;
  if (!guest) {
    // the panel and a screen on its own keep separate codes, so both can be open in one browser
    const key = panel ? 'cosmic-panel-room' : 'cosmic-room';
    try { room = localStorage.getItem(key) || ''; } catch (e) { /* none */ }
    if (!room) {
      const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
      room = Array.from({ length: 6 }, () => abc[Math.floor(Math.random() * abc.length)]).join('');
      try { localStorage.setItem(key, room); } catch (e) { /* the code changes on each visit then */ }
    }
  }
  // where the others should go: this page's own address when it's on the web or the network, else the site
  const web = /^https?:$/.test(location.protocol) && !/^(localhost|127\.|\[::1\])/.test(location.hostname);
  const base = web ? location.origin + location.pathname : SITE;
  const urlFor = (view) => base + '?join=' + room + '#' + view;

  // the hub: everyone who joined, what they are, and when each last checked in (a phone that closes or
  // locks stops, and soon counts as gone)
  const conns = new Set(), seen = new Map(), roles = new Map();
  const ALIVE = 8000;
  let peer = null, host = null, tries = 0, hub = null, online = false, greeted = false;
  let fontData = null;                    // the hub: a font (base64) to hand to each screen
  const fontIn = { parts: [], n: 0 };     // a screen: the font coming in, in pieces
  const ready = () => typeof peerjs !== 'undefined';

  function sendFont(c) {
    if (!fontData || !c.open) return;
    const SIZE = 12000, n = Math.ceil(fontData.length / SIZE);
    for (let i = 0; i < n; i++) c.send({ font: { i, n, d: fontData.slice(i * SIZE, (i + 1) * SIZE) } });
  }

  function hostStart() {
    peer = new peerjs.Peer(ID(room), { debug: 0 });
    peer.on('open', () => { online = true; tries = 0; });
    peer.on('connection', (c) => {
      const gone = () => { conns.delete(c); seen.delete(c); roles.delete(c); };
      c.on('open', () => {
        conns.add(c);
        seen.set(c, performance.now());
        c.send({ hub: panel ? 'panel' : 'screen', t: App.tTarget, pinned: App.pinned, phase: App.phase === 'intro' ? 'intro' : 'main' });
      });
      c.on('data', (m) => {
        if (!m || typeof m !== 'object') return;
        seen.set(c, performance.now());
        if (m.bye) { gone(); c.close(); return; }
        if (m.ping) return;
        if (m.hello) {
          const role = ['screen', 'plot'].includes(m.hello) ? 'screen' : 'slider';
          roles.set(c, role);
          if (role === 'screen') {
            sendFont(c);
            // the screen's plot: every postcard so far
            if (window.Panel) Panel.sendArchive((x) => { if (c.open) c.send(x); });
          }
          if (!panel) toast(role === 'screen' ? 'A SCREEN JOINED' : 'A SLIDER JOINED');
          return;
        }
        if (m.print) {
          // a postcard asked for on a slider or a screen: made and saved here, on the panel's computer
          const made = window.Panel ? Panel.print(m.print) : Promise.resolve(null);
          made.then((name) => { if (c.open) c.send({ saved: name || '' }); });
          return;
        }
        receive(m);
        conns.forEach((o) => { if (o !== c && o.open) o.send(m); });
      });
      c.on('close', gone);
      c.on('error', gone);
    });
    peer.on('disconnected', () => { online = false; if (!peer.destroyed) peer.reconnect(); });
    peer.on('error', (e) => {
      // reloaded, and the old page hasn't let go of the code yet: try again shortly
      if (e.type === 'unavailable-id' && tries++ < 20) { online = false; peer.destroy(); setTimeout(hostStart, 2500); }
    });
  }

  function takeFont(f) {
    if (f.i === 0 || fontIn.n !== f.n) { fontIn.parts = []; fontIn.n = f.n; }
    fontIn.parts[f.i] = f.d;
    if (fontIn.parts.filter(Boolean).length === f.n) {
      const bin = atob(fontIn.parts.join(''));
      const buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      fontIn.parts = [];
      useFont(buf.buffer);
    }
  }

  function guestStart() {
    toast('CONNECTING…');
    peer = new peerjs.Peer({ debug: 0 });
    const connect = () => {
      if (peer.destroyed || peer.disconnected) return;
      host = peer.connect(ID(room), { serialization: 'json', reliable: true });
      host.on('open', () => {
        host.send({ hello: App.view });
        // a screen that (re)loads starts everything from the start
        if (App.view === 'screen' && !greeted) host.send({ phase: 'intro' });
        greeted = true;
        toast('CONNECTED');
      });
      host.on('data', (m) => {
        if (!m || typeof m !== 'object') return;
        if (m.hub) {
          hub = m.hub;
          // what the others were doing: a screen keeps to its start screen, with nothing added
          if (App.view === 'screen') m = { t: m.t };
        }
        if (m.font) { takeFont(m.font); return; }
        if (m.archive) { if (window.Plot) Plot.takeArchive(m.archive); return; }
        if ('saved' in m) { toast(m.saved ? 'POSTCARD SAVED ON THE LAPTOP' : 'COULD NOT SAVE THE POSTCARD'); return; }
        receive(m);
      });
      host.on('close', () => { host = null; toast('LOST THE CONNECTION · RECONNECTING'); setTimeout(connect, 2000); });
    };
    peer.on('open', () => { online = true; connect(); });
    peer.on('disconnected', () => { online = false; if (!peer.destroyed) peer.reconnect(); });
    peer.on('error', (e) => { if (e.type === 'peer-unavailable') setTimeout(connect, 2000); });
    // check in with the hub every few seconds, and say goodbye when the page closes
    setInterval(() => { if (host && host.open) host.send({ ping: 1 }); }, 2500);
    addEventListener('pagehide', () => { if (host && host.open) host.send({ bye: 1 }); });
  }

  const post = throttled((msg) => {
    if (guest) { if (host && host.open) host.send(msg); }
    else conns.forEach((c) => { if (c.open) c.send(msg); });
  });

  function count(role) {
    const now = performance.now();
    let n = 0;
    conns.forEach((c) => { if (c.open && now - (seen.get(c) || 0) < ALIVE && (roles.get(c) || 'slider') === role) n++; });
    return n;
  }

  return {
    guest, panel, room, urlFor, url: urlFor('slider'),
    start() { if (ready()) (guest ? guestStart : hostStart)(); },
    send: post,
    count,
    get sliders() { return count('slider'); },
    get online() { return online && !!peer && !peer.disconnected; },
    get connected() { return !!(host && host.open); },
    get toLaptop() { return guest && hub === 'panel' && !!(host && host.open); },
    // a guest whose hub is the panel: hand it this (a postcard to make), and say whether it went
    toPanel(msg) {
      if (!guest || hub !== 'panel' || !host || !host.open) return false;
      host.send(msg);
      return true;
    },
    // the panel: a font for every screen, now and as they join
    setFont(b64) {
      fontData = b64;
      conns.forEach((c) => { if (roles.get(c) === 'screen') sendFont(c); });
    },
  };
})();

const QR = (() => {
  let cv = null;
  return () => {
    if (cv || typeof qrcode === 'undefined') return cv;
    const q = qrcode(0, 'M');
    q.addData(Link.url);
    q.make();
    const n = q.getModuleCount(), m = 3, px = 8;
    cv = document.createElement('canvas');
    cv.width = cv.height = (n + 2 * m) * px;
    const c = cv.getContext('2d');
    c.fillStyle = CREAM;
    c.fillRect(0, 0, cv.width, cv.height);
    c.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) c.fillRect((k + m) * px, (r + m) * px, px, px);
    return cv;
  };
})();

function drawQR(c, x, y, size, alpha = 1) {
  const q = QR();
  if (!q || alpha <= 0) return;
  c.save();
  c.globalAlpha = alpha;
  c.imageSmoothingEnabled = false;
  c.drawImage(q, x, y, size, size);
  c.restore();
}

const channel = 'BroadcastChannel' in window ? new BroadcastChannel('cosmic-scale-2') : null;
const KEY = 'cosmic-scale-2';
// windows on one computer follow each other directly, unless they are joined through Link (they would
// hear everything twice)
const local = !Link.guest && !Link.panel;
function send(msg) {
  if (channel && local) channel.postMessage(msg);
  if (local) try { localStorage.setItem(KEY, JSON.stringify({ ...msg, n: Math.random() })); } catch (e) { /* storage blocked */ }
  Net.send(msg);
  Link.send(msg);
}
function receive(msg) {
  if (!msg) return;
  if (!App.ready) { App.inbox.push(msg); return; } // still loading: apply once the page is set up
  const now = performance.now();
  if (typeof msg.t === 'number' && !App.dragging) {
    App.tTarget = clamp(msg.t, 0, N - 1);
    App.remoteDrag = !!msg.drag;
    updateButtons();
  }
  // the screen leaves the start only when it is touched itself
  if (msg.phase === 'main' && App.phase === 'intro' && !hasScreen()) leaveIntro(now);
  if (msg.phase) App.screenPhase = msg.phase;
  if (msg.phase === 'intro') enterIntro(now);
  // the screen went on to the plot: the slider keeps waiting until the start comes back
  if (msg.phase === 'plot' && !hasScreen()) { App.flowOn = true; clearTimeout(App.flowTimer); updateButtons(); }
  if (msg.card && typeof msg.card === 'object') openCard(msg.card);
  if (msg.cardDone) closeCard();
  if (msg.upload && typeof msg.upload === 'object') {
    if (window.Panel) Panel.upload(msg.upload);
    if (window.Plot) Plot.add(msg.upload);
  }
  if (typeof msg.remove === 'string' && window.Plot) Plot.remove(msg.remove);
  if (typeof msg.pick === 'string') pickUp(msg.pick, now);
  if (Array.isArray(msg.pinned)) setPinned(msg.pinned);
}
if (channel && local) channel.onmessage = (e) => receive(e.data);
window.addEventListener('storage', (e) => {
  if (!local || e.key !== KEY || !e.newValue) return;
  try { receive(JSON.parse(e.newValue)); } catch (err) { /* ignore */ }
});

function setTarget(t) {
  App.tTarget = clamp(t, 0, N - 1);
  send({ t: App.tTarget, drag: App.dragging });
  updateButtons();
}

/* ---------- input ---------- */

const KX0 = 94, KX1 = 1326; // knob centre at the two ends of the track
const knobX = (t) => KX0 + (KX1 - KX0) * (t / (N - 1));
const tFromX = (x) => clamp((x - KX0) / (KX1 - KX0), 0, 1) * (N - 1);
function svgX(e) {
  const pt = slider.createSVGPoint();
  pt.x = e.clientX; pt.y = e.clientY;
  return pt.matrixTransform(sg.getScreenCTM().inverse()).x;
}

let grab = 0; // where on the knob it was picked up, so it doesn't jump under the finger
['track', 'knob'].forEach((id) => {
  document.getElementById(id).addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (App.phase !== 'main') return; // the start screen waits for a touch on the screen
    const x = svgX(e);
    grab = id === 'knob' ? x - knobX(App.tShown) : 0;
    App.dragging = true;
    slider.setPointerCapture(e.pointerId);
    setTarget(tFromX(x - grab));
  });
});
slider.addEventListener('pointermove', (e) => { if (App.dragging) setTarget(tFromX(svgX(e) - grab)); });
const release = () => { if (!App.dragging) return; App.dragging = false; setTarget(Math.round(App.tTarget)); };
slider.addEventListener('pointerup', release);
slider.addEventListener('pointercancel', release);
slider.addEventListener('pointerdown', (e) => { if (App.phase === 'intro') e.preventDefault(); });

[['add', addCurrent], ['remove', removeBiggest], ['print', printCard]].forEach(([id, fn]) => {
  const el = btn[id];
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (App.phase !== 'main') return;
    el.classList.add('press');
    fn();
  });
  const up = () => el.classList.remove('press');
  el.addEventListener('pointerup', up);
  el.addEventListener('pointerleave', up);
});

// on the screen: tap to start, then tap a small picture to bring it up
function screenPoint(e) {
  const r = canvas.getBoundingClientRect();
  return [(e.clientX - r.left) * SW / r.width, (e.clientY - r.top) * SH / r.height];
}
function tileAt(x, y) {
  for (const [slug, t] of App.tiles) {
    if (t.out) continue;
    const [tx, ty, tw, th] = t.cur;
    const label = (t.right - (t.to[0] + t.to[2])) * (tw / t.to[2]); // its title counts too
    if (x >= tx && x <= tx + tw + label && y >= ty && y <= ty + th) return slug;
  }
  return null;
}
canvas.addEventListener('pointerdown', (e) => {
  if (App.phase === 'intro') { goFullscreen(); start(); return; }
  if (App.phase === 'card') { Flow.tap(...screenPoint(e)); return; }
  if (App.phase === 'plot') {
    if (window.Plot) { canvas.setPointerCapture(e.pointerId); Plot.pointerDown(screenPoint(e)[0]); }
    return;
  }
  if (App.phase !== 'main') return;
  const slug = tileAt(...screenPoint(e));
  if (slug) { pickUp(slug); send({ pick: slug, pinned: App.pinned, t: App.tTarget }); }
});
const plotUp = () => { if (App.phase === 'plot' && window.Plot) Plot.pointerUp(); };
canvas.addEventListener('pointerup', plotUp);
canvas.addEventListener('pointercancel', plotUp);
canvas.addEventListener('pointermove', (e) => {
  if (App.phase === 'plot') { if (window.Plot) Plot.pointerMove(screenPoint(e)[0]); return; }
  canvas.style.cursor = App.phase === 'main' && tileAt(...screenPoint(e)) ? 'pointer' : '';
});

// the screen fills the display (browsers allow it only from a touch or a click)
function goFullscreen(toggle) {
  if (App.view !== 'screen') return;
  const el = document.documentElement;
  if (document.fullscreenElement || document.webkitFullscreenElement) { if (toggle) document.exitFullscreen?.(); return; }
  const go = el.requestFullscreen || el.webkitRequestFullscreen;
  if (go) try { const r = go.call(el); if (r && r.catch) r.catch(() => {}); } catch (e) { /* not allowed here */ }
}

// the screen scrolls too
let wheelTimer = 0;
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (App.phase === 'plot' && window.Plot) { Plot.wheel(e.deltaY + e.deltaX); return; }
  if (App.phase !== 'main') return;
  setTarget(App.tTarget + (e.deltaY + e.deltaX) * 0.004);
  clearTimeout(wheelTimer);
  wheelTimer = setTimeout(() => setTarget(Math.round(App.tTarget)), 180);
}, { passive: false });

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || App.view === 'panel') return;
  if (e.target && e.target.closest && e.target.closest('input, textarea')) return; // typing a name or message
  if (App.phase === 'card') { if (e.key === 'Escape') Flow.close(); return; }
  if (App.phase === 'plot') {
    // Enter: back to the start (a key held down doesn't start it again too)
    if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); if (!e.repeat) restart(); return; }
    if (e.key === 'f' || e.key === 'F') { goFullscreen(true); return; }
    if (window.Plot && Plot.key(e)) e.preventDefault();
    return;
  }
  if (e.repeat && (e.key === ' ' || e.key === 'Enter')) return;
  if (App.phase === 'intro' && hasScreen() && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); goFullscreen(); start(); return; }
  const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
  if (step) { e.preventDefault(); if (App.phase === 'main') setTarget(Math.round(App.tTarget) + step); }
  else if (e.key === '+' || e.key === '=') addCurrent();
  else if (e.key === '-' || e.key === '_') removeBiggest();
  else if (e.key === 'p' || e.key === 'P') printCard();
  else if (e.key === 'r' || e.key === 'R') restart();
  else if (e.key === 'q' || e.key === 'Q') App.showQR = !App.showQR;
  else if (e.key === 'f' || e.key === 'F') {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }
});

/* ---------- layout of the page ---------- */

const GAP = 40; // between the two when both are on one page (Figma units)

function layout() {
  let v = (location.hash || '').replace('#', '');
  if (v === 'plot') v = 'screen'; // the plot is on the screen now
  App.view = Link.panel ? 'panel' : ['screen', 'slider'].includes(v) ? v : Link.guest ? 'slider' : 'both';
  document.body.classList.toggle('panel', App.view === 'panel');
  if (App.view === 'panel') {
    canvas.style.display = slider.style.display = 'none';
    return;
  }
  if (App.view !== 'slider' && !App.loadingAll) { App.loadingAll = true; loadItems(); }
  document.body.classList.toggle('solo-screen', App.view === 'screen');
  document.body.classList.toggle('solo-slider', App.view === 'slider');
  const vw = window.innerWidth, vh = window.innerHeight;
  const dpr = window.devicePixelRatio || 1;
  let s, sx = 0, sy = 0, lx = 0, ly = 0, lw, lh;
  App.upright = false;

  if (App.view === 'screen') {
    s = Math.min(vw / SW, vh / SH);
    sx = (vw - SW * s) / 2; sy = (vh - SH * s) / 2;
  } else if (App.view === 'slider') {
    // a phone held upright: the slider turns to run from the bottom (small) to the top (big)
    App.upright = vh > vw * 1.15;
    const [w, h] = App.upright ? [SLH, SLW] : [SLW, SLH];
    s = Math.min(vw / w, vh / h);
    lw = w * s; lh = h * s;
    lx = (vw - lw) / 2; ly = (vh - lh) / 2;
  } else {
    const m = 16;
    s = Math.min((vw - 2 * m) / SW, (vh - 2 * m) / (SH + GAP + SLH));
    sx = lx = (vw - SW * s) / 2;
    sy = (vh - (SH + GAP + SLH) * s) / 2;
    ly = sy + (SH + GAP) * s;
  }

  canvas.style.display = App.view === 'slider' ? 'none' : 'block';
  slider.style.display = App.view === 'screen' ? 'none' : 'block';
  Object.assign(canvas.style, { left: sx + 'px', top: sy + 'px', width: SW * s + 'px', height: SH * s + 'px' });
  Object.assign(slider.style, { left: lx + 'px', top: ly + 'px', width: (lw || SLW * s) + 'px', height: (lh || SLH * s) + 'px' });
  slider.setAttribute('viewBox', App.upright ? `0 0 ${SLH} ${SLW}` : `0 0 ${SLW} ${SLH}`);
  if (App.upright) sg.setAttribute('transform', `translate(0 ${SLW}) rotate(-90)`); else sg.removeAttribute('transform');
  slider.querySelectorAll('text').forEach((t) => {
    if (App.upright) t.setAttribute('transform', `rotate(90 ${t.getAttribute('x')} ${t.getAttribute('y')})`);
    else t.removeAttribute('transform');
  });
  App.k = Math.min(2, s * dpr);
  const cw = Math.round(SW * App.k), ch = Math.round(SH * App.k);
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  if (window.Flow) Flow.place();
  if (window.Plot && App.ready) Plot.layout();
}
window.addEventListener('resize', layout);
window.addEventListener('hashchange', layout);

/* ---------- loop ---------- */

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(now, dt);
  knob.setAttribute('cx', knobX(App.dragging ? App.tTarget : App.tShown).toFixed(2));
  if (App.view === 'screen' || App.view === 'both') drawScreen(ctx, App.k, now);
  // the page around the screen takes the frame's colour, so the screen looks full-bleed
  if (App.view === 'screen') {
    const bg = App.phase === 'card' || App.phase === 'plot' ? Flow.bg(now) : '#000';
    if (bg !== App.pageBg) { document.body.style.background = App.pageBg = bg; }
  }
  requestAnimationFrame(frame);
}

async function init() {
  // the scripts after this one (the postcard, the plot screen, the panel) must have run first
  if (document.readyState === 'loading') await new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }));
  // the design is set in Akkurat Mono: wait for it (or the fallback) so text metrics are right
  await Promise.race([
    Promise.all([document.fonts.load(font(93)), document.fonts.load(font(19))]),
    new Promise((r) => setTimeout(r, 2500)),
  ]).catch(() => {});
  loadImage((window.ASSET_DATA && window.ASSET_DATA.logo) || 'assets/cern-logo.svg').then((im) => { assets.logo = im; });
  layout();
  enterIntro(performance.now());
  App.ready = true;
  App.inbox.splice(0).forEach(receive);
  if (window.Panel) Panel.init();
  if (window.Plot) Plot.init();
  Link.start();
  requestAnimationFrame(frame);
}

init();
