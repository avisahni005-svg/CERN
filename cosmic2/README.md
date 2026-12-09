# The Cosmic Scale — two screens

Built from the Figma board *Cosmic Scale (Copy)*. Two screens tell one story:

| | Screen 1 — the laptop window (sent over Syphon) | Screen 2 — the iPad, full screen |
|---|---|---|
| Start | 1.1 "LOOK WITHIN TO GO BEYOND", the text rolls every 7 s | 2.1 rings breathing, "Tap to Start" |
| Tap the iPad | 1.2 the dots split, the text rolls in | 2.2 the instructions roll in |
| after 5 s | 1.3 the object, its size and description, the ruler | 2.3 the camera with both index fingers tracked |
| Index fingers apart / together | bigger / smaller objects | |
| Pinch | 1.4 the first object stays, the second one next to it | the first object is locked (shown at the bottom) |
| Pinch again | 1.5 the postcards space; the new card comes up from below at about 7.5 s | 2.4 the postcard (text) → after 5 s it flips (2.5, the pictures) → it leaves upwards (2.6) → back to 2.1 |
| 30 s without a hand or key | back to 1.1 | |

The postcard text uses the two objects chosen (the bigger first), their ratio and the date and time. Every
postcard is kept on the laptop and saved as two PNGs (front and back, 300 dpi). In the postcards space the hand
works as in the sketch: a hand to the right moves the cards from right to left, to the left the other way, faster
the further out; the middle slows them down and the nearest one comes to rest; a fist turns it over.

## The Mac app (screen 1, with Syphon)

```bash
python3 cosmic2/mac/build_mac.py
```

That makes `cosmic2/dist/Cosmic-Scale-mac-arm64.zip` (Apple Silicon). Unzip it, drag **Cosmic Scale** into
Applications and open it. It isn't signed by Apple, so the first time macOS stops it: **System Settings → Privacy
& Security → Open Anyway** (or `xattr -dr com.apple.quarantine "/Applications/Cosmic Scale.app"`). Allow the camera.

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

1. On 1.1 the laptop shows a QR code while no iPad is connected (**Screen → Show or Hide the iPad's QR Code**,
   or Q). Scan it with the iPad: it opens `https://avisahni005-svg.github.io/CERN/cosmic2/?ipad&join=<room>`.
   The room stays the same, so the link and QR code keep working.
2. Share → **Add to Home Screen**, then open it from there: it runs full screen. Allow the camera.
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
- **Postcards space:** ← → move · Space turn the middle card · V camera picture · S save the last postcard again ·
  Enter or R back to 1.1 · Shift+Delete removes the middle postcard
- **iPad without hands:** two fingers on the box set the distance, a tap in the box pinches.

## Files

`core.js` (drawing: ticker-tape text, dots, ruler, merges, postcard) · `story.js` (the steps and their timing) ·
`ipad.js` (screen 2) · `laptop.js` (screen 1) · `space.js` (postcards space) · `hands.js` (MediaPipe) ·
`link.js` (iPad ↔ laptop) · `data.js` (the objects and their descriptions) · `mac/` (the Electron app with Syphon).
