// People — p5.js sketch.
// Tracks people in a webcam feed or a video file (MediaPipe pose landmarker, one silhouette per person).
// The picture is replaced by a plain background; every person is drawn as a field of outlined circles, and
// wherever two people overlap in the frame (one in front of the other) or touch, the circles explode
// outwards like the hover effect, then settle back.
// Tracking runs in a background worker so the drawing never waits for it.
// Press "S" to download the current frame as an SVG, "H" to hide the panel.

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const DET_W = 512; // width of the frame handed to the tracker; smaller is faster

const S = {
  thick: 1.5,
  size: 8,
  density: 1,
  radius: 80,
  chaos: 0.7,
  stretch: 0.5,
  maxpeople: 4,
  touch: 10, // px: people also count as overlapping once their outlines come this close
  mirror: true,
  showvid: false,
  seed: 1,
  col: { bg: '#f7f3e8', fill: '#e8402b' },
  ready: false,
  circles: [],
  zones: [], // explosion centres: {x, y, r, s} where s fades each zone in and out
  field: null, // latest tracker output: {w, h, pres, hot}
};
const COLOR_FIELDS = [['bg', 'Background'], ['fill', 'Circles']];

let video = null;
let tracker = null; // background worker running the pose landmarker
let trackerReady = false;
let busy = false;   // a frame is with the worker
let det = null, detCtx = null; // small canvas the tracker reads, laid out exactly like the screen
let lastVideoTime = -1;
let lastTs = 0;

/* ---------- tracker worker ---------- */

