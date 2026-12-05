// People — p5.js sketch.
// Tracks people in a webcam feed or a video file (MediaPipe pose landmarker, one silhouette per person).
// The picture is replaced by a plain background; every person is drawn as a field of outlined circles, and
// wherever two people overlap or touch the circles explode outwards like the hover effect, then settle.
//   - The explosion grows with the overlap: a hand brushing someone gives a small pop, two bodies pressed
//     together blow a big hole.
//   - If people stay overlapped for a moment the circles there go into a frenzy: they swirl around the
//     overlap, jitter and stretch until the people move apart again.
// Tracking runs in a background worker (GPU when the machine allows it), the newest video frame is sent the
// moment the worker is free, and the drawing never waits for it.
// Press "S" to download the current frame as an SVG, "H" to hide the panel.

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const DET_W = 384; // width of the frame handed to the tracker; smaller is faster

const S = {
  thick: 1.5,
  size: 8,
  density: 1,
  radius: 120,      // px: how far a large overlap blows the circles (small overlaps blow less)
  chaos: 0.7,
  stretch: 0.5,
  maxpeople: 4,
  touch: 20,        // px: people count as overlapping once their outlines come this close
  frenzy: 1,        // how wild the circles get when people stay overlapped
  frenzyAfter: 1.2, // s of overlap before the frenzy starts
  mirror: true,
  showvid: false,
  seed: 1,
  col: { bg: '#f7f3e8', fill: '#e8402b' },
  ready: false,
  circles: [],
  zones: [], // overlap zones, followed from frame to frame (see updateZones)
};
const COLOR_FIELDS = [['bg', 'Background'], ['fill', 'Circles']];
const TAU = Math.PI * 2, HALF = Math.PI / 2;

let video = null;
let det = null, detCtx = null; // small canvas the tracker reads, laid out exactly like the screen
let lastVideoTime = -1, freshFrame = false;
let lastTs = 0;
let clock = 0; // seconds of animation

/* ---------- tracker (runs in a worker) ---------- */

