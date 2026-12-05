# The Cosmic Scale

## With the control panel (the usual way)

1. On the laptop, open **https://avisahni005-svg.github.io/CERN/cosmic/?panel** in Chrome or Edge, and click
   **Install on this computer** (or the install icon at the right of the address bar). It becomes an app with
   its own window and icon. In Safari: File → Add to Dock.
2. The panel shows a link and a QR code for the **screen**, the **slider** and the **plot screen**. Scan or open
   each on any device: the screen on the iPad, the slider on a phone, another laptop or a touch screen (more
   than one can join), the plot screen in Chrome on a computer with a camera. The panel shows what is connected.
3. **The screen** always starts at "LOOK WITHIN TO GO BEYOND" when it is opened or reloaded (everything is
   cleared), and only a touch on the screen itself starts it (it then goes full screen). On an iPad, Share →
   Add to Home Screen makes it open full screen every time.
4. **Postcards:** P on the slider brings the postcard up on the screen (Figma 2.2), it moves to the left and the
   boxes come in (2.3): the visitor types a name and a message on the iPad and presses UPLOAD. The card flies up
   to the plot screen, the panel saves the PNG (front) on the laptop (the folder chosen with **Choose a
   folder**, or Downloads), and the screen goes back to the start. Esc on the screen closes the postcard; after
   two minutes untouched it goes back to the start by itself.
5. **The plot screen** shows every postcard uploaded, scattered on cream and scrolling sideways for ever. Wave a
   hand at the camera to move through them; make a fist to turn the card in the middle over (name, date and
   time, message). Without a camera: drag, the mouse wheel or ← →, and click or Space to turn a card. V shows the
   camera picture, F goes full screen. It keeps the postcards itself too, and the panel keeps them all (and a
   `cosmic-scale-postcards.json` next to the PNGs); **REMOVE** under a postcard in the panel takes it off the
   plot screen.
6. **Font:** click **Choose font file…** once and pick `AkkuratMonoLL-Regular.otf`. The panel keeps it, uses it
   for the postcards and sends it to the screen and the plot screen (the font isn't in this public repository).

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
Q QR code · Esc close the postcard. Plot screen: ← → move · Space turn the middle card over · V camera · F fullscreen
