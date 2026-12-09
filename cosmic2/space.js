// The postcards on the laptop (Figma 1.5, 1.6): every postcard made so far, scattered on cream, the one in
// the middle bigger. The new one comes up from the bottom into a gap that opens in the middle.
//
// Hands, through the laptop's camera: a hand to the right moves the postcards from left to right, a hand to
// the left from right to left, faster the further out it is; towards the middle they slow down and the
// nearest comes to rest in the middle. A fist turns that one over (its text side) and back; it turns back by
// itself once it moves on. With no hand they drift along by themselves, and now and then one turns over.
// Without a camera: drag, the mouse wheel or ← →; a click or Space turns the middle one over.
// The postcards are kept on the laptop (IndexedDB).

'use strict';

const Space = (() => {
  const CENTRE_H = 690;                    // the one in the middle (Figma 1.6: 480 × 720, 1.5: 432 × 648)
  const SIZES = [436, 400, 330, 308, 272]; // the others, scattered (heights)
  const BANDS = [450, 930];                // where the others sit, above and below the middle
  const ASPECT = CARD.w / CARD.h;
  const WRAP = 10;                         // from this many on, they go round and round
  const OMEGA = 7.5;                       // the spring that brings a card to rest (critically damped)
  const HAND = { dead: 0.07, full: 0.4, vmax: 4.8, follow: 3.2 }; // slots a second at the edge; how fast it follows
  const DRIFT = { v: 0.5, after: 2500, follow: 1.1 };           // no hand: slots a second, after how long, how gently
  const TURN = { every: [4000, 8000], hold: [3500, 6000], most: 2 }; // the cards that turn over by themselves
  const SIZE_OVER = 1.5;                   // a card grows to the middle size over this many slots
  const FLIP = 0.72;

  let archive = [];                        // ring order: each new one goes in just after the middle one
  let s = 0, v = 0, tgt = null, lastInput = performance.now(), driftDir = 1, nextTurn = 0, holdUntil = 0;
  const flips = new Map();
  let entry = null;                        // { t0, k, rec }: the new one coming up from the bottom
  let shown = null;                        // { t0, out }: the space fading in (or out)
  const hand = { sx: 0.5, sy: 0.5, seen: false, seenA: 0, fist: false, fistA: 0, fistN: 0, openN: 0, goneN: 0, latched: false };
  const cam = Hands.create({ numHands: 1, width: 640, height: 480 });
  let showVideo = false;

  /* ---------- kept here ---------- */

  const store = (() => {
    let db = null;
    const open = () => db || (db = new Promise((resolve, reject) => {
      const r = indexedDB.open('cosmic-scale-2', 1);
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
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => store.set('cards', archive), 400); };
  const valid = (r) => r && typeof r.id === 'string' && BY_SLUG.has(r.a) && BY_SLUG.has(r.b);

  /* ---------- the cards, drawn once each (both faces) ---------- */

  // two sizes: 'hi' for the one in the middle, 'lo' for the rest. Asked for ahead of time (the cards about to
  // come in) and made one at a time, nearest first, so a card never comes in black or holds up a frame.
  const caches = { hi: new Map(), lo: new Map() };
  const LIMIT = { hi: 6, lo: 40 };
  const tex = { hi: 700, lo: 360 };
  let asked = new Map(), making = false;
  function faces(rec, tier, prio = 0) {
    const m = caches[tier], f = m.get(rec.id);
    if (f) { m.delete(rec.id); m.set(rec.id, f); return f; }
    const key = tier + rec.id, o = asked.get(key);
    if (!o || prio < o.prio) asked.set(key, { rec, tier, prio });
    return null;
  }
  function makeNext() {
    if (making || !asked.size) { asked = new Map(); return; }
    let job = null;
    asked.forEach((j) => { if (!job || j.prio < job.prio) job = j; });
    asked = new Map();
    if (caches[job.tier].has(job.rec.id)) return;
    making = true;
    const h = tex[job.tier];
    cardFaces(job.rec, h).then((r) => {
      making = false;
      if (tex[job.tier] !== h) return;
      const m = caches[job.tier];
      m.set(job.rec.id, r);
      while (m.size > LIMIT[job.tier]) m.delete(m.keys().next().value);
    }, () => { making = false; });
  }

  /* ---------- where each card is ---------- */

  const mod = (a, n) => ((a % n) + n) % n;
  const wraps = () => archive.length >= WRAP;
  const recAt = (k) => (wraps() ? archive[mod(k, archive.length)] : archive[k]);
  // how far from the middle a card u slots away sits: wide near the middle, then close together
  const F = (u) => (u < 1 ? 625 * u - 225 * u * u : 400 + (u - 1) * 175);

  // kv: where it is (in slots, may be between two); k: its slot, which sets its size and whether it sits
  // above or below (they alternate). While a gap opens, the cards after it move one slot on, so they
  // change from kOld's size and place to k's as they go (gm: 0 → 1).
  function slot(kv, k, kOld = k, gm = 1) {
    const d = kv - s, ad = Math.abs(d);
    const g = smooth(0, SIZE_OVER, ad);
    const sc = (j) => [SIZES[Math.floor(hash(j, 7) * SIZES.length)], (hash(j, 11) - 0.5) * 60, BANDS[mod(j, 2)] + (hash(j, 13) - 0.5) * 90];
    const A = sc(kOld), B = kOld === k ? A : sc(k), e = easeIO(gm);
    const h = mix(CENTRE_H, mix(A[0], B[0], e), g);
    const w = h * ASPECT;
    const x = W / 2 + Math.sign(d) * F(ad) + mix(A[1], B[1], e) * g;
    const y = mix(H / 2, mix(A[2], B[2], e), g);
    return { k, kv, d, ad, x, y, w, h };
  }

  // every card shows its pictures, unless it was turned over (its text side)
  function faceNow(k, now) {
    const f = flips.get(k);
    if (!f) return { text: false, sx: 1, lift: 1 };
    const p = clamp((now - f.t0) / 1000 / FLIP, 0, 1);
    const q = easeIO(p);
    return { text: q < 0.5 ? f.from : f.to, sx: Math.abs(Math.cos(Math.PI * q)), lift: 1 + 0.045 * Math.sin(Math.PI * q) };
  }
  const shows = (k) => { const f = flips.get(k); return f ? f.to : false; };
  function flipCentre(now = performance.now()) {
    if (!archive.length || entry) return;
    const k = Math.round(s);
    if (Math.abs(s - k) > 0.4 || !recAt(k)) return;
    const f = flips.get(k);
    if (f && now - f.t0 < FLIP * 500) return;
    flips.set(k, { from: shows(k), to: !shows(k), t0: now });
    tgt = k;
  }

  /* ---------- moving ---------- */

  function spring(dt) {
    const n = Math.max(1, Math.ceil(dt * 240)), h = dt / n;
    for (let i = 0; i < n; i++) {
      v += (OMEGA * OMEGA * (tgt - s) - 2 * OMEGA * v) * h;
      s += v * h;
    }
    if (Math.abs(tgt - s) < 1e-4 && Math.abs(v) < 1e-3) { s = tgt; v = 0; }
  }
  const bound = (k) => (wraps() ? k : clamp(k, 0, Math.max(0, archive.length - 1)));
  const restOn = () => bound(Math.round(s + clamp(v * 0.16, -0.6, 0.6)));

  function advance(dt) {
    s += v * dt;
    if (!wraps()) {
      const b = clamp(s, -0.2, Math.max(0, archive.length - 1) + 0.2);
      if (b !== s) { s = b; v = 0; }
    }
  }
  function move(now, dt) {
    if (entry || dragging) return;
    if (hand.seen && !hand.fist && archive.length > 1) {
      const dx = hand.sx - 0.5;
      const m = smooth(HAND.dead, HAND.full, Math.abs(dx));
      if (m > 0) {
        // the hand to the right carries them to the right (and the other way)
        const want = -Math.sign(dx) * HAND.vmax * m;
        v += (want - v) * (1 - Math.exp(-dt * HAND.follow));
        advance(dt);
        driftDir = Math.sign(v) || driftDir;
        tgt = null;
        return;
      }
    } else if (!hand.seen && archive.length > 1 && now - lastInput > DRIFT.after && now > holdUntil) {
      // nobody there: they drift along by themselves (back and forth when there are too few to go round)
      if (!wraps()) {
        const last = archive.length - 1;
        if (driftDir > 0 && s > last - 0.4) driftDir = -1;
        else if (driftDir < 0 && s < 0.4) driftDir = 1;
      }
      v += (driftDir * DRIFT.v - v) * (1 - Math.exp(-dt * DRIFT.follow));
      advance(dt);
      tgt = null;
      return;
    }
    if (tgt === null) tgt = restOn();
    tgt = bound(tgt);
    spring(dt);
  }

  // now and then a card turns over by itself, and back again a while later (a few at most)
  function turnSome(list, now) {
    if (now < nextTurn || entry) return;
    nextTurn = now + mix(TURN.every[0], TURN.every[1], Math.random());
    flips.forEach((f, k) => { if (Math.abs(k - s) > 14) flips.delete(k); });
    let turned = 0;
    flips.forEach((f) => { if (f.until && f.to) turned++; });
    if (turned >= TURN.most) return;
    const can = list.filter((sl) => !sl.coming && sl.ad < 4.5 && !flips.has(sl.k));
    if (!can.length) return;
    const sl = can[Math.floor(Math.random() * can.length)];
    flips.set(sl.k, { from: false, to: true, t0: now, until: now + FLIP * 1000 + mix(TURN.hold[0], TURN.hold[1], Math.random()) });
  }

  /* ---------- drawing ---------- */

  let lastFrame = 0;
  // view: what of the design is visible (the window may be wider); k: real pixels per design pixel
  function draw(c, now, view, k) {
    const dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 1 / 60;
    lastFrame = now;
    track(now);
    move(now, dt);
    const hiH = Math.round(Math.min(2000, CENTRE_H * k * 1.05)), loH = Math.round(clamp(Math.max(...SIZES) * k * 1.05, 200, 900));
    if (Math.abs(hiH - tex.hi) > 60) { tex.hi = hiH; caches.hi.clear(); }
    if (Math.abs(loH - tex.lo) > 40) { tex.lo = loH; caches.lo.clear(); }

    const sh = shown ? (now - shown.t0) / 1000 : 9;
    const fadeOut = shown && shown.out ? 1 - smooth(0, 0.6, sh) : 1;
    let g = 1, E = 0;
    if (entry) {
      E = (now - entry.t0) / 1000;
      g = glide(clamp(E / 1.15, 0, 1));
      s = entry.k - 1 + g;
      if (E > 2.2) { s = tgt = entry.k; v = 0; entry = null; g = 1; holdUntil = now + 5000; } // the new one stays a moment
    }
    const n = archive.length;
    if (n) {
      const half = Math.max(W / 2 - view.x0, view.x1 - W / 2);
      const R = Math.ceil((half + 300 - 400) / 175) + 3;
      const list = [];
      for (let k = Math.floor(s) - R; k <= Math.ceil(s) + R; k++) {
        if (!recAt(k)) continue;
        if (entry && k === entry.k) continue;
        list.push(entry && k > entry.k ? slot(k - 1 + g, k, k - 1, g) : slot(k, k));
      }
      if (entry) list.push({ ...slot(entry.k, entry.k), coming: true });
      list.sort((a, b) => (a.coming ? 1 : b.coming ? -1 : b.ad - a.ad));
      // the ones about to come in, ready before they do
      for (let j = Math.floor(s) - R - 4; j <= Math.ceil(s) + R + 4; j++) { const r = recAt(j); if (r) faces(r, 'lo', Math.abs(j - s) + 1); }
      if (!shown || !shown.out) turnSome(list, now);
      list.forEach((sl) => {
        const rec = recAt(sl.k);
        let { x, y, w, h } = sl;
        let alpha = fadeOut;
        if (sl.coming) {
          // from the bottom of the screen (Figma 1.5 → 1.6)
          const p = glide(clamp((E - 0.2) / 1.5, 0, 1));
          const fw = 460, fh = fw / ASPECT;
          x = mix(W / 2, x, p); y = mix(H + fh / 2 + 10, y, p);
          w = mix(fw, w, p); h = mix(fh, h, p);
        } else if (shown && !shown.out) {
          // coming in, the nearest first
          const p = glide(clamp((sh - 0.25 - 0.07 * sl.ad) / 0.9, 0, 1));
          alpha *= p;
          y += (1 - p) * 26 * Math.sign(sl.y - H / 2 || 1);
        }
        if (alpha <= 0.002 || x + w / 2 < view.x0 - 20 || x - w / 2 > view.x1 + 20) return;
        const f = flips.get(sl.k);
        // turned over: back again when its time is up (by itself) or once it has moved on (by a fist)
        if (f && f.to && now - f.t0 > FLIP * 1000 && (f.until ? now > f.until : sl.ad > 0.5)) flips.set(sl.k, { from: true, to: false, t0: now });
        else if (f && !f.to && now - f.t0 > FLIP * 1000) flips.delete(sl.k);
        const { text, sx, lift } = faceNow(sl.k, now);
        const big = sl.coming || sl.ad < 1.25;
        const tx = (big && faces(rec, 'hi', sl.ad)) || faces(rec, 'lo', sl.ad);
        c.globalAlpha = alpha;
        c.save();
        c.translate(x, y);
        c.scale(Math.max(0.01, sx) * lift, lift);
        if (tx) c.drawImage(text ? tx.front : tx.back, -w / 2, -h / 2, w, h);
        else { c.fillStyle = BLACK; c.fillRect(-w / 2, -h / 2, w, h); }
        c.restore();
      });
      c.globalAlpha = 1;
    }

    makeNext();

    // the hand, where the camera sees it: a red ring that closes to a dot for a fist
    hand.seenA = follow(hand.seenA, hand.seen ? 1 : 0, 8, dt);
    hand.fistA = follow(hand.fistA, hand.fist ? 1 : 0, 12, dt);
    hand.dx = follow(hand.dx ?? hand.sx, hand.sx, 14, dt);
    hand.dy = follow(hand.dy ?? hand.sy, hand.sy, 14, dt);
    if (hand.seenA > 0.01) {
      const hx = mix(view.x0, view.x1, hand.dx), hy = mix(view.y0, view.y1, hand.dy);
      c.globalAlpha = 0.9 * hand.seenA * fadeOut;
      c.strokeStyle = RED;
      c.fillStyle = RED;
      c.lineWidth = 4;
      c.beginPath();
      c.arc(hx, hy, mix(26, 18, hand.fistA), 0, Math.PI * 2);
      c.stroke();
      c.globalAlpha = hand.seenA * hand.fistA * fadeOut;
      c.fill();
      c.globalAlpha = 1;
    }
    if (showVideo && cam.video && cam.video.readyState >= 2) {
      const vw = 320, vh = vw / cam.aspect();
      c.save();
      c.translate(view.x1 - 30, view.y0 + 30);
      c.scale(-1, 1);
      c.drawImage(cam.video, 0, 0, vw, vh);
      c.restore();
    }
  }

  /* ---------- the hand ---------- */

  function track(now) {
    const list = cam.poll(now);
    if (list) feed(list.length ? list[0] : null, now);
  }
  function feed(h, now = performance.now()) {
    if (!h) {
      if (++hand.goneN > 4) { hand.seen = false; hand.fist = false; }
      hand.fistN = 0;
      if (++hand.openN > 3) hand.latched = false;
      return;
    }
    hand.goneN = 0;
    const palm = [0, 5, 9, 13, 17].map((i) => h.lm[i]);
    const x = palm.reduce((a, p) => a + p.x, 0) / palm.length; // already mirrored
    const y = palm.reduce((a, p) => a + p.y, 0) / palm.length;
    if (!hand.seen) { hand.sx = x; hand.sy = y; }
    hand.seen = true;
    hand.sx = mix(hand.sx, x, 0.45);
    hand.sy = mix(hand.sy, y, 0.45);
    lastInput = now;
    if (h.fist) {
      hand.openN = 0;
      if (++hand.fistN >= 3 && !hand.latched) { hand.latched = true; hand.fist = true; tgt = restOn(); flipCentre(now); }
      return;
    }
    hand.fistN = 0;
    if (++hand.openN > 3) { hand.latched = false; hand.fist = false; }
  }

  /* ---------- mouse and keys ---------- */

  let dragging = false, dragX = 0, moved = 0, dragT = 0;
  function pointerDown(x) { dragging = true; dragX = x; moved = 0; dragT = performance.now(); v = 0; tgt = null; lastInput = dragT; }
  function pointerMove(x) {
    if (!dragging || entry) return;
    const now = performance.now();
    const dx = x - dragX;
    dragX = x;
    moved += Math.abs(dx);
    const ds = -dx / 330;
    s += ds;
    if (!wraps()) s = clamp(s, -0.3, Math.max(0, archive.length - 1) + 0.3);
    v = mix(v, ds / Math.max((now - dragT) / 1000, 1 / 120), 0.4);
    dragT = now;
    lastInput = now;
  }
  function pointerUp() {
    if (!dragging) return;
    dragging = false;
    if (performance.now() - dragT > 90) v = 0;
    if (moved < 8) { tgt = restOn(); flipCentre(); return; }
    tgt = bound(Math.round(s + clamp(v * 0.22, -2, 2)));
  }
  let wheelEnd = 0;
  function wheel(d) {
    if (entry) return;
    s += d / 500;
    if (!wraps()) s = clamp(s, 0, Math.max(0, archive.length - 1));
    v = 0; tgt = s;
    lastInput = performance.now();
    clearTimeout(wheelEnd);
    wheelEnd = setTimeout(() => { tgt = bound(Math.round(s)); }, 140);
  }
  function key(e) {
    lastInput = performance.now();
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { tgt = bound(Math.round(tgt ?? s) + 1); return true; }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { tgt = bound(Math.round(tgt ?? s) - 1); return true; }
    if (e.key === ' ') { flipCentre(); return true; }
    if (e.key === 'v' || e.key === 'V') { showVideo = !showVideo; return true; }
    if (e.key === 'Delete' && e.shiftKey) { removeCentre(); return true; }
    return false;
  }

  /* ---------- in and out ---------- */

  function show(now = performance.now()) {
    shown = { t0: now, out: false };
    lastInput = now;
    lastFrame = 0;
    flips.clear();
    nextTurn = now + 3500;
    s = tgt = bound(Math.round(s));
    v = 0;
    cam.start();
  }
  function hide(now = performance.now()) { if (shown && !shown.out) shown = { t0: now, out: true }; }
  const hidden = (now) => !shown || (shown.out && now - shown.t0 > 650);

  // the new postcard comes up from the bottom into the middle
  function arrive(rec, now = performance.now()) {
    if (!valid(rec) || archive.some((r) => r.id === rec.id)) return false;
    const n = archive.length;
    let k;
    if (!n) { archive.push(rec); k = 0; s = -1; }
    else {
      const kc = bound(Math.round(s));
      const at = wraps() ? mod(kc, n) + 1 : kc + 1;
      archive.splice(at, 0, rec);
      k = kc + 1;
    }
    flips.clear();
    tgt = k; v = 0;
    entry = { t0: now, k, rec };
    lastInput = now;
    save();
    return true;
  }
  const has = (id) => archive.some((r) => r.id === id);

  function removeCentre() {
    const rec = recAt(Math.round(s));
    if (!rec) return;
    archive = archive.filter((r) => r !== rec);
    flips.clear();
    s = tgt = bound(Math.round(s));
    save();
  }

  async function init() {
    const kept = await store.get('cards');
    if (Array.isArray(kept)) archive = kept.filter(valid);
    s = tgt = Math.max(0, archive.length - 1);
    cam.start(); // warm up now, not when the first postcard arrives
  }

  return {
    init, show, hide, hidden, arrive, has, draw, key, pointerDown, pointerMove, pointerUp, wheel, feed, flipCentre, cam,
    idle: (now) => (now - lastInput) / 1000,
    get archive() { return archive; },
    get entering() { return !!entry; },
  };
})();
