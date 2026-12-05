// The plot screen (#plot, Figma "Plot Screen"): every postcard uploaded, scattered on cream and scrolling
// sideways for ever. Always on. People wave a hand in front of the camera to move through them; a fist
// turns the card in the middle over, to its back: the name, date and time, and message.
// Without a camera (or to set it up): drag, the mouse wheel or ← →; a click, Space or Enter turns the card.
// V shows the camera, F full screen. The postcards are kept here too, so it shows them without the panel.

'use strict';

window.Plot = (() => {
  if ((location.hash || '').replace('#', '') !== 'plot') return null;

  const PH = 1289;                       // the frame's height (Figma "Plot Screen", 2090 × 1289)
  const CENTRE_H = 652;                  // the card in the middle
  const SIZES = [436, 400, 330, 308, 272]; // the others, scattered (heights)
  const BANDS = [450, 930];              // where the others sit, above and below the middle
  const ASPECT = CARD.w / CARD.h;
  const BACK_SHARE = 0.3;                // as in the design, some cards show their back
  const HAND_GAIN = 5;                   // slots moved by a hand moving across the whole camera picture
  const MEDIAPIPE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  const MODEL = 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';

  const cv = document.createElement('canvas');
  cv.id = 'plot';
  cv.setAttribute('aria-label', 'All the postcards');
  document.body.appendChild(cv);
  const c = cv.getContext('2d');

  let archive = [];                      // the records, oldest first
  let W = 2090, scale = 1, dpr = 1;
  let s = 0, v = 0, tgt = null, lastInput = performance.now(), lastFrame = performance.now();
  const flips = new Map();               // slot → { from, to, t0 } (true = back)
  const arrive = new Map();              // id → time it came in
  let fade0 = 0;
  const hand = { x: 0.5, y: 0.5, seen: false, fist: false, prevX: null, fistN: 0, openN: 0, latched: false };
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

  const cache = new Map();               // id|face → canvas (most recently used last)
  let texH = 600;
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
  const faceOf = (k) => hash(k, 3) < BACK_SHARE;

  function slot(k, now) {
    const d = k - s, ad = Math.abs(d);
    const g = smooth(0, 1, ad);
    const h = mix(CENTRE_H, SIZES[Math.floor(hash(k, 7) * SIZES.length)], g);
    const w = h * ASPECT;
    const x = W / 2 + Math.sign(d) * F(ad) + (hash(k, 11) - 0.5) * 60 * g;
    const y = mix(PH / 2, BANDS[mod(k, 2)] + (hash(k, 13) - 0.5) * 90, g);
    return { k, d, ad, x, y, w, h };
  }

  function faceNow(k, now) {
    const f = flips.get(k);
    const base = faceOf(k);
    if (!f) return { back: base, sx: 1 };
    const p = clamp((now - f.t0) / 650, 0, 1);
    return { back: p < 0.5 ? f.from : f.to, sx: Math.abs(Math.cos(Math.PI * p)) };
  }

  function flipCentre(now = performance.now()) {
    if (!archive.length) return;
    const k = Math.round(s);
    if (Math.abs(s - k) > 0.35) return;
    const f = flips.get(k);
    const cur = f ? f.to : faceOf(k);
    flips.set(k, { from: cur, to: !cur, t0: now });
    tgt = k; // hold it in the middle
  }

  /* ---------- drawing ---------- */

  function draw(now) {
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    track(now, dt);
    move(now, dt);

    c.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
    c.fillStyle = CREAM;
    c.fillRect(0, 0, W, PH);
    const n = archive.length;
    if (!n) {
      c.fillStyle = '#000';
      c.font = font(46.5);
      c.textAlign = 'center';
      c.fillText('NO POSTCARDS YET', W / 2, PH / 2);
      c.font = font(DESC.px);
      c.fillText('PRESS P ON THE SLIDER, THEN UPLOAD ON THE SCREEN', W / 2, PH / 2 + 46);
      c.textAlign = 'left';
    } else {
      const R = Math.ceil((W / 2 + 300 - 400) / 175) + 3;
      const list = [];
      for (let k = Math.floor(s) - R; k <= Math.ceil(s) + R; k++) list.push(slot(k, now));
      list.sort((a, b) => b.ad - a.ad);
      const sceneA = fade0 ? smooth(0, 0.8, (now - fade0) / 1000) : 1;
      list.forEach((sl) => {
        const rec = archive[mod(sl.k, n)];
        let { x, y, w, h } = sl;
        if (x + w / 2 < 0 || x - w / 2 > W) return;
        // a card that just came in rises from below
        const a = arrive.get(rec.id);
        let alpha = sceneA;
        if (a && Math.abs(sl.d) < 0.6) {
          const p = easeIO(clamp((now - a) / 1300, 0, 1));
          y += (1 - p) * (PH + h);
          alpha = 1;
        }
        // cards that drift away from the middle turn back to how they were
        const f = flips.get(sl.k);
        if (f && sl.ad > 0.7 && f.to !== faceOf(sl.k) && now - f.t0 > 650) flips.set(sl.k, { from: f.to, to: faceOf(sl.k), t0: now });
        if (f && sl.ad > 2.5) flips.delete(sl.k);
        const { back, sx } = faceNow(sl.k, now);
        const tex = texture(rec, back);
        c.globalAlpha = alpha;
        c.save();
        c.translate(x, y);
        c.scale(Math.max(0.02, sx), 1);
        if (tex) c.drawImage(tex, -w / 2, -h / 2, w, h);
        else { c.fillStyle = '#000'; c.fillRect(-w / 2, -h / 2, w, h); }
        c.restore();
        c.globalAlpha = 1;
      });
    }

    // the hand, where the camera sees it
    if (hand.seen) {
      const hx = hand.x * W, hy = hand.y * PH;
      c.strokeStyle = RED;
      c.fillStyle = RED;
      c.lineWidth = 4;
      c.beginPath();
      c.arc(hx, hy, hand.fist ? 20 : 26, 0, Math.PI * 2);
      if (hand.fist) c.fill(); else c.stroke();
    }

    // how it works, small at the bottom
    c.font = font(DESC.px);
    c.fillStyle = 'rgba(0,0,0,0.55)';
    c.textAlign = 'center';
    const hint = camera === 'on' ? 'WAVE YOUR HAND TO MOVE THROUGH THE POSTCARDS · MAKE A FIST TO TURN THE ONE IN THE MIDDLE OVER'
      : camera === 'starting' ? 'STARTING THE CAMERA…'
        : 'DRAG OR USE ← → TO MOVE THROUGH THE POSTCARDS · CLICK TO TURN THE ONE IN THE MIDDLE OVER';
    c.fillText(hint, W / 2, PH - 34);
    c.textAlign = 'left';

    if (showVideo && video && video.readyState >= 2) {
      const vw = 320, vh = vw * (video.videoHeight / video.videoWidth || 0.75);
      c.save();
      c.translate(W - 30, 30);
      c.scale(-1, 1); // mirrored, like a mirror
      c.drawImage(video, 0, 0, vw, vh);
      c.restore();
    }
    requestAnimationFrame(draw);
  }

  // scrolling: follows a hand or a drag, glides on, settles on a card; drifts slowly when no one is there
  function move(now, dt) {
    if (dragging || (hand.seen && !hand.fist && hand.prevX !== null)) return;
    if (tgt !== null) {
      s += (tgt - s) * (1 - Math.exp(-dt * 6));
      v = 0;
      if (Math.abs(tgt - s) < 0.001) { s = tgt; }
      if (now - lastInput > 9000) tgt = null;
      return;
    }
    if (now - lastInput > 12000 && archive.length > 1) {
      v = mix(v, 0.12, 1 - Math.exp(-dt * 0.8)); // nobody there: a slow drift
      s += v * dt;
      return;
    }
    s += v * dt;
    v *= Math.exp(-dt * 1.8);
    if (Math.abs(v) < 0.35) s += (Math.round(s) - s) * (1 - Math.exp(-dt * 5));
  }

  /* ---------- hands (MediaPipe gesture recognizer, through the camera) ---------- */

  async function startCamera() {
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
        baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numHands: 2,
      });
      try { recognizer = await make('GPU'); } catch (e) { recognizer = await make('CPU'); }
      camera = 'on';
    } catch (e) {
      camera = 'none';
      console.warn('No camera or hand tracking:', e);
    }
  }

  function track(now, dt) {
    if (!recognizer || !video || video.readyState < 2 || video.currentTime === lastVideoTime) return;
    lastVideoTime = video.currentTime;
    let res = null;
    try { res = recognizer.recognizeForVideo(video, now); } catch (e) { return; }
    feed(res && res.landmarks && res.landmarks.length ? {
      landmarks: res.landmarks,
      fist: (res.gestures || []).some((g) => g[0] && g[0].categoryName === 'Closed_Fist' && g[0].score > 0.55),
    } : null, now, dt);
  }

  // one camera frame's hands → the hand cursor, scrolling and the fist (also how tests drive it)
  function feed(f, now = performance.now(), dt = 1 / 30) {
    if (!f) {
      hand.seen = false;
      if (hand.prevX !== null && Math.abs(v) < 0.35) tgt = Math.round(s); // let go: settle
      hand.prevX = null;
      hand.fistN = 0;
      if (++hand.openN > 3) hand.latched = false;
      return;
    }
    const lm = f.landmarks[0];
    const palm = [0, 5, 9, 13, 17].map((i) => lm[i]);
    const x = 1 - palm.reduce((a, p) => a + p.x, 0) / palm.length; // mirrored, like a mirror
    const y = palm.reduce((a, p) => a + p.y, 0) / palm.length;
    hand.seen = true;
    hand.x = mix(hand.x, x, 0.5);
    hand.y = mix(hand.y, y, 0.5);
    lastInput = now;
    if (f.fist) {
      hand.openN = 0;
      hand.prevX = null;
      if (++hand.fistN >= 3 && !hand.latched) { hand.latched = true; hand.fist = true; flipCentre(now); }
      return;
    }
    hand.fistN = 0;
    if (++hand.openN > 3) { hand.latched = false; hand.fist = false; }
    if (hand.prevX !== null) {
      const ds = -(hand.x - hand.prevX) * HAND_GAIN;
      s += ds;
      v = mix(v, ds / Math.max(dt, 1 / 120), 0.3);
      tgt = null;
    }
    hand.prevX = hand.x;
  }

  /* ---------- mouse, touch, keys ---------- */

  let dragging = false, dragX = 0, moved = 0, dragT = 0;
  cv.addEventListener('pointerdown', (e) => {
    dragging = true; dragX = e.clientX; moved = 0; dragT = performance.now(); v = 0; tgt = null;
    lastInput = dragT;
    cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const now = performance.now();
    const dx = e.clientX - dragX;
    dragX = e.clientX;
    moved += Math.abs(dx);
    const ds = -dx / scale / 330;
    s += ds;
    v = mix(v, ds / Math.max((now - dragT) / 1000, 1 / 120), 0.4);
    dragT = now;
    lastInput = now;
  });
  const up = () => {
    if (!dragging) return;
    dragging = false;
    if (moved < 6) flipCentre();
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    s += (e.deltaX + e.deltaY) / 500;
    v = 0; tgt = null;
    lastInput = performance.now();
    clearTimeout(wheelEnd);
    wheelEnd = setTimeout(() => { tgt = Math.round(s); }, 160);
  }, { passive: false });
  let wheelEnd = 0;
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    lastInput = performance.now();
    if (e.key === 'ArrowRight') { tgt = Math.round(tgt ?? s) + 1; e.preventDefault(); }
    else if (e.key === 'ArrowLeft') { tgt = Math.round(tgt ?? s) - 1; e.preventDefault(); }
    else if (e.key === ' ' || e.key === 'Enter') { flipCentre(); e.preventDefault(); }
    else if (e.key === 'v' || e.key === 'V') showVideo = !showVideo;
    else if (e.key === 'f' || e.key === 'F') {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen?.().catch(() => {});
    }
  });

  /* ---------- in and out ---------- */

  function layout() {
    const vw = innerWidth, vh = innerHeight;
    dpr = Math.min(2, devicePixelRatio || 1);
    scale = vh / PH;
    W = vw / scale;
    cv.width = Math.round(vw * dpr);
    cv.height = Math.round(vh * dpr);
    cv.style.width = vw + 'px';
    cv.style.height = vh + 'px';
    const h = Math.round(Math.min(CARD.h, CENTRE_H * scale * dpr * 1.05));
    if (Math.abs(h - texH) > 40) { texH = h; cache.clear(); }
  }

  // a postcard uploaded just now: it comes in at the middle, rises, then shows its back for a while
  function add(rec, animate) {
    if (!merge([rec]) || !animate) return;
    const n = archive.length, i = archive.findIndex((r) => r.id === rec.id);
    let k = Math.round(s);
    k += mod(i - k, n);
    if (k - s > n / 2) k -= n;
    s = k; tgt = k; v = 0;
    flips.clear();
    const now = performance.now();
    arrive.set(rec.id, now);
    fade0 = now;
    lastInput = now;
    flips.set(k, { from: false, to: true, t0: now + 1900 });
    setTimeout(() => {
      const f = flips.get(k);
      if (f && f.to) flips.set(k, { from: true, to: false, t0: performance.now() });
    }, 9000);
  }

  function takeArchive(part) {
    if (part && Array.isArray(part.list)) merge(part.list);
  }

  function remove(id) {
    const before = archive.length;
    archive = archive.filter((r) => r.id !== id);
    if (archive.length !== before) { save(); flips.clear(); }
  }

  function refresh() { cache.clear(); }

  async function init() {
    document.title = 'Cosmic Scale · Plot';
    layout();
    addEventListener('resize', layout);
    const kept = await store.get('archive');
    if (Array.isArray(kept)) merge(kept);
    s = Math.max(0, archive.length - 1);
    requestAnimationFrame(draw);
    loadItems();
    // always on: keep the display awake
    const awake = () => { if (document.visibilityState === 'visible' && navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {}); };
    awake();
    document.addEventListener('visibilitychange', awake);
    startCamera();
  }

  return { init, layout, add, takeArchive, remove, refresh, feed, flipCentre, get archive() { return archive; }, get s() { return s; }, get camera() { return camera; } };
})();
