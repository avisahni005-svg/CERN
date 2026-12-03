// Cosmic Scale: Screen + Slider, laid out exactly as the Figma frames (Screen 1120 × 1680, Slider 1120 × 213).
// The slider knob scrolls through the 55 objects; between two of them the next image grows out of the
// centre of the current one in halftone dots. The red dot on the right of the slider saves a print
// (the Figma "Print" frame) of the object on screen as a PNG.
//
// Views:  index.html          both screens, stacked
//         index.html#screen   only the screen (e.g. on a portrait monitor)
//         index.html#slider   only the slider (e.g. on a touch screen); windows on one computer stay in sync
// Keys:   ← → (or ↑ ↓) step · P save a print · F fullscreen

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
  screen: {
    img: [160, 70, 870, 685], title: [186, 767], desc: [474, 1008],
    dots: [[160, 778], [1019, 778], [440, 1012], [1019, 1012]],
  },
  print: {
    img: [160, 422, 870, 685], title: [186, 1119], desc: [474, 1126],
    dots: [[160, 1130], [440, 1130], [1019, 1130], [687, 1596], [770, 1596], [1019, 1596]],
    logo: [160, 69.66, 870, 54.06],
    band: { x: 160, y: 171, w: 870, cols: 21, rows: 9 },
    number: [745, 1592],      // right edge of the 24-wide box at x 721
    footer: [994, 1592],      // right edge of the 190-wide box at x 804
  },
};
const TITLE = { px: 93, lh: 88, w: 870, alpha: 0.2 };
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

// "1.6 × 10^-9" + " NM" with a raised exponent, on baseline y
function drawSize(c, str, x, y, px) {
  const m = str.match(/^(.*10)\^(-?\d+)$/);
  c.font = font(px);
  if (!m) { c.fillText(str + ' NM', x, y); return; }
  c.fillText(m[1], x, y);
  let w = c.measureText(m[1]).width;
  const e = m[2].replace('-', '−');
  c.font = font(px * 0.58);
  c.fillText(e, x + w + px * 0.04, y - px * 0.36);
  w += px * 0.04 + c.measureText(e).width;
  c.font = font(px);
  c.fillText(' NM', x + w, y);
}

function drawTitle(c, item, x, y, alpha) {
  if (alpha <= 0) return;
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
  const bl = baseline(c, TITLE.px, TITLE.lh);
  c.font = font(TITLE.px);
  c.fillStyle = `rgba(0,0,0,${TITLE.alpha * alpha})`;
  const lines = wrap(c, item.name, TITLE.w);
  lines.forEach((l, k) => c.fillText(l, x, y + k * TITLE.lh + bl));
  drawSize(c, item.size, x, y + lines.length * TITLE.lh + bl, TITLE.px);
}

function drawDesc(c, item, x, y, alpha) {
  const text = DESCRIPTIONS[item.slug];
  if (alpha <= 0 || !text) return;
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
  const bl = baseline(c, DESC.px, DESC.lh);
  c.font = font(DESC.px);
  c.globalAlpha = alpha;
  c.fillStyle = RED;
  wrap(c, text, DESC.w).forEach((l, k) => c.fillText(l, x, y + k * DESC.lh + bl));
  c.globalAlpha = 1;
}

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
  // the old labels hand over to the new ones halfway through
  const aA = 1 - smooth(0.3, 0.5, p), aB = i === N - 1 ? 0 : smooth(0.5, 0.7, p);
  drawTitle(ctx, A, ...L.title, aA);
  drawTitle(ctx, B, ...L.title, aB);
  drawDesc(ctx, A, ...L.desc, aA);
  drawDesc(ctx, B, ...L.desc, aB);
  drawRuler(ctx, mix(A.log, B.log, p));
}

/* ---------- print ---------- */

// the image's colours on the band's grid (the image keeps going upward, mirrored)
function sampleGrid(item, cols, rows) {
  const s = mk();
  s.c.width = cols; s.c.height = rows;
  s.x.imageSmoothingQuality = 'high';
  s.x.drawImage(item.img, ...item.crop, 0, 0, cols, rows);
  return s.x.getImageData(0, 0, cols, rows).data;
}

