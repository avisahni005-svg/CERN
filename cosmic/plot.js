// The plot (Figma "Plot Screen"), on the screen itself: after UPLOAD the postcard glides into the middle and
// every postcard uploaded so far comes in around it, scattered on cream and scrolling sideways for ever.
// Enter (or two minutes with no one there) goes back to the start.
//
// Hands, through the camera (MediaPipe): a hand to the right moves the postcards from right to left, a hand
// to the left moves them from left to right, faster the further out it is; towards the middle it slows down,
// and the postcard nearest the middle comes to rest there. A fist turns that postcard over (name, date and
// time, message), and again turns it back; it turns back by itself once it leaves the middle.
// Without a camera: drag, the mouse wheel or ← →; a tap or Space turns the middle one. V shows the camera.
// The postcards are kept on the screen's device too (IndexedDB), and the panel sends the ones it has.

'use strict';

window.Plot = (() => {
  if (new URLSearchParams(location.search).has('panel')) return null;

  const CENTRE_H = 652;                    // the card in the middle (Figma "Plot Screen")
  const SIZES = [436, 400, 330, 308, 272]; // the others, scattered (heights)
  const BANDS = [450, 930];                // where the others sit, above and below the middle
  const ASPECT = CARD.w / CARD.h;
  const W = SW, PH = SH;                   // drawn on the screen, in its own coordinates
  const OMEGA = 7.5;                       // the spring that brings a card to rest in the middle (critically damped)
  const HAND = { dead: 0.07, full: 0.42, vmax: 3.4, follow: 4 };  // hand: no move near the middle → full speed out there
  const FLIP = 0.72;                       // seconds to turn a card over
  const IDLE = 120;                        // seconds with no one there → back to the start
  const MEDIAPIPE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  const MODEL = 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';

  let archive = [];                        // the records, oldest first
  let s = 0, v = 0, tgt = null, lastInput = performance.now(), nextDrift = 0;
  const flips = new Map();                 // slot → { from, to, t0 } (true = back)
  let entry = null;                        // { t0, k, from: [x, y, w, h] }: just uploaded, gliding in
  const hand = { x: 0.5, y: 0.5, sx: 0.5, sy: 0.5, seen: false, seenA: 0, fist: false, fistN: 0, openN: 0, goneN: 0, latched: false };
  let camera = 'off', video = null, recognizer = null, showVideo = false, lastVideoTime = -1;

  /* ---------- kept here (IndexedDB) ---------- */

  const store = (() => {
    let db = null;
    const open = () => db || (db = new Promise((resolve, reject) => {
      const r = indexedDB.open('cosmic-scale-plot', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }));
    const run = (mode, fn) => open().then((d) => new Promise((resolve, reject) => {
      const tx = d.transaction('kv', mode);
      const r = fn(tx.objectStore('kv'));
      tx.oncomplete = () => resolve(r.result);
      tx.onerror = () => reject(tx.error);
    }));
    return {
      get: (k) => run('readonly', (st) => st.get(k)).catch(() => undefined),
      set: (k, val) => run('readwrite', (st) => st.put(val, k)).catch(() => undefined),
    };
  })();
  let saveTimer = 0;
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => store.set('archive', archive), 400); };

  const valid = (r) => r && typeof r.id === 'string' && typeof r.t === 'number' && Array.isArray(r.pinned);
  function merge(list) {
    const have = new Set(archive.map((r) => r.id));
    let added = 0;
    list.forEach((r) => { if (valid(r) && !have.has(r.id)) { archive.push(r); have.add(r.id); added++; } });
    if (added) { archive.sort((a, b) => a.time - b.time); save(); }
    return added;
  }

  /* ---------- the cards, drawn once each (front and back) ---------- */

  const cache = new Map();                 // id|face → { cv, ready } (most recently used last)
  let texH = 700;
  function texture(rec, back) {
    const key = rec.id + (back ? '|b' : '|f');
    let tex = cache.get(key);
    if (tex) { cache.delete(key); cache.set(key, tex); return tex.ready ? tex.cv : null; }
    tex = { cv: document.createElement('canvas'), ready: false };
    cache.set(key, tex);
    while (cache.size > 48) cache.delete(cache.keys().next().value);
    const items = cardItems(rec.t, rec.pinned);
    const draw = () => {
      const r = texH / CARD.h;
      tex.cv.width = Math.round(CARD.w * r);
      tex.cv.height = Math.round(CARD.h * r);
      const k = tex.cv.getContext('2d');
      k.setTransform(r, 0, 0, r, 0, 0);
      if (back) drawBack(k, rec); else drawCard(k, items);
      tex.ready = true;
    };
    if (back) draw(); else Promise.all(items.map(loadItem)).then(draw);
    return null;
  }

  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const z = (n) => String(n).padStart(2, '0');

  // the back (Figma "Plot Screen"): the name on a red bar, the date and time, the message in a box
  function drawBack(k, rec) {
    k.fillStyle = '#000';
    k.fillRect(0, 0, CARD.w, CARD.h);
    if (assets.logo) k.drawImage(assets.logo, ...PRINT.logo);
    k.textBaseline = 'alphabetic';
    k.font = font(DESC.px);
    k.fillStyle = CREAM;
    k.textAlign = 'right';
    k.fillText(PRINT.head.text, PRINT.head.right, PRINT.head.top + baseline(k, DESC.px, DESC.lh));
    k.textAlign = 'left';

    k.fillStyle = RED;
    k.fillRect(58, 99, 744, 74);
    const px = 46.5;
    const fit = (text, maxW, big) => {
      for (let p = big; p > 12; p -= 1) { k.font = font(p); if (k.measureText(text).width <= maxW) return p; }
      return 12;
    };
    const nm = rec.name || 'ANONYMOUS';
    const np = fit(nm, 744 - 36, px);
    k.font = font(np);
    k.fillStyle = CREAM;
    k.fillText(nm, 76, 136 + capHeight(k, np) / 2);

    const d = new Date(rec.time || Date.now());
    k.font = font(px);
    const cap = capHeight(k, px);
    k.fillText(`${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`, 61, 228 + cap);
    k.fillText(`${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`, 61, 278 + cap);

    const box = [61, 445, 736, 378];
    k.strokeStyle = 'rgba(250,249,237,0.8)';
    k.lineWidth = 2;
    k.strokeRect(box[0] + 1, box[1] + 1, box[2] - 2, box[3] - 2);
    if (rec.message) {
      // as big as fits in the box
      for (let p = px; p >= 16; p -= 1.5) {
        k.font = font(p);
        const lh = p * 1.01;
        const lines = wrap(k, rec.message, box[2] - 28);
        if (lines.length * lh <= box[3] - 30 && lines.every((l) => k.measureText(l).width <= box[2] - 28)) {
          const top = box[1] + 25 + capHeight(k, p);
          lines.forEach((l, i) => k.fillText(l, box[0] + 13, top + i * lh));
          break;
        }
      }
    }
  }

  /* ---------- where each card is ---------- */

  const mod = (a, n) => ((a % n) + n) % n;
  // how far from the middle a card k slots away sits: wide near the middle, then in close
  // alternating columns above and below
  const F = (u) => (u < 1 ? 625 * u - 225 * u * u : 400 + (u - 1) * 175);

  function slot(k) {
    const d = k - s, ad = Math.abs(d);
    const g = smooth(0, 1, ad);
    const h = mix(CENTRE_H, SIZES[Math.floor(hash(k, 7) * SIZES.length)], g);
    const w = h * ASPECT;
    const x = W / 2 + Math.sign(d) * F(ad) + (hash(k, 11) - 0.5) * 60 * g;
    const y = mix(PH / 2, BANDS[mod(k, 2)] + (hash(k, 13) - 0.5) * 90, g);
    return { k, d, ad, x, y, w, h };
  }

  // every card shows its front, unless it was turned over
  function faceNow(k, now) {
    const f = flips.get(k);
    if (!f) return { back: false, sx: 1, lift: 1 };
    const p = clamp((now - f.t0) / 1000 / FLIP, 0, 1);
    const q = easeIO(p);
    return { back: q < 0.5 ? f.from : f.to, sx: Math.abs(Math.cos(Math.PI * q)), lift: 1 + 0.045 * Math.sin(Math.PI * q) };
  }
  const shows = (k) => { const f = flips.get(k); return f ? f.to : false; };

  function flipCentre(now = performance.now()) {
    if (!archive.length) return;
    const k = Math.round(s);
    if (Math.abs(s - k) > 0.4) return;
    const f = flips.get(k);
    if (f && now - f.t0 < FLIP * 500) return; // still turning
    flips.set(k, { from: shows(k), to: !shows(k), t0: now });
    tgt = k; // and it rests in the middle
  }

  /* ---------- moving ---------- */

  // a critically damped spring to tgt that carries the speed it had: no jolt when a hand lets go
  function spring(dt) {
    const n = Math.max(1, Math.ceil(dt * 240)), h = dt / n;
    for (let i = 0; i < n; i++) {
      v += (OMEGA * OMEGA * (tgt - s) - 2 * OMEGA * v) * h;
      s += v * h;
    }
    if (Math.abs(tgt - s) < 1e-4 && Math.abs(v) < 1e-3) { s = tgt; v = 0; }
  }
  // where to come to rest: the nearest card, a little ahead in the direction it was going
  const restOn = () => Math.round(s + clamp(v * 0.16, -0.6, 0.6));

  function move(now, dt) {
    if (dragging) return;
    // a hand out to one side: the postcards run that way; towards the middle they slow down
    if (hand.seen && !hand.fist) {
      const dx = hand.sx - 0.5;
      const m = smooth(HAND.dead, HAND.full, Math.abs(dx));
      if (m > 0) {
        const want = Math.sign(dx) * HAND.vmax * m;
        v += (want - v) * (1 - Math.exp(-dt * HAND.follow));
        s += v * dt;
        tgt = null;
        return;
      }
    }
    // nobody there for a while: one card along every few seconds
    if (now - lastInput > 12000 && archive.length > 1) {
      if (now > nextDrift) { tgt = Math.round(tgt ?? s) + 1; nextDrift = now + 5000; }
    } else nextDrift = now + 2500;
    if (tgt === null) tgt = restOn();
    spring(dt);
  }

  /* ---------- drawing (on the screen's canvas, in its coordinates) ---------- */

  let lastFrame = 0;
  function draw(c, now) {
    const dt = lastFrame ? Math.min(0.05, (now - lastFrame) / 1000) : 1 / 60;
    lastFrame = now;
    track(now);
    move(now, dt);

    c.fillStyle = CREAM;
    c.fillRect(-2, -2, W + 4, PH + 4);
    const n = archive.length;
    const E = entry ? (now - entry.t0) / 1000 : 9;
    if (E > 4) entry = null;
    if (n) {
      const R = Math.ceil((W / 2 + 300 - 400) / 175) + 3;
      const list = [];
      for (let k = Math.floor(s) - R; k <= Math.ceil(s) + R; k++) list.push(slot(k));
      list.sort((a, b) => b.ad - a.ad);
      list.forEach((sl) => {
        const rec = archive[mod(sl.k, n)];
        let { x, y, w, h } = sl;
        let alpha = 1, grow = 1;
        if (entry && sl.k === entry.k) {
          // the postcard just uploaded glides from where it was signed into the middle
          const p = glide(clamp((E - 0.05) / 1.25, 0, 1));
          const [fx, fy, fw, fh] = entry.from;
          x = mix(fx + fw / 2, x, p); y = mix(fy + fh / 2, y, p);
          w = mix(fw, w, p); h = mix(fh, h, p);
        } else if (entry) {
          // and the others come in around it, the nearest first
          const p = glide(clamp((E - 0.45 - 0.06 * sl.ad) / 0.9, 0, 1));
          alpha = p;
          grow = 0.9 + 0.1 * p;
          y += (1 - p) * 26 * Math.sign(sl.y - PH / 2 || 1);
        }
        if (x + w / 2 < -20 || x - w / 2 > W + 20) return;
        // a card turned over turns back once it leaves the middle
        const f = flips.get(sl.k);
        if (f && sl.ad > 0.5 && f.to && now - f.t0 > FLIP * 1000) flips.set(sl.k, { from: true, to: false, t0: now });
        else if (f && !f.to && now - f.t0 > FLIP * 1000) flips.delete(sl.k);
        const { back, sx, lift } = faceNow(sl.k, now);
        const tex = texture(rec, back);
        c.globalAlpha = alpha;
        c.save();
        c.translate(x, y);
        c.scale(Math.max(0.01, sx) * grow * lift, grow * lift);
        if (tex) c.drawImage(tex, -w / 2, -h / 2, w, h);
        else { c.fillStyle = '#000'; c.fillRect(-w / 2, -h / 2, w, h); }
        c.restore();
        c.globalAlpha = 1;
      });
    }

    // the hand, where the camera sees it: a soft red ring that closes to a dot for a fist
    hand.seenA = mix(hand.seenA, hand.seen ? 1 : 0, 1 - Math.exp(-dt * 8));
    hand.fistA = mix(hand.fistA || 0, hand.fist ? 1 : 0, 1 - Math.exp(-dt * 12));
    hand.dx = mix(hand.dx ?? hand.sx, hand.sx, 1 - Math.exp(-dt * 14));
    hand.dy = mix(hand.dy ?? hand.sy, hand.sy, 1 - Math.exp(-dt * 14));
    if (hand.seenA > 0.01) {
      const hx = hand.dx * W, hy = hand.dy * PH;
      c.globalAlpha = 0.9 * hand.seenA;
      c.strokeStyle = RED;
      c.fillStyle = RED;
      c.lineWidth = 4;
      c.beginPath();
      c.arc(hx, hy, mix(26, 18, hand.fistA), 0, Math.PI * 2);
      c.stroke();
      c.globalAlpha = hand.seenA * hand.fistA;
      c.fill();
      c.globalAlpha = 1;
    }

    // how it works, small at the bottom
    c.globalAlpha = entry ? smooth(1.3, 2.1, E) : 1;
    c.font = font(DESC.px);
    c.fillStyle = 'rgba(0,0,0,0.5)';
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    const hint = camera === 'on' ? 'MOVE YOUR HAND LEFT OR RIGHT TO GO THROUGH THE POSTCARDS · MAKE A FIST TO TURN THE ONE IN THE MIDDLE OVER'
      : camera === 'starting' ? 'STARTING THE CAMERA…'
        : 'DRAG OR USE ← → TO GO THROUGH THE POSTCARDS · TAP TO TURN THE ONE IN THE MIDDLE OVER';
    c.fillText(hint, W / 2, PH - 34);
    c.textAlign = 'left';
    c.globalAlpha = 1;

    if (showVideo && video && video.readyState >= 2) {
      const vw = 320, vh = vw * (video.videoHeight / video.videoWidth || 0.75);
      c.save();
      c.translate(W - 30, 30);
      c.scale(-1, 1); // mirrored, like a mirror
      c.drawImage(video, 0, 0, vw, vh);
      c.restore();
    }
  }

  /* ---------- hands (MediaPipe gesture recognizer, through the camera) ---------- */

  async function startCamera() {
    if (camera !== 'off') return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { camera = 'none'; return; }
    camera = 'starting';
    try {
      video = document.createElement('video');
      video.playsInline = true;
      video.muted = true;
      video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
      await video.play();
      const vision = await import(MEDIAPIPE + '/vision_bundle.mjs');
      const files = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE + '/wasm');
      const make = (delegate) => vision.GestureRecognizer.createFromOptions(files, {
        baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numHands: 1,
      });
      try { recognizer = await make('GPU'); } catch (e) { recognizer = await make('CPU'); }
      camera = 'on';
    } catch (e) {
      camera = 'none';
      console.warn('No camera or hand tracking:', e);
    }
  }

  function track(now) {
    if (!recognizer || !video || video.readyState < 2 || video.currentTime === lastVideoTime) return;
    lastVideoTime = video.currentTime;
    let res = null;
    try { res = recognizer.recognizeForVideo(video, now); } catch (e) { return; }
    feed(res && res.landmarks && res.landmarks.length ? {
      landmarks: res.landmarks,
      fist: (res.gestures || []).some((g) => g[0] && g[0].categoryName === 'Closed_Fist' && g[0].score > 0.55),
    } : null, now);
  }

  // one camera frame's hand → where it is, and the fist (also how tests drive it)
  function feed(f, now = performance.now()) {
    if (!f) {
      if (++hand.goneN > 4) { hand.seen = false; hand.fist = false; } // a missed frame or two isn't letting go
      hand.fistN = 0;
      if (++hand.openN > 3) hand.latched = false;
      return;
    }
    hand.goneN = 0;
    const lm = f.landmarks[0];
    const palm = [0, 5, 9, 13, 17].map((i) => lm[i]);
    const x = 1 - palm.reduce((a, p) => a + p.x, 0) / palm.length; // mirrored, like a mirror
    const y = palm.reduce((a, p) => a + p.y, 0) / palm.length;
    if (!hand.seen) { hand.sx = x; hand.sy = y; }
    hand.seen = true;
    hand.sx = mix(hand.sx, x, 0.45);
    hand.sy = mix(hand.sy, y, 0.45);
    lastInput = now;
    if (f.fist) {
      hand.openN = 0;
      if (++hand.fistN >= 3 && !hand.latched) { hand.latched = true; hand.fist = true; tgt = restOn(); flipCentre(now); }
      return;
    }
    hand.fistN = 0;
    if (++hand.openN > 3) { hand.latched = false; hand.fist = false; }
  }

  /* ---------- touch, mouse and keys (the screen passes them on in the plot) ---------- */

  let dragging = false, dragX = 0, moved = 0, dragT = 0;
  function pointerDown(x) {
    dragging = true; dragX = x; moved = 0; dragT = performance.now(); v = 0; tgt = null;
    lastInput = dragT;
  }
  function pointerMove(x) {
    if (!dragging) return;
    const now = performance.now();
    const dx = x - dragX;
    dragX = x;
    moved += Math.abs(dx);
    const ds = -dx / 330;
    s += ds;
    v = mix(v, ds / Math.max((now - dragT) / 1000, 1 / 120), 0.4);
    dragT = now;
    lastInput = now;
  }
  function pointerUp() {
    if (!dragging) return;
    dragging = false;
    if (performance.now() - dragT > 90) v = 0; // held still before letting go
    if (moved < 8) { tgt = restOn(); flipCentre(); return; }
    tgt = Math.round(s + clamp(v * 0.22, -2, 2)); // flicked: glides on to a card
  }
  let wheelEnd = 0;
  function wheel(d) {
    s += d / 500;
    v = 0;
    tgt = s;
    lastInput = performance.now();
    clearTimeout(wheelEnd);
    wheelEnd = setTimeout(() => { tgt = Math.round(s); }, 140);
  }
  function key(e) {
    lastInput = performance.now();
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { tgt = Math.round(tgt ?? s) + 1; return true; }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { tgt = Math.round(tgt ?? s) - 1; return true; }
    if (e.key === ' ') { flipCentre(); return true; }
    if (e.key === 'v' || e.key === 'V') { showVideo = !showVideo; return true; }
    return false;
  }

  /* ---------- in and out ---------- */

  function layout() {
    const h = Math.round(Math.min(CARD.h, CENTRE_H * App.k * 1.1));
    if (Math.abs(h - texH) > 40) { texH = h; cache.clear(); }
  }

  // UPLOAD: this postcard comes to rest in the middle, the others come in around it
  // (rect: where it was on the screen; card: it, already drawn)
  function enter(rec, rect, card) {
    merge([rec]);
    const n = archive.length, i = Math.max(0, archive.findIndex((r) => r.id === rec.id));
    let k = Math.round(s);
    k += mod(i - k, n);
    s = tgt = k; v = 0;
    flips.clear();
    const now = performance.now();
    entry = { t0: now, k, from: rect };
    lastInput = now;
    lastFrame = 0;
    if (card) { cache.delete(rec.id + '|f'); cache.set(rec.id + '|f', { cv: card, ready: true }); }
    startCamera();
  }

  // one uploaded on another screen
  function add(rec) { merge([rec]); }

  function takeArchive(part) {
    if (part && Array.isArray(part.list)) merge(part.list);
  }

  function remove(id) {
    const before = archive.length;
    archive = archive.filter((r) => r.id !== id);
    if (archive.length !== before) { save(); flips.clear(); }
  }

  function refresh() { cache.clear(); }

  // seconds since anyone did anything here
  const idle = (now) => (now - lastInput) / 1000;

  async function init() {
    layout();
    const kept = await store.get('archive');
    if (Array.isArray(kept)) merge(kept);
    s = Math.max(0, archive.length - 1);
    // the screen of an exhibit: the camera is set up straight away, so it is ready (and allowed) by the first plot
    if (App.view === 'screen') startCamera();
  }

  return {
    init, layout, enter, add, takeArchive, remove, refresh, feed, flipCentre, draw, idle, IDLE,
    pointerDown, pointerMove, pointerUp, wheel, key, startCamera,
    get archive() { return archive; }, get s() { return s; }, get camera() { return camera; },
  };
})();
