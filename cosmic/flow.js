// The postcard on the screen (Figma 2.2 → 2.3): P on the slider brings it up from the bottom onto cream,
// it moves to the left and the boxes roll in: NAME, the date and time, MESSAGE, UPLOAD. Typed on the
// screen (its keyboard): the text is drawn on the screen inside the boxes (it shrinks to fit), so it is
// in the picture wherever the screen goes (Syphon too); the text fields underneath are invisible.
// UPLOAD: the boxes go, and the postcard glides into the middle of the plot (plot.js), on this screen;
// the panel saves its PNG on the laptop. Enter on the plot goes back to the start.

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
  T: { fade: [0, 0.6], rise: [0.25, 1.55], move: [1.95, 3.05], boxes: 2.75, ready: 3.2 },
  // seconds from UPLOAD
  U: { out: [0, 0.5], plot: 0.3, done: 1.2 },
  idle: 120,                      // seconds without a touch or a key before it gives up (back to the start)
  maxName: 40, maxMessage: 240,
  minPx: 22,                      // typed text shrinks to fit its box, down to this
};

const Flow = (() => {
  const name = document.getElementById('f-name');
  const message = document.getElementById('f-message');
  let on = false, t0 = 0, up0 = 0, p = null, items = null, card = null, tapes = null, ready = false, last = 0, dateKey = '';
  let typed = { name: '', message: '' }, upRec = null, caretT0 = 0;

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
    upRec = null;
    App.plotOn = false;
    t0 = last = performance.now();
    App.phase = 'card';
    card = null;
    // the card, drawn once at the size it is shown
    Promise.all(items.map(loadItem)).then(() => {
      if (!on || items !== itemsNow()) return;
      const r = Math.min(2, Math.max(1, App.k)) * FLOW.mid[3] / CARD.h;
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
      left: r.left + x * s + 'px', top: r.top + y * s + 'px', width: w * s + 'px', height: h * s + 'px',
    });
    put(name, FLOW.nameBox);
    put(message, FLOW.msgBox);
  }

  function showFields(v) {
    [name, message].forEach((el) => el.classList.toggle('on', v));
    if (!v) { name.blur(); message.blur(); }
  }

  function reset() {
    on = false;
    ready = false;
    App.plotOn = false;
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

  const inside = (x, y, [bx, by, bw, bh]) => x >= bx && x <= bx + bw && y >= by && y <= by + bh;
  function tap(x, y) {
    last = performance.now();
    if (!ready || up0) return;
    if (inside(x, y, FLOW.upload)) upload();
    else if (inside(x, y, FLOW.nameBox)) name.focus();
    else if (inside(x, y, FLOW.msgBox)) message.focus();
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
    typed = { name: rec.name, message: rec.message };
    Object.keys(tapes).forEach((k) => { tapes[k] = makeTape([], tapes[k].to, OUT_SPEED, now); });
    send({ upload: rec });
    // no control panel to keep it: the PNG is saved here
    if (!Link.toLaptop) makePostcard(items).then(({ blob, name: file }) => App.saveFile(blob, file)).catch(() => {});
    upRec = rec;
  }

  // the cream comes in over the screen, and stays until the start screen is back
  function fadeIn(now) { return smooth(...FLOW.T.fade, sec(now)); }
  function bg(now) {
    if (App.phase === 'plot') return `rgb(${FLOW.cream})`;
    const k = on ? fadeIn(now) : 0;
    const [r, g, b] = FLOW.cream.map((v) => Math.round(v * k));
    return `rgb(${r},${g},${b})`;
  }
  function showsMain(now) { return on && fadeIn(now) < 1; }

  // the card: up from the bottom (2.2), then to the left (2.3)
  function cardRect(t) {
    const [mx, my, w, h] = FLOW.mid;
    const rise = glide(clamp((t - FLOW.T.rise[0]) / (FLOW.T.rise[1] - FLOW.T.rise[0]), 0, 1));
    const move = glide(clamp((t - FLOW.T.move[0]) / (FLOW.T.move[1] - FLOW.T.move[0]), 0, 1));
    return [mix(mx, FLOW.left[0], move), mix(SH + 60, my, rise), w, h];
  }

  // what is typed, inside its box: one line for the name, wrapped lines for the message, both as big as
  // fits (from the labels' size down to FLOW.minPx); a red caret blinks where the typing goes
  function typedText(c, el, box, multi, now, alpha) {
    const focused = document.activeElement === el && !up0;
    const text = up0 ? (el === name ? typed.name : typed.message) : el.value;
    const [bx, by, bw, bh] = box;
    const pad = FLOW.pad, maxW = bw - 2 * pad;
    c.save();
    c.beginPath();
    c.rect(bx + 2, by + 2, bw - 4, bh - 4);
    c.clip();
    c.globalAlpha = alpha;
    c.textBaseline = 'alphabetic';
    let px = FLOW.px, lines = [text], lh = FLOW.lh;
    if (text) {
      for (px = FLOW.px; px >= FLOW.minPx; px -= 1.5) {
        c.font = font(px);
        lh = px * (FLOW.lh / FLOW.px);
        lines = multi ? wrapAll(c, text, maxW) : [text];
        const fitsH = multi ? (lines.length - 1) * lh + capHeight(c, px) + 2 * pad <= bh - 4 : true;
        if (fitsH && lines.every((l) => c.measureText(l).width <= maxW)) break;
      }
      px = Math.max(px, FLOW.minPx);
    }
    c.font = font(px);
    lh = px * (FLOW.lh / FLOW.px);
    const cap = capHeight(c, px);
    // the name in the middle of its box; the message from the top, and once it is longer than the box,
    // it scrolls so the last line shows
    let top = multi ? by + pad + 8 + cap : by + bh / 2 + cap / 2;
    if (multi) top -= Math.max(0, (lines.length - 1) * lh + cap + 2 * pad + 8 - bh);
    let endX = bx + pad, endY = top;
    if (!text) {
      c.fillStyle = 'rgba(0,0,0,0.3)';
      c.fillText(el.placeholder || '', bx + pad, top);
    } else {
      c.fillStyle = '#000';
      // a name too long even at the smallest size shows its end
      const shift = multi ? 0 : Math.min(0, maxW - c.measureText(text).width);
      lines.forEach((l, i) => c.fillText(l, bx + pad + shift, top + i * lh));
      const lastLine = lines[lines.length - 1];
      endX = bx + pad + shift + c.measureText(lastLine).width;
      endY = top + (lines.length - 1) * lh;
    }
    if (focused && Math.floor((now - caretT0) / 530) % 2 === 0) {
      c.fillStyle = RED;
      c.fillRect(endX + (text ? 3 : 0), endY - cap - px * 0.12, Math.max(2.5, px * 0.07), cap + px * 0.3);
    }
    c.restore();
  }
  // wrap that keeps line breaks typed with Return
  function wrapAll(c, text, maxW) {
    const out = [];
    text.split('\n').forEach((para) => {
      if (!para) { out.push(''); return; }
      const lines = wrap(c, para, maxW);
      // a word longer than the box is cut into pieces
      lines.forEach((l) => {
        if (c.measureText(l).width <= maxW) { out.push(l); return; }
        let cur = '';
        for (const ch of l) {
          if (c.measureText(cur + ch).width > maxW) { out.push(cur); cur = ch; } else cur += ch;
        }
        out.push(cur);
      });
    });
    return out;
  }

  function draw(c, now) {
    if (!on) return;
    const t = sec(now);
    const plot = App.phase === 'plot';
    // idle: someone walked away
    if (!up0 && (now - last) / 1000 > FLOW.idle) { restart(); return; }

    if (!plot) {
      c.globalAlpha = fadeIn(now);
      c.fillStyle = `rgb(${FLOW.cream})`;
      c.fillRect(-2, -2, SW + 4, SH + 4);
      c.globalAlpha = 1;
    }

    const u = up0 ? (now - up0) / 1000 : 0;
    // uploaded: the boxes go, then the postcard glides into the plot (which draws it from then on)
    if (up0 && !plot && u >= FLOW.U.plot) enterPlot(now);
    if (up0 && u > FLOW.U.done) { on = false; return; }
    if (!App.plotOn) {
      const [x, y, w, h] = cardRect(t);
      if (card) c.drawImage(card, x, y, w, h);
      else { c.fillStyle = '#000'; c.fillRect(x, y, w, h); }
    }

    // the boxes (2.3)
    const boxes = up0 ? 1 - smooth(...FLOW.U.out, u) : smooth(FLOW.T.boxes, FLOW.T.boxes + 0.55, t);
    if (boxes > 0) {
      c.globalAlpha = boxes;
      c.lineWidth = 1.5;
      [[FLOW.nameBox, name], [FLOW.msgBox, message]].forEach(([[bx, by, bw, bh], el]) => {
        c.strokeStyle = '#000';
        c.strokeRect(bx + 0.75, by + 0.75, bw - 1.5, bh - 1.5);
      });
      c.fillStyle = RED;
      c.fillRect(...FLOW.upload);
      c.globalAlpha = 1;
      const textA = up0 ? boxes : smooth(FLOW.T.ready - 0.2, FLOW.T.ready + 0.3, t);
      if (textA > 0) {
        typedText(c, name, FLOW.nameBox, false, now, textA);
        typedText(c, message, FLOW.msgBox, true, now, textA);
      }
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

  function enterPlot(now) {
    const r = cardRect(sec(now));
    App.phase = 'plot';
    App.plotOn = true;
    send({ phase: 'plot' });
    if (window.Plot && upRec) Plot.enter(upRec, r, card);
  }

  // anything typed counts as someone still being there
  // the caret stays at the end of what is typed (it is drawn there), and blinks again from on after each key
  const toEnd = (el) => { const n = el.value.length; if (el.selectionStart !== n || el.selectionEnd !== n) el.setSelectionRange(n, n); };
  [name, message].forEach((el) => el && ['input', 'focus', 'select', 'keyup', 'click'].forEach((ev) => el.addEventListener(ev, () => {
    last = caretT0 = performance.now();
    toEnd(el);
  })));
  if (name) name.maxLength = FLOW.maxName;
  if (message) message.maxLength = FLOW.maxMessage;
  if (name) name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); message.focus(); } });

  return { begin, draw, bg, showsMain, place, reset, close, tap, get on() { return on; } };
})();
