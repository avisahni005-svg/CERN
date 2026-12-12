// Screen 2: the iPad, full screen (Figma 2.1 – 2.3, then the postcards as on the laptop). It runs the story (story.js) and tells the laptop.
//
// Hands (the iPad's front camera, shown in the box on 2.3): with both index fingers up, the further apart
// they are the bigger the object; a pinch (thumb and index finger) keeps the one shown. Without a camera:
// two fingers on the screen do the same (apart = bigger), a tap in the box pinches.
// Keys (to try it on a computer): Enter = tap, ← → = smaller / bigger, Space = pinch, Esc = back to the start.

'use strict';

const IPAD = {
  text: ['USE INDEX FINGERS TO ZOOM', 'PINCH TO GO AHEAD'],
  px: 46.5,
  lines: [602, 690],          // baselines on 2.2
  up: -485,                   // on 2.3 the lines have moved up to 117 and 205
  dots: { one: [[71.5, 617.5], [1600.5, 617.5]], two: [[71.5, 573.5], [71.5, 661.5], [1600.5, 573.5], [1600.5, 661.5]] },
  box: [66, 300, 1540, 919],
  card: [483, 109, 714, 1071],
  ring: { x: 840.5, y: 644.5, r: [209, 143] },
  tap: { text: 'Tap to Start', px: 19, lh: 23 },
  // the fingers: index tips this far apart (as a share of the box's width) = the smallest … the biggest
  span: [0.08, 0.9],
  // the picture follows the fingers smoothly, between objects too; the object chosen changes once it is
  // over the halfway mark by a little (hold)
  smooth: 11,                 // how quickly the measured distance follows the camera (lower = calmer)
  slack: 0.4,                 // the camera's jitter (in objects) that is let through as nothing
  follow: 12,                 // how quickly the picture follows (higher = snappier)
  rate: 30,                   // at most this many objects a second
  hold: 0.6,                  // the object chosen changes once the picture is this far from it
  snap: { magnet: 3.4, still: 160, rate: 15 }, // the picture keeps to the pictures: between two it hurries
                              // across (magnet: how steeply); fingers still this long (ms) = it settles
                              // right onto the one chosen (at rate)
  graceMs: 5000,              // no pinches for this long after hands first appear
  goneMs: 1200,               // hands gone this long = the next ones are new
  pinchOn: 0.3, pinchOff: 0.48, pinchNear: 0.55,
  pinchHold: 1500,            // a pinch counts once held this long (a ring fills round it meanwhile)
};

