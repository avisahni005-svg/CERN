// Pinch to drag the slider: pinch thumb and index finger together to grab the knob, move the hand left or
// right to drag it, open the fingers to let go (it then settles on the nearest object).
// Uses the camera and MediaPipe hand tracking (loaded from the web). H turns it on or off.

const Pinch = (() => {
  const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
  const ON = 0.32, OFF = 0.48;   // thumb–index gap, relative to hand size: closes below ON, opens above OFF
  const RANGE = 0.5;             // moving the hand across half the camera's view covers the whole slider
  const LOST_MS = 350;           // let go if the hand disappears for this long

  let video = null, model = null, stream = null, lastTime = -1, starting = false;
  let hand = null;               // { x, pinched, streak } of the tracked hand
  let grab = null;               // { x0, t0 } while pinched
  let lastSeen = 0;

  async function start() {
    if (starting || model) return;
    starting = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
      video = document.createElement('video');
      video.playsInline = true;
      video.muted = true;
      video.srcObject = stream;
      await video.play();
    } catch (err) {
      toast('NO CAMERA · USE THE SLIDER');
      starting = false;
      return;
    }
    try {
      const { HandLandmarker, FilesetResolver } = await import(MP + '/vision_bundle.mjs');
      const fileset = await FilesetResolver.forVisionTasks(MP + '/wasm');
      const make = (delegate) => HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL, delegate },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      try { model = await make('GPU'); } catch (e) { model = await make('CPU'); }
      toast('PINCH AND DRAG TO MOVE THE SLIDER');
    } catch (err) {
      toast('HAND TRACKING COULD NOT LOAD · USE THE SLIDER');
      stop();
    }
    starting = false;
  }

  function stop() {
    if (grab) letGo();
    if (stream) stream.getTracks().forEach((t) => t.stop());
    if (model && model.close) model.close();
    video = model = stream = hand = null;
    lastTime = -1;
  }

  function grabNow(x) {
    grab = { x0: x, t0: App.tTarget };
    App.dragging = true;
    App.pinching = true;
  }

  function letGo() {
    grab = null;
    App.pinching = false;
    App.dragging = false;
    setTarget(Math.round(App.tTarget));
  }

  // one frame of tracking: only does work when the camera has a new picture
  function update(now) {
    if (grab && now - lastSeen > LOST_MS) letGo();
    if (!model || !video || video.readyState < 2 || video.currentTime === lastTime) return;
    lastTime = video.currentTime;
    const res = model.detectForVideo(video, now);
    const asp = (video.videoWidth / video.videoHeight) || 4 / 3;

    const found = (res.landmarks || []).map((raw) => {
      const lm = raw.map((p) => ({ x: 1 - p.x, y: p.y })); // mirrored, like a selfie view
      const d = (a, b) => Math.hypot((lm[a].x - lm[b].x) * asp, lm[a].y - lm[b].y);
      const size = d(0, 9) || 1e-3;                        // wrist to the base of the middle finger
      return { x: (lm[4].x + lm[8].x) / 2, gap: d(4, 8) / size };
    });
    step(found, now);
  }

  // the gesture itself, from the hands seen in one camera frame: [{ x: 0..1 across the view, gap }]
  function step(found, now) {
    if (!found.length) return;
    lastSeen = now;

    // keep following the same hand; otherwise take the one that is pinching (or the first)
    let h = found[0];
    if (hand) h = found.reduce((a, b) => (Math.abs(b.x - hand.x) < Math.abs(a.x - hand.x) ? b : a));
    else h = found.find((f) => f.gap < ON) || found[0];

    const x = hand ? hand.x + (h.x - hand.x) * 0.55 : h.x; // smooth out jitter
    // a couple of frames in a row to change state, so one misread doesn't grab or drop
    const wants = hand && hand.pinched ? h.gap < OFF : h.gap < ON;
    const streak = hand && wants !== hand.pinched ? hand.streak + 1 : 0;
    const pinched = hand && wants !== hand.pinched ? (streak >= 2 ? wants : hand.pinched) : wants;
    hand = { x, pinched, streak: pinched === wants ? 0 : streak };

    if (pinched && !grab) grabNow(x);
    else if (!pinched && grab) letGo();
    if (grab) setTarget(grab.t0 + ((x - grab.x0) / RANGE) * (N - 1));
  }

  return {
    start, stop, update, step,
    toggle() { if (model || starting) { stop(); toast('HAND CONTROL OFF'); } else start(); },
    get on() { return !!model; },
  };
})();
