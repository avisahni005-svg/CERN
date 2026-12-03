// Cosmic Scale: Screen + Slider, laid out exactly as the Figma frames (Screen 1120 × 1680, Slider 1120 × 213).
// The slider knob scrolls through the 55 objects; between two of them the next image grows out of the
// centre of the current one in halftone dots. The red dot on the right of the slider saves a print
// (the Figma "Print" frame) of the object on screen as a PNG.
//
// Views:  index.html          both screens, stacked
//         index.html#screen   only the screen (e.g. on a portrait monitor)
//         index.html#slider   only the slider (e.g. on a touch screen); windows on one computer stay in sync
// Keys:   ← → (or ↑ ↓) step · P save a print · F fullscreen
// Text rolls over ticker-tape style when the object changes; it never runs past a red dot (titles shrink to fit).

const W = 1120, H = 1680;
const CREAM = [250, 249, 237];
const RED = '#ff0000';
const FONT = '"Akkurat Mono", "IBM Plex Mono", ui-monospace, Menlo, monospace';
const IMAGE_DIR = '../scale/images/';
const PRINT_SCALE = 2; // print PNG = 2240 × 3360

const font = (px) => `${px}px ${FONT}`;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (p) => p * p * (3 - 2 * p);
const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const mix = (a, b, k) => a + (b - a) * k;
const hash = (x, y) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/* ---------- layout (Figma coordinates) ---------- */

const LAYOUT = {
  // titleBox: how far the title may reach before it would run past a red dot (it shrinks to fit)
  screen: {
    img: [160, 70, 870, 685], title: [186, 766], desc: [474, 1102],
    titleBox: { w: 1019 - 186 - 12, h: 1102 - 766 - 10 },   // left of the right dot, above the red text
    dots: [[160, 778], [1019, 778], [440, 1106], [1019, 1106]],
  },
  print: {
    img: [160, 422, 870, 685], title: [186, 1119], desc: [474, 1126],
    titleBox: { w: 1019 - 186 - 12, h: 1596 - 1119 - 40 },  // as in Figma: behind the red text, left of the right dot
    dots: [[160, 1130], [440, 1130], [1019, 1130], [687, 1596], [770, 1596], [1019, 1596]],
    logo: [160, 69.66, 870, 54.06],
    band: { x: 160, y: 171, w: 870, cols: 21, into: 110 },    // dots from here down into the top 110 px of the image
    number: [745, 1592],      // right edge of the 24-wide box at x 721
    footer: [994, 1592],      // right edge of the 190-wide box at x 804
  },
};
const TITLE = { px: 93, lh: 88, alpha: 0.2 };
const DESC = { px: 19, lh: 23, w: 520 };
const RULER = { x: 63, y: 66, w: 64, h: 1544, imgW: 66, imgH: 1598 };
const LINE = { x: 93, w: 34, h: 2 };
const ASPECT = 870 / 685;

// the ruler image is drawn object-fit: cover into its box; in the image, 10^L nm sits at 1443.5 − (L + 5) · 37.8
const rs = Math.max(RULER.w / RULER.imgW, RULER.h / RULER.imgH);
const rox = RULER.x + (RULER.w - RULER.imgW * rs) / 2;
const roy = RULER.y + (RULER.h - RULER.imgH * rs) / 2;
const rulerY = (L) => roy + rs * (1443.5 - (L + 5) * 37.8);

/* ---------- state ---------- */

const App = {
  view: 'both',
  tTarget: 14,  // platelet, as in the design
  tShown: 14,
  dragging: false,
  dirty: true,
  k: 1,         // screen canvas pixels per Figma pixel
  pixelsOk: true,
  textItem: -1, // the object whose text is on screen
  tapes: null,  // the ticker-tape text animations for the title and the red text
};

const assets = { ruler: null, logo: null };
const canvas = document.getElementById('screen');
const ctx = canvas.getContext('2d');
const slider = document.getElementById('slider');
const knob = document.getElementById('knob');
const saveDot = document.getElementById('save');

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

