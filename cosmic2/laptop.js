// Screen 1: the laptop window (Figma 1.1 – 1.6), the picture sent over Syphon. It follows the iPad's story;
// on its own (no iPad), the keyboard runs the story here, to try it out.
//
//   1.1  LOOK WITHIN TO GO BEYOND, rolling like ticker tape every 7 s
//   1.2  the two dots split into four, the instructions roll in
//   1.3  the scale: the object the fingers are on, big, with the ruler, its size and its story
//   1.4  the first one kept on one side, the one the fingers are on on the other (the smaller on the left)
//   1.5  the postcards; 1.6 the new one comes up into the middle (the iPad shows 2.7, and its camera
//        moves them); a tap on 2.7 → 1.2 again. The laptop's own camera is not used.

'use strict';

const LAP = {
  intro: { text: 'LOOK WITHIN TO GO BEYOND', px: 46.5, base: 646, dots: [[71.5, 617.5], [1600.5, 617.5]] },
  one: {
    img: [66, 136, 1540, 819], title: [92, 966], titleBox: { w: 870, h: 303 }, titlePx: 93,
    desc: [1044, 974, 526], dots: [[71.5, 983.5], [1015.5, 983.5], [1600.5, 983.5]],
  },
  two: {
    L: { img: [66, 136, 758, 404], title: [92, 556], desc: [262, 705, 526], dots: [[71.5, 567.5], [818.5, 567.5], [233.5, 714.5], [818.5, 714.5]] },
    R: { img: [848, 136, 758, 404], title: [874, 556], desc: [1044, 705, 531], dots: [[853.5, 567.5], [1600.5, 567.5], [1015.5, 714.5], [1600.5, 714.5]] },
    titlePx: 46.5, titleBox: { w: 711, h: 140 },
  },
  desc: { px: 19, lh: 23 },
  roll: 7000,               // ms between the ticker-tape rolls on 1.1
};