// dots over the top of the image: grey and solid at the top, taking on the photo's colours on the way down,
// then thinning out and turning see-through as they run into the image
function drawBand(c, item) {
  const { x: X, y: Y, w, cols, rows } = LAYOUT.print.band;
  const P = w / cols;
  const imgTop = LAYOUT.print.img[1];
  const over0 = Math.round((imgTop - Y) / P); // first row over the image (6)
  const gRows = Math.ceil(LAYOUT.print.img[3] / P);
  let g = null;
  try { g = sampleGrid(item, cols, gRows); } catch (e) { g = null; }
  const seed = item.i * 97 + 13;

  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const h1 = hash(col + seed, r), h2 = hash(r + 501, col + seed * 3), h3 = hash(col * 7 + seed, r * 13 + 3);
      const over = r >= over0;
      const gr = over ? r - over0 : over0 - 1 - r; // mirror above the image
      let R = 128, G = 128, B = 128;
      if (g) { const j = (Math.min(gRows - 1, gr) * cols + col) * 4; R = g[j]; G = g[j + 1]; B = g[j + 2]; }
      const lum = (R * 0.299 + G * 0.587 + B * 0.114) / 255;

      // pastel version of the photo colour
      const pr = mix(R, 255, 0.42), pg = mix(G, 255, 0.42), pb = mix(B, 255, 0.42);
      const grey = 150 + 62 * h2 + 20 * (lum - 0.5);

      // how much of the photo's colour has reached this dot: none at the top, ragged, all of it at the image
      const reach = over ? 1 : clamp((r + 1) / over0 + (h1 - 0.5) * 0.7, 0, 1);
      const sat = smooth(0.45, 0.95, reach);
      let fr = mix(grey, pr, sat), fg = mix(grey, pg, sat), fb = mix(grey, pb, sat);
      let d = P * mix(0.93, 0.95 - 0.26 * lum, sat);
      let alpha = 1;

      if (over) {
        const deep = (r - over0 + 1) / (rows - over0); // 1/3, 2/3, 1
        if (h3 < 0.06 + 0.16 * deep) continue;        // thinning out into the photo
        if (h2 < 0.45) { alpha = 0.3 + 0.35 * h1; }   // see-through: the photo shows through
        else { alpha = 0.92 - 0.3 * deep * h1; const gy = 170 + 50 * h3; fr = mix(fr, gy, 0.55); fg = mix(fg, gy, 0.55); fb = mix(fb, gy, 0.55); }
        d = P * (0.9 + 0.05 * h1);
      } else {
        if (h3 < 0.025) continue;                     // a few missing dots
        if (h3 > 0.965) { fr = mix(fr, 250, 0.8); fg = mix(fg, 249, 0.8); fb = mix(fb, 237, 0.8); d = P * 0.74; } // faint ones
      }

      const cx = X + (col + 0.5) * P, cy = Y + (r + 0.5) * P;
      c.globalAlpha = alpha;
      c.fillStyle = `rgb(${fr | 0},${fg | 0},${fb | 0})`;
      c.beginPath();
      c.arc(cx, cy, d / 2, 0, Math.PI * 2);
      c.fill();
      // thin outline on the grey ones
      const edge = (1 - sat) * (over ? 0.5 : 1);
      if (edge > 0.05) {
        c.globalAlpha = alpha * 0.28 * edge;
        c.strokeStyle = '#000';
        c.lineWidth = 0.8;
        c.beginPath();
        c.arc(cx, cy, d / 2 - 0.4, 0, Math.PI * 2);
        c.stroke();
      }
    }
  }
  c.globalAlpha = 1;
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
  drawBand(c, item);
  if (assets.logo) c.drawImage(assets.logo, ...L.logo);

  drawRedDots(c, L.dots);
  drawTitle(c, item, ...L.title, 1);
  drawDesc(c, item, ...L.desc, 1);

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

  if (App.tShown !== lastShown || App.dirty) {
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
