// People — p5.js sketch.
// Tracks people in a webcam feed or a video file (MediaPipe pose landmarker, one silhouette mask per person).
// The picture is replaced by a plain background; every person is drawn as a field of outlined circles, and
// wherever two people's silhouettes overlap the circles explode outwards like the hover effect, then settle.
// Press "S" to download the current frame as an SVG.

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const DET_W = 384; // width of the frame handed to the tracker; smaller is faster

const S = {
  thick: 1.5,
  size: 8,
  density: 1,
  radius: 80,
  chaos: 0.7,
  stretch: 0.5,
  maxpeople: 4,
  touch: 20, // px: people count as overlapping once their outlines come this close
  mirror: true,
  showvid: false,
  seed: 1,
  col: { bg: '#f7f3e8', fill: '#e8402b' },
  ready: false,
  circles: [],
  blasts: [], // overlap zones this frame: {x, y, r}
};
const COLOR_FIELDS = [['bg', 'Background'], ['fill', 'Circles']];

let video = null;
let landmarker = null;
let loadingModel = null;
let det = null, detCtx = null; // small canvas the tracker reads, laid out exactly like the screen
let lastVideoTime = -1;
let lastTs = 0;

/* ---------- p5 ---------- */

function setup() {
  createCanvas(windowWidth, windowHeight);
  buildGui();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  if (S.ready) layout();
}

function draw() {
  const ctx = drawingContext;
  const pd = pixelDensity();
  ctx.setTransform(pd, 0, 0, pd, 0, 0);
  ctx.fillStyle = S.col.bg;
  ctx.fillRect(0, 0, width, height);
  if (!S.ready) return;

  if (S.showvid && video && video.readyState >= 2) {
    ctx.globalAlpha = 0.25;
    drawCover(ctx, width, height);
    ctx.globalAlpha = 1;
  }
  detect();

  ctx.lineWidth = S.thick;
  ctx.strokeStyle = S.col.fill;
  ctx.lineJoin = 'round';
  for (const p of S.circles) {
    stepCircle(p);
    if (p.a < 0.03) continue;
    ctx.globalAlpha = p.a;
    ctx.stroke(new Path2D(circlePathD(p)));
  }
  ctx.globalAlpha = 1;
}

function keyPressed() {
  if (/INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  if (key === 's' || key === 'S') { saveSvg(); return false; }
  if ((key === 'h' || key === 'H') && S.ready) document.getElementById('panel').hidden = !document.getElementById('panel').hidden;
}

/* ---------- sources ---------- */

function setStatus(t) {
  document.getElementById('status').textContent = t;
}

function newVideo() {
  if (video) {
    video.pause();
    if (video.srcObject) video.srcObject.getTracks().forEach((t) => t.stop());
    if (video.src) URL.revokeObjectURL(video.src);
  }
  video = document.createElement('video');
  video.playsInline = true;
  video.muted = true;
  lastVideoTime = -1;
  return video;
}

async function startCamera() {
  begin();
  setStatus('asking for camera…');
  const v = newVideo();
  try {
    v.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: false });
    await v.play();
  } catch (err) {
    setStatus('no camera (' + (err && err.name ? err.name : 'error') + ')');
    return;
  }
  setMirror(true);
  loadTracker();
}

async function startFile(file) {
  begin();
  const v = newVideo();
  v.src = URL.createObjectURL(file);
  v.loop = true;
  try { await v.play(); } catch (err) { setStatus('could not play that video'); return; }
  setMirror(false);
  loadTracker();
}

function setMirror(on) {
  S.mirror = on;
  document.getElementById('mirror').checked = on;
}

function loadTracker() {
  if (landmarker) { setStatus('tracking'); return; }
  if (loadingModel) return;
  setStatus('loading people tracking…');
  loadingModel = (async () => {
    try {
      const { PoseLandmarker, FilesetResolver } = await import(MP + '/vision_bundle.mjs');
      const fileset = await FilesetResolver.forVisionTasks(MP + '/wasm');
      const make = (delegate) => PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL, delegate },
        runningMode: 'VIDEO',
        numPoses: S.maxpeople,
        outputSegmentationMasks: true,
        minPoseDetectionConfidence: 0.4,
        minTrackingConfidence: 0.4,
      });
      // CPU: the GPU path can hand back empty silhouette masks on some machines
      landmarker = await make('CPU');
      setStatus('tracking');
    } catch (err) {
      setStatus('people tracking failed to load');
    }
    loadingModel = null;
  })();
}