// Runs in a classic worker. For each frame it works out, per pixel of the small frame:
//   pres: how strongly someone is there (0-255, soft edges)
//   hot:  1 where a person overlaps or touches another person
// "Overlap" uses each person's estimated whole body (drawn from their pose, hidden parts included), so a
// person standing in front of someone else counts, even though the person behind is partly out of sight.
// The tracking code, as text, so it can run in a worker or (if a worker can't load it) on the page.
// It expects LIB (a promise of the MediaPipe library) and postMessage in scope and defines handle(event).
const TRACKER_CORE = `
let lm = null, lm2 = null; // lm follows people frame to frame; lm2 looks again with the found people blanked out
let maxPeople = 4;
const ready = (async () => {
  const { PoseLandmarker, FilesetResolver } = await LIB;
  const fileset = await FilesetResolver.forVisionTasks('${MP}/wasm');
  lm = await PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: '${MODEL}', delegate: 'CPU' },
    runningMode: 'VIDEO',
    numPoses: maxPeople,
    outputSegmentationMasks: true,
    minPoseDetectionConfidence: 0.4,
    minPosePresenceConfidence: 0.4,
    minTrackingConfidence: 0.4,
  });
  lm2 = await PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: '${MODEL}', delegate: 'CPU' },
    runningMode: 'IMAGE',
    numPoses: 2,
    outputSegmentationMasks: true,
    minPoseDetectionConfidence: 0.4,
    minPosePresenceConfidence: 0.4,
  });
  postMessage({ type: 'ready' });
})().catch((e) => postMessage({ type: 'error', msg: String(e) }));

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

// the whole body as a filled shape: torso, limbs as thick round strokes, head
const ARMS = [[11, 13, 15], [12, 14, 16]], LEGS = [[23, 25, 27], [24, 26, 28]];
function body(points, w, h, cv, cx) {
  const P = (i) => [points[i].x * w, points[i].y * h];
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
  LEGS.forEach((l) => limb(l, sw * 0.45));
  const neck = [(P(11)[0] + P(12)[0]) / 2, (P(11)[1] + P(12)[1]) / 2];
  cx.lineWidth = sw * 0.35;
  cx.beginPath(); cx.moveTo(...neck); cx.lineTo(...P(0)); cx.stroke();
  cx.beginPath(); cx.arc(...P(0), sw * 0.42, 0, Math.PI * 2); cx.fill();
  const d = cx.getImageData(0, 0, w, h).data, out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3] > 0 ? 1 : 0;
  return out;
}

// People who vanish into someone else (the tracker often merges two overlapping people into one) are
// kept for a while as "ghosts" at their last pose; wherever a visible body overlaps a ghost body is hot.
let prev = [], ghosts = [];
const GHOST_MS = 4000;
const centre = (l) => [(l[23].x + l[24].x) / 2, (l[23].y + l[24].y) / 2];
const span = (l) => Math.max(0.03, Math.hypot(l[11].x - l[12].x, l[11].y - l[12].y), Math.hypot(l[11].x - l[23].x, l[11].y - l[23].y) * 0.6);

let cv = null, cx = null, cv2 = null, cx2 = null;
let seen = []; // {t, n}: how many people were found recently
const handle = async (e) => {
  const m = e.data;
  if (m.type === 'opts') { maxPeople = m.maxPeople; if (lm) lm.setOptions({ numPoses: maxPeople }); return; }
  if (m.type !== 'frame') return;
  await ready.catch(() => {});
  if (!lm) { m.bitmap.close(); postMessage({ type: 'skip' }); return; }
  const w = m.bitmap.width, h = m.bitmap.height, N = w * h;
  if (!cv || cv.width !== w || cv.height !== h) {
    cv = new OffscreenCanvas(w, h); cx = cv.getContext('2d', { willReadFrequently: true });
    cv2 = new OffscreenCanvas(w, h); cx2 = cv2.getContext('2d', { willReadFrequently: true });
  }
  const now = m.ts;
  const people = []; // {l: landmarks, f: mask}
  lm.detectForVideo(m.bitmap, now, (res) => {
    (res.landmarks || []).forEach((l, i) => {
      const mk = res.segmentationMasks && res.segmentationMasks[i];
      if (mk) people.push({ l, f: mk.getAsFloat32Array().slice() });
    });
  });

  // When people stand in front of each other the tracker tends to lose one of them. If fewer people are
  // found than a moment ago, blank out the ones found and look again to recover whoever is hidden.
  seen = seen.filter((q) => now - q.t < 3000);
  const recent = seen.reduce((a, q) => Math.max(a, q.n), 0);
  if (lm2 && people.length && people.length < Math.min(maxPeople, recent)) {
    cx2.drawImage(m.bitmap, 0, 0);
    const img = cx2.getImageData(0, 0, w, h), d = img.data, b = new Uint8Array(N);
    for (const q of people) for (let p = 0; p < N; p++) if (q.f[p] > 0.3) b[p] = 1;
    const cover = dilate(b, w, h, 2);
    for (let p = 0; p < N; p++) if (cover[p]) { d[p * 4] = d[p * 4 + 1] = d[p * 4 + 2] = 128; }
    cx2.putImageData(img, 0, 0);
    lm2.detect(cv2, (res) => {
      (res.landmarks || []).forEach((l, i) => {
        const mk = res.segmentationMasks && res.segmentationMasks[i];
        if (!mk || people.length >= maxPeople) return;
        const c = centre(l);
        if (people.some((q) => Math.hypot(centre(q.l)[0] - c[0], centre(q.l)[1] - c[1]) < span(q.l) * 0.5)) return;
        people.push({ l, f: mk.getAsFloat32Array().slice() });
      });
    });
  }
  m.bitmap.close();
  seen.push({ t: now, n: people.length });

  const pres = new Uint8Array(N), hot = new Uint8Array(N);
  const own = new Uint8Array(N), other = new Uint8Array(N); // one bit per person
  const lms = people.map((q) => q.l);
  const bodies = [];
  people.forEach((q, i) => {
    const f = q.f, bit = 1 << i, b = new Uint8Array(N);
    for (let p = 0; p < N; p++) {
      const v = Math.round(f[p] * 255);
      if (v > pres[p]) pres[p] = v;
      if (f[p] > 0.5) { b[p] = 1; own[p] |= bit; }
    }
    const near = dilate(b, w, h, m.k);
    const bod = body(q.l, w, h, cv, cx);
    bodies[i] = bod;
    for (let p = 0; p < N; p++) if (near[p] || bod[p]) other[p] |= bit;
  });

  const cur = lms.map((l) => ({ c: centre(l), s: span(l) }));
  // one-to-one matching, nearest pairs first, so a single merged detection can only account for one person
  const pairs = [];
  prev.forEach((q, i) => cur.forEach((c, j) => pairs.push([Math.hypot(c.c[0] - q.c[0], c.c[1] - q.c[1]), i, j])));
  pairs.sort((x, y) => x[0] - y[0]);
  const pm = new Set(), cm = new Set();
  for (const [d, i, j] of pairs) if (!pm.has(i) && !cm.has(j) && d < prev[i].s * 1.5) { pm.add(i); cm.add(j); }
  prev.forEach((q, i) => {
    if (pm.has(i)) return;
    // only if they vanished next to someone (not by walking out of the frame)
    const inside = q.c[0] > 0.06 && q.c[0] < 0.94 && q.c[1] < 0.97;
    const covered = inside && cur.some((c) => Math.hypot(c.c[0] - q.c[0], c.c[1] - q.c[1]) < (c.s + q.s) * 2.5);
    if (covered) ghosts.push({ l: q.l, c: q.c, s: q.s, t: now });
  });
  // unmatched new detections are people coming back out: they end the nearest ghost
  cur.forEach((c, j) => {
    if (cm.has(j) || !ghosts.length) return;
    let bi = -1, bd = Infinity;
    ghosts.forEach((g, i) => { const d = Math.hypot(c.c[0] - g.c[0], c.c[1] - g.c[1]); if (d < bd) { bd = d; bi = i; } });
    if (bd < ghosts[bi].s * 3) ghosts.splice(bi, 1);
  });
  if (lms.length >= prev.length + ghosts.length) ghosts = [];
  ghosts = ghosts.filter((g) => now - g.t < GHOST_MS);
  ghosts = ghosts.filter((g) => {
    const gb = body(g.l, w, h, cv, cx);
    let any = false;
    for (let i = 0; i < bodies.length; i++) {
      const bod = bodies[i];
      for (let p = 0; p < N; p++) if (gb[p] && bod[p] && own[p]) { hot[p] = 1; any = true; }
    }
    return any;
  });
  prev = lms.map((l, i) => ({ l, c: cur[i].c, s: cur[i].s }));

  for (let p = 0; p < N; p++) {
    const mb = own[p];
    if (!mb) continue;
    // two silhouettes on the same pixel, or a silhouette inside / right next to someone else's body
    if ((mb & (mb - 1)) || (other[p] & ~mb)) hot[p] = 1;
  }
  postMessage({ type: 'result', w, h, pres, hot, n: lms.length, ghosts: ghosts.length }, [pres.buffer, hot.buffer]);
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

function onTracker(e) {
  const m = e.data;
  if (m.type === 'ready') { trackerReady = true; tracker.postMessage({ type: 'opts', maxPeople: S.maxpeople }); setStatus('tracking'); }
  else if (m.type === 'error') { if (fellBack) setStatus('people tracking failed to load: ' + m.msg); else fallBack(); }
  else if (m.type === 'result') {
    busy = false;
    S.field = m;
    setStatus(m.n ? `tracking ${m.n} ${m.n === 1 ? 'person' : 'people'}` : 'tracking: nobody in view');
  } else busy = false;
}

let usingWorker = false, fellBack = false, readyTimer = null;
function startTracker() {
  if (tracker) { if (trackerReady) setStatus('tracking'); return; }
  setStatus('loading people tracking…');
  try {
    tracker = new Worker(URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' })));
    usingWorker = true;
    tracker.onmessage = onTracker;
    tracker.onerror = (e) => { e.preventDefault && e.preventDefault(); fallBack(); };
    readyTimer = setTimeout(() => { if (!trackerReady) fallBack(); }, 25000);
  } catch (err) {
    fallBack();
  }
}

// Some browsers / pages won't let the worker load the tracker; run the same code on the page instead.
async function fallBack() {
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
    tracker = { postMessage: (msg) => { handle({ data: msg }); }, terminate() {} };
  } catch (err) {
    setStatus('people tracking failed to load (' + (err && err.message ? err.message : 'error') + ')');
  }
}

// hand the newest video frame to the worker whenever it is free
function sendFrame() {
  if (!trackerReady || busy || !video || video.readyState < 2 || video.currentTime === lastVideoTime) return;
  lastVideoTime = video.currentTime;
  drawCover(detCtx, det.width, det.height);
  busy = true;
  const ts = Math.max(lastTs + 1, performance.now());
  lastTs = ts;
  createImageBitmap(det).then((bitmap) => {
    tracker.postMessage({ type: 'frame', bitmap, ts, k: Math.round((S.touch * det.width) / width) }, [bitmap]);
  }).catch(() => { busy = false; });
}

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
  sendFrame();
  readField();
  updateZones();

  // batch the circles into a few opacity steps: far fewer stroke calls, so it stays smooth
  const buckets = Array.from({ length: 9 }, () => new Path2D());
  for (const p of S.circles) {
    stepCircle(p);
    if (p.a < 0.04) continue;
    buckets[Math.round(p.a * 8)].addPath(new Path2D(circlePathD(p)));
  }
  ctx.lineWidth = S.thick;
  ctx.strokeStyle = S.col.fill;
  ctx.lineJoin = 'round';
  buckets.forEach((b, i) => {
    if (!i) return;
    ctx.globalAlpha = i / 8;
    ctx.stroke(b);
  });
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
  det = document.createElement('canvas');
  det.width = DET_W;
  det.height = Math.max(1, Math.round((DET_W * height) / width));
  detCtx = det.getContext('2d', { willReadFrequently: true });
  S.field = null;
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
        a: 0, pres: 0,     // shown amount (eased) and the tracker's latest reading for this spot
        heat: 0, hotT: 0,  // how much this spot is in an overlap (eased) and the latest reading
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

/* ---------- reading the tracker output ---------- */

// Sample the newest tracker field under every circle (bilinear for presence, so edges are soft).
function readField() {
  const F = S.field;
  if (!F || F.used) return;
  F.used = true;
  const { w, h, pres, hot } = F;
  for (const p of S.circles) {
    const fx = Math.min(w - 1.001, Math.max(0, (p.hx / width) * w - 0.5));
    const fy = Math.min(h - 1.001, Math.max(0, (p.hy / height) * h - 0.5));
    const x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0, i = y0 * w + x0;
    const v = (pres[i] * (1 - ax) + pres[i + 1] * ax) * (1 - ay) + (pres[i + w] * (1 - ax) + pres[i + w + 1] * ax) * ay;
    p.pres = v / 255;
    p.hotT = hot[Math.round(fy) * w + Math.round(fx)];
  }
}

// Group the circles that sit in an overlap into patches; each patch is an explosion centre. Patches are
// matched to the previous frame's so they glide and fade in and out instead of jumping.
function updateZones() {
  const d = S.size * 2.15, cell = d * 1.6;
  const hotList = S.circles.filter((p) => p.heat > 0.5);
  const grid = new Map();
  hotList.forEach((p, i) => {
    const k = Math.floor(p.hx / cell) + ',' + Math.floor(p.hy / cell);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  });
  const seen = new Uint8Array(hotList.length), found = [];
  for (let i = 0; i < hotList.length; i++) {
    if (seen[i]) continue;
    seen[i] = 1;
    const stack = [i];
    let sx = 0, sy = 0, n = 0;
    while (stack.length) {
      const j = stack.pop(), p = hotList[j];
      sx += p.hx; sy += p.hy; n++;
      const gx = Math.floor(p.hx / cell), gy = Math.floor(p.hy / cell);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        for (const k of grid.get(gx + a + ',' + (gy + b)) || []) {
          if (seen[k]) continue;
          const q = hotList[k];
          if (Math.hypot(q.hx - p.hx, q.hy - p.hy) <= cell) { seen[k] = 1; stack.push(k); }
        }
      }
    }
    if (n >= 2) found.push({ x: sx / n, y: sy / n, r: Math.sqrt(n) * d * 0.6 });
  }
  const prev = S.zones, used = new Set(), next = [];
  for (const z of found) {
    let best = null, bd = Infinity;
    for (const o of prev) {
      if (used.has(o)) continue;
      const dd = Math.hypot(o.x - z.x, o.y - z.y);
      if (dd < Math.max(o.r, z.r) + 80 && dd < bd) { bd = dd; best = o; }
    }
    if (best) {
      used.add(best);
      next.push({ x: best.x + (z.x - best.x) * 0.3, y: best.y + (z.y - best.y) * 0.3, r: best.r + (z.r - best.r) * 0.3, s: Math.min(1, best.s + 0.08) });
    } else next.push({ ...z, s: 0.08 });
  }
  for (const o of prev) if (!used.has(o) && o.s > 0.05) next.push({ ...o, s: o.s - 0.05 }); // fade out
  S.zones = next;
}

/* ---------- motion ---------- */

function stepCircle(p) {
  // ease in and out with the people; a soft threshold keeps the silhouette edge from flickering
  const t = Math.min(1, Math.max(0, (p.pres - 0.3) / 0.4));
  p.a += (t * t * (3 - 2 * t) - p.a) * 0.18;
  p.heat += ((p.a > 0.3 ? p.hotT : 0) - p.heat) * 0.15;

  let tx = p.hx, ty = p.hy;
  // the nearest explosion centre in reach blows this circle outwards
  let best = null, bd = Infinity;
  for (const z of S.zones) {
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
      const dist = ((R - d) * push + 14 * p.rs * S.chaos) * (0.6 + n * 0.8) * best.s;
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