function loadItems() {
  const order = ITEMS.slice().sort((a, b) => Math.abs(a.i - App.tTarget) - Math.abs(b.i - App.tTarget));
  order.forEach((item) => {
    const src = (window.IMAGE_DATA && window.IMAGE_DATA[item.slug]) || IMAGE_DIR + item.slug + '.jpg';
    loadImage(src).then((im) => {
      if (!im) return;
      item.img = im;
      item.crop = cover(im.naturalWidth, im.naturalHeight, ASPECT);
      App.dirty = true;
    });
  });
}

function drawItemImage(c, item, x, y, w, h) {
  if (item.img) c.drawImage(item.img, ...item.crop, x, y, w, h);
  else { c.fillStyle = 'rgba(0,0,0,0.06)'; c.fillRect(x, y, w, h); }
}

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

/* Text is laid out as character cells (it's a monospace face), so a change of object can roll each
   character through other letters before it lands, sweeping left to right like ticker tape. */

const TITLE_SPEED = { c: 0.032, r: 0.075 }; // seconds of sweep per column / per row
const DESC_SPEED = { c: 0.011, r: 0.03 };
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

// name, then size; the largest size up to 93 px that keeps it inside the box (so it never runs past a red dot)
function titleCells(c, item, x, y, box) {
  for (let px = TITLE.px; px >= 12; px--) {
    const lh = px * (TITLE.lh / TITLE.px);
    c.font = font(px);
    const lines = wrap(c, item.name, box.w);
    c.font = font(px);
    const wide = lines.some((l) => c.measureText(l).width > box.w) || sizeWidth(c, item.size, px) > box.w;
    if (wide || (lines.length + 1) * lh > box.h) continue;
    const bl = baseline(c, px, lh);
    const cells = [];
    lines.forEach((l, r) => pushCells(c, cells, l, x, y + r * lh + bl, px, r, 0));
    sizeCells(c, cells, item.size, x, y + lines.length * lh + bl, px, lines.length);
    return cells;
  }
  return [];
}

