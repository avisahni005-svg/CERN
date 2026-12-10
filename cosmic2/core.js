// The Cosmic Scale, version 2: what both screens share.
//
//   Screen 1 (the laptop window, sent over Syphon)   Figma 1.1 – 1.6
//   Screen 2 (the iPad, full screen, with its camera) Figma 2.1 – 2.7
//
// Everything is drawn on a canvas in Figma's coordinates (1680 × 1289), scaled to fit the window; the
// background fills the rest of the window, so the laptop window can be any size.

'use strict';

const W = 1680, H = 1289;
const CREAM = '#faf9ed', RED = '#ff0000', BLACK = '#000000';
const FONT = '"Akkurat Mono", "IBM Plex Mono", ui-monospace, Menlo, monospace';
const IMAGE_DIR = 'images/';

const font = (px, italic) => `${italic ? 'italic ' : ''}${px}px ${FONT}`;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (p) => p * p * (3 - 2 * p);
const easeIO = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const easeOut = (p) => 1 - Math.pow(1 - p, 3);
const smooth = (a, b, x) => ease(clamp((x - a) / (b - a), 0, 1));
const mix = (a, b, k) => a + (b - a) * k;
const mixRect = (a, b, k) => a.map((v, i) => mix(v, b[i], k));
// a glide that starts briskly and settles without a bump (critically damped)
const GLIDE_W = 7, GLIDE_N = 1 - (1 + GLIDE_W) * Math.exp(-GLIDE_W);
const glide = (p) => (p <= 0 ? 0 : p >= 1 ? 1 : (1 - (1 + GLIDE_W * p) * Math.exp(-GLIDE_W * p)) / GLIDE_N);
// frame-rate independent smoothing towards a target
const follow = (v, target, rate, dt) => v + (target - v) * (1 - Math.exp(-rate * dt));
const hash = (x, y) => {
  let h = (x | 0) * 374761393 + (y | 0) * 668265263;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const PARAMS = new URLSearchParams(location.search);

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
const START_INDEX = BY_SLUG.get('platelet').i; // where the scale starts, as in the design

// how each object reads inside a sentence ("Whether it is an ant or a platelet, …")
const PHRASE = {
  'higgs-boson': 'a Higgs boson', 'dna-helix': 'a DNA helix', 'ibm-quantum-corral': 'an IBM quantum corral',
  'hiv': 'an HIV particle', 'bacteriophage-t4': 'a T4 bacteriophage', 'statue-of-liberty': 'the Statue of Liberty',
  'great-pyramid-of-giza': 'the Great Pyramid of Giza', 'eiffel-tower': 'the Eiffel Tower', 'burj-khalifa': 'the Burj Khalifa',
  'golden-gate-bridge': 'the Golden Gate Bridge', 'mount-everest': 'Mount Everest', 'grand-canyon': 'the Grand Canyon',
  'great-barrier-reef': 'the Great Barrier Reef', 'the-moon': 'the Moon', 'asia': 'Asia', 'earth': 'the Earth',
  'jupiter': 'Jupiter', 'saturn-rings': 'Saturn’s rings', 'the-sun': 'the Sun', 'betelgeuse': 'Betelgeuse',
  'm87-black-hole': 'the M87* black hole', 'pillars-of-creation': 'the Pillars of Creation', 'orion-nebula': 'the Orion Nebula',
  'large-magellanic-cloud': 'the Large Magellanic Cloud', 'andromeda-galaxy': 'the Andromeda galaxy',
  'coma-cluster': 'the Coma cluster of galaxies',
};
function phrase(item) {
  if (PHRASE[item.slug]) return PHRASE[item.slug];
  const name = item.name.toLowerCase();
  return (/^[aeiou]/.test(name) ? 'an ' : 'a ') + name;
}

// a postcard: the two objects, smaller first
function pairOf(rec) {
  const x = BY_SLUG.get(rec.a), y = BY_SLUG.get(rec.b);
  if (!x || !y) return null;
  return x.value <= y.value ? [x, y] : [y, x];
}
// big ÷ small, as printed: 1:2000, 1:2.5, 1:4.2 × 10^12
function ratioText(small, big) {
  const r = big.value / small.value;
  if (r < 10) return '1:' + String(+r.toFixed(1));
  if (r < 1e6) return '1:' + String(Math.round(+r.toPrecision(3)));
  const e = Math.floor(Math.log10(r));
  let m = +(r / Math.pow(10, e)).toFixed(1);
  if (m >= 10) return '1:1.0 × 10^' + (e + 1);
  return '1:' + m.toFixed(1) + ' × 10^' + e;
}
// Figma 2.4, with "an ant or a platelet" swapped for the two chosen (bigger first, as in the design)
const CARD_TEXT = ['Physics starts with comparison. ', 'The Cosmic Scale', ' measures everything from the Higgs boson to galaxy clusters in one unit. Whether it is ', '', ' or ', '', ', everything is made of the particles CERN studies. Measuring against prediction shows scientists where to look next. Look within to go beyond.'];
function cardParagraph(small, big) {
  const parts = CARD_TEXT.slice();
  parts[3] = phrase(big);
  parts[5] = phrase(small);
  const text = parts.join('');
  const i0 = parts[0].length;
  return { text, italic: [i0, i0 + parts[1].length] }; // "The Cosmic Scale" is set in italic
}

/* ---------- pictures ---------- */

function loadImage(src) {
  return new Promise((resolve) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => (im.decode ? im.decode().catch(() => {}) : Promise.resolve()).then(() => resolve(im));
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
// all of them, nearest the start first
function loadAll(from = START_INDEX) {
  ITEMS.slice().sort((a, b) => Math.abs(a.i - from) - Math.abs(b.i - from)).forEach(loadItem);
}
function cropOf(item, aspect) {
  item.crops = item.crops || {};
  const key = aspect.toFixed(3);
  if (!item.crops[key]) item.crops[key] = cover(item.img.naturalWidth || item.img.width, item.img.naturalHeight || item.img.height, aspect);
  return item.crops[key];
}
function drawItemImage(c, item, x, y, w, h) {
  if (w < 0.5 || h < 0.5 || !item) return;
  if (item.img) c.drawImage(item.img, ...cropOf(item, w / h), x, y, w, h);
}
// plain black: a picture grows out of it the first time it shows
const VOID = (() => {
  const cv = document.createElement('canvas');
  cv.width = 32; cv.height = 17;
  const c = cv.getContext('2d');
  c.fillStyle = '#000';
  c.fillRect(0, 0, 32, 17);
  return { slug: 'void', img: cv };
})();

/* ---------- text ---------- */

const baselines = {};
// from the top of a line box to its baseline, the way Figma centres glyphs in a line height
function baseline(c, px, lh) {
  const key = px + '/' + lh + '/' + fontGen;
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
// noWidow: no paragraph ends on a line of one word. It breaks a little narrower until the last line has two
// (no more lines than before), or else brings the word before down with it
function wrap(c, text, maxW, noWidow = false) {
  const fill = (words, w) => {
    const out = [];
    let line = '';
    words.forEach((wd) => {
      const test = line ? line + ' ' + wd : wd;
      if (line && c.measureText(test).width > w) { out.push(line); line = wd; } else line = test;
    });
    out.push(line);
    return out;
  };
  const lonely = (ls) => ls.length > 1 && !ls[ls.length - 1].includes(' ');
  const lines = [];
  text.split('\n').forEach((para) => {
    const words = para.split(' ');
    let ls = fill(words, maxW);
    if (noWidow && lonely(ls)) {
      for (let w = maxW - 3; w > maxW * 0.55; w -= 3) {
        const t = fill(words, w);
        if (t.length > ls.length) break;
        if (!lonely(t)) { ls = t; break; }
      }
      if (lonely(ls)) {
        const prev = ls[ls.length - 2], k = prev.lastIndexOf(' ');
        const down = prev.slice(k + 1) + ' ' + ls[ls.length - 1];
        if (k > 0 && c.measureText(down).width <= maxW) ls.splice(ls.length - 2, 2, prev.slice(0, k), down);
      }
    }
    lines.push(...ls);
  });
  return lines;
}

/* Text is laid out as character cells (a monospace face), so it can roll each character through other
   letters before it lands, sweeping left to right like ticker tape. */

const SPEED = {
  title: { c: 0.032, r: 0.075 },
  desc: { c: 0.011, r: 0.03 },
  label: { c: 0.022, r: 0.05 },
  out: { c: 0.012, r: 0.03 },
};
const ROLL = 0.26; // how long each character rolls before it lands

function pushCells(c, cells, str, x, y, px, r, c0, extra) {
  c.font = font(px);
  for (let k = 0; k < str.length; k++) {
    cells.push({ ch: str[k], x: x + c.measureText(str.slice(0, k)).width, y, px, r, c: c0 + k, ...extra });
  }
  return x + c.measureText(str).width;
}
// "1.6 × 10^-9" (+ suffix), the exponent raised and smaller
function powCells(c, cells, str, x, y, px, r, c0, suffix = '') {
  const m = str.match(/^(.*10)\^(-?\d+)$/);
  if (!m) return pushCells(c, cells, str + suffix, x, y, px, r, c0);
  let cx = pushCells(c, cells, m[1], x, y, px, r, c0);
  const e = m[2].replace('-', '−');
  cx = pushCells(c, cells, e, cx + px * 0.04, y - px * 0.36, px * 0.58, r, c0 + m[1].length);
  return suffix ? pushCells(c, cells, suffix, cx, y, px, r, c0 + m[1].length + e.length) : cx;
}
function cellsWidth(c, cells) {
  let w = 0;
  cells.forEach((cell) => { c.font = font(cell.px); w = Math.max(w, cell.x + c.measureText(cell.ch).width); });
  return w;
}
const TITLE_LH = 88 / 93;
// name, then size: as big as fits the box, up to maxPx
function titleCells(c, item, x, y, box, maxPx) {
  for (let px = maxPx; px >= 8; px -= px > 20 ? 1 : 0.5) {
    const lh = px * TITLE_LH;
    c.font = font(px);
    const lines = wrap(c, (typeof TITLE_LINES !== 'undefined' && TITLE_LINES[item.slug]) || item.name, box.w);
    c.font = font(px);
    const sizeLine = [];
    powCells(c, sizeLine, item.size, 0, 0, px, 0, 0, ' NM');
    const wide = lines.some((l) => c.measureText(l).width > box.w) || cellsWidth(c, sizeLine) > box.w;
    if (wide || (lines.length + 1) * lh > box.h) continue;
    const bl = baseline(c, px, lh);
    const cells = [];
    lines.forEach((l, r) => pushCells(c, cells, l, x, y + r * lh + bl, px, r, 0));
    powCells(c, cells, item.size, x, y + lines.length * lh + bl, px, lines.length, 0, ' NM');
    return { cells, px, lh, h: (lines.length + 1) * lh };
  }
  return { cells: [], px: 8, lh: 8, h: 0 };
}
function textCells(c, text, x, y, w, px, lh, italic) {
  const bl = baseline(c, px, lh);
  c.font = font(px);
  const cells = [];
  let at = 0;
  wrap(c, text, w, true).forEach((l, r) => {
    const cy = y + r * lh + bl;
    c.font = font(px);
    for (let k = 0; k < l.length; k++) {
      const i = at + k;
      cells.push({ ch: l[k], x: x + c.measureText(l.slice(0, k)).width, y: cy, px, r, c: k, it: !!italic && i >= italic[0] && i < italic[1] });
    }
    at += l.length + 1;
  });
  return { cells, h: cells.length ? (cells[cells.length - 1].r + 1) * lh : 0 };
}
// the same text laid out again (only the characters are compared when a tape rolls one into the other)
function lineCells(c, str, cx, by, px, align = 'center') {
  c.font = font(px);
  const w = c.measureText(str).width;
  const x = align === 'center' ? cx - w / 2 : align === 'right' ? cx - w : cx;
  const cells = [];
  pushCells(c, cells, str, x, by, px, 0, 0);
  return cells;
}

function drawCell(c, cell, ch) {
  if (ch === ' ') return;
  const f = cell.it ? 'i' + cell.px : cell.px;
  if (c._f !== f) { c.font = font(cell.px, cell.it); c._f = f; }
  c.fillText(ch, cell.x, cell.y);
}
function drawCells(c, cells, color) {
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
  c.fillStyle = color;
  c._f = null;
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
// a tape rolls the characters of `from` over into those of `to`, starting `delay` seconds after `now`
function makeTape(to, from, speed, now = performance.now(), delay = 0) {
  const tape = { to, from: from || [], speed, seed: (Math.random() * 1e6) | 0, t0: now + delay * 1000, end: 0 };
  const key = (cell) => cell.r * 1000 + cell.c;
  tape.toMap = new Map(to.map((cell) => [key(cell), cell]));
  tape.delay = (cell) => 0.05 + cell.c * speed.c + cell.r * speed.r + hash(key(cell), tape.seed) * 0.12;
  tape.key = key;
  [...to, ...tape.from].forEach((cell) => { tape.end = Math.max(tape.end, tape.delay(cell)); });
  return tape;
}
function drawTape(c, tape, now, color) {
  if (!tape) return;
  const el = (now - tape.t0) / 1000;
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
  c.fillStyle = color;
  c._f = null;
  if (el > tape.end + 0.02) { tape.to.forEach((cell) => drawCell(c, cell, cell.ch)); return; }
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

/* Texts on a screen by name: setting one rolls the old characters into the new ones; clearing rolls
   them away; rolling one again (the ticker tape every few seconds) rolls each character in place. */
class Texts {
  constructor() { this.m = new Map(); }
  set(key, cells, color, speed = SPEED.title, delay = 0, now = performance.now()) {
    const t = this.m.get(key);
    if (t && !t.out && same(t.tape.to, cells)) { t.color = color; return; }
    const from = t ? (tapeDone(t.tape, now) ? t.tape.to : t.tape.to.length ? t.tape.to : t.tape.from) : [];
    this.m.set(key, { tape: makeTape(cells, t ? from : [], speed, now, delay), color, out: false, dx: t ? t.dx : 0, dy: t ? t.dy : 0 });
  }
  clear(key, now = performance.now(), speed = SPEED.out) {
    const t = this.m.get(key);
    if (!t || t.out) return;
    t.tape = makeTape([], t.tape.to, speed, now);
    t.out = true;
  }
  clearAll(now, except = []) { this.m.forEach((t, k) => { if (!except.includes(k)) this.clear(k, now); }); }
  roll(key, now = performance.now(), speed = SPEED.title) {
    const t = this.m.get(key);
    if (!t || t.out || !tapeDone(t.tape, now)) return;
    t.tape = makeTape(t.tape.to, t.tape.to, speed, now);
  }
  has(key) { const t = this.m.get(key); return !!t && !t.out; }
  draw(c, now, alpha = 1) {
    this.m.forEach((t, k) => {
      if (t.out && tapeDone(t.tape, now)) { this.m.delete(k); return; }
      c.globalAlpha = alpha * (t.alpha ?? 1);
      if (t.dx || t.dy) { c.save(); c.translate(t.dx || 0, t.dy || 0); drawTape(c, t.tape, now, t.color); c.restore(); }
      else drawTape(c, t.tape, now, t.color);
    });
    c.globalAlpha = 1;
  }
}
function same(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].ch !== b[i].ch || Math.abs(a[i].x - b[i].x) > 0.5 || Math.abs(a[i].y - b[i].y) > 0.5 || a[i].px !== b[i].px) return false;
  }
  return true;
}

/* ---------- red dots that move, split and join ---------- */

class Dots {
  constructor() { this.list = []; }
  // each new place takes the nearest dot near enough; a place left over splits off the nearest dot, a dot
  // left over joins the nearest place and fades
  set(targets, opts = {}) {
    const live = this.list.filter((d) => !d.dying);
    const pairs = [];
    live.forEach((d, i) => targets.forEach(([x, y], j) => pairs.push([Math.hypot(d.tx - x, d.ty - y), i, j])));
    pairs.sort((a, b) => a[0] - b[0]);
    const dotOf = new Map(), placeOf = new Map();
    pairs.forEach(([dist, i, j]) => {
      if (dist > (opts.reach || 520) || dotOf.has(i) || placeOf.has(j)) return;
      dotOf.set(i, j); placeOf.set(j, i);
    });
    const taken = [];
    targets.forEach(([x, y], j) => {
      if (placeOf.has(j)) { const d = live[placeOf.get(j)]; d.tx = x; d.ty = y; d.ta = 1; taken.push(d); return; }
      let near = null, bd = Infinity;
      live.forEach((d) => { const dd = Math.hypot(d.x - x, d.y - y); if (dd < bd) { bd = dd; near = d; } });
      const d = near && !opts.fresh && bd < 700
        ? { x: near.x, y: near.y, a: near.a, tx: x, ty: y, ta: 1 }
        : { x, y, a: 0, tx: x, ty: y, ta: 1 };
      this.list.push(d);
      taken.push(d);
    });
    live.forEach((d, i) => {
      if (dotOf.has(i)) return;
      let best = null, bd = Infinity;
      taken.forEach((t) => { const dd = Math.hypot(t.tx - d.x, t.ty - d.y); if (dd < bd) { bd = dd; best = t; } });
      if (best && !opts.fade && bd < 700) { d.tx = best.tx; d.ty = best.ty; }
      d.ta = 0;
      d.dying = true;
    });
  }
  clear() { this.list.forEach((d) => { d.ta = 0; d.dying = true; }); }
  step(dt, rate = 5.5) {
    this.list.forEach((d) => {
      d.x = follow(d.x, d.tx, rate, dt);
      d.y = follow(d.y, d.ty, rate, dt);
      d.a = follow(d.a, d.ta, d.ta > d.a ? 6 : 4.5, dt);
    });
    this.list = this.list.filter((d) => !(d.dying && d.a < 0.01));
  }
  draw(c, alpha = 1) {
    c.fillStyle = RED;
    this.list.forEach((d) => {
      if (d.a < 0.005) return;
      c.globalAlpha = d.a * alpha;
      c.beginPath();
      c.arc(d.x, d.y, 5.5, 0, Math.PI * 2);
      c.fill();
    });
    c.globalAlpha = 1;
  }
}

/* ---------- the ruler across the top (Figma 1.3, 1.4) ---------- */

// a thin axis, a tick at every power of ten, a longer one with its label every five, a tiny tick at each
// object, a brighter one at the objects already chosen, and the red marker where the scale is now
const TL = {
  x0: 66, x1: 1606, y: 71.7, xAt: (L) => 212.99 + 36.655 * (L + 5), line: [60, 94],
  axis: 'rgb(120,120,117)', decade: 'rgb(126,126,122)', major: 'rgb(121,121,118)', label: 'rgb(112,112,109)',
  labelPx: 13, supPx: 8, labelEnd: 62.5,
};
// p: how much of it has drawn in, from the left (0 → 1)
function drawRuler(c, L, chosen, p = 1, markerA = 1) {
  if (p <= 0) return;
  const y = TL.y, xr = mix(TL.x0, TL.x1, ease(p));
  c.save();
  c.beginPath();
  c.rect(0, 0, xr + 2, 120);
  c.clip();
  c.fillStyle = TL.axis;
  c.fillRect(TL.x0, y - 0.5, TL.x1 - TL.x0, 1);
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
  chosen.forEach((it) => c.fillRect(TL.xAt(it.log) - 1, y - 9, 2, 18));
  // the labels stand on end, reading downwards, ending just above the axis
  c.fillStyle = TL.label;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  for (let n = -5; n <= 30; n += 5) {
    const e = String(n).replace('-', '−');
    c.font = font(TL.labelPx);
    const wBase = c.measureText('10').width;
    c.font = font(TL.supPx);
    const wSup = c.measureText(e).width;
    c.font = font(TL.labelPx);
    c.save();
    c.translate(TL.xAt(n), TL.labelEnd - (wBase + 1 + wSup));
    c.rotate(Math.PI / 2);
    c.fillText('10', 0, 0);
    c.font = font(TL.supPx);
    c.fillText(e, wBase + 1, -TL.labelPx * 0.32);
    c.restore();
  }
  c.textBaseline = 'alphabetic';
  c.restore();
  if (markerA > 0 && p > 0.5) {
    const x = clamp(TL.xAt(L), TL.x0, TL.x1);
    c.globalAlpha = markerA * smooth(0.5, 1, p);
    c.fillStyle = RED;
    c.fillRect(x - 1, TL.line[0], 2, TL.line[1] - TL.line[0]);
    c.globalAlpha = 1;
  }
}

/* ---------- one picture turning into another in halftone dots ---------- */

const mk = () => { const c = document.createElement('canvas'); return { c, x: c.getContext('2d', { willReadFrequently: true }) }; };
const buf = { a: mk(), b: mk(), full: mk() };
let pixelsOk = true;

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
  const o = merge.o && merge.o.length === cols * rows * 4 ? merge.o : (merge.o = new Uint8ClampedArray(cols * rows * 4));

  const hx = cols / 2, hy = rows / 2;
  const rag = 0.4 * (1 - p);
  const fill = 0.25 + p * 1.5;
  for (let y = 0; y < rows; y++) {
    const ny = Math.floor(((y + 0.5) / rows) * 60);
    const dy = Math.abs(y + 0.5 - hy) / (hy * s);
    for (let x = 0; x < cols; x++) {
      const i = (y * cols + x) * 4;
      const nx = Math.floor(((x + 0.5) / cols) * 76);
      const d = Math.max(Math.abs(x + 0.5 - hx) / (hx * s), dy);
      const useB = db[i + 3] > 128 && d < 1.0001 - rag * hash(nx, ny) && hash(ny + 911, nx + 37) < fill;
      const src = useB ? db : da;
      o[i] = src[i]; o[i + 1] = src[i + 1]; o[i + 2] = src[i + 2]; o[i + 3] = 255;
    }
  }
  halftone(c, o, cols, rows, pw / cols, ph / rows, pw, ph, fx, fy, fw, fh);
}
// each cell becomes a round dot of its colour on black, brighter = bigger; while cells are a couple of
// pixels wide a pixel layer underneath keeps the picture solid
function halftone(c, cells, cols, rows, bx, by, pw, ph, fx, fy, fw, fh) {
  const n = cols * rows;
  const cell = Math.min(bx, by);
  const maxR = Math.max(0.5, cell / 2 - 0.3);
  const rad = halftone.rad && halftone.rad.length >= n ? halftone.rad : (halftone.rad = new Float32Array(n));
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
      o[i] = cells[j] * m; o[i + 1] = cells[j + 1] * m; o[i + 2] = cells[j + 2] * m; o[i + 3] = 255;
    }
  }
  f.x.putImageData(f.img, 0, 0);
  c.drawImage(f.c, fx, fy, fw, fh);
}
// k: real pixels per design pixel (the halftone is worked out at most at the design's size)
function drawMerge(c, A, B, p, rect, k) {
  const [x, y, w, h] = rect;
  if (!A || !A.img) A = VOID;
  if (!B || !B.img) { drawItemImage(c, A, x, y, w, h); return; }
  if (p < 0.015 || A === B) { drawItemImage(c, A, x, y, w, h); return; }
  if (p > 0.985) { drawItemImage(c, B, x, y, w, h); return; }
  if (pixelsOk) {
    try { merge(c, A, B, p, x, y, w, h, Math.min(k, 1)); return; } catch (e) { pixelsOk = false; }
  }
  drawItemImage(c, A, x, y, w, h);
  c.globalAlpha *= ease(p);
  drawItemImage(c, B, x, y, w, h);
  c.globalAlpha = 1;
}

