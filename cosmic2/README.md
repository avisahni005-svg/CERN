# The Cosmic Scale — two screens

Built from the Figma board *Cosmic Scale (Copy)*. Two screens tell one story:

| | Screen 1 — the laptop window (sent over Syphon) | Screen 2 — the iPad, full screen |
|---|---|---|
| Start | 1.1 "LOOK WITHIN TO GO BEYOND", the text rolls every 7 s | 2.1 rings breathing, "Tap to Start" |
| Tap the iPad | 1.2 the dots split, the text rolls in | 2.2 the instructions roll in |
| after 5 s | 1.3 the object, its size and description, the ruler | 2.3 the camera with both index fingers tracked |
| Index fingers apart / together | bigger / smaller objects | |
| Pinch | 1.4 the first object stays, the second one next to it | the first object is locked (shown at the bottom) |
| Pinch again | 1.5 the postcards space; the new card comes up from below at about 5.5 s | 2.4 the postcard (text) → after 3 s it flips (2.5, the pictures) → it leaves upwards (2.6) |
| | 1.6 the postcards: the hand in front of the iPad steers them (right / left), a fist turns one over | 2.7 MAKE A FIST TO FLIP CARD / TAP HERE TO RESTART (its camera follows the hand) |
| Tap 2.7 | 1.2 again | 2.2 again |

2.7 and the postcards stay until someone taps the iPad, or 30 s with nobody there (no hand in front of the
iPad, nobody at the laptop's mouse or keys): then both go back to the start (1.1 / 2.1). `STORY.doneIn` in `story.js`. Only the iPad's camera is used.

The postcard text uses the two objects chosen (the bigger first), their ratio and the date and time. Every
postcard is kept on the laptop and saved as two PNGs (front and back, 300 dpi). In the postcards space the row
drifts slowly from left to right, round and round. A hand in front of the iPad steers it: hand on the right,
the cards run right; hand on the left, they run left; the further from the middle, the faster. Hand in the
middle: they slow down and the nearest card settles in the middle. Take the hand away and they ease back into
the drift. A fist turns the middle card over. Now and then a card turns over by itself (two at most).
A new postcard comes in by opening a gap in the middle, then rising into it.

On the iPad, pinches only count once hands have been in view for 5 s, and once held for 1.5 s (a red ring
fills round the pinch, on both screens; the laptop shows the fingers over its picture too); the picture follows the fingers
smoothly, between objects too. Descriptions never end on a line of one word. Tuning: `IPAD` in `ipad.js`
(span, smooth, slack, follow, hold, graceMs, pinchHold), `STORY` in `story.js` (timings),
`STEER`, `DRIFT`, `TURN` in `space.js`.

## Sound (the laptop)

While the fingers zoom (1.3, 1.4) the laptop plays a sound made as it goes (Web Audio, no recordings; `audio.js`).
It follows the picture along the scale as a spectrum, the layers overlapping: melodic static at the smallest
(hiss and crackle with notes ringing out of it), crickets, running water and birds around our own size, wind,
then a deep drone with slow low notes at the largest. It fades out on the other screens. M turns it off and on.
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
