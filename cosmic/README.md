# The Cosmic Scale

## With the control panel (the usual way)

1. On the laptop, open **https://avisahni005-svg.github.io/CERN/cosmic/?panel** in Chrome or Edge, and click
   **Install on this computer** (or the install icon at the right of the address bar). It becomes an app with
   its own window and icon. In Safari: File → Add to Dock.
2. The panel shows a link and a QR code for the **screen** and for the **slider**. Scan or open each on any
   device: the screen on the iPad, the slider on a phone, another laptop, or a touch screen. Several sliders
   can join at once. The panel shows which ones are connected.
3. **Postcards:** pressing P on the slider (or the P key on the screen) makes the postcard on the panel and saves
   it on the laptop: in the folder chosen with **Choose a folder** (Chrome, Edge), or else in Downloads.
4. **Font:** click **Choose font file…** once and pick `AkkuratMonoLL-Regular.otf`. The panel keeps it, uses it
   for the postcards and sends it to every screen that joins (the font isn't in this public repository).

The links stay the same every time, so a printed QR code keeps working. Every device needs the internet: they
find each other through the free PeerJS service and then talk directly (WebRTC).

## Without the panel

- `index.html` shows the screen and the slider together; `#screen` or `#slider` shows only one.
- A screen on its own shows a QR code that opens the slider on a phone (Q shows or hides it). Postcards are then
  saved on the device where P was pressed.
- `python3 build.py` makes `dist/cosmic-scale.html`, one file with the pictures and the font inside, that also
  works offline. `node server.js` links a screen and a slider on the same Wi-Fi without the internet.

## Keys

← → step · + add · − remove the biggest · P postcard · R back to the start · F fullscreen · Q QR code
