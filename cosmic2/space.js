// The postcards (Figma 1.5, 1.6): every postcard made so far, scattered on cream, the one in the middle bigger.
// The new one comes up from the bottom into a gap that opens in the middle.
//
// The same space shows on the iPad and on the laptop. The iPad leads: it is swiped (drag) and a card turned
// over (tap) there, and it sends where it is about 30 times a second; the laptop follows it exactly. With nobody
// touching, the row drifts slowly from left to right, round and round, and now and then a card turns over
// by itself. Without an iPad the laptop leads itself: drag, the mouse wheel or ← →; a click or Space turns the
// middle one over. The postcards are kept on the laptop (IndexedDB) and given to the iPad when it joins.

'use strict';

function makeSpace({ storeKey = 'cards', keep = true } = {}) {
  const CENTRE_H = 690;                    // the one in the middle (Figma 1.6: 480 × 720, 1.5: 432 × 648)
  const SIZES = [436, 400, 330, 308, 272]; // the others, scattered (heights)
  const BANDS = [450, 930];                // where the others sit, above and below the middle
  const ASPECT = CARD.w / CARD.h;
  const WRAP = 2;                          // from this many on, they go round and round (so they can always drift)
  const OMEGA = 7.5;                       // the spring that brings a card to rest (critically damped)
  const COAST = 1.3;                       // how quickly a let-go swipe settles into the drift
  const DRIFT = -0.3;                      // slots a second with nobody there: left to right, slowly
  const LET_GO = 2500;                     // after a key or a click, this long before they drift again
  const TURN = { every: [4000, 8000], hold: [3500, 6000], most: 2 }; // the cards that turn over by themselves
  const SIZE_OVER = 1.5;                   // a card grows to the middle size over this many slots
  const FLIP = 0.72;

  let archive = [];                        // ring order: each new one goes in just after the middle one
  let s = 0, v = 0, tgt = null, lastInput = performance.now(), nextTurn = 0, holdUntil = 0;
  const flips = new Map();
  let entry = null;                        // { t0, k, rec, s0 }: the new one coming up from the bottom
  let spread = 1;                          // the row spreads out a little while a new one comes in
  let shown = null;                        // { t0, out }: the space fading in (or out)
  let lead = null;                         // the iPad's latest (when the laptop follows it): { m, at, base }
  let corr = 0;                            // the follower: how far it is still to make up (eased away)
  const clock = { off: null, pings: [] };  // the leader's clock minus ours, from the link's round trips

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
    if (!keep) return { get: () => Promise.resolve(undefined), set: () => Promise.resolve() };
    return {
      get: (k) => run('readonly', (st) => st.get(k)).catch(() => undefined),
      set: (k, val) => run('readwrite', (st) => st.put(val, k)).catch(() => undefined),
    };
  })();
  let saveTimer = 0;
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => store.set(storeKey, archive), 400);
    ver++; };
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
  const F = (u) => (u < 1 ? 800 * u - 300 * u * u : 500 + (u - 1) * 200); // the middle one always has room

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
    const x = W / 2 + Math.sign(d) * F(ad) * spread + mix(A[1], B[1], e) * g;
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
  function flipCentre(now = performance.now(), anyway = false) {
    if (!archive.length || entry) return;
    const k = Math.round(s);
    if ((!anyway && Math.abs(s - k) > 0.4) || !recAt(k)) return;
    const f = flips.get(k);
    if (f && now - f.t0 < FLIP * 500) return;
    flips.set(k, { from: shows(k), to: !shows(k), t0: now });
    tgt = k;
  }

  /* ---------- moving ---------- */

  // critically damped: the speed never jumps, even when the target does
  function spring(dt, to = tgt, w = OMEGA) {
    const n = Math.max(1, Math.ceil(dt * 240)), h = dt / n;
    for (let i = 0; i < n; i++) {
      v += (w * w * (to - s) - 2 * w * v) * h;
      s += v * h;
    }
    if (Math.abs(to - s) < 1e-4 && Math.abs(v) < 1e-3) { s = to; v = 0; }
  }
  const bound = (k) => (wraps() ? k : clamp(k, 0, Math.max(0, archive.length - 1)));
  const restOn = () => bound(Math.round(s + clamp(v * 0.16, -0.6, 0.6)));

  function move(now, dt) {
    if (entry || dragging) return;
    const n = archive.length;
    if (n < 2) { tgt = 0; spring(dt); return; }
    // a key, a click, or the new one just in: rest on that card a moment
    if (tgt !== null) {
      tgt = bound(tgt);
      spring(dt);
      if (now - lastInput > LET_GO && now > holdUntil) tgt = null;
      return;
    }
    // nobody: whatever speed it has fades into the slow drift, left to right
    v += (DRIFT - v) * (1 - Math.exp(-dt * COAST));
    s += v * dt;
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
  // fade: 0 → 1, all of it (0 = it runs, unseen)
  function draw(c, now, view, k, fade = 1) {
    const dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 1 / 60;
    lastFrame = now;
    if (following(now)) followStep(now, dt); else move(now, dt);
    const hiH = Math.round(Math.min(2000, CENTRE_H * k * 1.05)), loH = Math.round(clamp(Math.max(...SIZES) * k * 1.05, 200, 900));
    if (Math.abs(hiH - tex.hi) > 60) { tex.hi = hiH; caches.hi.clear(); }
    if (Math.abs(loH - tex.lo) > 40) { tex.lo = loH; caches.lo.clear(); }

    const sh = shown ? (now - shown.t0) / 1000 : 9;
    const fadeOut = shown && shown.out ? 1 - smooth(0, 0.6, sh) : 1;
    let g = 1, E = 0;
    if (entry) {
      // first the gap opens in the middle (the ones on the left move along one), and the row spreads a
      // little; then the new one comes straight up into it, and the row closes in around it
      E = (now - entry.t0) / 1000;
      g = glide(clamp(E / 0.9, 0, 1));
      s = mix(entry.s0, entry.k, g);
      spread = 1 + 0.22 * smooth(0.1, 0.8, E) * (1 - smooth(1.7, 2.4, E));
      if (E > 2.45) { s = tgt = entry.k; v = 0; entry = null; g = 1; spread = 1; corr = 0; holdUntil = now + 5000; } // it stays a moment
    }
    const n = archive.length;
    if (n) {
      const half = Math.max(W / 2 - view.x0, view.x1 - W / 2);
      const R = Math.ceil((half + 300 - 500) / 200) + 3;
      const list = [];
      for (let k = Math.floor(s) - R; k <= Math.ceil(s) + R; k++) {
        if (!recAt(k)) continue;
        if (entry && k === entry.k) continue;
        // the ones after the gap move out (to the right) from where they were to their next place, while
        // the ones before it move along to the left: the gap opens in the middle
        list.push(entry && k > entry.k ? slot(s + mix(k - 1 - entry.s0, k - entry.k, g), k, k - 1, g) : slot(k, k));
      }
      if (entry) list.push({ ...slot(entry.k, entry.k), coming: true });
      list.sort((a, b) => (a.coming ? 1 : b.coming ? -1 : b.ad - a.ad));
      // the ones about to come in, ready before they do
      for (let j = Math.floor(s) - R - 4; j <= Math.ceil(s) + R + 4; j++) { const r = recAt(j); if (r) faces(r, 'lo', Math.abs(j - s) + 1); }
      if ((!shown || !shown.out) && !following(now)) turnSome(list, now);
      list.forEach((sl) => {
        const rec = recAt(sl.k);
        let { x, y, w, h } = sl;
        let alpha = fadeOut * fade;
        if (sl.coming) {
          // from the bottom of the screen, straight up into the gap in the middle (Figma 1.5 → 1.6)
          const p = glide(clamp((E - 0.4) / 1.45, 0, 1));
          const fw = 460, fh = fw / ASPECT;
          x = W / 2; y = mix(H + fh / 2 + 10, H / 2, p);
          w = mix(fw, CENTRE_H * ASPECT, p); h = mix(fh, CENTRE_H, p);
        } else if (shown && !shown.out) {
          // coming in, the nearest first
          const p = glide(clamp((sh - 0.25 - 0.07 * sl.ad) / 0.9, 0, 1));
          alpha *= p;
          y += (1 - p) * 26 * Math.sign(sl.y - H / 2 || 1);
        }
        if (alpha <= 0.002 || x + w / 2 < view.x0 - 20 || x - w / 2 > view.x1 + 20) return;
        const f = flips.get(sl.k);
        // turned over: back again when its time is up (by itself) or once it has moved on (by a fist)
        if (!following(now)) {
          if (f && f.to && now - f.t0 > FLIP * 1000 && (f.until ? now > f.until : sl.ad > 0.5)) flips.set(sl.k, { from: true, to: false, t0: now });
          else if (f && !f.to && now - f.t0 > FLIP * 1000) flips.delete(sl.k);
        }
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

  }

  /* ---------- leading and following ---------- */

  // the leader (the iPad) says where it is; the follower (the laptop) shows just that
  let ver = 0, sentVer = -1, sentCardsAt = 0;
  // t: when (the leader's clock); tg, dr: how it is moving (resting on a card, dragged), so that the follower
  // can work out where it has got to by now, the message having taken a while to come
  function snapshot(now = performance.now()) {
    const fl = [];
    flips.forEach((f, k) => fl.push([k, f.from ? 1 : 0, f.to ? 1 : 0, Math.round(now - f.t0), f.until ? Math.round(f.until - now) : null]));
    return {
      t: +now.toFixed(1), s: +s.toFixed(4), v: +v.toFixed(4), tg: tgt === null ? null : +(+tgt).toFixed(4), dr: dragging ? 1 : 0,
      fl, n: archive.length,
      e: entry ? { k: entry.k, id: entry.rec.id, age: Math.round(now - entry.t0), s0: +entry.s0.toFixed(4) } : null,
    };
  }
  // the cards in order, when they have changed (and now and then anyway): null when there is nothing new
  function cardsToSend(now = performance.now()) {
    if (ver === sentVer && now - sentCardsAt < 2500) return null;
    sentVer = ver; sentCardsAt = now;
    return archive.map(({ id, a, b, time }) => ({ id, a, b, time }));
  }
  const following = (now) => !!lead && now - lead.at < 1500;
  // a round trip to the leader and back: pinged at `sent` (our clock), answered at `t` (its clock). The
  // quickest of the last few gives the two clocks' difference (half the trip each way)
  function sync(sent, t, now = performance.now()) {
    const rtt = now - sent;
    if (!(rtt >= 0 && rtt < 3000) || typeof t !== 'number') return;
    clock.pings.push({ rtt, off: t - (sent + rtt / 2) });
    if (clock.pings.length > 10) clock.pings.shift();
    const best = clock.pings.reduce((a, b) => (b.rtt < a.rtt ? b : a));
    clock.off = best.off; clock.rtt = best.rtt;
  }
  // where the leader is `el` seconds after its message: the same moves it makes itself (dragged: on as it was
  // going, a little; resting on a card: the spring; let go: the glide into the drift)
  function predict(m, el) {
    if (el <= 0) return { s: m.s, v: m.v };
    if (m.dr) return { s: m.s + m.v * Math.min(el, 0.12), v: m.v };
    if (m.tg !== null && m.tg !== undefined) {
      let ps = m.s, pv = m.v;
      const n = Math.ceil(el * 240), h = el / n;
      for (let i = 0; i < n; i++) { pv += (OMEGA * OMEGA * (m.tg - ps) - 2 * OMEGA * pv) * h; ps += pv * h; }
      return { s: ps, v: pv };
    }
    const e = Math.exp(-COAST * el);
    return { s: m.s + DRIFT * el + (m.v - DRIFT) * (1 - e) / COAST, v: DRIFT + (m.v - DRIFT) * e };
  }
  // our clock's time at which the message was true: its own time, once the clocks are known; until then
  // when it came
  const lagOf = (m, now) => (clock.off !== null && typeof m.t === 'number' ? clamp(now - (m.t - clock.off), 0, 400) : 0);
  function follow(m, now = performance.now()) {
    const base = now - lagOf(m, now);
    const was = lead && following(now) && !entry;
    // carry on from where it shows now: where this message puts it and where the last one did differ a
    // little (the guess was out); that is made up over a moment, not in a jump
    const p = predict(m, (now - base) / 1000).s;
    if (was) corr += predict(lead.m, clamp((now - lead.base) / 1000, 0, 0.6)).s - p;
    else corr = s - p;
    if (Math.abs(corr) > 2.5) corr = 0;
    lead = { m, at: now, base };
    flips.clear();
    m.fl.forEach(([k, from, to, age, left]) => flips.set(k, { from: !!from, to: !!to, t0: base - age, until: left === null ? 0 : base + left }));
    if (m.e && (!entry || entry.rec.id !== m.e.id)) {
      const rec = archive.find((r) => r.id === m.e.id);
      if (rec && recAt(m.e.k) === rec) entry = { t0: base - m.e.age, k: m.e.k, rec, s0: m.e.s0 };
    }
    // (each shows itself: the laptop's comes up first, the iPad's once its postcard has gone)
  }
  function followStep(now, dt) {
    if (entry) return;
    const p = predict(lead.m, clamp((now - lead.base) / 1000, 0, 0.6));
    corr *= Math.exp(-dt * 14);
    s = p.s + corr;
    v = p.v;
  }
  // the leader's cards: taken in its order; any of ours it does not have yet go on the end (and are returned
  // to the caller, to give back to it)
  function takeCards(list) {
    const ok = list.filter(valid), ids = new Set(ok.map((r) => r.id));
    const extra = archive.filter((r) => !ids.has(r.id));
    const same = extra.length === 0 && ok.length === archive.length && ok.every((r, i) => r.id === archive[i].id);
    if (!same) { archive = ok.concat(extra); save(); }
    return extra;
  }
  // cards from the laptop (the leader keeps its own order; ones it did not have go on the end)
  function mergeCards(list) {
    const have = new Set(archive.map((r) => r.id));
    const add = list.filter((r) => valid(r) && !have.has(r.id));
    if (!add.length) return;
    const was = archive.length;
    archive = archive.concat(add);
    if (!was) s = tgt = Math.max(0, archive.length - 1);
    save();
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
    const ds = -dx / 430;               // x in design pixels: about one card a swipe across the middle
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
    tgt = null; // let go: it glides on, then drifts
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
      // in after the one on the left of the middle: that one moves left, the one on the right moves right
      const kc = bound(Math.floor(s + 1e-6));
      const at = wraps() ? mod(kc, n) + 1 : kc + 1;
      archive.splice(at, 0, rec);
      k = kc + 1;
    }
    flips.clear();
    tgt = k; v = 0;
    entry = { t0: now, k, rec, s0: s };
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
    const kept = await store.get(storeKey);
    if (Array.isArray(kept)) archive = kept.filter(valid);
    s = tgt = Math.max(0, archive.length - 1);
  }

  return {
    init, show, hide, hidden, arrive, has, draw, key, pointerDown, pointerMove, pointerUp, wheel, flipCentre,
    snapshot, cardsToSend, follow, following, takeCards, mergeCards, sync,
    get link() { return clock.off === null ? null : Math.round(clock.rtt / 2); },
    idle: (now) => (now - lastInput) / 1000,
    get archive() { return archive; },
    get entering() { return !!entry; },
    get pos() { return s; },
  };
}
const Space = makeSpace(); // the laptop's