/* ---------- the postcard (Figma 2.4 front, 2.5 back): 714 × 1071, a 4 × 6 in card ---------- */

const CARD = {
  w: 714, h: 1071,
  logo: [48, 38, 245, 26],
  head: { right: 666, top: 45, px: 19, lh: 23, text: 'THE COSMIC SCALE' },
  title: { x: 41, y: 102, w: 625, px: 44.5, lh: 40.5, maxH: 236 },
  text: { x: 229, y: 351, w: 437, px: 16, lh: 19 },
  line: { x0: 48, x1: 666, y: 536 },
  date: { x: 48, y: 562, px: 16, lh: 19 },
  split: 536, // the back: the smaller object above, the bigger one below
};
const assets = { logo: null };
function loadAssets() {
  const src = (window.ASSET_DATA && window.ASSET_DATA.logo) || 'assets/cern-logo.svg';
  return loadImage(src).then((im) => { assets.logo = im; });
}
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const z2 = (n) => String(n).padStart(2, '0');
function dateText(t) {
  const d = new Date(t || Date.now());
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} · ${z2(d.getHours())}:${z2(d.getMinutes())}`;
}

// "PLATELET:ANT" over "1:2000": as big as fits, the names breaking between words
function cardTitleCells(c, small, big) {
  const T = CARD.title;
  const words = small.name.split(' ');
  words[words.length - 1] += ':';
  big.name.split(' ').forEach((w) => words.push(w));
  const ratio = ratioText(small, big);
  for (let px = T.px; px >= 18; px -= 0.5) {
    const lh = px * (T.lh / T.px);
    c.font = font(px);
    const lines = [];
    let line = '';
    words.forEach((w) => {
      const glue = line && !line.endsWith(':') ? ' ' : '';
      const test = line + glue + w;
      if (line && c.measureText(test).width > T.w) { lines.push(line); line = w; } else line = test;
    });
    lines.push(line);
    const rc = [];
    powCells(c, rc, ratio, 0, 0, px, 0, 0);
    if (lines.some((l) => c.measureText(l).width > T.w) || cellsWidth(c, rc) > T.w || (lines.length + 1) * lh > T.maxH) continue;
    const bl = baseline(c, px, lh);
    const cells = [];
    lines.forEach((l, r) => pushCells(c, cells, l, T.x, T.y + r * lh + bl, px, r, 0));
    powCells(c, cells, ratio, T.x, T.y + lines.length * lh + bl, px, lines.length, 0);
    return cells;
  }
  return [];
}

function drawCardFront(c, rec) {
  const pair = pairOf(rec);
  c.fillStyle = BLACK;
  c.fillRect(0, 0, CARD.w, CARD.h);
  if (assets.logo) c.drawImage(assets.logo, ...CARD.logo);
  const Hd = CARD.head;
  c.font = font(Hd.px);
  c.fillStyle = CREAM;
  c.textAlign = 'right';
  c.textBaseline = 'alphabetic';
  c.fillText(Hd.text, Hd.right, Hd.top + baseline(c, Hd.px, Hd.lh));
  c.textAlign = 'left';
  if (!pair) return;
  const [small, big] = pair;
  drawCells(c, cardTitleCells(c, small, big), CREAM);
  const P = cardParagraph(small, big), T = CARD.text;
  drawCells(c, textCells(c, P.text, T.x, T.y, T.w, T.px, T.lh, P.italic).cells, RED);
  c.fillStyle = CREAM;
  c.fillRect(CARD.line.x0, CARD.line.y - 2, CARD.line.x1 - CARD.line.x0, 2);
  const D = CARD.date;
  c.font = font(D.px);
  c.fillStyle = 'rgba(250,249,237,0.75)';
  c.fillText(dateText(rec.time), D.x, D.y + baseline(c, D.px, D.lh));
}
function drawCardBack(c, rec) {
  const pair = pairOf(rec);
  c.fillStyle = BLACK;
  c.fillRect(0, 0, CARD.w, CARD.h);
  if (!pair) return;
  drawItemImage(c, pair[0], 0, 0, CARD.w, CARD.split);
  drawItemImage(c, pair[1], 0, CARD.split, CARD.w, CARD.h - CARD.split);
}
// both faces drawn once, at a height, into canvases (ready once the pictures are in)
function cardFaces(rec, h) {
  const pair = pairOf(rec) || [];
  return Promise.all([loadAssetsOnce(), ...pair.map(loadItem)]).then(() => {
    const r = h / CARD.h;
    const make = (fn) => {
      const cv = document.createElement('canvas');
      cv.width = Math.round(CARD.w * r);
      cv.height = Math.round(h);
      const k = cv.getContext('2d');
      k.setTransform(r, 0, 0, r, 0, 0);
      fn(k, rec);
      return cv;
    };
    return { front: make(drawCardFront), back: make(drawCardBack) };
  });
}
let assetsP = null;
const loadAssetsOnce = () => assetsP || (assetsP = loadAssets());

/* ---------- the font ---------- */

// the licensed font is not in the repository: fonts/AkkuratMonoLL-Regular.otf if it is there (the Mac app),
// or sent over by the laptop; IBM Plex Mono until then
let fontGen = 0;
const fontListeners = [];
function useFont(buffer) {
  try {
    const face = new FontFace('Akkurat Mono', buffer, { weight: '400' });
    return face.load().then((f) => {
      document.fonts.add(f);
      fontGen++;
      fontListeners.forEach((fn) => fn());
      return true;
    }).catch(() => false);
  } catch (e) { return Promise.resolve(false); }
}
const onFont = (fn) => fontListeners.push(fn);

/* ---------- a canvas that fills its box, drawn in Figma coordinates ---------- */

class Stage {
  constructor(canvas) {
    this.cv = canvas;
    this.c = canvas.getContext('2d', { alpha: false });
    this.k = 1; this.ox = 0; this.oy = 0; this.cw = 1; this.ch = 1; this.dpr = 1;
    this.resize();
  }
  resize() {
    const r = this.cv.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, r.width), ch = Math.max(1, r.height);
    const pw = Math.round(cw * dpr), ph = Math.round(ch * dpr);
    if (this.cv.width !== pw || this.cv.height !== ph) { this.cv.width = pw; this.cv.height = ph; }
    this.dpr = dpr; this.cw = cw; this.ch = ch;
    this.k = Math.min(cw / W, ch / H);
    this.ox = (cw - W * this.k) / 2;
    this.oy = (ch - H * this.k) / 2;
    this.px = this.k * dpr; // real pixels per design pixel
    // what is visible, in design coordinates (wider or taller than the design when the window is)
    this.view = { x0: -this.ox / this.k, y0: -this.oy / this.k, x1: (cw - this.ox) / this.k, y1: (ch - this.oy) / this.k };
  }
  begin(bg) {
    const c = this.c;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.fillStyle = bg;
    c.fillRect(0, 0, this.cv.width, this.cv.height);
    c.setTransform(this.px, 0, 0, this.px, this.ox * this.dpr, this.oy * this.dpr);
    return c;
  }
  // a point on the page (CSS pixels, relative to the canvas) → design coordinates
  toDesign(x, y) { return [(x - this.ox) / this.k, (y - this.oy) / this.k]; }
}

const rgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const mixColor = (a, b, k) => { const A = rgb(a), B = rgb(b); return `rgb(${A.map((v, i) => Math.round(mix(v, B[i], k))).join(',')})`; };

// a pinch being held: a faint ring, and a red one going round as it fills (p: 0 → 1)
function drawHold(c, x, y, p, a = 1, r = 34) {
  c.globalAlpha = 0.45 * a;
  c.strokeStyle = CREAM;
  c.lineWidth = 3;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.stroke();
  c.globalAlpha = a;
  c.strokeStyle = RED;
  c.lineWidth = 6;
  c.lineCap = 'round';
  c.beginPath();
  c.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.001, p));
  c.stroke();
  c.lineCap = 'butt';
}
