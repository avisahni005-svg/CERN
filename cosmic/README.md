# The Cosmic Scale

## The Mac app, with Syphon (for MadMapper)

`python3 mac/build_mac.py` makes `dist/Cosmic-Scale-mac-arm64.zip` (Apple Silicon, M1–M4). Unzip it, drag
**Cosmic Scale** into Applications and open it. It isn't from the App Store or signed by Apple, so the first time
macOS stops it: open **System Settings → Privacy & Security**, scroll down, click **Open Anyway** and confirm
(or run `xattr -dr com.apple.quarantine "/Applications/Cosmic Scale.app"` once in Terminal). Allow the camera
when it asks.

- It opens the **control panel** (everything below about the panel) and a **screen window** joined to it (on a
  second display, full screen, if there is one). Menu **Screen**: open the screen window (⌘1), full screen
  (⌃⌘F), 1680 × 1289 pixels, reload. Closing the panel closes the app.
- The screen window is sent over **Syphon** as **Cosmic Scale**, cropped to the screen: in MadMapper, add it from
  the Syphon sources (Media → Syphon). The panel shows whether it is being sent and received. The picture is as
  big as the screen window (in real pixels): full screen on a display, or **Screen → 1680 × 1289 Pixels**. It keeps
  sending while other windows cover it, not while it is minimised. Menu **Syphon**: on/off, and, should MadMapper
  show it upside down, **Flip Upside Down** (**Swap Red and Blue** is only for a Syphon app that shows red as blue).
- Postcards go into **Pictures/Cosmic Scale Postcards** (**Choose another folder** in the panel). The font is
  inside the app when `fonts/AkkuratMonoLL-Regular.otf` was there at build time (never share that build).
- The screen window uses the Mac's camera for the hands in the plot. The iPad and phones still join with the QR
  codes in the panel.
- From the repository instead: `cd mac && npm install && npm start` (on the Mac).

## With the control panel in a browser

1. On the laptop, open **https://avisahni005-svg.github.io/CERN/cosmic/?panel** in Chrome or Edge, and click
   **Install on this computer** (or the install icon at the right of the address bar). It becomes an app with
   its own window and icon. In Safari: File → Add to Dock.
2. The panel shows a link and a QR code for the **screen** and the **slider**. Scan or open each on any device:
   the screen on the iPad (or a computer with a camera), the slider on a phone, another laptop or a touch
   screen (more than one can join). The panel shows what is connected.
3. **The screen** always starts at "LOOK WITHIN TO GO BEYOND" when it is opened or reloaded (everything is
   cleared), and only a touch on the screen itself starts it (it then goes full screen). On an iPad, Share →
   Add to Home Screen makes it open full screen every time.
4. **Postcards:** P on the slider brings the postcard up on the screen (Figma 2.2), it moves to the left and the
   boxes come in (2.3): the visitor taps a box, types a name and a message (drawn inside the box, smaller as it
   gets longer) and presses UPLOAD. The panel saves the PNG (front) on the laptop (the folder chosen with
   **Choose a folder**, or Downloads). Esc on the screen closes the postcard; after two minutes untouched it goes
   back to the start by itself.
5. **The plot**: after UPLOAD the boxes go and the postcard glides into the middle of the plot, on the screen, with
   every postcard uploaded so far coming in around it, scattered on cream. **Enter** goes back to the start (and
   so does two minutes with no one there). With the screen device's camera: a hand to the right moves the postcards
   from right to left, a hand to the left from left to right, faster the further out it is; bringing the hand to
   the middle slows them down and the nearest one comes to rest in the middle. A fist turns that one over (name,
   date and time, message) and back; it turns back by itself when it moves on. Every postcard shows its front
   otherwise. Without a camera: drag, the mouse wheel or ← →, and a tap or Space to turn it. V shows the camera.
   The screen keeps the postcards, and the panel keeps them all (and a `cosmic-scale-postcards.json` next to the
   PNGs) and hands them to every screen that joins; **REMOVE** under a postcard in the panel takes it out.
6. **Font:** click **Choose font file…** once and pick `AkkuratMonoLL-Regular.otf`. The panel keeps it, uses it
   for the postcards and sends it to the screen (the font isn't in this public repository).

The links stay the same every time, so a printed QR code keeps working. Every device needs the internet: they
find each other through the free PeerJS service and then talk directly (WebRTC).

## Without the panel

- `index.html` shows the screen and the slider together; `#screen` or `#slider` shows only one.
- A screen on its own shows a QR code that opens the slider on a phone (Q shows or hides it). An uploaded
  postcard is then saved on the screen's device.
- `python3 build.py` makes `dist/cosmic-scale.html`, one file with the pictures and the font inside, that also
  works offline. `node server.js` links a screen and a slider on the same Wi-Fi without the internet.

## Keys

Screen and slider: ← → step · + add · − remove the biggest · P postcard · R back to the start · F fullscreen ·
Q QR code · Esc close the postcard. In the plot: ← → move · Space turn the middle card over · V camera ·
Enter back to the start
