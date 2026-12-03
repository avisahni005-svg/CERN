# Cosmic Scale: screen + slider

The Figma "Cosmic Scale" design as a working piece: a **Screen** (the landscape "Screen 2" frame, 1680 × 1289) and a **Slider** (1120 × 213). Prints follow the portrait "Print" frame.

- **Slider knob**: drag it (or click the track) to scroll through the 55 objects, Higgs boson on the left to the Coma cluster on the right. Between two objects, the next image grows out of the centre of the current one in halftone dots, and the red line on the ruler follows the size. On release it settles on the nearest object. Halfway between two objects the text rolls over to the new one like ticker tape: each character flicks through other letters and lands, sweeping left to right.
- **Red dot on the right**: saves a print of the object on screen as a PNG (2240 × 3360), laid out like the Figma "Print" frame. Above the photo, ten rows of gridded dots get smaller row by row, from big and grey at the top to the photo's colours at its edge, with some dots left out (fewer at the top). The big title sits on top of the red text, as in the Figma layers.
- No text runs past the right-hand red dot, and on the screen the title stays above the red text (a title that would not fit shrinks a little). The print title sits behind the red text, as in the Figma Print frame.
- **Pinch**: with a camera, pinch your thumb and index finger together to grab the knob (it grows a little), move your hand left or right to drag it, and open your fingers to let go. Moving your hand across half the camera's view covers the whole slider. Hand tracking loads from the web (MediaPipe) and runs in the window showing the screen; `H` turns it on or off.
- Keys: `←` `→` step, `P` save a print, `F` fullscreen, `H` hand control. The mouse wheel over the screen scrolls too.

## Views

| URL | Shows |
| --- | --- |
| `index.html` | both, the slider under the screen |
| `index.html#screen` | the screen only (e.g. on a landscape monitor) |
| `index.html#slider` | the slider only (e.g. on a touch screen) |

Windows of the same page on one computer stay in sync, so `#screen` and `#slider` can run on two displays.

## Files

- `app.js`: drawing, transitions, slider, print. All positions are the Figma ones.
- `pinch.js`: camera hand tracking for the pinch-and-drag control.
- `descriptions.js`: the red text for each object. The platelet text is from the design; the others are new, so please check them.
- The screen's ruler is drawn in code (`drawTimeline` in `app.js`): axis, a tick per power of ten, labelled ticks every five with the numbers reading horizontally, and a small tick at each object. `assets/ruler.png` (the design's ruler with its baked-in marker removed) is still used for the upright ruler on prints. The red marker is drawn live on both. `assets/logo.svg` is the logo from the Print frame.
- The photos and object list are shared with `../scale/` (`images/`, `data.js`). The font is `../scale/fonts/AkkuratMonoLL-Regular.otf`, which is not in the repo (IBM Plex Mono otherwise).

## Running

Serve the repo folder (for example with `python3 -m http.server`) and open `/cosmic-scale/`. Opened straight from disk, the transitions fall back to a crossfade and prints can't be saved, because the browser won't let the page read the photos' pixels.

Or build one self-contained file that works from disk, with the photos, logo, ruler and font inside:

```bash
python3 cosmic-scale/build.py
```

This writes `cosmic-scale-screen.html`. It contains the licensed font, so it is gitignored: share it, don't commit it.