// The tracking code, as text, so it can run in a worker or (if a worker can't load it) on the page.
// It expects LIB (a promise of the MediaPipe library) and postMessage in scope and defines handle(event).
// For each frame it sends back:
//   pres:  how strongly someone is at each pixel of the small frame (0-255, soft edges)
//   n:     how many people it found (ghosts, below, not included)
//   zones: patches where two people overlap or touch, with their centre and area (as fractions of the frame)
const TRACKER_CORE = `
let lm = null, lm2 = null, fileset = null, delegate = 'GPU', maxPeople = 4, emptyRuns = 0;
// lm follows people from frame to frame; lm2 takes a second look when someone goes missing
const make = async (dlg, mode) => (await LIB).PoseLandmarker.createFromOptions(fileset, {
  baseOptions: { modelAssetPath: '${MODEL}', delegate: dlg },
  runningMode: mode || 'VIDEO',
  numPoses: mode ? 2 : maxPeople,
  outputSegmentationMasks: true,
  minPoseDetectionConfidence: 0.4,
  minPosePresenceConfidence: 0.4,
  minTrackingConfidence: 0.4,
});
const ready = (async () => {
  const { FilesetResolver } = await LIB;
  fileset = await FilesetResolver.forVisionTasks('${MP}/wasm');
  // GPU is several times faster; fall back to CPU where it isn't available
  try { lm = await make('GPU'); delegate = 'GPU'; } catch (e) { lm = await make('CPU'); delegate = 'CPU'; }
  postMessage({ type: 'ready', delegate });
  lm2 = await make(delegate, 'IMAGE').catch(() => null);
})().catch((e) => postMessage({ type: 'error', msg: String(e) }));

// some GPUs hand back empty silhouettes: switch to the CPU when that happens
let switching = false;
async function toCpu() {
  if (delegate === 'CPU' || switching) return;
  switching = true;
  const old = lm, old2 = lm2;
  lm = lm2 = null;
  try { lm = await make('CPU'); delegate = 'CPU'; } catch (e) { lm = old; }
  if (lm !== old && old) old.close();
  lm2 = await make(delegate, 'IMAGE').catch(() => null);
  if (old2) old2.close();
  switching = false;
  postMessage({ type: 'delegate', delegate });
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

// Each person's whole body as the pose sees it, hidden parts included: torso, limbs as thick round strokes,
// head. A person standing in front of someone hides part of them, but their bodies still overlap here.
const ARMS = [[11, 13, 15], [12, 14, 16]], LEGS = [[23, 25, 27], [24, 26, 28]];
let bcv = null, bcx = null;
function body(l, w, h) {
  if (!bcv || bcv.width !== w || bcv.height !== h) { bcv = new OffscreenCanvas(w, h); bcx = bcv.getContext('2d', { willReadFrequently: true }); }
  const cx = bcx, P = (i) => [l[i].x * w, l[i].y * h];
  const sw = Math.max(6, Math.hypot(P(11)[0] - P(12)[0], P(11)[1] - P(12)[1]));
  cx.clearRect(0, 0, w, h);
  cx.fillStyle = cx.strokeStyle = '#fff';
  cx.lineCap = cx.lineJoin = 'round';
  cx.beginPath();
  [11, 12, 24, 23].forEach((i, k) => (k ? cx.lineTo(...P(i)) : cx.moveTo(...P(i))));
  cx.closePath();
  cx.fill();
  const limb = (ids, wd) => { cx.lineWidth = wd; cx.beginPath(); ids.forEach((i, k) => (k ? cx.lineTo(...P(i)) : cx.moveTo(...P(i)))); cx.stroke(); };
  ARMS.forEach((a) => limb(a, sw * 0.32));
  LEGS.forEach((g) => limb(g, sw * 0.45));
  const neck = [(P(11)[0] + P(12)[0]) / 2, (P(11)[1] + P(12)[1]) / 2];
  cx.lineWidth = sw * 0.35;
  cx.beginPath(); cx.moveTo(...neck); cx.lineTo(...P(0)); cx.stroke();
  cx.beginPath(); cx.arc(...P(0), sw * 0.42, 0, Math.PI * 2); cx.fill();
  const d = cx.getImageData(0, 0, w, h).data, out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3] > 0 ? 1 : 0;
  return out;
}

// A pixel is "hot" where it is on one person and also on someone else: their silhouette (two people on one
// pixel), within the touch distance of it, or inside their whole body. Hot pixels are gathered on a coarse
// grid and joined into patches (small gaps are bridged so one contact gives one patch). Each patch reports its
// centre, its area in pixels (A) and which people it involves (who, one bit per person).
function overlapZones(people, w, h, k) {
  const N = w * h, own = new Uint8Array(N), other = new Uint8Array(N); // one bit per person
  people.forEach((q, i) => {
    const bit = 1 << i, b = q.b, near = dilate(b, w, h, k), bod = q.l ? body(q.l, w, h) : null;
    for (let p = 0; p < N; p++) {
      if (b[p]) own[p] |= bit;
      if (near[p] || (bod && bod[p])) other[p] |= bit;
    }
  });
  const B = 4, gw = Math.ceil(w / B), gh = Math.ceil(h / B), G = gw * gh;
  const cnt = new Uint16Array(G), sx = new Float32Array(G), sy = new Float32Array(G), wb = new Uint8Array(G);
  for (let y = 0, p = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++) {
      const mb = own[p];
      if (mb && ((mb & (mb - 1)) || (other[p] & ~mb))) {
        const g = ((y / B) | 0) * gw + ((x / B) | 0);
        cnt[g]++; sx[g] += x; sy[g] += y; wb[g] |= mb | other[p];
      }
    }
  }
  const seen = new Uint8Array(G), zones = [], stack = [];
  for (let g0 = 0; g0 < G; g0++) {
    if (!cnt[g0] || seen[g0]) continue;
    seen[g0] = 1; stack.push(g0);
    let A = 0, X = 0, Y = 0, who = 0;
    while (stack.length) {
      const g = stack.pop(), gx = g % gw, gy = (g / gw) | 0;
      A += cnt[g]; X += sx[g]; Y += sy[g]; who |= wb[g];
      for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
        const nx = gx + a, ny = gy + b;
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const q = ny * gw + nx;
        if (cnt[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    if (A >= 4) zones.push({ x: X / A / w, y: Y / A / h, A, who });
  }
  return zones;
}

// Close together, the tracker tends to lose one of two people. When fewer people are found than a moment
// ago, the ones found are blanked out of the frame and a second tracker looks again for whoever is missing.
let recent = []; // {t, n}: how many people were found lately
let cv = null, cx = null;

// Someone hidden completely behind someone else can't be found at all. Their last silhouette and pose are
// kept as a "ghost" for a while: it still shows, and where the person in front covers it counts as overlap.
let prev = [], ghosts = [];
const GHOST_MS = 5000;
const share = (a, b, N) => { // how much of a is covered by b
  let both = 0, all = 0;
  for (let p = 0; p < N; p++) if (a[p]) { all++; if (b[p]) both++; }
  return all ? both / all : 0;
};
const union = (list, N) => {
  const u = new Uint8Array(N);
  for (const q of list) for (let p = 0; p < N; p++) u[p] |= q.b[p];
  return u;
};

// a person's silhouette from a tracker mask, with its area and centre; also adds it to pres
function readMask(mk, w, pres, l) {
  const f = mk.getAsFloat32Array(), N = f.length, b = new Uint8Array(N);
  let area = 0, X = 0, Y = 0;
  for (let p = 0; p < N; p++) {
    const v = f[p];
    if (v > 0.5) { b[p] = 1; area++; X += p % w; Y += (p / w) | 0; }
    const q = (v * 255) | 0;
    if (q > pres[p]) pres[p] = q;
  }
  return area ? { b, l, area, x: X / area, y: Y / area } : null;
}

// How much of a person is hidden. Each person is followed from frame to frame and remembers their usual
// size; while they touch someone and look smaller than that, the missing part is behind the other person.
let nextId = 1;
function follow(people, prev) {
  const used = new Set();
  for (const q of people) {
    let best = null, bd = Infinity;
    for (const o of prev) {
      if (used.has(o)) continue;
      const d = Math.hypot(q.x - o.x, q.y - o.y);
      if (d < Math.sqrt(o.full) * 0.8 && d < bd) { bd = d; best = o; }
    }
    if (best) { used.add(best); q.id = best.id; q.full = best.full; } else { q.id = nextId++; q.full = q.area; }
  }
}

const handle = (e) => {
  const m = e.data;
  if (m.type === 'opts') { maxPeople = m.maxPeople; if (lm) lm.setOptions({ numPoses: maxPeople }); return; }
  if (m.type !== 'frame') return;
  if (!lm) { m.bitmap.close(); postMessage({ type: 'skip' }); return; }
  const t0 = performance.now(), now = m.ts;
  const w = m.bitmap.width, h = m.bitmap.height, N = w * h;
  const pres = new Uint8Array(N), people = []; // {b: silhouette, l: pose landmarks}
  let n = 0, nMasks = 0;
  try {
    lm.detectForVideo(m.bitmap, now, (res) => {
      n = (res.landmarks || []).length;
      // masks only live inside this callback, so turn them into plain arrays straight away
      (res.segmentationMasks || []).forEach((mk, i) => {
        if (mk.width !== w || mk.height !== h) return;
        nMasks++;
        const q = readMask(mk, w, pres, res.landmarks[i]);
        if (q) people.push(q);
      });
    });
  } catch (err) {
    m.bitmap.close();
    if (delegate === 'GPU') toCpu();
    postMessage({ type: 'skip' });
    return;
  }
  if (n && nMasks && !people.length && delegate === 'GPU') { if (++emptyRuns >= 6) toCpu(); } else emptyRuns = 0;

  recent = recent.filter((q) => now - q.t < 2500);
  const wanted = Math.min(maxPeople, recent.reduce((a, q) => Math.max(a, q.n), 0));
  if (lm2 && people.length && people.length < wanted) {
    if (!cv || cv.width !== w || cv.height !== h) { cv = new OffscreenCanvas(w, h); cx = cv.getContext('2d', { willReadFrequently: true }); }
    cx.drawImage(m.bitmap, 0, 0);
    const img = cx.getImageData(0, 0, w, h), d = img.data, found = union(people, N);
    const cover = dilate(found, w, h, 3);
    for (let p = 0; p < N; p++) if (cover[p]) { d[p * 4] = d[p * 4 + 1] = d[p * 4 + 2] = 128; }
    cx.putImageData(img, 0, 0);
    try {
      lm2.detect(cv, (res) => {
        (res.segmentationMasks || []).forEach((mk, i) => {
          if (people.length >= maxPeople || mk.width !== w || mk.height !== h) return;
          const extra = new Uint8Array(N);
          const q = readMask(mk, w, extra, res.landmarks[i]);
          if (!q || share(q.b, found, N) > 0.5) return; // someone we already have
          for (let p = 0; p < N; p++) if (extra[p] > pres[p]) pres[p] = extra[p];
          people.push(q);
        });
      });
    } catch (err) { /* keep what the first pass found */ }
  }
  m.bitmap.close();
  recent.push({ t: now, n: people.length });
  follow(people, prev.concat(ghosts));
  const k = Math.max(2, m.k); // a person partly hidden behind another always counts, even at touch distance 0

  // people from the last frame who are gone now, right next to someone who is still here, became ghosts
  const near = people.length ? dilate(union(people, N), w, h, k + 4) : null;
  if (people.length < prev.length && near) {
    for (const q of prev) {
      if (people.some((c) => c.id === q.id || share(q.b, c.b, N) > 0.3)) continue; // still here
      if (share(q.b, near, N) > 0.02) ghosts.push({ ...q, t: now, ghost: true });
    }
  }
  ghosts = ghosts.filter((g) => {
    if (now - g.t > GHOST_MS || !near) return false;
    // they came back out (someone found mostly where the ghost is, who isn't just the person in front)
    if (people.some((c) => c.id === g.id || (share(c.b, g.b, N) > 0.3 && share(g.b, c.b, N) < 0.7))) return false;
    return share(g.b, near, N) > 0.02; // gone if whoever they were hiding behind has moved off
  });
  if (ghosts.length > 2) ghosts = ghosts.slice(-2);
  prev = people.slice();
  for (const g of ghosts) for (let p = 0; p < N; p++) if (g.b[p] && pres[p] < 230) pres[p] = 230;

  const all = people.concat(ghosts);
  const zones = all.length >= 2 ? overlapZones(all, w, h, k) : [];
  // add the hidden part of each person to the biggest patch they are in; people touching nobody (or walking
  // away from the camera) slowly forget their usual size
  all.forEach((q, i) => {
    let best = null;
    for (const z of zones) if ((z.who >> i) & 1 && (!best || z.A > best.A)) best = z;
    if (q.ghost) { if (best) best.A += q.full; return; }
    if (q.area >= q.full) q.full = q.area;
    else if (!best) q.full += (q.area - q.full) * 0.1;
    else if (q.area < q.full * 0.85) best.A += q.full - q.area;
  });
  for (const z of zones) { z.a = z.A / N; delete z.A; delete z.who; }
  postMessage({ type: 'result', w, h, pres, zones, n: people.length, ghosts: ghosts.length, ms: performance.now() - t0, delegate }, [pres.buffer]);
};
`;