/* ---------- layout ---------- */

function begin() {
  if (S.ready) return;
  S.ready = true;
  document.body.classList.remove('empty');
  layout();
}

function layout() {
  det = document.createElement('canvas');
  det.width = DET_W;
  det.height = Math.max(1, Math.round((DET_W * height) / width));
  detCtx = det.getContext('2d', { willReadFrequently: true });
  buildCircles();
}

// Hex grid over the whole window; Density keeps a random share of it.
function buildCircles() {
  if (!S.ready) return;
  const r = S.size, d = r * 2.15, rowH = d * 0.866;
  const rnd = mulberry32(S.seed);
  const out = [];
  for (let j = 0, y = r; y < height; j++, y += rowH) {
    for (let x = r + (j % 2 ? d / 2 : 0); x < width; x += d) {
      if (rnd() > S.density) continue;
      const hx = x + (rnd() - 0.5) * r * 0.3, hy = y + (rnd() - 0.5) * r * 0.3;
      out.push({
        hx, hy, x: hx, y: hy, vx: 0, vy: 0, tx: hx, ty: hy,
        a: 0,     // how visible the circle is (fades in and out with the people)
        cov: 0,   // how many people cover this spot
        hot: false, // on a person, where another person touches or overlaps them
        reach: 0.55 + rnd() * 0.9,
        push: 0.5 + Math.pow(rnd(), 2.5) * 2.5,
        jit: (rnd() - 0.5) * 2.4,
        k: 0.05 + rnd() * 0.13,
        damp: 0.6 + rnd() * 0.25,
        rs: rnd(),
        lag: 0.03 + rnd() * 0.08,
      });
    }
  }
  S.circles = out;
}

// draw the video so it covers the target, mirrored if asked, exactly as the people tracker sees it
function drawCover(ctx, w, h) {
  const vw = video.videoWidth || 1280, vh = video.videoHeight || 720;
  const sc = Math.max(w / vw, h / vh);
  ctx.save();
  if (S.mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
  ctx.drawImage(video, (w - vw * sc) / 2, (h - vh * sc) / 2, vw * sc, vh * sc);
  ctx.restore();
}

/* ---------- tracking ---------- */

function detect() {
  if (!landmarker || !video || video.readyState < 2 || video.currentTime === lastVideoTime) return;
  lastVideoTime = video.currentTime;
  drawCover(detCtx, det.width, det.height);
  const ts = Math.max(lastTs + 1, performance.now());
  lastTs = ts;
  landmarker.detectForVideo(det, ts, (res) => {
    // masks only live inside this callback, so turn them into plain on/off arrays straight away
    const masks = (res.segmentationMasks || []).map((m) => {
      const f = m.getAsFloat32Array();
      const b = new Uint8Array(f.length);
      for (let i = 0; i < f.length; i++) b[i] = f[i] > 0.5 ? 1 : 0;
      const k = Math.round((S.touch * m.width) / width);
      return { w: m.width, h: m.height, b, near: dilate(b, m.width, m.height, k) };
    });
    applyMasks(masks);
    const n = (res.landmarks || []).length;
    setStatus(n ? `tracking ${n} ${n === 1 ? 'person' : 'people'}` : 'tracking: nobody in view');
  });
}

// Mark which circles sit on a person, and which sit where two people meet, then find the overlap zones.
// A person standing in front of another hides part of them, so their silhouettes rarely share pixels;
// "meet" therefore uses each silhouette grown by the Touch distance.
function applyMasks(masks) {
  for (const p of S.circles) {
    let cov = 0, near = 0;
    for (const m of masks) {
      const ix = Math.min(m.w - 1, Math.floor((p.hx / width) * m.w));
      const iy = Math.min(m.h - 1, Math.floor((p.hy / height) * m.h));
      cov += m.b[iy * m.w + ix];
      near += m.near[iy * m.w + ix];
    }
    p.cov = cov;
    p.hot = cov > 0 && near >= 2;
  }
  S.blasts = overlapZones();
}

// Group the circles covered by two or more people into connected patches; each patch becomes a blast.
function overlapZones() {
  const d = S.size * 2.15, cell = d * 1.6;
  const hot = S.circles.filter((p) => p.hot);
  const grid = new Map();
  hot.forEach((p, i) => {
    const k = Math.floor(p.hx / cell) + ',' + Math.floor(p.hy / cell);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  });
  const seen = new Uint8Array(hot.length), zones = [];
  for (let i = 0; i < hot.length; i++) {
    if (seen[i]) continue;
    seen[i] = 1;
    const stack = [i];
    let sx = 0, sy = 0, n = 0;
    while (stack.length) {
      const j = stack.pop(), p = hot[j];
      sx += p.hx; sy += p.hy; n++;
      const gx = Math.floor(p.hx / cell), gy = Math.floor(p.hy / cell);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        for (const k of grid.get(gx + a + ',' + (gy + b)) || []) {
          if (seen[k]) continue;
          const q = hot[k];
          if (Math.hypot(q.hx - p.hx, q.hy - p.hy) <= cell) { seen[k] = 1; stack.push(k); }
        }
      }
    }
    zones.push({ x: sx / n, y: sy / n, r: Math.sqrt(n) * d * 0.6 });
  }
  return zones;
}