const Laptop = (() => {
  function create(canvas, send, { standalone = true } = {}) {
    const stage = new Stage(canvas);
    const texts = new Texts(), dots = new Dots();
    const pics = new Map();
    const v = {
      phase: null, t0: 0, lastRoll: 0,
      ruler: { t0: 0, out: 0, a: 0 },
      cream: 0, creamTarget: 0,
      pendingRec: null, arrived: new Set(),
      qr: null, qrA: 0, qrForce: null,
      // the QR code shows only until the iPad has joined (or the story has run) once, ever; ⌘K / Q still show it
      qrDone: (() => { try { return localStorage.getItem('cosmic2-qr-done') === '1'; } catch (e) { return false; } })(),
      sides: null,
    };
    // the story: the iPad's (as told), or this one's own when no iPad is there
    let mirror = { phase: 'idle', t0: performance.now(), idx: START_INDEX, pos: START_INDEX, a: null, rec: null };
    const own = standalone ? new Story((m) => takeOwn(m)) : null;
    const ipadHere = () => !standalone || Link.other; // the iPad's heartbeat, not only its story messages
    const story = () => (ipadHere() || !own ? mirror : { phase: own.phase, t0: own.t0, idx: own.idx, pos: own.pos, a: own.a, rec: own.rec });

    function takeOwn(m) { if (!ipadHere()) apply(m, true); }

    // the link timed now and then (there and back), so that the postcards can show where the iPad is now,
    // not where it was when its message left
    setInterval(() => { if (ipadHere()) send({ ping: performance.now() }); }, 1000);

    // a message from the iPad
    function take(m) {
      if (!m) return;
      // the postcards: the iPad leads (where it is, its cards in order); it asks for ours when it starts
      if (m.gal) { Space.follow(m.gal); return; }
      if (m.pong) { Space.sync(m.pong, m.t); return; } // the link timed (see below)
      if (m.galCards) { const extra = Space.takeCards(m.galCards); if (extra.length) send({ cards: extra }); return; }
      if (m.wantCards) { send({ cards: Space.archive }); return; }
      if ('fingers' in m) { fingers.got = m.fingers; fingers.at = performance.now(); if (m.fingers && m.fingers.hold) fingers.lastHold = m.fingers.hold.at; return; }
      apply(m, false);
    }
    function apply(m, mine) {
      if (m.st && !mine) mirror = { ...mirror, ...m.st, t0: performance.now() - m.st.age * 1000 };
      if ('idx' in m && !mine) mirror.idx = m.idx;
      if ('pos' in m && !mine) mirror.pos = m.pos;
      if (m.fx === 'pinch') v.flash = performance.now();
    }

    /* ---------- pictures ---------- */

    function pic(key, rect, idx, now, appear = true) {
      const p = { key, from: rect, to: rect, rt0: now, rdur: 1, show: idx, target: idx, appearT0: appear ? now + 300 : -1e9, a: 1, ta: 1, textIdx: null, lastTape: 0, side: null };
      pics.set(key, p);
      return p;
    }
    const rectOf = (p, now) => mixRect(p.from, p.to, glide(clamp((now - p.rt0) / 1000 / p.rdur, 0, 1)));
    function moveTo(p, rect, now, dur = 1.0) {
      if (p.to.every((x, i) => Math.abs(x - rect[i]) < 0.5)) return;
      p.from = rectOf(p, now); p.to = rect; p.rt0 = now; p.rdur = dur;
    }

    function setPicText(p, now, delay = 0) {
      const c = stage.c, it = ITEMS[clamp(Math.round(p.show), 0, N - 1)];
      p.textIdx = it.i;
      p.lastTape = now;
      if (p.layout === 'one') {
        const O = LAP.one;
        texts.set('title-' + p.key, titleCells(c, it, O.title[0], O.title[1], O.titleBox, O.titlePx).cells, CREAM, SPEED.title, delay, now);
        texts.set('desc-' + p.key, textCells(c, DESCRIPTIONS[it.slug] || '', O.desc[0], O.desc[1], O.desc[2], LAP.desc.px, LAP.desc.lh).cells, CREAM, SPEED.desc, delay, now);
      } else {
        const S = LAP.two[p.side];
        texts.set('title-' + p.key, titleCells(c, it, S.title[0], S.title[1], LAP.two.titleBox, LAP.two.titlePx).cells, CREAM, SPEED.title, delay, now);
        texts.set('desc-' + p.key, textCells(c, DESCRIPTIONS[it.slug] || '', S.desc[0], S.desc[1], S.desc[2], LAP.desc.px, LAP.desc.lh).cells, CREAM, SPEED.desc, delay, now);
      }
    }
    function dropPic(p, now) {
      p.ta = 0;
      texts.clear('title-' + p.key, now);
      texts.clear('desc-' + p.key, now);
      p.dying = true;
    }

    // 1.4: the smaller of the two on the left
    function layoutPair(now, force) {
      const a = pics.get('a'), b = pics.get('b');
      if (!a || !b) return;
      const aSmaller = ITEMS[Math.round(a.target)].value <= ITEMS[Math.round(b.target)].value;
      const sides = aSmaller ? ['L', 'R'] : ['R', 'L'];
      if (!force && v.sides && v.sides[0] === sides[0]) return;
      v.sides = sides;
      [[a, sides[0]], [b, sides[1]]].forEach(([p, side]) => {
        p.side = side;
        p.layout = 'two';
        moveTo(p, LAP.two[side].img, now, 0.9);
        setPicText(p, now, force ? 0.45 : 0.15);
      });
    }

    /* ---------- the phases ---------- */

    // what the laptop shows, from the story
    function wanted() {
      const s = story();
      if (s.phase === 'card' || s.phase === 'done') return 'space';
      return s.phase;
    }

    function enter(phase, now) {
      const prev = v.phase;
      v.phase = phase;
      v.t0 = now;
      const s = story(), c = stage.c;
      const fromSpace = prev === 'space';
      if (fromSpace && phase !== 'space') { Space.hide(now); v.creamTarget = 0; }
      const later = fromSpace ? 0.8 : 0;

      if (phase === 'idle') {
        texts.clearAll(now);
        pics.forEach((p) => dropPic(p, now));
        v.ruler.out = v.ruler.out || now;
        const I = LAP.intro;
        texts.set('intro', lineCells(c, I.text, 840, I.base, I.px), CREAM, SPEED.title, later + (prev ? 0.55 : 0.3), now);
        const dl = prev && !fromSpace ? 200 : later * 1000 + 300;
        setTimeout(() => { if (v.phase === 'idle') dots.set(I.dots, { fresh: !dots.list.some((d) => !d.dying) }); }, dl);
        v.lastRoll = now + (later + 1.5) * 1000;
      } else if (phase === 'howto') {
        texts.clearAll(now);
        pics.forEach((p) => dropPic(p, now));
        v.ruler.out = v.ruler.out || now;
        const live = dots.list.filter((d) => !d.dying).length;
        if (!live || fromSpace) {
          dots.list = [];
          setTimeout(() => { if (v.phase === 'howto') dots.set(LAP.intro.dots, { fresh: true }); }, later * 1000 + 150);
        }
        setTimeout(() => { if (v.phase === 'howto') dots.set(IPAD.dots.two); }, later * 1000 + (live ? 250 : 800));
        IPAD.text.forEach((t, i) => texts.set('l' + i, lineCells(c, t, 840, IPAD.lines[i], IPAD.px), CREAM, SPEED.title, later + 0.75 + i * 0.12, now));
      } else if (phase === 'browse') {
        texts.clearAll(now);
        if (!dots.list.some((d) => !d.dying)) dots.set(IPAD.dots.two, { fresh: true });
        setTimeout(() => { if (v.phase === 'browse') dots.set(LAP.one.dots); }, 150);
        v.ruler = { t0: now + 250, out: 0 };
        pics.forEach((p) => { if (p.key !== 'hero') dropPic(p, now); });
        let p = pics.get('hero');
        if (!p || p.dying) p = pic('hero', LAP.one.img, s.idx, now);
        p.layout = 'one';
        moveTo(p, LAP.one.img, now);
        p.target = s.idx;
        setPicText(p, now, prev === 'pair' ? 0.3 : 0.75);
        v.sides = null;
      } else if (phase === 'pair') {
        if (prev !== 'browse' && prev !== 'pair') { enter('browse', now); v.phase = 'pair'; }
        if (!v.ruler.t0 || v.ruler.out) v.ruler = { t0: now, out: 0 };
        const hero = pics.get('hero');
        const a = hero || pic('a', LAP.two.L.img, s.a, now);
        if (hero) {
          pics.delete('hero');
          texts.clear('title-hero', now);
          texts.clear('desc-hero', now);
          a.key = 'a';
          pics.set('a', a);
        }
        a.target = s.a;
        const b = pic('b', LAP.two.R.img, s.idx, now);
        b.appearT0 = now + 350;
        dots.set([...LAP.two.L.dots, ...LAP.two.R.dots]);
        v.sides = null;
        layoutPair(now, true);
      } else if (phase === 'space') {
        texts.clearAll(now);
        dots.clear();
        pics.forEach((p) => dropPic(p, now));
        v.ruler.out = v.ruler.out || now;
        v.creamTarget = 1;
        setTimeout(() => { if (v.phase === 'space') Space.show(performance.now()); }, 450);
        if (s.rec) v.pendingRec = s.rec;
      }
    }

    /* ---------- the postcard: into the space, and saved ---------- */

    function arrive(rec, now) {
      if (v.arrived.has(rec.id)) return;
      v.arrived.add(rec.id);
      // with the iPad leading, it brings the new one in (and sends it over); the laptop keeps it and saves it
      if (ipadHere()) { if (!Space.has(rec.id)) savePostcard(rec); return; }
      if (Space.arrive(rec, now)) savePostcard(rec);
    }

    /* ---------- drawing ---------- */

    let last = 0;
    function frame(now) {
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
      last = now;
      if (own && !ipadHere()) own.tick(now);
      const s = story();

      const want = wanted();
      if (want !== v.phase) enter(want, now);
      else if (v.phase === 'space' && s.phase === 'card' && s.rec && (!v.pendingRec || v.pendingRec.id !== s.rec.id) && !v.arrived.has(s.rec.id)) v.pendingRec = s.rec;

      // the new postcard comes up as it leaves the top of the iPad
      if (v.pendingRec && v.phase === 'space') {
        const due = s.phase !== 'card' || (s.rec && s.rec.id !== v.pendingRec.id) || (now - s.t0) / 1000 >= STORY.arrive;
        if (due && now - v.t0 > 900) { arrive(v.pendingRec, now); v.pendingRec = null; }
      }

      // the pictures follow the fingers, between objects too (pos); a long way (a key, a jump) glides calmer
      const hero = pics.get('hero'), pb = pics.get('b');
      const at = clamp(s.pos ?? s.idx, 0, N - 1);
      if (v.phase === 'browse' && hero) hero.target = at;
      if (v.phase === 'pair' && pb) { pb.target = at; layoutPair(now, false); }
      pics.forEach((p) => {
        const d = p.target - p.show;
        p.show = Math.abs(d) < 0.003 ? p.target : follow(p.show, p.target, Math.abs(d) > 3 ? 6 : 11, dt);
        p.a = follow(p.a, p.ta, p.ta < p.a ? 7 : 5, dt);
        if (p.dying && p.a < 0.01) { pics.delete(p.key); return; }
        const cur = clamp(Math.round(p.show), 0, N - 1);
        if (!p.dying && p.textIdx !== null && cur !== p.textIdx && now - p.lastTape > 170) setPicText(p, now);
      });

      dots.step(dt);
      v.cream = follow(v.cream, v.creamTarget, v.creamTarget > v.cream ? 3.2 : 4, dt);
      if (Math.abs(v.cream - v.creamTarget) < 0.002) v.cream = v.creamTarget;
      const c = stage.begin(v.cream > 0 ? mixColor(BLACK, CREAM, v.cream) : BLACK);

      // 1.1: the text rolls again every 7 seconds
      if (v.phase === 'idle' && now - v.lastRoll > LAP.roll) { texts.roll('intro', now); v.lastRoll = now; }

      // the ruler
      const R = v.ruler;
      if (R.t0) {
        const pin = R.out ? 1 - smooth(0, 0.5, (now - R.out) / 1000) : smooth(0, 1.1, (now - R.t0) / 1000);
        if (R.out && pin <= 0) v.ruler = { t0: 0, out: 0 };
        else {
          const cur = pics.get('b') || pics.get('hero') || pics.get('a');
          const L = cur ? logAt(cur.show) : ITEMS[START_INDEX].log;
          const chosen = v.phase === 'pair' && pics.get('a') ? [ITEMS[pics.get('a').target]] : [];
          c.globalAlpha = R.out ? pin : 1;
          drawRuler(c, L, chosen, R.out ? 1 : pin);
          c.globalAlpha = 1;
        }
      }

      // the pictures
      pics.forEach((p) => {
        const rect = rectOf(p, now);
        const ap = clamp((now - p.appearT0) / 1300, 0, 1);
        c.globalAlpha = p.a;
        if (ap < 1) drawMerge(c, VOID, ITEMS[clamp(Math.round(p.show), 0, N - 1)], ease(ap), rect, stage.px);
        else {
          const i0 = Math.floor(p.show), i1 = Math.min(N - 1, i0 + 1);
          drawMerge(c, ITEMS[i0], ITEMS[i1], p.show - i0, rect, stage.px);
        }
        c.globalAlpha = 1;
      });

      texts.draw(c, now);
      dots.draw(c);
      drawFingers(c, now, dt);

      // the sound follows the picture along the scale (1.3, 1.4)
      const zoomed = pics.get('b') || pics.get('hero');
      if (v.phase === 'space') Sound.set(0.93, true, now, 'calm');                        // the postcards: calm and deep
      else if (v.phase === 'idle' || v.phase === 'howto') Sound.set(1, true, now, 'intro'); // the start: deep, dramatic
      else Sound.set(zoomed ? zoomed.show / (N - 1) : 0.5, (v.phase === 'browse' || v.phase === 'pair') && !!zoomed, now, 'zoom');
      if (Sound.blocked) {
        // a browser plays no sound until someone has clicked on the page once (the Mac app needs no click)
        c.font = font(14);
        c.fillStyle = CREAM;
        c.globalAlpha = 0.6;
        c.fillText('CLICK FOR SOUND', 70, 1262);
        c.globalAlpha = 1;
      }

      // the postcards
      if (v.phase === 'space' || !Space.hidden(now)) Space.draw(c, now, stage.view, stage.px);

      drawQR(c, now, dt);
      if (PARAMS.has('debug')) {
        c.font = font(14);
        c.fillStyle = RED;
        c.fillText(`${v.phase} (${s.phase} ${((now - s.t0) / 1000).toFixed(1)}) idx ${s.idx} ipad ${ipadHere()} space idle ${Space.idle(now).toFixed(0)}`, 70, 1270);
      }
    }
    /* ---------- the fingers, as the iPad's camera sees them (1.3, 1.4) ---------- */

    // over the pictures: the iPad's box laid onto them (the whole picture on 1.3, both on 1.4)
    const fingers = { got: null, at: 0, a: 0, tips: [], thumbs: [], rect: null, hold: null, lastHold: null };
    function drawFingers(c, now, dt) {
      const live = (v.phase === 'browse' || v.phase === 'pair') && fingers.got && now - fingers.at < 600;
      fingers.a = follow(fingers.a, live ? 1 : 0, live ? 8 : 6, dt);
      const want = v.phase === 'pair' ? [66, 136, 1540, 404] : LAP.one.img;
      if (!fingers.rect) fingers.rect = want.slice();
      fingers.rect = fingers.rect.map((x, i) => follow(x, want[i], 5, dt));
      const [rx, ry, rw, rh] = fingers.rect;
      const P = ([u, w]) => [rx + u * rw, ry + w * rh];
      const glideTo = (cur, to) => (cur.length !== to.length ? to.map(P) : cur.map((q, i) => { const g = P(to[i]); return [follow(q[0], g[0], 22, dt), follow(q[1], g[1], 22, dt)]; }));
      if (live) {
        fingers.tips = glideTo(fingers.tips, fingers.got.tips);
        fingers.thumbs = glideTo(fingers.thumbs, fingers.got.thumbs);
        const h = fingers.got.hold;
        fingers.hold = h ? { p: h.p, at: P(h.at) } : null;
      }
      // the pinch went through: a ring spreads from where it was held
      const fp = v.flash ? (now - v.flash) / 900 : 1;
      if (fp < 1 && fingers.lastHold && (v.phase === 'browse' || v.phase === 'pair')) {
        const [x, y] = P(fingers.lastHold);
        c.globalAlpha = 1 - fp;
        c.strokeStyle = RED;
        c.lineWidth = 4;
        c.beginPath();
        c.arc(x, y, 14 + 70 * easeOut(fp), 0, Math.PI * 2);
        c.stroke();
        c.globalAlpha = 1;
      }
      if (fingers.a < 0.01) return;
      c.save();
      c.beginPath();
      c.rect(rx, ry, rw, rh);
      c.clip();
      const a = fingers.a, tips = fingers.tips;
      c.globalAlpha = a;
      if (tips.length >= 2) {
        c.strokeStyle = CREAM;
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(...tips[0]);
        c.lineTo(...tips[1]);
        c.stroke();
      }
      c.fillStyle = CREAM;
      fingers.thumbs.forEach(([x, y]) => { c.beginPath(); c.arc(x, y, 6, 0, Math.PI * 2); c.fill(); });
      c.fillStyle = RED;
      tips.forEach(([x, y]) => { c.beginPath(); c.arc(x, y, 11, 0, Math.PI * 2); c.fill(); });
      if (fingers.hold && live) drawHold(c, fingers.hold.at[0], fingers.hold.at[1], fingers.hold.p, a);
      c.globalAlpha = 1;
      c.restore();
    }

    const logAt = (x) => { const i0 = Math.floor(x), i1 = Math.min(N - 1, i0 + 1); return mix(ITEMS[i0].log, ITEMS[i1].log, x - i0); };

    /* ---------- the QR code for the iPad (on 1.1 until an iPad has joined; Q shows or hides it) ---------- */

    function drawQR(c, now, dt) {
      if (!standalone) return;
      if (!v.qrDone && (ipadHere() || (v.phase && v.phase !== 'idle'))) {
        v.qrDone = true;
        try { localStorage.setItem('cosmic2-qr-done', '1'); } catch (e) { /* fine */ }
      }
      if (v.qrForce && v.phase !== 'idle') v.qrForce = null;
      const want = v.qrForce !== null ? v.qrForce : !v.qrDone && v.phase === 'idle' && Link.online;
      v.qrA = follow(v.qrA, want ? 1 : 0, 5, dt);
      if (v.qrA < 0.01) return;
      if (!v.qr && typeof qrcode !== 'undefined') v.qr = makeQR(Link.ipadUrl());
      if (!v.qr) return;
      const size = 150, x = 1600 - size + 5, y = 1180 - size;
      c.globalAlpha = v.qrA;
      c.fillStyle = CREAM;
      c.fillRect(x - 10, y - 10, size + 20, size + 20);
      c.imageSmoothingEnabled = false;
      c.drawImage(v.qr, x, y, size, size);
      c.imageSmoothingEnabled = true;
      c.font = font(16);
      c.fillStyle = RED;
      c.textAlign = 'right';
      // with the iPad there: how long a message takes to get across (one way)
      c.fillText('IPAD · ' + Link.room.toUpperCase() + (ipadHere() && Space.link !== null ? ' · ' + Space.link + ' MS' : ''), x + size + 5, y - 22);
      c.textAlign = 'left';
      c.globalAlpha = 1;
    }
    function makeQR(text) {
      const q = qrcode(0, 'M');
      q.addData(text);
      q.make();
      const n = q.getModuleCount(), cv = document.createElement('canvas');
      cv.width = cv.height = n;
      const k = cv.getContext('2d');
      k.fillStyle = CREAM; k.fillRect(0, 0, n, n);
      k.fillStyle = BLACK;
      for (let r = 0; r < n; r++) for (let cc = 0; cc < n; cc++) if (q.isDark(r, cc)) k.fillRect(cc, r, 1, 1);
      return cv;
    }

    /* ---------- keys, mouse ---------- */

    function input(kind, d) {
      const now = performance.now();
      if (ipadHere()) { send({ input: kind, d }); return; }
      if (!own) return;
      if (kind === 'tap') own.tap(now);
      if (kind === 'pinch') own.pinch(now);
      if (kind === 'step') own.step(d, now);
      if (kind === 'reset') own.reset(now);
      if (kind === 'touch') own.touch(now);
    }
    // someone at the laptop, in the postcards: not nobody (the story goes back to the start after a while)
    let touchedAt = 0;
    function touched() {
      const now = performance.now();
      if (now - touchedAt < 1000) return;
      touchedAt = now;
      input('touch');
    }
    function key(e) {
      if (e.key === 'm' || e.key === 'M') { Sound.toggle(); return true; }
      if (e.key === 'q' || e.key === 'Q') { v.qrForce = v.qrForce === null ? !(v.qrA > 0.5) : null; return true; }
      if (v.phase === 'space') {
        touched();
        if (!Space.following(performance.now()) && Space.key(e)) return true;
        if (e.key === 'Enter' || e.key === 'r' || e.key === 'R') { input('reset'); return true; }
        if (e.key === 's' || e.key === 'S') { const r = Space.archive[Space.archive.length - 1]; if (r) savePostcard(r, true); return true; }
        return false;
      }
      if (e.key === 'Enter') { input('tap'); return true; }
      if (e.key === 'Escape') { input('reset'); return true; }
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { input('step', 1); return true; }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { input('step', -1); return true; }
      if (e.key === ' ' || e.key === 'p' || e.key === 'P') { input('pinch'); return true; }
      return false;
    }
    Sound.make();
    ['pointerdown', 'keydown', 'touchend'].forEach((ev) => document.addEventListener(ev, () => Sound.unlock(), true));
    canvas.addEventListener('pointerdown', (e) => {
      if (v.phase === 'space') { touched(); if (Space.following(performance.now())) return; canvas.setPointerCapture(e.pointerId); Space.pointerDown(stage.toDesign(e.offsetX, e.offsetY)[0]); }
      else if (v.phase === 'idle' && !ipadHere() && standalone) input('tap');
    });
    canvas.addEventListener('pointermove', (e) => { if (v.phase === 'space') { if (e.buttons) touched(); Space.pointerMove(stage.toDesign(e.offsetX, e.offsetY)[0]); } });
    canvas.addEventListener('pointerup', () => { if (v.phase === 'space') Space.pointerUp(); });
    canvas.addEventListener('wheel', (e) => { if (v.phase === 'space') { e.preventDefault(); touched(); if (!Space.following(performance.now())) Space.wheel(e.deltaX || e.deltaY); } }, { passive: false });

    // the real font has arrived: the same words, laid out again in it
    onFont(() => {
      const now = performance.now(), c = stage.c;
      if (texts.has('intro')) { const I = LAP.intro; texts.set('intro', lineCells(c, I.text, 840, I.base, I.px), CREAM, SPEED.title, 0, now); }
      IPAD.text.forEach((t, i) => { if (texts.has('l' + i)) texts.set('l' + i, lineCells(c, t, 840, IPAD.lines[i], IPAD.px), CREAM, SPEED.title, 0, now); });
      pics.forEach((p) => { if (!p.dying && p.textIdx !== null) setPicText(p, now); });
    });

    return {
      stage, frame, key, take,
      resize: () => stage.resize(),
      wantState: () => { send({ want: 1 }); send({ cards: Space.archive }); },
      get phase() { return v.phase; },
    };
  }

  /* ---------- saving the postcard (both faces, 4 × 6 in at 300 dpi) ---------- */

  // PNGs carry no size of their own: a pHYs chunk makes them open and print at 4 × 6 in
  function pngWithDpi(bytes, dpi) {
    const table = pngWithDpi.t || (pngWithDpi.t = Array.from({ length: 256 }, (_, n) => {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    }));
    const crc = (b) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const ppm = Math.round(dpi / 0.0254);
    const chunk = new Uint8Array(21);
    const dv = new DataView(chunk.buffer);
    dv.setUint32(0, 9);
    chunk.set([0x70, 0x48, 0x59, 0x73], 4);
    dv.setUint32(8, ppm); dv.setUint32(12, ppm); chunk[16] = 1;
    dv.setUint32(17, crc(chunk.subarray(4, 17)));
    const src = new Uint8Array(bytes), at = 8 + 25;
    const out = new Uint8Array(src.length + chunk.length);
    out.set(src.subarray(0, at)); out.set(chunk, at); out.set(src.subarray(at), at + chunk.length);
    return out;
  }
  const toPng = (cv) => new Promise((resolve) => cv.toBlob((b) => b.arrayBuffer().then((buf) => resolve(pngWithDpi(buf, 300))), 'image/png'));

  async function savePostcard(rec, download) {
    const app = window.cosmicApp;
    if (!app && !download && !PARAMS.has('save')) return;
    const pair = pairOf(rec);
    if (!pair) return;
    const f = await cardFaces(rec, 1800);
    const d = new Date(rec.time);
    const stamp = `${d.getFullYear()}-${z2(d.getMonth() + 1)}-${z2(d.getDate())}_${z2(d.getHours())}-${z2(d.getMinutes())}-${z2(d.getSeconds())}`;
    const base = `cosmic-scale_${stamp}_${pair[0].slug}-${pair[1].slug}`;
    for (const [face, cv] of [['front', f.front], ['back', f.back]]) {
      const bytes = await toPng(cv);
      if (app) { try { await app.saveFile(`${base}_${face}.png`, bytes); } catch (e) { console.warn(e); } }
      else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
        a.download = `${base}_${face}.png`;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      }
    }
  }

  return { create, savePostcard };
})();