const WORKER_SRC = `
// the CDN serves this file with a type importScripts refuses, so fetch the text and load it from a blob
self.exports = {};
const LIB = fetch('${MP}/vision_bundle.cjs').then((r) => r.text()).then((code) => {
  importScripts(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
  return self.exports;
});
${TRACKER_CORE}
onmessage = handle;
`;

let tracker = null, trackerReady = false;
let busy = false, busySince = 0; // a frame is with the tracker
let usingWorker = false, fellBack = false, readyTimer = null;
let info = { n: 0, ms: 0, delegate: '' }, lastStatus = 0;

function onTracker(e) {
  const m = e.data;
  if (m.type === 'ready') {
    trackerReady = true;
    clearTimeout(readyTimer);
    info.delegate = m.delegate;
    tracker.postMessage({ type: 'opts', maxPeople: S.maxpeople });
    setStatus('tracking');
    sendFrame();
  } else if (m.type === 'delegate') info.delegate = m.delegate;
  else if (m.type === 'error') { if (fellBack) setStatus('people tracking failed to load: ' + m.msg); else fallBack(); }
  else if (m.type === 'result') {
    busy = false;
    onResult(m);
    sendFrame(); // a newer frame may already be waiting
  } else {
    busy = false;
  }
}

function startTracker() {
  if (tracker) { if (trackerReady) setStatus('tracking'); return; }
  setStatus('loading people tracking…');
  try {
    tracker = new Worker(URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' })));
    usingWorker = true;
    tracker.onmessage = onTracker;
    tracker.onerror = (e) => { if (e.preventDefault) e.preventDefault(); fallBack(); };
    readyTimer = setTimeout(() => { if (!trackerReady) fallBack(); }, 25000);
  } catch (err) {
    fallBack();
  }
}

// Some browsers / pages won't let the worker load the tracker; run the same code on the page instead.
function fallBack() {
  if (fellBack) return;
  fellBack = true;
  clearTimeout(readyTimer);
  if (usingWorker && tracker) tracker.terminate();
  usingWorker = false;
  trackerReady = false;
  busy = false;
  setStatus('loading people tracking…');
  try {
    const post = (msg) => setTimeout(() => onTracker({ data: msg }), 0);
    const handle = new Function('LIB', 'postMessage', TRACKER_CORE + '\nreturn handle;')(import(MP + '/vision_bundle.mjs'), post);
    tracker = { postMessage: (msg) => handle({ data: msg }), terminate() {} };
  } catch (err) {
    setStatus('people tracking failed to load (' + (err && err.message ? err.message : 'error') + ')');
  }
}

// Called for every new video frame. If the tracker is free the frame goes straight to it; if not, the frame
// is remembered and the newest one goes out as soon as the tracker answers. Frames never queue up, so what
// comes back is always about the latest picture.
function sendFrame() {
  if (!trackerReady || !video || video.readyState < 2 || !det) return;
  if (busy && performance.now() - busySince < 2000) return;
  if (video.requestVideoFrameCallback) {
    if (!freshFrame) return;
  } else {
    if (video.currentTime === lastVideoTime) return;
    lastVideoTime = video.currentTime;
  }
  freshFrame = false;
  drawCover(detCtx, det.width, det.height);
  busy = true;
  busySince = performance.now();
  const ts = Math.max(lastTs + 1, performance.now());
  lastTs = ts;
  const k = Math.round((S.touch * det.width) / width);
  const post = (bitmap) => tracker.postMessage({ type: 'frame', bitmap, ts, k }, [bitmap]);
  if (det.transferToImageBitmap) post(det.transferToImageBitmap());
  else createImageBitmap(det).then(post).catch(() => { busy = false; });
}

function watchFrames(v) {
  if (!v.requestVideoFrameCallback) return;
  const cb = () => {
    if (v !== video) return;
    freshFrame = true;
    sendFrame();
    v.requestVideoFrameCallback(cb);
  };
  v.requestVideoFrameCallback(cb);
}

function onResult(m) {
  readField(m);
  trackZones(m.zones);
  info.n = m.n;
  info.ghosts = m.ghosts;
  info.ms = info.ms ? info.ms * 0.8 + m.ms * 0.2 : m.ms;
  const now = performance.now();
  if (now - lastStatus > 300) {
    lastStatus = now;
    const who = m.n ? `tracking ${m.n} ${m.n === 1 ? 'person' : 'people'}` : 'tracking: nobody in view';
    setStatus(`${who} · ${Math.round(info.ms)} ms ${info.delegate}`);
  }
}

/* ---------- p5 ---------- */

function setup() {
  pixelDensity(Math.min(2, displayDensity()));
  createCanvas(windowWidth, windowHeight);
  buildGui();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  if (S.ready) layout();
}

const buckets = Array.from({ length: 13 }, () => []); // circles grouped by opacity, reused every frame

function draw() {
  const ctx = drawingContext;
  const pd = pixelDensity();
  ctx.setTransform(pd, 0, 0, pd, 0, 0);
  ctx.fillStyle = S.col.bg;
  ctx.fillRect(0, 0, width, height);
  if (!S.ready) return;

  const dt = Math.min(0.1, Math.max(0.001, deltaTime / 1000));
  clock += dt;

  if (S.showvid && video && video.readyState >= 2) {
    ctx.globalAlpha = 0.25;
    drawCover(ctx, width, height);
    ctx.globalAlpha = 1;
  }
  if (!(video && video.requestVideoFrameCallback)) sendFrame();
  updateZones(dt);

  // one stroke call per opacity step instead of one per circle
  const NB = buckets.length - 1;
  for (const p of S.circles) {
    stepCircle(p, dt);
    if (p.a < 0.04) continue;
    buckets[Math.round(p.a * NB)].push(p);
  }
  ctx.lineWidth = S.thick;
  ctx.strokeStyle = S.col.fill;
  ctx.lineJoin = 'round';
  for (let i = 1; i <= NB; i++) {
    const list = buckets[i];
    if (!list.length) continue;
    ctx.globalAlpha = i / NB;
    ctx.beginPath();
    for (const p of list) traceCircle(ctx, p);
    ctx.stroke();
    list.length = 0;
  }
  buckets[0].length = 0;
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
  freshFrame = false;
  watchFrames(video);
  return video;
}

async function startCamera() {
  begin();
  setStatus('asking for camera…');
  const v = newVideo();
  try {
    v.srcObject = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } },
      audio: false,
    });
    await v.play();
  } catch (err) {
    setStatus('no camera (' + (err && err.name ? err.name : 'error') + ')');
    return;
  }
  setMirror(true);
  startTracker();
}

