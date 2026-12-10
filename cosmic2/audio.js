// The sound of the scale, on the laptop while the fingers zoom (1.3, 1.4). All made here (Web Audio), no
// recordings, so it can move as smoothly as the pictures do: where the picture is on the scale (0 = the
// smallest, 1 = the largest) sets how much of each layer sounds, and each layer changes within itself too.
//
//   the smallest   melodic static: hiss and crackle, with notes ringing out of the noise (higher the smaller)
//   small          insects: crickets
//   our size       nature: running water and birds
//   big            wind, deeper the bigger
//   the largest    a deep instrumental drone, with slow low notes swelling out of it (deeper the larger)
//
// The layers overlap, so between two there is some of both. M turns it off and on.

'use strict';

const Sound = (() => {
  // [centre, half-width] on the scale: how much a layer sounds falls off as a raised cosine from its centre
  const LAYERS = { static: [0, 0.42], insects: [0.36, 0.24], nature: [0.53, 0.22], wind: [0.69, 0.24], drone: [1, 0.44] };
  const VOL = 0.75;
  const LEVEL = { static: 0.8, insects: 2.2, nature: 3.2, wind: 1.05, drone: 0.5 }; // so each is about as loud
  const PENTA = [440, 523.25, 587.33, 659.25, 783.99, 880]; // A minor pentatonic: the notes in the static

  let ctx = null, master = null, verb = null, parts = null, on = false, muted = false, z = 0.5, zs = null, offAt = 0;
  let blocked = false;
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
  // running water: many small bubbles (a tone that rises as it dies away)
  const water = () => buffer(5, (L, R, sr, n) => {
    for (let k = 0; k < 420; k++) {
      const at = Math.floor(Math.random() * n), f0 = rnd(380, 1500), d = rnd(0.012, 0.05), len = Math.floor(d * 2.5 * sr);
      const a = rnd(0.02, 0.09), pan = Math.random();
      let ph = 0;
      for (let j = 0; j < len; j++) {
        const t = j / sr, f = f0 * (1 + 2.2 * t / d * 0.25);
        ph += 2 * Math.PI * f / sr;
        const v = a * Math.exp(-t / d) * Math.sin(ph), i = (at + j) % n;
        L[i] += v * (1 - pan); R[i] += v * pan;
      }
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
    const out = layer(0.45);
    const src = loop(nb);
    const hiss = ctx.createBiquadFilter(); hiss.type = 'highpass'; hiss.frequency.value = 4500;
    const hissG = ctx.createGain(); hissG.gain.value = 0.04;
    src.connect(hiss); hiss.connect(hissG); hissG.connect(out);
    const cr = loop(crackle()), crF = ctx.createBiquadFilter(); crF.type = 'highpass'; crF.frequency.value = 1200;
    const crG = ctx.createGain(); crG.gain.value = 0.5;
    cr.connect(crF); crF.connect(crG); crG.connect(out);
    // the notes: noise through narrow filters on the notes of a scale; now and then one swells
    const bands = PENTA.map((f, i) => {
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 2; bp.Q.value = 55;
      const g = ctx.createGain(); g.gain.value = 0.5;
      const p = pan((i / (PENTA.length - 1)) * 1.2 - 0.6);
      src.connect(bp); bp.connect(g); g.connect(p); p.connect(out);
      return { bp, g, f };
    });
    let next = 0;
    return {
      out,
      update(zz, w, t) {
        const small = 1 - sm(0, 0.32, zz);                   // 1 at the very smallest
        to(hissG.gain, 0.012 + 0.05 * small);
        to(crG.gain, 0.15 + 0.7 * small);
        const oct = Math.pow(2, 1.2 * small);                // higher the smaller
        bands.forEach((b) => to(b.bp.frequency, b.f * oct, 0.4));
        if (w > 0.02 && t > next) {
          next = t + rnd(0.25, 0.8) * (1.4 - small * 0.6);
          const b = bands[Math.floor(Math.random() * bands.length)];
          const g = b.g.gain, peak = rnd(3, 7);
          g.cancelScheduledValues(t); g.setTargetAtTime(peak, t, 0.03); g.setTargetAtTime(0.5, t + rnd(0.15, 0.5), 0.35);
          g._last = undefined;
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
    const out = layer(0.25);
    const wsrc = loop(water()), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
    const wg = ctx.createGain(); wg.gain.value = 0.8;
    wsrc.connect(lp); lp.connect(wg); wg.connect(out);
    const air = loop(nb), af = ctx.createBiquadFilter(); af.type = 'lowpass'; af.frequency.value = 900;
    const ag = ctx.createGain(); ag.gain.value = 0.05;
    air.connect(af); af.connect(ag); ag.connect(out);
    const birds = ctx.createGain(); birds.gain.value = 0.5;
    birds.connect(out);
    let next = 0;
    // a bird: a few quick whistles, each sliding
    function bird(t) {
      const notes = 2 + Math.floor(Math.random() * 5), f0 = rnd(2200, 4200), p = pan(rnd(-0.8, 0.8));
      p.connect(birds);
      let at = t;
      for (let k = 0; k < notes; k++) {
        const o = ctx.createOscillator(), g = ctx.createGain(), len = rnd(0.05, 0.16);
        const f = f0 * rnd(0.85, 1.2);
        o.frequency.setValueAtTime(f, at);
        o.frequency.exponentialRampToValueAtTime(f * rnd(0.6, 1.5), at + len);
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(rnd(0.05, 0.12), at + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0005, at + len);
        o.connect(g); g.connect(p);
        o.start(at); o.stop(at + len + 0.02);
        at += len + rnd(0.03, 0.12);
      }
      setTimeout(() => p.disconnect(), (at - t + 0.5) * 1000);
    }
    return {
      out,
      update(zz, w, t) {
        // smaller side: more water close up; bigger side: more open air and birds
        const big = sm(0.45, 0.62, zz);
        to(wg.gain, 0.95 - 0.55 * big);
        to(ag.gain, 0.03 + 0.08 * big);
        if (w > 0.08 && t > next) { next = t + rnd(0.6, 2.6) / (0.4 + w); bird(t + 0.05); }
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

  function makeDrone() {
    const out = layer(0.5);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 3; lp.frequency.value = 500;
    const body = ctx.createGain(); body.gain.value = 0.32;
    lp.connect(body); body.connect(out);
    // D: two low saws a hair apart, a fifth, an octave; and a deep sine under it all
    const voices = [[73.42, 'sawtooth', -7, 0.35], [73.42, 'sawtooth', 7, 0.35], [110, 'sawtooth', 4, 0.22], [146.83, 'triangle', -3, 0.25], [220, 'sine', 0, 0.08]].map(([f, type, cents, g]) => {
      const o = ctx.createOscillator(), gg = ctx.createGain();
      o.type = type; o.frequency.value = f; o.detune.value = cents; gg.gain.value = g;
      o.connect(gg); gg.connect(lp); o.start();
      return gg;
    });
    const sub = ctx.createOscillator(), subG = ctx.createGain();
    sub.type = 'sine'; sub.frequency.value = 36.71; subG.gain.value = 0;
    sub.connect(subG); subG.connect(out); sub.start();
    // the filter breathes, slowly
    const lfo = ctx.createOscillator(), lfoG = ctx.createGain();
    lfo.frequency.value = 0.06; lfoG.gain.value = 90;
    lfo.connect(lfoG); lfoG.connect(lp.frequency); lfo.start();
    const notesG = ctx.createGain(); notesG.gain.value = 0.6; notesG.connect(out);
    let next = 0;
    // a slow low note, like a bowed string or a horn far off
    function swell(t, deep) {
      const scale = [146.83, 174.61, 220, 261.63, 293.66, 349.23];
      const f = scale[Math.floor(Math.random() * scale.length)] / (deep > 0.5 ? 2 : 1);
      const len = rnd(5, 9), p = pan(rnd(-0.5, 0.5)), g = ctx.createGain(), f2 = ctx.createBiquadFilter();
      f2.type = 'lowpass'; f2.frequency.value = f * 4;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(rnd(0.06, 0.11), t + len * 0.4);
      g.gain.linearRampToValueAtTime(0, t + len);
      [[1, 'sawtooth', 0], [1, 'sawtooth', 9], [0.5, 'sine', 0]].forEach(([m, type, c]) => {
        const o = ctx.createOscillator(); o.type = type; o.frequency.value = f * m; o.detune.value = c;
        o.connect(f2); o.start(t); o.stop(t + len + 0.1);
      });
      f2.connect(g); g.connect(p); p.connect(notesG);
      setTimeout(() => p.disconnect(), (len + 1) * 1000);
    }
    return {
      out,
      update(zz, w, t) {
        const deep = sm(0.7, 1, zz);                         // the largest: darker, the deep sine comes up
        to(lp.frequency, 620 - 430 * deep, 0.3);
        to(subG.gain, 0.05 + 0.3 * deep);
        to(voices[4].gain, 0.08 * (1 - deep));
        if (w > 0.1 && t > next) { next = t + rnd(3, 6.5); swell(t + 0.05, deep); }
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
  function set(pos, want, now = performance.now()) {
    if (!ctx) return;
    on = want && !muted;
    if (on && ctx.state === 'suspended') { ctx.resume().then(() => { blocked = false; }, () => { blocked = true; }); }
    if (on) offAt = 0; else if (!offAt) offAt = now;
    if (!on && offAt && now - offAt > 4000 && ctx.state === 'running') { ctx.suspend(); return; } // quiet: rest
    const t = ctx.currentTime;
    to(master.gain, on ? VOL : 0, on ? 0.5 : 0.35, 0.0005);
    if (ctx.state !== 'running') return;
    z = clamp(pos, 0, 1);
    zs = zs === null ? z : zs + (z - zs) * 0.2;
    const w = {};
    let sum = 0;
    Object.entries(LAYERS).forEach(([k, [c, hw]]) => { w[k] = bump(zs, c, hw); sum += w[k] * w[k]; });
    const norm = 1 / Math.max(0.6, Math.sqrt(sum));                // about as loud wherever it is
    Object.keys(parts).forEach((k) => {
      const p = parts[k], g = w[k] * norm * LEVEL[k];
      to(p.out.gain, g, 0.12, 0.004);
      if (g > 0.003) p.update(zs, w[k] * norm, t);
    });
  }

  return {
    make, unlock, set,
    toggle() { muted = !muted; if (!muted) unlock(); return !muted; },
    get blocked() { return blocked && on; },
    get running() { return !!ctx && ctx.state === 'running'; },
  };
})();
