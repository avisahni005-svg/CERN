// The postcard on the screen (Figma 2.2 → 2.3): P on the slider brings it up from the bottom onto cream,
// it moves to the left and the boxes roll in: NAME, the date and time, MESSAGE, UPLOAD. Typed on the
// screen (the iPad's keyboard). UPLOAD sends it up and away, to the plot screen (through the panel, which
// also saves the PNG on the laptop), and the screen goes back to the start.

'use strict';

const FLOW = {
  mid: [483, 109, 714, 1071],    // 2.2: the card on its own, in the middle
  left: [102, 109, 714, 1071],   // 2.3: on the left, the boxes on the right
  px: 46.5, lh: 47,
  nameLabel: [898, 109],         // [x, cap top]
  nameBox: [899, 160, 667, 68],
  date: [898, 275],
  msgLabel: [898, 421],
  msgBox: [899, 473, 667, 342],
  upload: [899, 1112, 667, 68],
  pad: 14,
  cream: [250, 249, 237],
  // seconds from P
  T: { fade: [0, 0.5], rise: [0.3, 1.25], move: [2.0, 2.85], boxes: 2.7, ready: 3.2 },
  // seconds from UPLOAD
  U: { out: [0, 0.45], fly: [0.35, 1.25], done: 1.45 },
  idle: 120,                      // seconds without a touch or a key before it gives up (back to the start)
  maxName: 40, maxMessage: 240,
};