function descCells(c, item, x, y) {
  const text = DESCRIPTIONS[item.slug] || '';
  const bl = baseline(c, DESC.px, DESC.lh);
  c.font = font(DESC.px);
  const cells = [];
  wrap(c, text, DESC.w).forEach((l, r) => pushCells(c, cells, l, x, y + r * DESC.lh + bl, DESC.px, r, 0));
  return cells;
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

function makeTape(to, from, speed) {
  const tape = { to, from: from || [], speed, seed: (Math.random() * 1e6) | 0, t0: performance.now(), end: 0 };
  const key = (cell) => cell.r * 1000 + cell.c;
  tape.toMap = new Map(to.map((cell) => [key(cell), cell]));
  tape.delay = (cell) => 0.05 + cell.c * speed.c + cell.r * speed.r + hash(key(cell), tape.seed) * 0.12;
  tape.key = key;
  [...to, ...tape.from].forEach((cell) => { tape.end = Math.max(tape.end, tape.delay(cell)); });
  return tape;
}

// draw a tape at time now: old characters, rolling ones, then the new ones, column by column
function drawTape(c, tape, now, color) {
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

const tapeDone = (tape, now) => (now - tape.t0) / 1000 > tape.end + 0.02;

function drawRedDots(c, pts) {
  c.fillStyle = RED;
  pts.forEach(([x, y]) => { c.beginPath(); c.arc(x + 5.5, y + 5.5, 5.5, 0, Math.PI * 2); c.fill(); });
}

function drawRuler(c, L) {
  if (assets.ruler) {
    c.save();
    c.beginPath();
    c.rect(RULER.x, RULER.y, RULER.w, RULER.h);
    c.clip();
    c.globalCompositeOperation = 'exclusion';
    c.drawImage(assets.ruler, rox, roy, RULER.imgW * rs, RULER.imgH * rs);
    c.restore();
  }
  const y = clamp(rulerY(L), RULER.y, RULER.y + RULER.h);
  c.fillStyle = RED;
  c.fillRect(LINE.x, y - LINE.h / 2, LINE.w, LINE.h);
}

/* ---------- screen: halftone merge between two objects ---------- */

const mk = () => { const c = document.createElement('canvas'); return { c, x: c.getContext('2d', { willReadFrequently: true }) }; };
const buf = { a: mk(), b: mk(), out: mk(), full: mk() };

// A fills the frame, B grows out of its centre; both break into dots that merge, sharpening at the ends
function merge(c, A, B, p, fx, fy, fw, fh, k) {
  const pw = Math.round(fw * k), ph = Math.round(fh * k);
  const maxBlock = Math.max(6, pw / 20);
  const b = Math.max(2, Math.round(2 + (maxBlock - 2) * Math.pow(Math.sin(Math.PI * p), 1.2)));
  const cols = Math.ceil(pw / b), rows = Math.ceil(ph / b);
  [buf.a, buf.b].forEach((s) => { if (s.c.width !== cols || s.c.height !== rows) { s.c.width = cols; s.c.height = rows; } });

  const s = Math.max(0.002, ease(p));
  buf.a.x.drawImage(A.img, ...A.crop, 0, 0, cols, rows);
  buf.b.x.clearRect(0, 0, cols, rows);
  const bw = cols * s, bh = rows * s;
  buf.b.x.drawImage(B.img, ...B.crop, (cols - bw) / 2, (rows - bh) / 2, bw, bh);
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
  halftone(c, o, cols, rows, b, pw, ph, fx, fy, fw, fh);
}

// each cell becomes a round dot of its colour, sized by brightness, on the cream of the page.
// While cells are small, a square-pixel layer underneath keeps the picture from washing out.
function halftone(c, cells, cols, rows, b, pw, ph, fx, fy, fw, fh) {
  const n = cols * rows;
  const rad = new Float32Array(n);
  for (let q = 0; q < n; q++) {
    const j = q * 4;
    const lum = (cells[j] * 0.299 + cells[j + 1] * 0.587 + cells[j + 2] * 0.114) / 255;
    rad[q] = b * 0.5 * (0.6 + 0.48 * (1 - lum)); // darker = bigger dot
  }
  const under = 1 - smooth(3, 11, b);
  const f = buf.full;
  if (f.c.width !== pw || f.c.height !== ph) { f.c.width = pw; f.c.height = ph; f.img = null; }
  if (!f.img) f.img = f.x.createImageData(pw, ph);
  const o = f.img.data;
  const [cr, cg, cb] = CREAM;
  for (let py = 0; py < ph; py++) {
    const cy = Math.min(rows - 1, (py / b) | 0);
    const dy = py + 0.5 - (cy + 0.5) * b;
    const row = cy * cols;
    for (let px = 0; px < pw; px++) {
      const cx = Math.min(cols - 1, (px / b) | 0);
      const dx = px + 0.5 - (cx + 0.5) * b;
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

function drawScreen() {
  const k = App.k;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.fillStyle = `rgb(${CREAM})`;
  ctx.fillRect(0, 0, W, H);

  const L = LAYOUT.screen;
  const t = clamp(App.tShown, 0, N - 1);
  const i = Math.min(N - 1, Math.floor(t)), p = i === N - 1 ? 0 : t - i;
  const A = ITEMS[i], B = ITEMS[Math.min(N - 1, i + 1)];
  const [x, y, w, h] = L.img;

  if (p < 0.015) drawItemImage(ctx, A, x, y, w, h);
  else if (p > 0.985) drawItemImage(ctx, B, x, y, w, h);
  else if (A.img && B.img && App.pixelsOk) {
    try { merge(ctx, A, B, p, x, y, w, h, Math.min(k, 1.25)); }
    catch (e) { App.pixelsOk = false; } // file:// pages can't read image pixels: plain crossfade instead
  }
  if (p >= 0.015 && p <= 0.985 && !(A.img && B.img && App.pixelsOk)) {
    drawItemImage(ctx, A, x, y, w, h);
    ctx.globalAlpha = ease(p);
    drawItemImage(ctx, B, x, y, w, h);
    ctx.globalAlpha = 1;
  }

  drawRedDots(ctx, L.dots);

  // halfway between two objects the text rolls over to the new one, ticker-tape style
  const shown = clamp(Math.round(t), 0, N - 1);
  if (shown !== App.textItem) {
    const item = ITEMS[shown];
    if (!item.screenText) {
      item.screenText = { title: titleCells(ctx, item, ...L.title, L.titleBox), desc: descCells(ctx, item, ...L.desc) };
    }
    const old = App.tapes;
    App.tapes = {
      title: makeTape(item.screenText.title, old && old.title.to, TITLE_SPEED),
      desc: makeTape(item.screenText.desc, old && old.desc.to, DESC_SPEED),
    };
    App.textItem = shown;
  }
  const now = performance.now();
  drawTape(ctx, App.tapes.title, now, `rgba(0,0,0,${TITLE.alpha})`);
  drawTape(ctx, App.tapes.desc, now, RED);
  drawRuler(ctx, mix(A.log, B.log, p));
}

/* ---------- print ---------- */

// Above the photo, the photo turns into halftone: big grey dots at the top, shrinking row by row and
// taking on the photo's colours, until they are so small and close that they become the image.
// Each row samples the photo mirrored upward from its top edge, so the colours run straight into it.
function bandRows() {
  const { y, w, cols, into } = LAYOUT.print.band;
  const height = LAYOUT.print.img[1] + into - y;
  const p0 = w / cols, pEnd = 1.4;
  // each row is q times the one above; pick q so the rows fill the height with the top row at full size
  let q = 0.8, sizes = [];
  for (let tryQ = 0.8; tryQ < 0.97; tryQ += 0.002) {
    const ss = [];
    for (let p = p0; p > pEnd; p *= tryQ) ss.push(p);
    if (ss.reduce((a, b) => a + b, 0) >= height) break;
    q = tryQ; sizes = ss;
  }
  const total = sizes.reduce((a, b) => a + b, 0);
  let top = y;
  return sizes.map((p, r) => {
    const h = p * height / total;
    const row = { r, top, h, cols: Math.max(1, Math.round(w / h)), u: r / (sizes.length - 1) };
    top += h;
    return row;
  });
}

function sampleRow(s, item, row) {
  const { img } = LAYOUT.print;
  const imgTop = img[1], k = item.crop[3] / img[3];
  // over the photo: the photo itself; above it, mirrored (a row d px above shows the photo d px below its top)
  const a = row.top - imgTop, b = row.top + row.h - imgTop;
  const [y0, y1] = b <= 0 ? [-b * k, -a * k] : [Math.max(0, a) * k, b * k];
  if (s.c.width !== row.cols) s.c.width = row.cols;
  s.c.height = 1;
  s.x.imageSmoothingQuality = 'high';
  s.x.drawImage(item.img, item.crop[0], item.crop[1] + y0, item.crop[2], Math.max(0.5, y1 - y0), 0, 0, row.cols, 1);
  return s.x.getImageData(0, 0, row.cols, 1).data;
}

function drawBand(c, item) {
  const { x: X, y: Y, w, into } = LAYOUT.print.band;
  const imgTop = LAYOUT.print.img[1];
  const s = mk();
  const seed = item.i * 97 + 13;

  // behind the dots, a soft mirror of the photo continues upward and fades into the cream of the page,
  // so the gaps between the dots darken gradually instead of meeting the photo at an edge
  const M = 150;
  if (item.img) {
    // just the colours: the top of the photo shrunk to a few pixels, mirrored and smoothly stretched back
    const k = item.crop[3] / LAYOUT.print.img[3];
    const haze = mk();
    haze.c.width = 28; haze.c.height = 6;
    haze.x.imageSmoothingQuality = 'high';
    haze.x.drawImage(item.img, item.crop[0], item.crop[1], item.crop[2], M * k, 0, 0, 28, 6);
    c.save();
    c.imageSmoothingQuality = 'high';
    c.translate(0, 2 * imgTop);
    c.scale(1, -1);
    c.drawImage(haze.c, X, imgTop, w, M);
    c.restore();
  }
  const fog = c.createLinearGradient(0, imgTop - M, 0, imgTop + into);
  for (let k = 0; k <= 10; k++) {
    const t = k / 10;
    fog.addColorStop(t, `rgba(${CREAM},${(1 - smooth(0, 1, t)).toFixed(3)})`);
  }
  c.fillStyle = fog;
  c.fillRect(X, imgTop - M, w, M + into);

  bandRows().forEach((row) => {
    let g = null;
    try { g = sampleRow(s, item, row); } catch (e) { g = null; }
    const P = w / row.cols, u = row.u;
    const over = row.top + row.h / 2 > imgTop;
    // dots grow past touching towards the bottom, so the last rows close up into solid picture
    const fill = mix(0.9, 1.5, smooth(0.3, 0.9, u));
    const lighten = 0.38 * (1 - smooth(0.15, 0.6, u));
    // few dots at the top, more and more on the way down
    const keep = mix(0.45, 1, smooth(0, 0.55, u));
    // random sizes and positions, calming down as the dots shrink into the photo
    const vary = 1 - smooth(0.45, 0.85, u);

    for (let col = 0; col < row.cols; col++) {
      const h = (k) => hash(col * 31 + k * 977 + seed, row.r * 53 + k);
      if (h(0) > keep) continue;
      let R = 128, G = 128, B = 128;
      if (g) { R = g[col * 4]; G = g[col * 4 + 1]; B = g[col * 4 + 2]; }
      const lum = (R * 0.299 + G * 0.587 + B * 0.114) / 255;

      // grey at the top, the photo's colours further down (raggedly), the true colours over the photo
      const sat = over ? 1 : smooth(0.02, 0.45, u + (h(1) - 0.5) * 0.4);
      const grey = 145 + 72 * h(2) + 20 * (lum - 0.5);
      const fr = mix(grey, mix(R, 255, lighten), sat);
      const fg = mix(grey, mix(G, 255, lighten), sat);
      const fb = mix(grey, mix(B, 255, lighten), sat);
      // halftone: darker colours make bigger dots, mostly in the big rows
      const d = P * fill * (1 + (0.12 - 0.3 * lum) * (1 - u)) * (1 + (h(3) - 0.55) * 0.6 * vary);

      const jx = (h(5) - 0.5) * P * 0.5 * vary, jy = (h(6) - 0.5) * row.h * 0.5 * vary;
      const cx = clamp(X + (col + 0.5) * P + jx, X + d / 2, X + w - d / 2);
      const cy = Math.max(Y + d / 2, row.top + row.h / 2 + jy);
      c.fillStyle = `rgb(${fr | 0},${fg | 0},${fb | 0})`;
      c.beginPath();
      c.arc(cx, cy, d / 2, 0, Math.PI * 2);
      c.fill();
    }
  });
}

function makePrint(item) {
  const cv = document.createElement('canvas');
  cv.width = W * PRINT_SCALE;
  cv.height = H * PRINT_SCALE;
  const c = cv.getContext('2d');
  c.scale(PRINT_SCALE, PRINT_SCALE);
  const L = LAYOUT.print;
  c.fillStyle = `rgb(${CREAM})`;
  c.fillRect(0, 0, W, H);

  drawItemImage(c, item, ...L.img);
  c.save();
  c.beginPath();
  c.rect(L.band.x, L.band.y - 2, L.band.w, L.img[1] + L.band.into - L.band.y + 2);
  c.clip();
  drawBand(c, item);
  c.restore();
  if (assets.logo) c.drawImage(assets.logo, ...L.logo);

  drawRedDots(c, L.dots);
  drawCells(c, descCells(c, item, ...L.desc), RED);
  drawCells(c, titleCells(c, item, ...L.title, L.titleBox), `rgba(0,0,0,${TITLE.alpha})`); // big text on top

  c.font = font(DESC.px);
  c.fillStyle = RED;
  c.textAlign = 'right';
  c.textBaseline = 'alphabetic';
  const bl = baseline(c, DESC.px, DESC.lh);
  c.fillText(String(item.i + 1).padStart(2, '0'), L.number[0], L.number[1] + bl);
  c.fillText('THE COSMIC SCALE', L.footer[0], L.footer[1] + bl);
  c.textAlign = 'left';

  drawRuler(c, item.log);
  return cv;
}

let saving = false;
function savePrint() {
  if (saving) return;
  const item = ITEMS[clamp(Math.round(App.tTarget), 0, N - 1)];
  if (!item.img) { toast('LOADING IMAGE…'); return; }
  saving = true;
  saveDot.classList.add('busy');
  const done = () => { saving = false; saveDot.classList.remove('busy'); };
  let cv;
  try {
    cv = makePrint(item);
    cv.toBlob((blob) => {
      if (!blob) { toast('COULD NOT SAVE'); done(); return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `cosmic-scale-${String(item.i + 1).padStart(2, '0')}-${item.slug}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('PRINT SAVED · ' + item.name);
      done();
    }, 'image/png');
  } catch (e) {
    // a page opened straight from disk can't export pictures it loaded from other files
    toast('OPEN THROUGH A LOCAL SERVER OR USE THE SINGLE-FILE VERSION TO SAVE PRINTS');
    done();
  }
}

let toastTimer = 0;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 2600);
}

/* ---------- sync between windows (#screen on one display, #slider on another) ---------- */

const channel = 'BroadcastChannel' in window ? new BroadcastChannel('cosmic-scale') : null;
const KEY = 'cosmic-scale-t';
function send(t) {
  if (channel) channel.postMessage({ t });
  try { localStorage.setItem(KEY, JSON.stringify({ t, n: Math.random() })); } catch (e) { /* storage blocked */ }
}
function receive(msg) {
  if (msg && typeof msg.t === 'number' && !App.dragging) App.tTarget = clamp(msg.t, 0, N - 1);
}
if (channel) channel.onmessage = (e) => receive(e.data);
window.addEventListener('storage', (e) => {
  if (e.key !== KEY || !e.newValue) return;
  try { receive(JSON.parse(e.newValue)); } catch (err) { /* ignore */ }
});

function setTarget(t) {
  App.tTarget = clamp(t, 0, N - 1);
  send(App.tTarget);
}

/* ---------- slider input ---------- */

const KX0 = 106.5, KX1 = 947.5; // knob centre at the two ends of the track
const knobX = (t) => KX0 + (KX1 - KX0) * (t / (N - 1));
const tFromX = (x) => clamp((x - KX0) / (KX1 - KX0), 0, 1) * (N - 1);
function svgX(e) {
  const pt = slider.createSVGPoint();
  pt.x = e.clientX; pt.y = e.clientY;
  return pt.matrixTransform(slider.getScreenCTM().inverse()).x;
}

let grab = 0; // where on the knob it was picked up, so it doesn't jump under the finger
['track', 'knob'].forEach((id) => {
  document.getElementById(id).addEventListener('pointerdown', (e) => {
    e.preventDefault();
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
document.getElementById('save-hit').addEventListener('click', savePrint);

// the screen scrolls too
let wheelTimer = 0;
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  setTarget(App.tTarget + (e.deltaY + e.deltaX) * 0.004);
  clearTimeout(wheelTimer);
  wheelTimer = setTimeout(() => setTarget(Math.round(App.tTarget)), 180);
}, { passive: false });

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
  if (step) { e.preventDefault(); setTarget(Math.round(App.tTarget) + step); }
  else if (e.key === 'p' || e.key === 'P') savePrint();
  else if (e.key === 'f' || e.key === 'F') {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }
});

/* ---------- layout of the page ---------- */

const GAP = 48; // between the two screens when both are on one page (Figma units)

function layout() {
  const v = (location.hash || '').replace('#', '');
  App.view = v === 'screen' || v === 'slider' ? v : 'both';
  document.body.classList.toggle('solo', App.view !== 'both');
  const vw = window.innerWidth, vh = window.innerHeight;
  const dpr = window.devicePixelRatio || 1;
  let s, sx = 0, sy = 0, lx = 0, ly = 0;

  if (App.view === 'screen') {
    s = Math.min(vw / W, vh / H);
    sx = (vw - W * s) / 2; sy = (vh - H * s) / 2;
  } else if (App.view === 'slider') {
    s = Math.min(vw / W, vh / 213);
    lx = (vw - W * s) / 2; ly = (vh - 213 * s) / 2;
  } else {
    const m = 16;
    s = Math.min((vw - 2 * m) / W, (vh - 2 * m) / (H + GAP + 213));
    sx = lx = (vw - W * s) / 2;
    sy = (vh - (H + GAP + 213) * s) / 2;
    ly = sy + (H + GAP) * s;
  }

  canvas.style.display = App.view === 'slider' ? 'none' : 'block';
  slider.style.display = App.view === 'screen' ? 'none' : 'block';
  Object.assign(canvas.style, { left: sx + 'px', top: sy + 'px', width: W * s + 'px', height: H * s + 'px' });
  Object.assign(slider.style, { left: lx + 'px', top: ly + 'px', width: W * s + 'px', height: 213 * s + 'px' });
  App.k = Math.min(2, s * dpr);
  const cw = Math.round(W * App.k), ch = Math.round(H * App.k);
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  App.dirty = true;
}
window.addEventListener('resize', layout);
window.addEventListener('hashchange', layout);

/* ---------- loop ---------- */

let last = performance.now();
let lastShown = -1;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const rate = App.dragging ? 16 : 6;
  const d = App.tTarget - App.tShown;
  App.tShown = Math.abs(d) < 0.0008 ? App.tTarget : App.tShown + d * (1 - Math.exp(-dt * rate));

  const rolling = App.tapes && !(tapeDone(App.tapes.title, now) && tapeDone(App.tapes.desc, now));
  if (App.tShown !== lastShown || App.dirty || rolling) {
    knob.setAttribute('cx', knobX(App.dragging ? App.tTarget : App.tShown).toFixed(2));
    if (App.view !== 'slider') drawScreen();
    lastShown = App.tShown;
    App.dirty = false;
  }
  requestAnimationFrame(frame);
}

async function init() {
  // the design is set in Akkurat Mono: wait for it (or the fallback) so text metrics are right
  await Promise.race([
    Promise.all([document.fonts.load(font(93)), document.fonts.load(font(19))]),
    new Promise((r) => setTimeout(r, 2500)),
  ]).catch(() => {});
  const [ruler, logo] = await Promise.all([
    loadImage(window.ASSET_DATA ? window.ASSET_DATA.ruler : 'assets/ruler.png'),
    loadImage(window.ASSET_DATA ? window.ASSET_DATA.logo : 'assets/logo.svg'),
  ]);
  assets.ruler = ruler;
  assets.logo = logo;
  try { const saved = JSON.parse(localStorage.getItem(KEY)); if (saved && typeof saved.t === 'number') App.tTarget = App.tShown = Math.round(clamp(saved.t, 0, N - 1)); } catch (e) { /* none */ }
  loadItems();
  layout();
  requestAnimationFrame(frame);
}

init();