const Ipad = (() => {
  function create(canvas, send, { master = true } = {}) {
    const stage = new Stage(canvas);
    // the postcards (after the second pinch): the same space as the laptop's; the iPad leads, the laptop follows
    const gal = makeSpace({ keep: false });
    const texts = new Texts(), dots = new Dots();
    const hands = Hands.create({ numHands: 2, width: 1280, height: 720 });
    hands.start(); // warm up now (camera prompt, model), not on the first tap
    const v = {
      phase: null, t0: 0, prev: null,
      ringT0: performance.now(), ringOut: 0, lastRoll: 0,
      dy: 0, dyFrom: 0, dyT0: 0,
      boxT0: 0, boxA: 0,
      faces: null, facesFor: null,
      fx: [], chip: null,
      dS: null, cur: null, hist: [], pinchN: 0, latched: false, cool: 0, handsSince: null, handsLast: 0,
      touches: new Map(), touchD: null,
      hands: [], seenA: 0,
    };
    let story = null;
    if (master) story = new Story((m) => { take(m); send(m); });
    let mirror = { phase: 'idle', t0: performance.now(), idx: START_INDEX, a: null, rec: null };

    function S() { return story ? story : mirror; }
    const age = (now) => (now - S().t0) / 1000;

    /* ---------- the phases ---------- */

    function enter(phase, now) {
      const prev = v.phase;
      v.prev = prev;
      v.phase = phase;
      v.t0 = now;
      const c = stage.c;
      if (phase === 'idle') {
        texts.clearAll(now);
        dots.clear();
        v.ringT0 = now + (prev === 'card' ? 300 : prev ? 500 : 0);
        v.ringOut = 0;
        v.chip = null;
        const T = IPAD.tap, R = IPAD.ring;
        const by = R.y - T.lh / 2 + baseline(c, T.px, T.lh);
        texts.set('tap', lineCells(c, T.text, R.x, by, T.px), RED, SPEED.label, (v.ringT0 - now) / 1000 + 0.75, now);
        v.lastRoll = now;
      } else if (phase === 'howto') {
        texts.clear('tap', now);
        v.dy = 0;
        v.ringOut = now;
        dots.list = [];
        setTimeout(() => { if (v.phase === 'howto') dots.set(IPAD.dots.one, { fresh: true }); }, 250);
        setTimeout(() => { if (v.phase === 'howto') dots.set(IPAD.dots.two); }, 850);
        IPAD.text.forEach((t, i) => texts.set('l' + i, lineCells(c, t, 840, IPAD.lines[i], IPAD.px), CREAM, SPEED.title, 0.9 + i * 0.12, now));
      } else if (phase === 'browse') {
        if (prev !== 'howto') {
          // straight here (e.g. joined late): the instructions are already up
          IPAD.text.forEach((t, i) => texts.set('l' + i, lineCells(c, t, 840, IPAD.lines[i], IPAD.px), CREAM, SPEED.title, 0, now));
          dots.set(IPAD.dots.two, { fresh: true });
        }
        v.dyFrom = v.dy; v.dyT0 = now;
        dots.set(IPAD.dots.two.map(([x, y]) => [x, y + IPAD.up]));
        v.boxT0 = now + 250;
        v.chip = null;
        hands.start();
      } else if (phase === 'pair') {
        if (prev !== 'browse') { enter('browse', now); v.prev = prev; v.phase = 'pair'; }
        const it = ITEMS[S().a];
        v.chip = { item: it, t0: now };
      } else if (phase === 'card' || (phase === 'done' && prev !== 'card')) {
        // 2.4 – 2.6: the postcard, turned over, then up and away (onto the laptop); then the postcards dissolve
        // in here too (the same as the laptop's, which follows this one). They run unseen meanwhile, so the new
        // one comes up into the laptop's just as it leaves the top of the iPad.
        texts.clearAll(now);
        dots.clear();
        v.chip = null;
        v.dy = 0;
        v.creamTarget = 1;
        send({ wantCards: 1 });
        v.galShown = false;
        if (phase === 'card') { v.galRec = S().rec; prepareFaces(S().rec); }
        else { v.galRec = null; v.galShown = true; gal.show(now); }
      }
      if ((prev === 'card' || prev === 'done') && phase !== 'card' && phase !== 'done') { gal.hide(now); v.creamTarget = 0; }
    }

    function prepareFaces(rec) {
      if (!rec || v.facesFor === rec.id) return;
      v.facesFor = rec.id;
      v.faces = null;
      cardFaces(rec, Math.min(2400, Math.round(IPAD.card[3] * stage.px))).then((f) => { if (v.facesFor === rec.id) v.faces = f; });
    }

    // messages: from the story here, or (as a mirror) from the laptop's story
    function take(m) {
      if (m.st) {
        if (!story) {
          mirror = { ...mirror, ...m.st, t0: performance.now() - m.st.age * 1000 };
        }
        const now = performance.now();
        if (m.st.phase !== v.phase) enter(m.st.phase, now);
        if (m.st.phase === 'card') prepareFaces(m.st.rec);
      }
      if ('idx' in m && !story) mirror.idx = m.idx;
      if (m.fx) v.fx.push({ kind: m.fx, t0: performance.now(), at: v.lastPinchAt || [840, 760] });
    }

    // from the laptop
    function fromLaptop(m) {
      if (!m) return;
      if (m.ping) { send({ pong: m.ping, t: performance.now() }); return; } // the laptop timing the link
      if (m.cards) { gal.mergeCards(m.cards); return; } // the laptop's postcards
      if (!story) { take(m); return; }
      const now = performance.now();
      if (m.want) send({ st: story.state(now) });
      if (m.input === 'tap') tap(now);
      if (m.input === 'pinch') story.pinch(now);
      if (m.input === 'step') story.step(m.d, now);
      if (m.input === 'reset') story.reset(now);
      if (m.input === 'touch') story.touch(now);
    }

    /* ---------- hands ---------- */

    // where a camera point lands in the box (the picture is cropped to the box's shape and mirrored)
    function boxMap() {
      const [bx, by, bw, bh] = IPAD.box;
      const a = hands.aspect();
      const [sx, sy, sw, sh] = cover(a, 1, bw / bh);
      return (p) => [bx + ((p.x * a - sx) / sw) * bw, by + ((p.y - sy) / sh) * bh];
    }

    function onHands(list, now, dt) {
      v.hands = list;
      if (!story) return;
      const ph = story.phase;
      // new hands: no pinches for the first few seconds (people settle in, and make shapes)
      if (list.length) {
        if (v.handsSince === null || now - v.handsLast > IPAD.goneMs) { v.handsSince = now; v.cur = null; v.dS = null; }
        v.handsLast = now;
        story.touch(now);
      }
      const settled = v.handsSince !== null && now - v.handsSince >= IPAD.graceMs;
      if (ph !== 'browse' && ph !== 'pair') { v.pinchN = 0; v.hold = null; v.show = null; return; }
      const a = hands.aspect();
      const ratios = list.map((h) => Hands.pinchRatio(h.lm, a));
      const pinching = ratios.some((r) => r < IPAD.pinchOn);
      const near = ratios.some((r) => r < IPAD.pinchNear);
      v.pinchN = pinching ? v.pinchN + 1 : 0;
      if (v.latched && ratios.every((r) => r > IPAD.pinchOff)) v.latched = false;
      const pinchAt = () => {
        const h = list[ratios.indexOf(Math.min(...ratios))];
        const map = boxMap();
        const p4 = map(h.lm[4]), p8 = map(h.lm[8]);
        return [(p4[0] + p8[0]) / 2, (p4[1] + p8[1]) / 2];
      };
      // a pinch begins: the object stays the one shown just before (the fingers drift as they pinch)
      if (!v.hold && v.pinchN >= 2 && !v.latched && now > v.cool && settled) {
        const before = v.hist.find(([t]) => t >= now - 380);
        v.hold = { t0: now, idx: before ? before[1] : story.idx, at: pinchAt(), p: 0, miss: 0 };
        story.setIndex(v.hold.idx, now);
      }
      // held: the ring fills; let go (two frames open) before it is full and nothing happens
      if (v.hold) {
        if (ratios.some((r) => r < IPAD.pinchOff)) {
          v.hold.miss = 0;
          const at = pinchAt();
          v.hold.at = [mix(v.hold.at[0], at[0], 0.5), mix(v.hold.at[1], at[1], 0.5)];
        } else if (++v.hold.miss > 2) v.hold = null;
        if (v.hold) {
          v.hold.p = clamp((now - v.hold.t0) / IPAD.pinchHold, 0, 1);
          if (v.hold.p >= 1) {
            v.latched = true;
            v.cool = now + 1100;
            v.lastPinchAt = v.hold.at;
            story.setIndex(v.hold.idx, now);
            sendFingers(list, now, true); // with the ring full, so the laptop knows where
            v.hold = null;
            story.pinch(now);
            return;
          }
        }
      }
      sendFingers(list, now);
      if (list.length >= 2 && !near && !v.latched && !v.hold) {
        const map = boxMap();
        const [p, q] = [map(list[0].lm[8]), map(list[1].lm[8])];
        const d = Math.hypot(p[0] - q[0], p[1] - q[1]) / IPAD.box[2];
        v.dS = v.dS == null ? d : follow(v.dS, d, IPAD.smooth, dt);
        fingersTo(v.dS, now);
      } else showTo(story.idx, now);
      v.hist.push([now, story.idx]);
      while (v.hist.length && v.hist[0][0] < now - 1500) v.hist.shift();
    }

    // 1.3, 1.4: the fingers go to the laptop too (as shares of the box), with the pinch ring
    function sendFingers(list, now, force = false) {
      if (!force && now - (v.fingersSent || 0) < 33) return;
      v.fingersSent = now;
      if (!list.length) {
        if (v.fingersNull) return;
        v.fingersNull = true;
        send({ fingers: null });
        return;
      }
      v.fingersNull = false;
      const [bx, by, bw, bh] = IPAD.box, map = boxMap();
      const n = (p) => { const [x, y] = map(p); return [+((x - bx) / bw).toFixed(4), +((y - by) / bh).toFixed(4)]; };
      const hold = v.hold ? { p: +v.hold.p.toFixed(3), at: [+((v.hold.at[0] - bx) / bw).toFixed(4), +((v.hold.at[1] - by) / bh).toFixed(4)] } : null;
      send({ fingers: { tips: list.map((h) => n(h.lm[8])), thumbs: list.map((h) => n(h.lm[4])), hold } });
    }

    // index fingers this far apart (share of the box) → a place on the scale, between objects too. The
    // aim is pulled along by the fingers on a little slack (the camera's jitter stays out); the picture
    // follows the aim smoothly; the object chosen is the one the picture is nearest (with a little hold)
    function fingersTo(d, now) {
      const dt = clamp((now - (v.fLast || now - 16)) / 1000, 0.004, 0.1);
      v.fLast = now;
      // past either end counts as further still, so the slack cannot keep it short of the first or last
      const u = (d - IPAD.span[0]) / (IPAD.span[1] - IPAD.span[0]);
      const tf = clamp(u * (N - 1), -1, N);
      if (v.cur === null) { v.cur = story.pos; v.aim = v.cur; }
      v.aim = clamp(clamp(v.aim, tf - IPAD.slack, tf + IPAD.slack), 0, N - 1);
      const step = IPAD.rate * dt;
      if (v.aimWas === undefined || Math.abs(v.aim - v.aimWas) > 0.25) { v.aimWas = v.aim; v.movedAt = now; }
      v.cur += clamp((v.aim - v.cur) * (1 - Math.exp(-IPAD.follow * dt)), -step, step);
      if (Math.abs(v.cur - story.idx) > IPAD.hold) story.setIndex(Math.round(v.cur), now);
      // what is shown: on the move, held to the pictures (it hurries between them); still, right on one
      const i0 = Math.floor(v.cur), f = v.cur - i0;
      const magnet = i0 + clamp((f - 0.5) * IPAD.snap.magnet + 0.5, 0, 1);
      showTo(now - v.movedAt > IPAD.snap.still ? story.idx : magnet, now);
    }
    // the picture glides to x (no fingers measuring: to the object chosen)
    function showTo(x, now) {
      const dt = clamp((now - (v.showLast || now - 16)) / 1000, 0.004, 0.1);
      v.showLast = now;
      if (v.show == null) v.show = story.pos;
      v.show = follow(v.show, x, IPAD.snap.rate, dt);
      if (Math.abs(v.show - x) < 0.004) v.show = x;
      story.setPos(v.show, now);
    }

    /* ---------- touch, mouse, keys ---------- */

    function tap(now) {
      if (!story) { send({ input: 'tap' }); return; }
      if (story.phase === 'idle') {
        hands.start();
        story.tap(now);
      }
    }
    // full screen (the iPad): asked on every tap until it is; Safari only allows it as a tap ends
    let fullAsked = 0;
    function goFull() {
      if (!PARAMS.has('ipad')) return;
      const d = document, el = d.documentElement;
      if (d.fullscreenElement || d.webkitFullscreenElement || performance.now() - fullAsked < 800) return;
      const f = el.requestFullscreen || el.webkitRequestFullscreen;
      if (!f) return;
      fullAsked = performance.now();
      try { const r = f.call(el); if (r && r.catch) r.catch(() => {}); } catch (e) { /* not allowed here */ }
    }
    canvas.addEventListener('touchend', goFull, { passive: true });
    canvas.addEventListener('click', goFull);
    canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const now = performance.now();
      v.touches.set(e.pointerId, stage.toDesign(e.offsetX, e.offsetY));
      const ph = S().phase;
      if (ph === 'idle') { tap(now); return; }
      if (story) story.touch(now);
      // the postcards: drag to swipe, tap to turn the middle one over
      if (ph === 'card' || ph === 'done') {
        try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
        v.galPointer = e.pointerId;
        gal.pointerDown(stage.toDesign(e.offsetX, e.offsetY)[0]);
        return;
      }
      v.touchStart = { id: e.pointerId, t: now, at: stage.toDesign(e.offsetX, e.offsetY), moved: 0, n: v.touches.size };
      if (v.touches.size === 2) v.touchD = null;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (v.galPointer === e.pointerId) {
        const now = performance.now();
        gal.pointerMove(stage.toDesign(e.offsetX, e.offsetY)[0]);
        if (story && now - (v.touchedAt || 0) > 500) { v.touchedAt = now; story.touch(now); }
        return;
      }
      if (!v.touches.has(e.pointerId)) return;
      const p = stage.toDesign(e.offsetX, e.offsetY);
      const o = v.touches.get(e.pointerId);
      if (v.touchStart && v.touchStart.id === e.pointerId) v.touchStart.moved += Math.hypot(p[0] - o[0], p[1] - o[1]);
      v.touches.set(e.pointerId, p);
      if (v.touches.size >= 2 && story) {
        const [a, b] = [...v.touches.values()];
        fingersTo(Math.hypot(a[0] - b[0], a[1] - b[1]) / IPAD.box[2], performance.now());
        story.touch(performance.now());
      }
    });
    const up = (e) => {
      if (v.galPointer === e.pointerId) { v.galPointer = null; v.touches.delete(e.pointerId); gal.pointerUp(); if (story) story.touch(performance.now()); return; }
      const st = v.touchStart;
      v.touches.delete(e.pointerId);
      if (!st || st.id !== e.pointerId) return;
      v.touchStart = null;
      const now = performance.now();
      const [bx, by, bw, bh] = IPAD.box;
      const [x, y] = st.at;
      // a tap in the box (one finger, not moved) = a pinch
      if (st.n === 1 && st.moved < 12 && now - st.t < 450 && x > bx && x < bx + bw && y > by && y < by + bh) {
        v.lastPinchAt = st.at;
        if (story) story.pinch(now); else send({ input: 'pinch' });
      }
    };
    canvas.addEventListener('pointerup', (e) => { up(e); goFull(); });
    canvas.addEventListener('pointercancel', up);

    function key(e) {
      const now = performance.now();
      if (e.key === 'Enter') { tap(now); return true; }
      if (e.key === 'Escape') { if (story) story.reset(now); else send({ input: 'reset' }); return true; }
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { if (story) story.step(1, now); else send({ input: 'step', d: 1 }); return true; }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { if (story) story.step(-1, now); else send({ input: 'step', d: -1 }); return true; }
      if (e.key === ' ' || e.key === 'p' || e.key === 'P') { v.lastPinchAt = [840, 760]; if (story) story.pinch(now); else send({ input: 'pinch' }); return true; }
      return false;
    }

    /* ---------- drawing ---------- */

    let last = 0;
    function frame(now) {
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
      last = now;
      if (story) story.tick(now);
      // hands matter only while choosing; no work otherwise
      const choosing = S().phase === 'howto' || S().phase === 'browse' || S().phase === 'pair';
      const list = choosing ? hands.poll(now) : null;
      if (list) onHands(list, now, dt);
      dots.step(dt);

      const ph = S().phase;
      if (v.phase !== ph) enter(ph, now);
      const A = age(now);

      // the background: cream with the postcards
      v.cream = follow(v.cream || 0, v.creamTarget || 0, v.creamTarget > v.cream ? 3.2 : 4, dt);
      if (Math.abs(v.cream - (v.creamTarget || 0)) < 0.002) v.cream = v.creamTarget || 0;
      const c = stage.begin(v.cream > 0 ? mixColor(BLACK, CREAM, v.cream) : BLACK);

      if (ph === 'idle') drawIdle(c, now);
      else if (v.ringOut && now - v.ringOut < 900) drawRings(c, now);

      // the instructions move up as the box comes in (2.2 → 2.3)
      if (ph === 'browse' || ph === 'pair') v.dy = mix(v.dyFrom, IPAD.up, glide(clamp((now - v.dyT0) / 1100, 0, 1)));
      ['l0', 'l1'].forEach((k) => { const t = texts.m.get(k); if (t) t.dy = v.dy; });
      texts.draw(c, now);
      dots.draw(c);

      if (ph === 'browse' || ph === 'pair') drawBox(c, now, 1, IPAD.box, 0);
      // the postcard (2.4 – 2.6), then the postcards: the new one comes into them as it leaves the top of the
      // screen (the laptop shows that); once the screen is empty here they dissolve in
      const inGal = ph === 'card' || ph === 'done';
      if (inGal && v.galRec && story && A >= STORY.arrive) { gal.arrive(v.galRec, now); v.galRec = null; }
      if (inGal && !v.galShown && (ph === 'done' || A >= STORY.card.leave[1])) { v.galShown = true; gal.show(now); }
      if (inGal || !gal.hidden(now)) gal.draw(c, now, stage.view, stage.px, v.galShown || !inGal ? 1 : 0);
      if (ph === 'card') drawCard(c, now, A);
      if (inGal && story) {
        const cards = gal.cardsToSend(now);
        if (cards) send({ galCards: cards });
        // (its ages as it is sent, not as the frame began)
        if (now - (v.galSent || 0) >= 15) { v.galSent = now; send({ gal: gal.snapshot(performance.now()) }); }
      }
      drawFx(c, now);
      if (PARAMS.has('debug')) debug(c);
    }

    // 2.4: the box turns into the postcard; 3 s later it turns over (2.5) and goes up and away (2.6)
    function drawCard(c, now, A) {
      const C = STORY.card;
      const pIn = glide(clamp((A - C.in[0]) / (C.in[1] - C.in[0]), 0, 1));
      const rect = mixRect(IPAD.box, IPAD.card, pIn);
      // the camera fades out of the box as it changes shape
      if (pIn < 0.5) drawBox(c, now, 1 - smooth(0, 0.35, pIn), rect, 1);
      const q = easeIO(clamp((A - C.flip[0]) / (C.flip[1] - C.flip[0]), 0, 1));
      const back = q >= 0.5;
      const sx = Math.max(0.004, Math.abs(Math.cos(Math.PI * q)));
      const lift = 1 + 0.045 * Math.sin(Math.PI * q);
      const L = clamp((A - C.leave[0]) / (C.leave[1] - C.leave[0]), 0, 1);
      let [x, y, w, h] = rect;
      y -= (IPAD.card[1] + IPAD.card[3] + 100) * easeIO(L);
      c.save();
      c.translate(x + w / 2, y + h / 2);
      c.scale(sx * lift, lift);
      c.globalAlpha = smooth(0, 0.4, pIn);
      c.fillStyle = BLACK;
      c.fillRect(-w / 2, -h / 2, w, h);
      const face = v.faces && (back ? v.faces.back : v.faces.front);
      if (face) {
        c.globalAlpha = smooth(0.72, 1, pIn);
        const [fx, fy, fw, fh] = cover(face.width, face.height, w / h);
        c.drawImage(face, fx, fy, fw, fh, -w / 2, -h / 2, w, h);
      }
      c.restore();
      c.globalAlpha = 1;
    }

    function drawIdle(c, now) {
      // the text rolls again every 7 seconds
      if (now - v.lastRoll > 7000) { texts.roll('tap', now, SPEED.label); v.lastRoll = now; }
      drawRings(c, now);
    }

    function drawRings(c, now) {
      const { x, y, r } = IPAD.ring;
      const t = (now - v.ringT0) / 1000;
      const out = v.ringOut ? clamp((now - v.ringOut) / 800, 0, 1) : 0;
      c.strokeStyle = CREAM;
      c.lineWidth = 1;
      r.forEach((R, j) => {
        const p = easeIO(clamp((t - j * 0.22) / 0.9, 0, 1));
        if (p <= 0) return;
        const breathe = out ? 0 : Math.sin(t * 1.4 - j * 1.1) * 3.5 * smooth(0.9, 2, t);
        const rr = (R + breathe) * (1 + 0.55 * easeIO(out) * (1 + j * 0.45));
        c.globalAlpha = 0.85 * (1 - out);
        c.beginPath();
        c.arc(x, y, rr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
        c.stroke();
      });
      c.globalAlpha = 1;
    }

    // the camera, cropped to the box, mirrored; the hands drawn over it
    function drawBox(c, now, alpha, rect, cardP) {
      const t = clamp((now - v.boxT0) / 800, 0, 1);
      const a = ease(t) * alpha;
      if (a <= 0) return;
      let [bx, by, bw, bh] = rect;
      if (!cardP) {
        const s = mix(0.96, 1, easeOut(t));
        bx += (bw * (1 - s)) / 2; by += (bh * (1 - s)) / 2; bw *= s; bh *= s;
      }
      c.globalAlpha = a;
      c.fillStyle = '#d9d9d9';
      c.fillRect(bx, by, bw, bh);
      const vid = hands.video;
      if (vid && vid.readyState >= 2 && vid.videoWidth) {
        v.vidA = follow(v.vidA || 0, 1, 4, 1 / 60);
        const [sx, sy, sw, sh] = cover(vid.videoWidth, vid.videoHeight, bw / bh);
        c.globalAlpha = a * v.vidA;
        c.save();
        c.translate(bx + bw, by);
        c.scale(-1, 1);
        c.drawImage(vid, sx, sy, sw, sh, 0, 0, bw, bh);
        c.restore();
      }
      c.globalAlpha = 1;
      if (cardP) return;
      c.save();
      c.beginPath();
      c.rect(bx, by, bw, bh);
      c.clip();
      drawHands(c, now, a);
      c.restore();
      drawChip(c, now, a, bx, by);
      drawStatus(c, a, bx, by, bw, bh);
    }

    function drawHands(c, now, a) {
      const list = v.hands || [];
      v.seenA = follow(v.seenA, list.length ? 1 : 0, 8, 1 / 60);
      if (!list.length || !hands.video) return;
      const map = boxMap();
      const tips = list.map((h) => map(h.lm[8]));
      const thumbs = list.map((h) => map(h.lm[4]));
      c.globalAlpha = a;
      if (tips.length >= 2) {
        c.strokeStyle = CREAM;
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(...tips[0]);
        c.lineTo(...tips[1]);
        c.stroke();
        // what the fingers are on, at the middle of the line
        const it = ITEMS[S().idx];
        const mx = (tips[0][0] + tips[1][0]) / 2, my = (tips[0][1] + tips[1][1]) / 2;
        const label = it.name + ' · ' + it.size.replace(/ × 10\^(-?\d+)/, (m, e) => 'E' + e) + ' NM';
        c.font = font(19);
        const w = c.measureText(label).width;
        c.fillStyle = 'rgba(0,0,0,0.82)';
        c.fillRect(mx - w / 2 - 12, my - 44, w + 24, 31);
        c.fillStyle = CREAM;
        c.textAlign = 'center';
        c.textBaseline = 'alphabetic';
        c.fillText(label, mx, my - 22);
        c.textAlign = 'left';
      }
      thumbs.forEach(([x, y]) => { c.fillStyle = CREAM; c.beginPath(); c.arc(x, y, 6, 0, Math.PI * 2); c.fill(); });
      tips.forEach(([x, y]) => {
        c.fillStyle = RED;
        c.beginPath();
        c.arc(x, y, 11, 0, Math.PI * 2);
        c.fill();
      });
      if (v.hold) drawHold(c, v.hold.at[0], v.hold.at[1], v.hold.p, a);
      c.globalAlpha = 1;
    }

    // the first object chosen (1.4), small at the top left of the box
    function drawChip(c, now, a, bx, by) {
      if (!v.chip) return;
      const p = glide(clamp((now - v.chip.t0) / 600, 0, 1));
      const it = v.chip.item;
      const label = it.name;
      c.font = font(19);
      const w = c.measureText(label).width;
      c.globalAlpha = a * p;
      c.fillStyle = BLACK;
      c.fillRect(bx + 20, by + 20, w + 60, 39);
      c.fillStyle = RED;
      c.beginPath();
      c.arc(bx + 40, by + 39.5, 5.5, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = CREAM;
      c.textBaseline = 'alphabetic';
      c.fillText(label, bx + 58, by + 46);
      c.globalAlpha = 1;
    }

    function drawStatus(c, a, bx, by, bw, bh) {
      const st = hands.state;
      const msg = st === 'starting' || st === 'video' && !hands.rec && !hands.error ? 'STARTING THE CAMERA…'
        : st === 'none' || (st === 'video' && hands.error) ? 'NO CAMERA · TWO FINGERS ON THE SCREEN: APART = BIGGER · TAP THE BOX TO ADD'
          : st === 'on' && !(v.hands || []).length ? 'SHOW BOTH INDEX FINGERS' : '';
      if (!msg) return;
      c.globalAlpha = a;
      c.font = font(19);
      const w = c.measureText(msg).width;
      c.fillStyle = 'rgba(0,0,0,0.82)';
      c.fillRect(bx + bw / 2 - w / 2 - 14, by + bh - 62, w + 28, 36);
      c.fillStyle = CREAM;
      c.textAlign = 'center';
      c.fillText(msg, bx + bw / 2, by + bh - 37);
      c.textAlign = 'left';
      c.globalAlpha = 1;
    }

    function drawFx(c, now) {
      v.fx = v.fx.filter((f) => now - f.t0 < 900);
      v.fx.forEach((f) => {
        const p = (now - f.t0) / 900;
        const [x, y] = f.at;
        c.globalAlpha = 1 - p;
        c.strokeStyle = RED;
        c.lineWidth = f.kind === 'same' ? 2 : 4;
        c.beginPath();
        c.arc(x, y, 14 + 70 * easeOut(p), 0, Math.PI * 2);
        c.stroke();
        if (f.kind === 'same') {
          c.font = font(19);
          c.fillStyle = RED;
          c.textAlign = 'center';
          c.fillText('CHOOSE A DIFFERENT ONE', x, y - 100);
          c.textAlign = 'left';
        }
      });
      c.globalAlpha = 1;
    }

    function debug(c) {
      c.font = font(14);
      c.fillStyle = RED;
      c.fillText(`${S().phase} ${age(performance.now()).toFixed(1)} idx ${S().idx} cam ${hands.state} ${hands.error || ''}`, 70, 1270);
    }

    // the real font has arrived: the same words, laid out again in it
    onFont(() => {
      const c = stage.c, now = performance.now();
      if (texts.has('tap')) {
        const T = IPAD.tap, R = IPAD.ring;
        texts.set('tap', lineCells(c, T.text, R.x, R.y - T.lh / 2 + baseline(c, T.px, T.lh), T.px), RED, SPEED.label, 0, now);
      }
      IPAD.text.forEach((t, i) => { if (texts.has('l' + i)) texts.set('l' + i, lineCells(c, t, 840, IPAD.lines[i], IPAD.px), CREAM, SPEED.title, 0, now); });
      v.facesFor = null;
      if (S().phase === 'card') prepareFaces(S().rec);
    });

    return {
      stage, frame, key, fromLaptop, take, hands, gal,
      get story() { return story; },
      state: () => (story ? story.state() : null),
      resize: () => { stage.resize(); v.facesFor = null; if (S().rec && S().phase === 'card') prepareFaces(S().rec); },
    };
  }
  return { create };
})();