// Grow a binary mask by k pixels in every direction (square box, two sliding-window passes).
function dilate(b, w, h, k) {
  if (k <= 0) return b;
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let c = 0;
    for (let x = 0; x < w + k; x++) {
      if (x < w) c += b[y * w + x];
      if (x - 2 * k - 1 >= 0) c -= b[y * w + x - 2 * k - 1];
      const cx = x - k;
      if (cx >= 0 && cx < w) tmp[y * w + cx] = c > 0 ? 1 : 0;
    }
  }
  for (let x = 0; x < w; x++) {
    let c = 0;
    for (let y = 0; y < h + k; y++) {
      if (y < h) c += tmp[y * w + x];
      if (y - 2 * k - 1 >= 0) c -= tmp[(y - 2 * k - 1) * w + x];
      const cy = y - k;
      if (cy >= 0 && cy < h) out[cy * w + x] = c > 0 ? 1 : 0;
    }
  }
  return out;
}

/* ---------- motion ---------- */

function stepCircle(p) {
  p.a += ((p.cov > 0 ? 1 : 0) - p.a) * 0.25;
  let tx = p.hx, ty = p.hy;
  // the nearest overlap zone in reach blows this circle outwards
  let best = null, bd = Infinity;
  for (const z of S.blasts) {
    const d = Math.hypot(p.hx - z.x, p.hy - z.y) - z.r;
    if (d < bd) { bd = d; best = z; }
  }
  if (best) {
    const R = (best.r + S.radius) * p.reach;
    const d = Math.hypot(p.hx - best.x, p.hy - best.y);
    if (d < R) {
      const n = noise(p.hx * 0.012, p.hy * 0.012, frameCount * 0.015);
      const ang = Math.atan2(p.hy - best.y, p.hx - best.x) + (p.jit + (n - 0.5) * 3) * S.chaos;
      const push = 1 + (p.push - 1) * S.chaos;
      const dist = ((R - d) * push + 14 * p.rs * S.chaos) * (0.6 + n * 0.8);
      tx = p.hx + Math.cos(ang) * dist;
      ty = p.hy + Math.sin(ang) * dist;
    }
  }
  p.vx = (p.vx + (tx - p.x) * p.k) * p.damp;
  p.vy = (p.vy + (ty - p.y) * p.k) * p.damp;
  p.x += p.vx;
  p.y += p.vy;
  // a share of the circles (set by Stretch) drag a long tail behind them, the rest stay round
  const lag = p.rs < S.stretch * 0.5 ? p.lag : 0.6;
  p.tx += (p.x - p.tx) * lag;
  p.ty += (p.y - p.ty) * lag;
}

/* ---------- path strings (used for both canvas and SVG export) ---------- */

const f = (n) => Math.round(n * 100) / 100;

