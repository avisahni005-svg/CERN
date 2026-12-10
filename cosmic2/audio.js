// The sound of the scale, on the laptop while the fingers zoom (1.3, 1.4). All made here (Web Audio), no
// recordings, so it can move as smoothly as the pictures do: where the picture is on the scale (0 = the
// smallest, 1 = the largest) sets how much of each layer sounds, and each layer changes within itself too.
//
//   the smallest   melodic static: hiss and crackle, with notes ringing out of the noise (higher the smaller)
//   small          insects: crickets
//   our size       nature: running water and birds
//   big            wind, deeper the bigger
//   the largest    a low string section, horns swelling, a deep drum far off (deeper the larger)
//
// The layers overlap, so between two there is some of both. In the postcards: the largest's piece alone,
// calmer (no drum, fewer horns, slower chords). M turns it off and on.

'use strict';

const Sound = (() => {
  // [centre, half-width] on the scale: how much a layer sounds falls off as a raised cosine from its centre
  const LAYERS = { static: [0, 0.5], insects: [0.36, 0.3], nature: [0.53, 0.28], wind: [0.69, 0.3], drone: [1, 0.5] };
  // how gently it all moves: the place on the scale glides (s), a layer's loudness follows (s), fading in and
  // out of the zoom (s), and from the zoom to the postcards: out, then in again (s)
  const EASE = { glide: 0.9, layer: 0.45, fadeIn: 1.0, fadeOut: 0.7, swap: 1.7 };
  const VOL = 0.75;
  const LEVEL = { static: 0.75, insects: 2.2, nature: 1.35, wind: 1.05, drone: 0.36 }; // so each is about as loud
  const PENTA = [440, 523.25, 587.33, 659.25, 783.99, 880]; // A minor pentatonic: the notes in the static

  let ctx = null, master = null, verb = null, parts = null, on = false, muted = false, z = 0.5, zs = null, offAt = 0;
  let blocked = false, calm = null, switchAt = -1e9, lastSet = 0;
  const bump = (x, c, w) => { const d = Math.min(1, Math.abs(x - c) / w); return 0.5 * (1 + Math.cos(Math.PI * d)); };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  // set a value gently, and only when it has changed (so the frames do not pile up events)
  function to(param, value, tc = 0.15, eps = 0.002) {
    if (param._last !== undefined && Math.abs(param._last - value) < eps * Math.max(1, Math.abs(value))) return;
    param._last = value;
    param.setTargetAtTime(value, ctx.currentTime, tc);
  }

  /* ---------- sounds made once ---------- */

  function buffer(sec, fill) {
    const n = Math.floor(sec * ctx.sampleRate), b = ctx.createBuffer(2, n, ctx.sampleRate);
    fill(b.getChannelData(0), b.getChannelData(1), ctx.sampleRate, n);
    return b;
  }
  const noise = () => buffer(4, (L, R, sr, n) => { for (let i = 0; i < n; i++) { L[i] = Math.random() * 2 - 1; R[i] = Math.random() * 2 - 1; } });
  const reverbIR = (sec, decay) => buffer(sec, (L, R, sr, n) => {
    for (let i = 0; i < n; i++) { const e = Math.pow(1 - i / n, decay); L[i] = (Math.random() * 2 - 1) * e; R[i] = (Math.random() * 2 - 1) * e; }
  });
  // crackle: sparse clicks of random size
  const crackle = () => buffer(5, (L, R, sr, n) => {
    for (let k = 0; k < 160; k++) {
      const at = Math.floor(Math.random() * (n - 200)), a = Math.pow(Math.random(), 3), ch = Math.random() < 0.5 ? L : R;
      for (let j = 0; j < 60; j++) ch[at + j] += a * (Math.random() * 2 - 1) * Math.exp(-j / 9);
    }
  });
  // crickets: a few, each a high tone in short pulses, a few pulses to a chirp, chirping at its own pace
  const crickets = () => buffer(6, (L, R, sr, n) => {
    [[4300, 0.62, 0.8], [4750, 0.81, 0.25], [5150, 0.53, 0.55], [3900, 1.1, 0.15]].forEach(([f, every, pan]) => {
      const pulses = 3 + Math.floor(Math.random() * 2), gl = Math.cos(pan * Math.PI / 2), gr = Math.sin(pan * Math.PI / 2);
      for (let t0 = Math.random() * every; t0 < 6 - 0.3; t0 += every * rnd(0.92, 1.08)) {
        for (let p = 0; p < pulses; p++) {
          const s0 = Math.floor((t0 + p * 0.042) * sr), len = Math.floor(0.024 * sr);
          for (let j = 0; j < len && s0 + j < n; j++) {
            const env = Math.sin(Math.PI * j / len), v = 0.16 * env * Math.sin(2 * Math.PI * f * j / sr);
            L[s0 + j] += v * gl; R[s0 + j] += v * gr;
          }
        }
      }
    });
  });
  // a stream: noise in a few bands, each band's loudness flickering on its own (the babble of water over
  // stones), a low rush under it, and the odd soft drip; no tones, so no bubbles
  const stream = () => buffer(6.3, (L, R, sr, n) => {
    const bands = [[260, 1.1, 0.6], [560, 1.3, 0.7], [1150, 1.5, 0.45], [2300, 1.7, 0.18]]; // gentle: little up high
    const bq = (f, q) => { const w = 2 * Math.PI * f / sr, a = Math.sin(w) / (2 * q), a0 = 1 + a; return [a / a0, 0, -a / a0, -2 * Math.cos(w) / a0, (1 - a) / a0]; };
    [L, R].forEach((out) => {
      bands.forEach(([f, q, g]) => {
        const [b0, b1, b2, a1, a2] = bq(f * rnd(0.9, 1.1), q);
        let x1 = 0, x2 = 0, y1 = 0, y2 = 0, env = 0, aim = 0, next = 0;
        for (let i = 0; i < n; i++) {
          if (i >= next) { aim = 0.3 + 0.7 * Math.pow(Math.random(), 1.3); next = i + Math.floor(sr * rnd(0.06, 0.22)); }
          env += (aim - env) * 0.0007;          // a slow, soft babble
          const x = Math.random() * 2 - 1, y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
          x2 = x1; x1 = x; y2 = y1; y1 = y;
          out[i] += y * g * (0.25 + env);
        }
      });
      let lo = 0;
      for (let i = 0; i < n; i++) { lo += ((Math.random() * 2 - 1) - lo) * 0.02; out[i] += lo * 1.6; }
      for (let k = 0; k < 22; k++) {
        const at = Math.floor(Math.random() * n), f = rnd(1400, 2800), d = rnd(0.003, 0.008), a = rnd(0.01, 0.03);
        for (let j = 0; j < d * 4 * sr && at + j < n; j++) out[at + j] += a * Math.exp(-j / (d * sr)) * Math.sin(2 * Math.PI * f * j / sr) * (Math.random() * 0.6 + 0.4);
      }
    });
    // the end runs into the start (no click at the loop)
    const fade = Math.floor(0.3 * sr), m = n - fade;
    [L, R].forEach((c) => { for (let i = 0; i < fade; i++) { const k = i / fade; c[i] = c[i] * k + c[m + i] * (1 - k); } });
    let pk = 0;
    [L, R].forEach((c) => { for (let i = 0; i < m; i++) pk = Math.max(pk, Math.abs(c[i])); });
    [L, R].forEach((c) => { for (let i = 0; i < n; i++) c[i] = i < m ? c[i] * 0.6 / pk : 0; });
  });
  // chopping: on, off, on (for the static), random lengths
  const chop = () => buffer(4, (L, R, sr, n) => {
    let on = 1, next = 0;
    for (let i = 0; i < n; i++) {
      if (i >= next) { on = Math.random() < 0.6 ? 1 : 0.08; next = i + Math.floor(sr * rnd(0.015, 0.16)); }
      L[i] = R[i] = on;
    }
  });

  /* ---------- the layers ---------- */

  function layer(send = 0.3) {
    const out = ctx.createGain(); out.gain.value = 0;
    const dry = ctx.createGain(); dry.gain.value = 1 - send * 0.5;
    const wet = ctx.createGain(); wet.gain.value = send;
    out.connect(dry); dry.connect(master);
    out.connect(wet); wet.connect(verb);
    return out;
  }
  function loop(buf, rate = 1) {
    const s = ctx.createBufferSource();
    s.buffer = buf; s.loop = true; s.playbackRate.value = rate;
    s.loopStart = 0; s.start(ctx.currentTime, Math.random() * buf.duration);
    return s;
  }
  const pan = (x) => { const p = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain(); if (p.pan) p.pan.value = x; return p; };

  function makeStatic(nb) {
    const out = layer(0.4);
    const src = loop(nb);
    const hiss = ctx.createBiquadFilter(); hiss.type = 'highpass'; hiss.frequency.value = 3500;
    const hissG = ctx.createGain(); hissG.gain.value = 0.06;
    src.connect(hiss); hiss.connect(hissG); hissG.connect(out);
    const cr = loop(crackle()), crF = ctx.createBiquadFilter(); crF.type = 'highpass'; crF.frequency.value = 900;
    const crG = ctx.createGain(); crG.gain.value = 0.8;
    cr.connect(crF); crF.connect(crG); crG.connect(out);
    // a radio between stations: a band of noise that jumps about, chopped on and off
    const radio = ctx.createBiquadFilter(); radio.type = 'bandpass'; radio.Q.value = 6; radio.frequency.value = 2000;
    const gate = ctx.createGain(); gate.gain.value = 0;
    const gateSrc = loop(chop()); gateSrc.connect(gate.gain);
    const radioG = ctx.createGain(); radioG.gain.value = 0.4;
    src.connect(radio); radio.connect(gate); gate.connect(radioG); radioG.connect(out);
    // the notes: noise through narrow filters on the notes; now and then one rings out (some of them clash)
    const NOTES = [...PENTA, 466.16, 622.25];
    const bands = NOTES.map((f, i) => {
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 2; bp.Q.value = 70;
      const g = ctx.createGain(); g.gain.value = 0.5;
      const p = pan((i / (NOTES.length - 1)) * 1.4 - 0.7);
      src.connect(bp); bp.connect(g); g.connect(p); p.connect(out);
      return { bp, g, f };
    });
    const chatter = ctx.createGain(); chatter.gain.value = 1; chatter.connect(out);
    let next = 0, nextJump = 0, nextChat = 0;
    // digital chatter: a harsh square tone that stutters through random pitches
    function chat(t, harsh) {
      const o = ctx.createOscillator(), g = ctx.createGain(), hp = ctx.createBiquadFilter(), p = pan(rnd(-0.9, 0.9));
      o.type = 'square'; hp.type = 'highpass'; hp.frequency.value = 400;
      const len = rnd(0.03, 0.14) * (0.6 + harsh), steps = Math.max(2, Math.floor(len / 0.012));
      const base = [110, 220, rnd(900, 1800), rnd(2000, 4400)][Math.floor(Math.random() * 4)];
      for (let k = 0; k < steps; k++) o.frequency.setValueAtTime(base * rnd(0.5, 2.2), t + k * len / steps);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(rnd(0.03, 0.08) * (0.4 + harsh), t + 0.004);
      g.gain.setValueAtTime(rnd(0.02, 0.07) * (0.4 + harsh), t + len - 0.005);
      g.gain.linearRampToValueAtTime(0, t + len);
      o.connect(hp); hp.connect(g); g.connect(p); p.connect(chatter);
      o.start(t); o.stop(t + len + 0.02);
      setTimeout(() => p.disconnect(), (len + 0.3) * 1000);
    }
    return {
      out,
      update(zz, w, t) {
        const small = 1 - sm(0, 0.32, zz);                   // 1 at the very smallest: the harshest
        to(hissG.gain, 0.02 + 0.08 * small);
        to(crG.gain, 0.25 + 1.1 * small);
        to(radioG.gain, 0.08 + 0.55 * small);
        const oct = Math.pow(2, 1.2 * small);                // higher the smaller
        bands.forEach((b) => to(b.bp.frequency, b.f * oct, 0.4));
        if (w < 0.02) return;
        if (t > nextJump) { nextJump = t + rnd(0.08, 0.5); radio.frequency.setTargetAtTime(rnd(500, 6500), t, 0.025); }
        if (t > nextChat && Math.random() < 0.3 + 0.7 * small) { chat(t + 0.01, small); }
        if (t > nextChat) nextChat = t + rnd(0.12, 0.6) / (0.4 + small);
        if (t > next) {
          next = t + rnd(0.2, 0.7) * (1.4 - small * 0.6);
          const b = bands[Math.floor(Math.random() * bands.length)];
          const g = b.g.gain, peak = rnd(4, 9);
          g.cancelScheduledValues(t); g.setTargetAtTime(peak, t, 0.02); g.setTargetAtTime(0.5, t + rnd(0.1, 0.45), 0.3);
        }
      },
    };
  }

  function makeInsects(nb) {
    const out = layer(0.2);
    const c = loop(crickets());
    const cg = ctx.createGain(); cg.gain.value = 0.9;
    c.connect(cg); cg.connect(out);
    const bed = loop(nb), bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 7000; bp.Q.value = 3;
    const bg = ctx.createGain(); bg.gain.value = 0.05;
    bed.connect(bp); bp.connect(bg); bg.connect(out);
    return {
      out,
      update(zz) {
        // smaller: more of the fine buzz; bigger: the crickets slower and lower, like bigger ones
        to(c.playbackRate, 1.12 - 0.3 * sm(0.25, 0.5, zz), 0.4);
        to(bg.gain, 0.02 + 0.05 * (1 - sm(0.25, 0.45, zz)));
      },
    };
  }

  function makeNature(nb) {
    const out = layer(0.22);
    const wsrc = loop(stream());
    const soft = ctx.createBiquadFilter(); soft.type = 'lowpass'; soft.frequency.value = 2400; soft.Q.value = 0.5;
    const wg = ctx.createGain(); wg.gain.value = 0.6;
    wsrc.connect(soft); soft.connect(wg); wg.connect(out);
    const birds = ctx.createGain(); birds.gain.value = 0.9;
    const bverb = ctx.createGain(); bverb.gain.value = 0.35; // birds sound further off: more of them in the room
    birds.connect(out); birds.connect(bverb); bverb.connect(verb);
    let next = 0;
    // a few kinds of bird
    const tone = (p, f, at, len, peak, glide = 1, fm = null) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(f, at);
      if (glide !== 1) o.frequency.exponentialRampToValueAtTime(f * glide, at + len);
      if (fm) {
        const m = ctx.createOscillator(), mg = ctx.createGain();
        m.frequency.value = fm[0]; mg.gain.value = fm[1];
        m.connect(mg); mg.connect(o.frequency); m.start(at); m.stop(at + len + 0.02);
      }
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(peak, at + Math.min(0.015, len / 3));
      g.gain.setValueAtTime(peak * 0.8, at + len * 0.7);
      g.gain.linearRampToValueAtTime(0, at + len);
      o.connect(g); g.connect(p);
      o.start(at); o.stop(at + len + 0.02);
    };
    const KINDS = [
      // a song of quick slides
      (p, t) => { let at = t; const f0 = rnd(2400, 4200); for (let k = 0, n = 3 + Math.floor(Math.random() * 5); k < n; k++) { const len = rnd(0.05, 0.14); tone(p, f0 * rnd(0.8, 1.25), at, len, rnd(0.04, 0.09), rnd(0.6, 1.6)); at += len + rnd(0.02, 0.09); } return at; },
      // a trill: one note, very fast, falling a little
      (p, t) => { const f0 = rnd(3500, 5500), n = 8 + Math.floor(Math.random() * 14), gap = rnd(0.045, 0.07); for (let k = 0; k < n; k++) tone(p, f0 * (1 - k * 0.006), t + k * gap, gap * 0.6, 0.05, 0.92); return t + n * gap; },
      // a warble
      (p, t) => { const len = rnd(0.35, 0.9); tone(p, rnd(2600, 3800), t, len, rnd(0.04, 0.07), rnd(0.85, 1.2), [rnd(18, 38), rnd(250, 700)]); return t + len; },
      // a two-note call, clear and whistled, sometimes said twice
      (p, t) => { const f = rnd(2800, 3900), d = rnd(0.82, 0.9); let at = t; for (let r = 0, n = Math.random() < 0.5 ? 1 : 2; r < n; r++) { tone(p, f, at, 0.22, 0.06, 1.01); tone(p, f * d, at + 0.3, 0.28, 0.055, 0.99); at += 0.9; } return at; },
    ];
    function bird(t) {
      const p = pan(rnd(-0.85, 0.85));
      p.connect(birds);
      const end = KINDS[Math.floor(Math.random() * KINDS.length)](p, t);
      setTimeout(() => p.disconnect(), (end - t + 0.6) * 1000);
    }
    return {
      out,
      update(zz, w, t) {
        if (w > 0.06 && t > next) { next = t + rnd(0.35, 1.8) / (0.4 + w); bird(t + 0.05); }
      },
    };
  }

  function makeWind(nb) {
    const out = layer(0.3);
    const gusts = [-0.5, 0.5].map((pp) => {
      const s = loop(nb, rnd(0.9, 1.1)), bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9; bp.frequency.value = 500;
      const g = ctx.createGain(); g.gain.value = 0.5;
      const p = pan(pp);
      s.connect(bp); bp.connect(g); g.connect(p); p.connect(out);
      return { bp, g };
    });
    const low = loop(nb), lf = ctx.createBiquadFilter(); lf.type = 'lowpass'; lf.frequency.value = 160;
    const lg = ctx.createGain(); lg.gain.value = 0.4;
    low.connect(lf); lf.connect(lg); lg.connect(out);
    let next = 0;
    return {
      out,
      update(zz, w, t) {
        const deep = sm(0.55, 0.85, zz);
        if (t > next) {
          next = t + rnd(0.8, 2);
          gusts.forEach((gg) => {
            gg.bp.frequency.setTargetAtTime(rnd(260, 820) * (1 - 0.5 * deep), t, 0.9);
            gg.g.gain.setTargetAtTime(rnd(0.15, 0.75), t, 0.8);
          });
        }
        to(lg.gain, 0.2 + 0.6 * deep);
      },
    };
  }

  // the largest: a low string section moving slowly through chords (D minor), horns swelling now and then,
  // a deep drum rolling far off; the bigger, the lower and darker it gets
  const CHORDS = [
    [36.71, 73.42, 110.0, 174.61],   // D minor
    [29.14, 58.27, 87.31, 146.83],   // B♭
    [43.65, 87.31, 130.81, 220.0],   // F
    [32.70, 65.41, 98.0, 164.81],    // C
    [36.71, 73.42, 110.0, 146.83],   // D (open)
  ];
  function makeDrone() {
    const out = layer(0.55);
    // the strings: each note three bowed (sawtooth) voices, a hair apart, with a slow shared vibrato
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.9; lp.frequency.value = 700;
    const bodyF = ctx.createBiquadFilter(); bodyF.type = 'peaking'; bodyF.frequency.value = 220; bodyF.Q.value = 1.2; bodyF.gain.value = 5;
    const strings = ctx.createGain(); strings.gain.value = 0.16;
    const drive = ctx.createWaveShaper();                  // warmth and weight: the low notes come through
    drive.curve = (() => { const n = 2048, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(2.6 * x) / Math.tanh(2.6); } return c; })();
    drive.oversample = '2x';
    // the big swells: now and then the whole section rises, the horns and the drum with it, then falls away
    const surge = ctx.createGain(); surge.gain.value = 1;
    lp.connect(drive); drive.connect(bodyF); bodyF.connect(strings); strings.connect(surge); surge.connect(out);
    const vib = ctx.createOscillator(), vibG = ctx.createGain();
    vib.frequency.value = 4.6; vibG.gain.value = 5; vib.connect(vibG); vib.start();
    const swellL = ctx.createOscillator(), swellG = ctx.createGain(); // the section breathes
    swellL.frequency.value = 0.07; swellG.gain.value = 0.07; swellL.connect(swellG); swellG.connect(strings.gain); swellL.start();
    const notes = CHORDS[0].map((f, i) => {
      const g = ctx.createGain(); g.gain.value = [0.9, 0.8, 0.6, 0.45][i];
      const p = pan([-0.1, 0.25, -0.35, 0.4][i]);
      const oscs = [-9, 0, 8].map((c) => {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = c + rnd(-2, 2);
        vibG.connect(o.detune); o.connect(g); o.start(); return o;
      });
      g.connect(p); p.connect(lp);
      return { g, oscs };
    });
    // the contrabasses: an octave under the bass (their overtones are what is heard), louder the deeper
    const cbG = ctx.createGain(); cbG.gain.value = 0;
    const cb = [-6, 5].map((c) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = CHORDS[0][0] / 2; o.detune.value = c; o.connect(cbG); o.start(); return o; });
    cbG.connect(lp);
    // under it all, the bass note as a pure low tone, louder the larger (felt more than heard)
    const sub = ctx.createOscillator(), subG = ctx.createGain();
    sub.type = 'sine'; sub.frequency.value = CHORDS[0][0]; subG.gain.value = 0;
    sub.connect(subG); subG.connect(out); sub.start();
    const extra = ctx.createGain(); extra.gain.value = 0.8; extra.connect(out);
    let chord = 0, nextChord = 0, nextHorn = 0, nextDrum = 0, nextSurge = 0;
    // a horn: brass opens up as it swells (a filter that opens and closes)
    function horn(t, deep, f = null, len = rnd(4, 7), loud = 1) {
      f = f || CHORDS[chord][1 + Math.floor(Math.random() * 3)] / (deep > 0.5 ? 2 : 1) * (Math.random() < 0.2 ? 2 : 1);
      const p = pan(rnd(-0.4, 0.4)), g = ctx.createGain(), fl = ctx.createBiquadFilter();
      fl.type = 'lowpass'; fl.Q.value = 2;
      fl.frequency.setValueAtTime(f * 1.2, t);
      fl.frequency.linearRampToValueAtTime(f * rnd(5, 8), t + len * 0.45);
      fl.frequency.linearRampToValueAtTime(f * 1.2, t + len);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(rnd(0.1, 0.15) * loud, t + len * 0.45);
      g.gain.linearRampToValueAtTime(0, t + len);
      [[1, 0], [1, 6], [1, -5], [0.5, 3]].forEach(([m, c]) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f * m; o.detune.value = c; o.connect(fl); o.start(t); o.stop(t + len + 0.1); });
      fl.connect(g); g.connect(p); p.connect(extra);
      setTimeout(() => p.disconnect(), (len + 1) * 1000);
    }
    // a deep drum, far off: a low thud that falls in pitch, rolling a few times
    function drum(t, deep, hits = Math.random() < 0.4 ? 1 : 4 + Math.floor(Math.random() * 6)) {
      for (let k = 0; k < hits; k++) {
        const at = t + k * (hits > 1 ? mix(0.22, 0.12, k / hits) : 0), o = ctx.createOscillator(), g = ctx.createGain();
        const peak = (hits > 1 ? 0.1 + 0.32 * Math.pow(k / (hits - 1), 1.5) : 0.42) * (0.5 + deep); // a roll grows
        o.frequency.setValueAtTime(rnd(44, 50), at); o.frequency.exponentialRampToValueAtTime(rnd(27, 31), at + 1.4);
        g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(peak, at + 0.01); g.gain.setTargetAtTime(0, at + 0.02, 0.7);
        o.connect(g); g.connect(extra); o.start(at); o.stop(at + 4);
      }
    }
    return {
      out,
      update(zz, w, t, quiet) {
        const deep = sm(0.72, 1, zz);                        // the largest: lower, darker, more weight
        to(lp.frequency, 900 - 640 * deep, 0.4);
        to(bodyF.frequency, 220 - 135 * deep, 0.4);
        to(bodyF.gain, 5 + 5 * deep, 0.4);
        to(subG.gain, 0.1 + 0.45 * deep);
        to(cbG.gain, 0.15 + 0.55 * deep, 0.6);
        to(notes[3].g.gain, 0.45 * (1 - 0.85 * deep), 0.6);  // the top note thins away
        to(notes[2].g.gain, 0.6 * (1 - 0.4 * deep), 0.6);
        if (w < 0.08) return;
        if (t > nextChord) {
          nextChord = t + (quiet ? rnd(12, 17) : rnd(7, 11));
          chord = (chord + 1 + (Math.random() < 0.25 ? 1 : 0)) % CHORDS.length;
          const down = deep > 0.55 ? 0.5 : 1;                // at the very end the whole section drops an octave
          notes.forEach((nn, i) => nn.oscs.forEach((o) => o.frequency.setTargetAtTime(CHORDS[chord][i] * (i ? down : 1), t, 1.4)));
          sub.frequency.setTargetAtTime(CHORDS[chord][0], t, 1.4);
          cb.forEach((o) => o.frequency.setTargetAtTime(CHORDS[chord][0] / 2, t, 1.4));
        }
        to(extra.gain, quiet ? 0.45 : 0.8, 1);
        if (t > nextHorn) { nextHorn = t + (quiet ? rnd(10, 16) : rnd(5, 9)); horn(t + 0.05, deep); }
        if (!quiet && deep > 0.3 && t > nextDrum) { nextDrum = t + rnd(6, 11); drum(t + 0.05, deep); }
        // the big swells (not in the postcards): the section rises over a few seconds, horns a fifth apart and
        // a growing roll at the top, then it falls away
        if (!quiet && deep > 0.5 && t > nextSurge) {
          nextSurge = t + rnd(16, 24);
          const up = rnd(4.5, 6.5), top = t + up;
          surge.gain.cancelScheduledValues(t);
          surge.gain.setValueAtTime(surge.gain.value, t);
          surge.gain.linearRampToValueAtTime(1.75, top);
          surge.gain.linearRampToValueAtTime(1, top + rnd(5, 7));
          const root = CHORDS[chord][1] / 2;
          horn(t + up * 0.35, deep, root, up * 1.3, 1.3);
          horn(t + up * 0.45, deep, root * 1.5, up * 1.2, 1.1);
          drum(top - 1.1, deep, 8);
          nextDrum = Math.max(nextDrum, top + 3);
        }
      },
    };
  }

  /* ---------- running it ---------- */

  function make() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || ctx) return;
    ctx = new AC({ latencyHint: 'playback' });
    master = ctx.createGain(); master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 3;
    master.connect(comp); comp.connect(ctx.destination);
    verb = ctx.createConvolver(); verb.buffer = reverbIR(3.4, 2.6);
    const vg = ctx.createGain(); vg.gain.value = 0.55;
    verb.connect(vg); vg.connect(master);
    const nb = noise();
    parts = { static: makeStatic(nb), insects: makeInsects(nb), nature: makeNature(nb), wind: makeWind(nb), drone: makeDrone() };
    blocked = ctx.state !== 'running';
    ctx.onstatechange = () => { blocked = ctx.state !== 'running' && on && !muted; };
  }
  function unlock() {
    if (!ctx) make();
    if (ctx && ctx.state !== 'running' && on && !muted) ctx.resume().then(() => { blocked = false; }, () => {});
  }

  // every frame: where the picture is on the scale (0 → 1), and whether to sound at all
  // mode: 'zoom' (along the scale), 'intro' (the start screens: the deep, dramatic piece), or 'calm' (the
  // postcards: the deep piece gentler: no drum or swells, fewer horns, slower chords)
  function set(pos, want, now = performance.now(), mode = 'zoom') {
    const isCalm = mode;
    if (!ctx) return;
    const dt = clamp((now - (lastSet || now - 16)) / 1000, 0.001, 0.1);
    lastSet = now;
    // from the zoom to the postcards (or back): fades out, then in again there (not through the whole scale)
    if (isCalm !== calm) { if (calm !== null && on) switchAt = now; calm = isCalm; }
    const sinceSwap = (now - switchAt) / 1000, switching = sinceSwap < EASE.swap;
    const wasQuiet = !on && offAt && now - offAt > 800;
    on = want && !muted;
    if (on && ctx.state === 'suspended') { ctx.resume().then(() => { blocked = false; }, () => { blocked = true; }); }
    if (on) offAt = 0; else if (!offAt) offAt = now;
    if (!on && offAt && now - offAt > 4000 && ctx.state === 'running') { ctx.suspend(); return; } // quiet: rest
    const t = ctx.currentTime;
    to(master.gain, on && !switching ? VOL : 0, switching ? EASE.swap * 0.25 : on ? EASE.fadeIn : EASE.fadeOut, 0.0005);
    if (ctx.state !== 'running') return;
    z = clamp(pos, 0, 1);
    // back after a quiet while, or in the middle of the swap: straight to the place; otherwise it glides there
    if (zs === null || (on && wasQuiet) || (switching && sinceSwap > EASE.swap * 0.8)) zs = z;
    else zs += (z - zs) * (1 - Math.exp(-dt / EASE.glide));
    const w = {};
    let sum = 0;
    Object.entries(LAYERS).forEach(([k, [c, hw]]) => { w[k] = bump(zs, c, hw); sum += w[k] * w[k]; });
    const norm = 1 / Math.max(0.6, Math.sqrt(sum));                // about as loud wherever it is
    Object.keys(parts).forEach((k) => {
      const p = parts[k], g = w[k] * norm * LEVEL[k];
      to(p.out.gain, g, EASE.layer, 0.004);
      if (g > 0.003) p.update(zs, w[k] * norm, t, calm === 'calm');
    });
  }

  return {
    make, unlock, set,
    toggle() { muted = !muted; if (!muted) unlock(); return !muted; },
    get blocked() { return blocked && on; },
    get running() { return !!ctx && ctx.state === 'running'; },
  };
})();