async function startFile(file) {
  begin();
  const v = newVideo();
  v.src = URL.createObjectURL(file);
  v.loop = true;
  try { await v.play(); } catch (err) { setStatus('could not play that video'); return; }
  setMirror(false);
  startTracker();
}

function setMirror(on) {
  S.mirror = on;
  document.getElementById('mirror').checked = on;
}

/* ---------- layout ---------- */

function begin() {
  if (S.ready) return;
  S.ready = true;
  document.body.classList.remove('empty');
  layout();
}

function layout() {
  const h = Math.max(1, Math.round((DET_W * height) / width));
  if (typeof OffscreenCanvas !== 'undefined') det = new OffscreenCanvas(DET_W, h);
  else { det = document.createElement('canvas'); det.width = DET_W; det.height = h; }
  detCtx = det.getContext('2d');
  S.zones = [];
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
        a: 0, pres: 0, // shown amount (eased) and the tracker's latest reading for this spot
        reach: 0.55 + rnd() * 0.9,
        push: 0.5 + Math.pow(rnd(), 2.5) * 2.5,
        jit: (rnd() - 0.5) * 2.4,
        k: 0.05 + rnd() * 0.13,
        damp: 0.6 + rnd() * 0.25,
        rs: rnd(),
        lag: 0.03 + rnd() * 0.08,
        th: 0,  // how far the frenzy has spun this circle round its overlap
        spin: (1.2 + rnd() * 2.4) * (rnd() < 0.85 ? 1 : -1), // rad/s, a few spin the other way
        ph: rnd() * TAU,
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

/* ---------- reading the tracker output ---------- */

// Sample the newest tracker field under every circle (bilinear, so edges are soft).
function readField(F) {
  const { w, h, pres } = F;
  const sx = w / width, sy = h / height;
  for (const p of S.circles) {
    const fx = Math.min(w - 1.001, Math.max(0, p.hx * sx - 0.5));
    const fy = Math.min(h - 1.001, Math.max(0, p.hy * sy - 0.5));
    const x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0, i = y0 * w + x0;
    const v = (pres[i] * (1 - ax) + pres[i + 1] * ax) * (1 - ay) + (pres[i + w] * (1 - ax) + pres[i + w + 1] * ax) * ay;
    p.pres = v / 255;
  }
}

/* ---------- overlap zones ---------- */

// Match the tracker's overlap patches to the zones we already follow, so each zone keeps its identity (and
// with it how long the overlap has lasted) while people move. Zone fields:
//   x, y, r   smoothed centre and size (r = radius of a disc with the overlap's area)
//   tx, ty, tr  the tracker's latest reading
//   s         0-1, fades the zone in and out
//   age       seconds the overlap has lasted (drives the frenzy)
//   seen      when the tracker last reported it
function trackZones(found) {
  const now = performance.now(), W = width, H = height;
  const used = new Set();
  for (const f of found) {
    const z = { x: f.x * W, y: f.y * H, r: Math.sqrt((f.a * W * H) / Math.PI) };
    let best = null, bd = Infinity;
    for (const o of S.zones) {
      if (used.has(o)) continue;
      const d = Math.hypot(o.tx - z.x, o.ty - z.y);
      if (d < o.tr + z.r + 80 && d < bd) { bd = d; best = o; }
    }
    // patches split and merge as people move: keep the oldest age around so the frenzy doesn't restart
    let age = 0, s = 0;
    for (const o of S.zones) {
      if (Math.hypot(o.x - z.x, o.y - z.y) < o.r + z.r + 80) { age = Math.max(age, o.age); s = Math.max(s, o.s); }
    }
    if (best) {
      used.add(best);
      Object.assign(best, { tx: z.x, ty: z.y, tr: z.r, seen: now, age: Math.max(best.age, age) });
    } else {
      S.zones.push({ x: z.x, y: z.y, r: z.r, tx: z.x, ty: z.y, tr: z.r, s, age, fz: 0, m: 0, seen: now });
    }
  }
}

function updateZones(dt) {
  const now = performance.now();
  const ease = 1 - Math.exp(-dt * 14);
  const ref = 0.08 * Math.min(width, height); // an overlap this big (as a disc radius) is a "full" one
  for (const z of S.zones) {
    const on = now - z.seen < 250;
    z.x += (z.tx - z.x) * ease;
    z.y += (z.ty - z.y) * ease;
    z.r += (z.tr - z.r) * ease;
    z.s += ((on ? 1 : 0) - z.s) * (1 - Math.exp(-dt * (on ? 12 : 5)));
    z.age = on ? z.age + dt : Math.max(0, z.age - dt * 2);
    const t = Math.min(1, Math.max(0, (z.age - S.frenzyAfter) / 1.5));
    z.fz = t * t * (3 - 2 * t);
    z.m = Math.min(1.4, Math.max(0.1, z.r / ref)); // how big this explosion is
  }
  S.zones = S.zones.filter((z) => z.s > 0.005 || now - z.seen < 250);
}

/* ---------- motion ---------- */

function stepCircle(p, dt) {
  // ease in and out with the people; a soft threshold keeps the silhouette edge from flickering
  const t0 = Math.min(1, Math.max(0, (p.pres - 0.3) / 0.4));
  const target = t0 * t0 * (3 - 2 * t0);
  p.a += (target - p.a) * (1 - Math.exp(-dt * 20));
  if (p.a < 0.01 && target === 0) {
    // nobody here: park the circle at home
    p.x = p.tx = p.hx; p.y = p.ty = p.hy; p.vx = p.vy = 0; p.th = 0;
    return;
  }

  let tx = p.hx, ty = p.hy, fz = 0;
  // the nearest overlap zone in reach blows this circle outwards
  let best = null, bd = Infinity;
  for (const z of S.zones) {
    const d = Math.hypot(p.hx - z.x, p.hy - z.y) - z.r;
    if (d < bd) { bd = d; best = z; }
  }
  if (best && best.s > 0.002) {
    const z = best;
    const wild = z.fz * S.frenzy;           // 0-2: how wild it is
    const f1 = Math.min(1, wild);           // 0-1 for blending
    const R = (z.r * 0.8 + S.radius * z.m) * p.reach * (1 + 0.25 * f1);
    const dx = p.hx - z.x, dy = p.hy - z.y, d = Math.hypot(dx, dy);
    if (d < R) {
      fz = f1 * z.s;
      const n = noise(p.hx * 0.012, p.hy * 0.012, clock * (0.9 + 3 * f1));
      const ang = Math.atan2(dy, dx) + (p.jit + (n - 0.5) * 3) * S.chaos;
      const push = 1 + (p.push - 1) * S.chaos;
      let dist = ((R - d) * push + 14 * p.rs * S.chaos * z.m) * (0.6 + n * 0.8) * z.s;
      if (wild > 0) dist *= 1 + 0.35 * wild * Math.sin(clock * (3 + p.rs * 6) + p.ph); // pulse in and out
      let px = p.hx + Math.cos(ang) * dist, py = p.hy + Math.sin(ang) * dist;
      if (wild > 0) {
        // frenzy: swirl the blown-out circles round the overlap, each at its own speed, and shake them
        p.th += dt * p.spin * wild * (0.5 + (1 - d / R));
        const c = Math.cos(p.th), s = Math.sin(p.th), rx = px - z.x, ry = py - z.y;
        px = z.x + rx * c - ry * s;
        py = z.y + rx * s + ry * c;
        const j = 16 * wild * z.s;
        px += (noise(p.ph * 40, clock * 5) - 0.5) * 2 * j;
        py += (noise(p.ph * 40 + 17, clock * 5) - 0.5) * 2 * j;
      }
      tx = px; ty = py;
    }
  }
  if (fz < 0.05 && p.th !== 0) {
    // frenzy over: unwind the spin (a whole turn is the same position, so drop those first)
    p.th = ((((p.th + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
    p.th *= Math.exp(-dt * 2.5);
    if (Math.abs(p.th) < 1e-3) p.th = 0;
  }

  // springy follow, in steps of at most one 60 fps frame so it feels the same at any frame rate
  const k = p.k * (1 + 0.8 * fz), damp = p.damp + (0.9 - p.damp) * 0.5 * fz;
  // a share of the circles (set by Stretch) drag a long tail behind them, the rest stay round; in a frenzy all do
  const lag0 = p.rs < S.stretch * 0.5 ? p.lag : 0.6;
  const lag = lag0 + (p.lag * 0.7 - lag0) * fz;
  const st = dt * 60, steps = Math.ceil(st), h = st / steps;
  const dk = k * h, dd = Math.pow(damp, h), dl = 1 - Math.pow(1 - lag, h);
  for (let i = 0; i < steps; i++) {
    p.vx = (p.vx + (tx - p.x) * dk) * dd;
    p.vy = (p.vy + (ty - p.y) * dk) * dd;
    p.x += p.vx * h;
    p.y += p.vy * h;
    p.tx += (p.x - p.tx) * dl;
    p.ty += (p.y - p.ty) * dl;
  }
  // keep tails from growing endless when circles fly fast
  const ex = p.x - p.tx, ey = p.y - p.ty, len = Math.hypot(ex, ey), max = S.size * (3 + 8 * p.ph / TAU);
  if (len > max) { p.tx = p.x - (ex / len) * max; p.ty = p.y - (ey / len) * max; }
}

/* ---------- drawing ---------- */

// The same shape as circlePathD, traced straight onto the canvas (no path strings to parse every frame).
function traceCircle(ctx, p) {
  const r = S.size;
  const dx = p.x - p.tx, dy = p.y - p.ty, len = Math.hypot(dx, dy);
  if (len < 0.5) {
    ctx.moveTo(p.x + r, p.y);
    ctx.arc(p.x, p.y, r, 0, TAU);
    return;
  }
  const th = Math.atan2(dy, dx), nx = (-dy / len) * r, ny = (dx / len) * r;
  ctx.moveTo(p.tx + nx, p.ty + ny);
  ctx.lineTo(p.x + nx, p.y + ny);
  ctx.arc(p.x, p.y, r, th + HALF, th - HALF, true);
  ctx.lineTo(p.tx - nx, p.ty - ny);
  ctx.arc(p.tx, p.ty, r, th - HALF, th - 3 * HALF, true);
  ctx.closePath();
  if (len > r * 0.6) { ctx.moveTo(p.tx, p.ty); ctx.lineTo(p.x, p.y); }
}

/* ---------- path strings (SVG export) ---------- */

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
  slider('frenzy', 'frenzy');
  slider('frenzyAfter', 'frenzyAfter');
  slider('maxpeople', 'maxpeople', () => { if (tracker) tracker.postMessage({ type: 'opts', maxPeople: S.maxpeople }); });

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
