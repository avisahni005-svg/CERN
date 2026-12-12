# The Cosmic Scale — two screens

Built from the Figma board *Cosmic Scale (Copy)*. Two screens tell one story:

| | Screen 1 — the laptop window (sent over Syphon) | Screen 2 — the iPad, full screen |
|---|---|---|
| Start | 1.1 "LOOK WITHIN TO GO BEYOND", the text rolls every 7 s | 2.1 rings breathing, "Tap to Start" |
| Tap the iPad | 1.2 the dots split, the text rolls in | 2.2 the instructions roll in |
| after 5 s | 1.3 the object, its size and description, the ruler | 2.3 the camera with both index fingers tracked |
| Index fingers apart / together | bigger / smaller objects | |
| Pinch | 1.4 the first object stays, the second one next to it | the first object is locked (shown at the bottom) |
| Pinch again | 1.5 the postcard rises into the middle of the postcards as the iPad's card leaves | the postcard, which turns over and goes up off the top; then the iPad fades into the same postcards (the iPad leads, the laptop follows it exactly) |
| | 1.6 the postcards, following the iPad | swipe to move along, tap to turn the middle card over |
| 30 s with nobody touching the iPad | 1.1 again | 2.1 again |

There is no hand tracking in the postcards: they are swiped and turned on the iPad's screen, and the laptop shows
exactly what the iPad shows (it sends where it is and how it is moving 60 times a second; the laptop times
the link once a second and works out where the iPad has got to by the time each message arrives, so it is not
behind it; the time a message takes is shown next to the QR code, Q). Without an iPad the laptop leads
itself (drag, the wheel or ← →; a click or Space turns the middle one over). The laptop keeps the postcards and
gives them to the iPad when it joins. Only the iPad's camera is used. `STORY.doneIn` in `story.js`.

The postcard text uses the two objects chosen (the bigger first), their ratio and the date and time. Every
postcard is kept on the laptop and saved as two PNGs (front and back, 300 dpi). With nobody touching, the row
drifts slowly from left to right, round and round, and now and then a card turns over by itself (two at most).

On the iPad, pinches only count once hands have been in view for 5 s, and once held for 1.5 s (a red ring
fills round the pinch, on both screens; the laptop shows the fingers over its picture too); the picture follows the fingers
smoothly, between objects too. Descriptions never end on a line of one word. Tuning: `IPAD` in `ipad.js`
(span, smooth, slack, follow, hold, graceMs, pinchHold), `STORY` in `story.js` (timings),
`DRIFT`, `TURN` in `space.js`.

## Sound (the laptop)

While the fingers zoom (1.3, 1.4) the laptop plays a sound made as it goes (Web Audio, no recordings; `audio.js`).
It follows the picture along the scale as a spectrum, the layers overlapping: melodic static at the smallest
(hiss and crackle with notes ringing out of it), crickets, running water and birds around our own size, wind,
then a very low, dramatic string section (contrabasses, horns a fifth apart, drum rolls and big swells every
16–24 s) at the largest. The same deep piece plays on the start screens (1.1, 1.2); in the postcards a calmer
piece of it plays (no drum, slower). M turns it off and on.
The Mac app plays it straight away; a browser needs one click on the laptop page first (it says so).

## Hands in low light

The iPad camera's picture is measured a few times a second; when it is dim the frame is brightened (like a longer
exposure) before the hand model sees it, and the model accepts less certain hands. Every point is steadied (a 1€
filter: calm when still, no lag when moving), a hand lost for a frame or two is kept, and a fist is also
recognised by its shape. Tuning: `TUNE` in `hands.js`. Light from the front (the face and hands lit) still helps most.

## The Mac app (screen 1, with Syphon)

```bash
python3 cosmic2/mac/build_mac.py
```

That makes `cosmic2/dist/Cosmic-Scale-mac-arm64.zip` (Apple Silicon). Unzip it, drag **Cosmic Scale** into
Applications and open it. It isn't signed by Apple, so the first time macOS stops it: **System Settings → Privacy
& Security → Open Anyway** (or `xattr -dr com.apple.quarantine "/Applications/Cosmic Scale.app"`). The Mac's
camera is not used.

- One window, any size: the design scales to fit, the background fills the rest.
- **Syphon:** the whole window is sent as **Cosmic Scale** (MadMapper: Media → Syphon). Its pixels are the
  window's real pixels: full screen on a display (⌃⌘F), or **Screen → Window at 1680 × 1289 Pixels**. Menu
  **Syphon**: on/off, Flip Upside Down, Swap Red and Blue, Status.
- **Postcards** go into *Pictures/Cosmic Scale Postcards* (menu **Postcards** to show it or choose another folder).
- **Font:** **Postcards → Choose the Font File…** and pick `AkkuratMonoLL-Regular.otf` once; it is kept by the
  app and sent to the iPad. (Or put it in `cosmic2/fonts/` before building — then never share that build. The font
  must never go into this public repository; `cosmic2/fonts/` is ignored by git.)
- From the repository instead: `cd cosmic2/mac && npm install && npm start` (on the Mac).

## The iPad (screen 2)

1. On 1.1 the laptop shows a QR code the first time, until the iPad has joined; after that never by itself
   (**Screen → Show or Hide the iPad's QR Code**,
   or Q). Scan it with the iPad: it opens `https://avisahni005-svg.github.io/CERN/cosmic2/?ipad&join=<room>`.
   The room stays the same, so the link and QR code keep working.
2. Share → **Add to Home Screen**, then open it from there. Allow the camera. A tap anywhere puts it in full
   screen (Safari only allows that from a tap), and every tap asks again if it was left.
3. The iPad needs HTTPS for the camera (GitHub Pages gives it), and both devices need the internet: they find each
   other through the free PeerJS service, then talk directly (WebRTC).

The iPad runs the story; the laptop follows it. Without an iPad the laptop runs the story on its own (keys below).

## Trying it on one computer

Serve the folder (`cd cosmic2 && python3 -m http.server 8000`) and open:

- `http://localhost:8000/` — both screens in one page (laptop above or left, iPad below or right)
- `?laptop` / `?ipad` — one screen (two tabs of the same browser find each other by themselves)
- add `&offline` (no PeerJS), `&nocam` (no camera), `&debug` (tracking numbers), `&save` (download postcards)

## Keys

- **Story** (either screen): Enter = tap · ← → = smaller / bigger · Space or P = pinch · Esc = back to the start ·
  F = full screen · Q = QR code
- **Postcards space:** ← → move · Space turn the middle card · S save the last postcard again ·
  Enter or R back to the start · Shift+Delete removes the middle postcard
- **iPad without hands:** two fingers on the box set the distance, a tap in the box pinches.

## Files

`core.js` (drawing: ticker-tape text, dots, ruler, merges, postcard) · `story.js` (the steps and their timing) ·
`ipad.js` (screen 2) · `laptop.js` (screen 1) · `space.js` (postcards space) · `hands.js` (MediaPipe) ·
`link.js` (iPad ↔ laptop) · `data.js` (the objects and their descriptions) · `mac/` (the Electron app with Syphon).
