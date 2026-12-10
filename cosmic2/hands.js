// Hands through the camera (MediaPipe's gesture recognizer: 21 points per hand, and "Closed_Fist" etc.).
// The iPad follows two hands (index fingers apart = bigger, a pinch adds); the laptop one (the postcards).

'use strict';

const Hands = (() => {
  const MEDIAPIPE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  const MODEL = 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';
  const TUNE = {
    confidence: 0.35,        // lower finds hands in poorer light (MediaPipe's default is 0.5)
    // low light: below this mean brightness (0 → 1) the frame is brightened before the model sees it, like a
    // longer exposure: everything times the same gain (so the hand keeps its contrast), up to maxGain
    dark: 0.3, aim: 0.4, maxGain: 8,
    work: 640,               // the brightened frame's width (the model works smaller than this anyway)
    // steadiness (a 1€ filter on every point): still = calm, quick = no lag
    minCutoff: 1.6, beta: 3.5, dCutoff: 1,
    keepMs: 160,             // a hand lost for a moment (a frame or two) is kept where it was
  };

  function create({ numHands = 1, width = 640, height = 480 } = {}) {
    const h = { state: 'off', video: null, rec: null, lastTime: -1, lastRun: 0, cost: 12, result: null, error: '' };

    // started once, when the page loads, so the camera prompt and the model's start-up pause
    // (a second or two) happen before anyone is looking, not in the middle of a transition
    h.start = async () => {
      if (h.state !== 'off') return;
      if (PARAMS.has('nocam')) { h.state = 'none'; h.error = 'camera off (?nocam)'; return; }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { h.state = 'none'; h.error = 'no camera'; return; }
      h.state = 'starting';
      try {
        const v = document.createElement('video');
        v.playsInline = true;
        v.muted = true;
        v.setAttribute('playsinline', '');
        v.srcObject = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: width }, height: { ideal: height }, facingMode: 'user', frameRate: { ideal: 30 } }, audio: false,
        });
        await v.play();
        // where the camera allows it: let it expose and focus by itself, all the time
        try {
          const track = v.srcObject.getVideoTracks()[0], caps = track.getCapabilities ? track.getCapabilities() : {};
          const adv = {};
          if ((caps.exposureMode || []).includes('continuous')) adv.exposureMode = 'continuous';
          if ((caps.whiteBalanceMode || []).includes('continuous')) adv.whiteBalanceMode = 'continuous';
          if ((caps.focusMode || []).includes('continuous')) adv.focusMode = 'continuous';
          if (Object.keys(adv).length) await track.applyConstraints({ advanced: [adv] });
        } catch (e) { /* not this camera */ }
        h.video = v;
        h.state = 'video'; // the picture shows while the hand model loads
        const vision = await import(MEDIAPIPE + '/vision_bundle.mjs');
        const files = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE + '/wasm');
        const make = (delegate) => vision.GestureRecognizer.createFromOptions(files, {
          baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numHands,
          minHandDetectionConfidence: TUNE.confidence, minHandPresenceConfidence: TUNE.confidence, minTrackingConfidence: TUNE.confidence,
        });
        try { h.rec = await make('GPU'); } catch (e) { h.rec = await make('CPU'); }
        // the first run builds the GPU programs: do it now, while nothing is moving
        try { h.rec.recognizeForVideo(v, performance.now()); } catch (e) { /* fine */ }
        h.state = 'on';
      } catch (e) {
        h.error = String(e && e.message || e);
        h.state = h.video ? 'video' : 'none';
        console.warn('Camera or hand tracking:', e);
      }
    };

    // a new camera frame → its hands: [{ lm: [{x, y, z}], fist, name }] (x mirrored, like a mirror),
    // null when nothing new
    h.poll = (now) => {
      const v = h.video;
      if (!h.rec || !v || v.readyState < 2 || v.currentTime === h.lastTime) return null;
      // about 30 a second; slower if the computer finds it heavy, so the drawing keeps its frames
      if (now - h.lastRun < clamp(h.cost * 2.2, 28, 140)) return null;
      h.lastTime = v.currentTime;
      h.lastRun = now;
      let res = null;
      const t0 = performance.now();
      try { res = h.rec.recognizeForVideo(frameFor(v, now), now); } catch (e) { return null; }
      h.cost = mix(h.cost, performance.now() - t0, 0.2);
      const hands = (res && res.landmarks || []).map((lm, i) => {
        const g = res.gestures && res.gestures[i] && res.gestures[i][0];
        return {
          lm: lm.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z })),
          gest: !!g && g.categoryName === 'Closed_Fist' && g.score > 0.45,
          name: g ? g.categoryName : '',
        };
      });
      h.result = steady(hands, now);
      return h.result;
    };

    /* ---------- low light ---------- */

    // now and then: how bright the picture is (a tiny copy, averaged)
    const probe = document.createElement('canvas');
    probe.width = 32; probe.height = 18;
    const pc = probe.getContext('2d', { willReadFrequently: true });
    let work = null, wc = null, lastProbe = 0;
    h.light = 1;     // mean brightness, 0 → 1
    h.lift = 1;      // how much it is being brightened (1 = not)
    function frameFor(v, now) {
      if (now - lastProbe > 400) {
        lastProbe = now;
        try {
          pc.drawImage(v, 0, 0, 32, 18);
          const d = pc.getImageData(0, 0, 32, 18).data;
          let s = 0;
          for (let i = 0; i < d.length; i += 4) s += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          h.light = s / (d.length / 4) / 255;
        } catch (e) { h.light = 1; }
        // the gain, eased so it does not flip back and forth at the edge
        const want = h.light >= TUNE.dark ? 1 : clamp(TUNE.aim / Math.max(0.005, h.light), 1, TUNE.maxGain);
        h.lift = mix(h.lift, want, 0.5);
      }
      if (h.lift < 1.15) return v;
      if (!work) {
        work = document.createElement('canvas');
        wc = work.getContext('2d');
      }
      const w = TUNE.work, hh = Math.round(w * (v.videoHeight / v.videoWidth || 9 / 16));
      if (work.width !== w || work.height !== hh) { work.width = w; work.height = hh; }
      wc.globalCompositeOperation = 'source-over';
      wc.globalAlpha = 1;
      wc.drawImage(v, 0, 0, w, hh);
      // add the picture to itself: doubling, then the rest of the way
      wc.globalCompositeOperation = 'lighter';
      let g = 1;
      while (g * 2 <= h.lift) { wc.drawImage(work, 0, 0); g *= 2; }
      const rest = h.lift / g - 1;
      if (rest > 0.02) { wc.globalAlpha = rest; wc.drawImage(v, 0, 0, w, hh); }
      wc.globalCompositeOperation = 'source-over';
      wc.globalAlpha = 1;
      return work;
    }

    /* ---------- steadiness ---------- */

    // each hand is followed from frame to frame (by where its wrist is), every point through a 1€ filter
    // (smooths the jitter when still, follows at once when it moves); a hand missing for a moment is kept
    let tracks = [];
    const lowpass = (a, x, prev) => prev + a * (x - prev);
    const alpha = (cutoff, dt) => { const r = 2 * Math.PI * cutoff * dt; return r / (r + 1); };
    function filterPoint(f, p, dt) {
      if (!f) return { x: p.x, y: p.y, z: p.z, dx: 0, dy: 0 };
      const dxr = (p.x - f.x) / dt, dyr = (p.y - f.y) / dt;
      const ad = alpha(TUNE.dCutoff, dt);
      const dx = lowpass(ad, dxr, f.dx), dy = lowpass(ad, dyr, f.dy);
      const speed = Math.hypot(dx, dy);
      const a = alpha(TUNE.minCutoff + TUNE.beta * speed, dt);
      return { x: lowpass(a, p.x, f.x), y: lowpass(a, p.y, f.y), z: lowpass(a, p.z, f.z), dx, dy };
    }
    function steady(hands, now) {
      const free = tracks.slice();
      const next = [];
      hands.forEach((hand) => {
        let best = -1, bd = 0.25;
        free.forEach((tr, i) => {
          const d = Math.hypot(tr.f[0].x - hand.lm[0].x, tr.f[0].y - hand.lm[0].y);
          if (d < bd) { bd = d; best = i; }
        });
        const tr = best >= 0 ? free.splice(best, 1)[0] : { f: null, seen: now, fistN: 0 };
        const dt = clamp((now - tr.seen) / 1000, 0.008, 0.2);
        tr.f = hand.lm.map((p, i) => filterPoint(tr.f && tr.f[i], p, dt));
        tr.seen = now;
        tr.name = hand.name;
        // a fist: the model says so, or the fingertips are all curled in near the palm
        tr.fist = hand.gest || curled(hand.lm);
        next.push(tr);
      });
      free.forEach((tr) => { if (now - tr.seen < TUNE.keepMs) next.push(tr); });
      tracks = next;
      return tracks.map((tr) => ({ lm: tr.f.map((p) => ({ x: p.x, y: p.y, z: p.z })), fist: tr.fist, name: tr.name, kept: tr.seen !== now }));
    }
    function curled(lm) {
      const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
      const palm = d(lm[0], lm[9]);
      if (palm < 1e-4) return false;
      return [8, 12, 16, 20].every((k) => d(lm[k], lm[0]) < palm * 1.05) && [[8, 5], [12, 9], [16, 13], [20, 17]].every(([tip, knuckle]) => d(lm[tip], lm[0]) < d(lm[knuckle], lm[0]) * 1.15);
    }

    h.aspect = () => (h.video && h.video.videoWidth ? h.video.videoWidth / h.video.videoHeight : width / height);
    return h;
  }

  // thumb tip to index tip, against the size of the hand (wrist to the middle finger's knuckle)
  function pinchRatio(lm, aspect = 1) {
    const d = (a, b) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);
    return d(lm[4], lm[8]) / Math.max(1e-4, d(lm[0], lm[9]));
  }

  return { create, pinchRatio };
})();