const Flow = (() => {
  const name = document.getElementById('f-name');
  const message = document.getElementById('f-message');
  let on = false, t0 = 0, up0 = 0, p = null, items = null, card = null, tapes = null, ready = false, last = 0, dateKey = '';

  const sec = (now) => (now - t0) / 1000;
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const z = (v) => String(v).padStart(2, '0');
  const dateLines = (d) => [`${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`, `${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`];

  // a label's cells, placed by the top of its capitals as measured in Figma
  function label(text, x, capTop, r = 0) {
    const cells = [];
    pushCells(ctx, cells, text, x, capTop + capHeight(ctx, FLOW.px), FLOW.px, r, 0);
    return cells;
  }
  function dateCells(d) {
    const [a, b] = dateLines(d);
    const [x, top] = FLOW.date;
    const bl = top + capHeight(ctx, FLOW.px);
    const cells = [];
    pushCells(ctx, cells, a, x, bl, FLOW.px, 0, 0);
    pushCells(ctx, cells, b, x, bl + FLOW.lh, FLOW.px, 1, 0);
    return cells;
  }
  function uploadCells() {
    const [x, y, w, h] = FLOW.upload;
    ctx.font = font(FLOW.px);
    const tw = ctx.measureText('UPLOAD').width;
    const cells = [];
    pushCells(ctx, cells, 'UPLOAD', x + (w - tw) / 2, y + h / 2 + capHeight(ctx, FLOW.px) / 2, FLOW.px, 0, 0);
    return cells;
  }

  function begin(print) {
    p = print;
    items = cardItems(p.t, p.pinned);
    on = true;
    ready = false;
    up0 = 0;
    t0 = last = performance.now();
    App.phase = 'card';
    card = null;
    // the card, drawn once at the size it is shown
    Promise.all(items.map(loadItem)).then(() => {
      if (!on || items !== itemsNow()) return;
      const r = Math.min(2, Math.max(1, App.k)) * FLOW.mid[2] / CARD.w;
      const cv = document.createElement('canvas');
      cv.width = Math.round(CARD.w * r);
      cv.height = Math.round(CARD.h * r);
      const c = cv.getContext('2d');
      c.setTransform(r, 0, 0, r, 0, 0);
      drawCard(c, items);
      card = cv;
    });
    const at = FLOW.T.boxes;
    tapes = {
      name: makeTape(label('NAME', ...FLOW.nameLabel), [], LABEL_SPEED, t0, at),
      date: makeTape(dateCells(new Date()), [], LABEL_SPEED, t0, at + 0.15),
      msg: makeTape(label('MESSAGE', ...FLOW.msgLabel), [], LABEL_SPEED, t0, at + 0.3),
      up: makeTape(uploadCells(), [], LABEL_SPEED, t0, at + 0.45),
    };
    dateKey = '';
    name.value = '';
    message.value = '';
    place();
  }
  const itemsNow = () => items;

  // the name and message boxes are real text fields over the canvas, so the iPad's keyboard comes up
  function place() {
    if (!name) return;
    const r = canvas.getBoundingClientRect();
    const s = r.width / SW;
    const put = (el, [x, y, w, h]) => Object.assign(el.style, {
      left: r.left + (x + FLOW.pad) * s + 'px', top: r.top + y * s + 'px',
      width: (w - 2 * FLOW.pad) * s + 'px', height: h * s + 'px',
      fontSize: FLOW.px * s + 'px', lineHeight: FLOW.lh * s + 'px',
    });
    put(name, FLOW.nameBox);
    put(message, FLOW.msgBox);
    message.style.paddingTop = (FLOW.msgBox[3] > 100 ? 12 : 0) * s + 'px';
  }

  function showFields(v) {
    [name, message].forEach((el) => el.classList.toggle('on', v));
    if (!v) { name.blur(); message.blur(); }
  }

  function reset() {
    on = false;
    ready = false;
    showFields(false);
    document.body.style.background = '';
    App.pageBg = null;
  }

  // Esc: back to the screen, nothing sent
  function close() {
    if (!on) return;
    reset();
    App.phase = 'main';
    App.layoutKey = null;
    App.hero.textKey = null;
    send({ cardDone: 1 });
    closeCard();
  }

  function tap(x, y) {
    last = performance.now();
    if (!ready || up0) return;
    const [ux, uy, uw, uh] = FLOW.upload;
    if (x >= ux && x <= ux + uw && y >= uy && y <= uy + uh) upload();
    else { name.blur(); message.blur(); }
  }

  function upload() {
    const now = performance.now();
    up0 = now;
    ready = false;
    showFields(false);
    const rec = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      t: p.t, pinned: p.pinned,
      name: name.value.trim().slice(0, FLOW.maxName),
      message: message.value.trim().slice(0, FLOW.maxMessage),
      time: Date.now(),
    };
    Object.keys(tapes).forEach((k) => { tapes[k] = makeTape([], tapes[k].to, OUT_SPEED, now); });
    if (Link.toLaptop) send({ upload: rec });
    else {
      // no control panel to keep it: hand it to any plot screen in this browser, and save the PNG here
      send({ upload: rec });
      makePostcard(items).then(({ blob, name: file }) => App.saveFile(blob, file)).catch(() => {});
    }
  }

  // the cream comes in over the screen, and stays until the start screen is back
  function fadeIn(now) { return smooth(...FLOW.T.fade, sec(now)); }
  function bg(now) {
    const k = on ? fadeIn(now) : 0;
    const [r, g, b] = FLOW.cream.map((v) => Math.round(v * k));
    return `rgb(${r},${g},${b})`;
  }
  function showsMain(now) { return on && fadeIn(now) < 1; }

  function draw(c, now) {
    if (!on) return;
    const t = sec(now);
    // idle: someone walked away
    if (!up0 && (now - last) / 1000 > FLOW.idle) { restart(); return; }

    c.globalAlpha = fadeIn(now);
    c.fillStyle = `rgb(${FLOW.cream})`;
    c.fillRect(-2, -2, SW + 4, SH + 4);
    c.globalAlpha = 1;

    // the card: up from the bottom (2.2), then to the left (2.3); uploaded, up and away
    const [mx, my, w, h] = FLOW.mid;
    const rise = easeIO(clamp((t - FLOW.T.rise[0]) / (FLOW.T.rise[1] - FLOW.T.rise[0]), 0, 1));
    const move = easeIO(clamp((t - FLOW.T.move[0]) / (FLOW.T.move[1] - FLOW.T.move[0]), 0, 1));
    let x = mix(mx, FLOW.left[0], move), y = mix(SH + 60, my, rise);
    if (up0) {
      const u = (now - up0) / 1000;
      const f = clamp((u - FLOW.U.fly[0]) / (FLOW.U.fly[1] - FLOW.U.fly[0]), 0, 1);
      y = mix(my, -h - 80, f * f * f);
      if (u > FLOW.U.done) {
        restart(); // back to the start, everywhere
        return;
      }
    }
    if (card) c.drawImage(card, x, y, w, h);
    else { c.fillStyle = '#000'; c.fillRect(x, y, w, h); }

    // the boxes (2.3)
    const boxes = up0 ? 1 - smooth(...FLOW.U.out, (now - up0) / 1000) : smooth(FLOW.T.boxes, FLOW.T.boxes + 0.5, t);
    if (boxes > 0) {
      c.globalAlpha = boxes;
      c.strokeStyle = '#000';
      c.lineWidth = 1.5;
      [FLOW.nameBox, FLOW.msgBox].forEach(([bx, by, bw, bh]) => c.strokeRect(bx + 0.75, by + 0.75, bw - 1.5, bh - 1.5));
      c.fillStyle = RED;
      c.fillRect(...FLOW.upload);
      c.globalAlpha = 1;
    }
    // the date and time tick: each change rolls over
    if (!up0) {
      const d = new Date();
      const key = dateLines(d).join('|');
      if (key !== dateKey && t > FLOW.T.boxes + 1.2) {
        if (dateKey) tapes.date = makeTape(dateCells(d), tapes.date.to, { c: 0.006, r: 0.01 }, now);
        dateKey = key;
      }
    }
    drawTape(c, tapes.name, now, '#000');
    drawTape(c, tapes.date, now, '#000');
    drawTape(c, tapes.msg, now, '#000');
    drawTape(c, tapes.up, now, CREAM);

    if (!up0 && !ready && t > FLOW.T.ready) { ready = true; place(); showFields(true); }
  }

  // anything typed counts as someone still being there
  [name, message].forEach((el) => el && el.addEventListener('input', () => { last = performance.now(); }));
  if (name) name.maxLength = FLOW.maxName;
  if (message) message.maxLength = FLOW.maxMessage;
  if (name) name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); message.focus(); } });

  return { begin, draw, bg, showsMain, place, reset, close, tap, get on() { return on; } };
})();