function circlePathD(p) {
  const r = S.size;
  const dx = p.x - p.tx, dy = p.y - p.ty, len = Math.hypot(dx, dy);
  if (len < 0.5) {
    return `M${f(p.x - r)} ${f(p.y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
  }
  const nx = (-dy / len) * r, ny = (dx / len) * r;
  const A = [p.tx + nx, p.ty + ny], B = [p.x + nx, p.y + ny], C = [p.x - nx, p.y - ny], D = [p.tx - nx, p.ty - ny];
  // the extra "M..L.." is the line through the middle that appears once a circle stretches
  return `M${f(A[0])} ${f(A[1])}L${f(B[0])} ${f(B[1])}A${r} ${r} 0 0 0 ${f(C[0])} ${f(C[1])}` +
    `L${f(D[0])} ${f(D[1])}A${r} ${r} 0 0 0 ${f(A[0])} ${f(A[1])}Z` +
    (len > r * 0.6 ? `M${f(p.tx)} ${f(p.ty)}L${f(p.x)} ${f(p.y)}` : '');
}

/* ---------- export ---------- */

function saveSvg() {
  if (!S.ready) return;
  const svg = `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<rect width="100%" height="100%" fill="${S.col.bg}"/>` +
    `<g fill="none" stroke="${S.col.fill}" stroke-width="${S.thick}" stroke-linejoin="round">` +
    S.circles.filter((p) => p.a >= 0.03)
      .map((p) => `<path d="${circlePathD(p)}"${p.a < 0.995 ? ` opacity="${f(p.a)}"` : ''}/>`).join('') +
    '</g></svg>';
  deliverSvg(`people-${Date.now()}.svg`, svg);
}

// Inside Claude's artifact viewer plain downloads are blocked, so use its downloads capability when present.
async function deliverSvg(filename, svg) {
  try {
    const dl = window.claude && (await window.claude.use('downloads'));
    if (dl) {
      await dl.save({ filename, data: svg });
      return;
    }
  } catch (err) {
    if (err && err.code === 'declined') return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------- GUI ---------- */

function buildGui() {
  const $ = (id) => document.getElementById(id);
  const fileInput = (id) => $(id).addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) startFile(file);
    e.target.value = '';
    e.target.blur();
  });

  $('cam0').addEventListener('click', startCamera);
  $('cam').addEventListener('click', (e) => { startCamera(); e.target.blur(); });
  fileInput('vid0');
  fileInput('vid');
  $('mirror').addEventListener('change', (e) => { S.mirror = e.target.checked; });
  $('showvid').addEventListener('change', (e) => { S.showvid = e.target.checked; });
  $('save').addEventListener('click', (e) => { saveSvg(); e.target.blur(); });

  const slider = (id, key, onChange) => {
    const el = $(id), out = el.parentElement.querySelector('output');
    const sync = () => { S[key] = +el.value; out.textContent = el.value; };
    el.addEventListener('input', () => { sync(); if (onChange) onChange(); });
    sync();
  };
  slider('thick', 'thick');
  slider('size', 'size', buildCircles);
  slider('density', 'density', buildCircles);
  slider('radius', 'radius');
  slider('chaos', 'chaos');
  slider('stretch', 'stretch');
  slider('touch', 'touch');
  slider('maxpeople', 'maxpeople', () => { if (landmarker) landmarker.setOptions({ numPoses: S.maxpeople }); });

  const box = $('colors');
  for (const [key, label] of COLOR_FIELDS) {
    const row = document.createElement('div');
    row.className = 'color';
    const val = S.col[key];
    row.innerHTML = `<span>${label}</span><input type="color" value="${val}"><input type="text" value="${val}" maxlength="7" spellcheck="false">`;
    const [picker, text] = row.querySelectorAll('input');
    const apply = (hex) => { S.col[key] = hex; picker.value = hex; text.value = hex; };
    picker.addEventListener('input', () => apply(picker.value));
    text.addEventListener('input', () => {
      let t = text.value.trim();
      if (t && t[0] !== '#') t = '#' + t;
      if (/^#[0-9a-fA-F]{6}$/.test(t)) apply(t.toLowerCase());
    });
    box.appendChild(row);
  }
}

/* ---------- utils ---------- */

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
