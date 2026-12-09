// Hands through the camera (MediaPipe's gesture recognizer: 21 points per hand, and "Closed_Fist" etc.).
// The iPad follows two hands (index fingers apart = bigger, a pinch adds); the laptop one (the postcards).

'use strict';

const Hands = (() => {
  const MEDIAPIPE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  const MODEL = 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';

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
        h.video = v;
        h.state = 'video'; // the picture shows while the hand model loads
        const vision = await import(MEDIAPIPE + '/vision_bundle.mjs');
        const files = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE + '/wasm');
        const make = (delegate) => vision.GestureRecognizer.createFromOptions(files, {
          baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numHands,
          minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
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
      try { res = h.rec.recognizeForVideo(v, now); } catch (e) { return null; }
      h.cost = mix(h.cost, performance.now() - t0, 0.2);
      const hands = (res && res.landmarks || []).map((lm, i) => {
        const g = res.gestures && res.gestures[i] && res.gestures[i][0];
        return {
          lm: lm.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z })),
          fist: !!g && g.categoryName === 'Closed_Fist' && g.score > 0.55,
          name: g ? g.categoryName : '',
        };
      });
      h.result = hands;
      return hands;
    };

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
