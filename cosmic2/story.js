// The story, run by the iPad (or by the laptop on its own, for trying it out with the keyboard):
//
//   idle    2.1 + 1.1   Tap to Start (the iPad); the laptop's text rolls like ticker tape every 7 s
//   howto   2.2 + 1.2   the two dots split, the instructions roll in; 5 s later →
//   browse  2.3 + 1.3   the camera in the box: index fingers apart = bigger, closer = smaller; a pinch →
//   pair    2.3 + 1.4   the first is kept, the fingers choose the second; a pinch →
//   card    2.4 → 2.5 → 2.6 + 1.5   the postcard, its back after 3 s, and up off the iPad onto
//                       the laptop's postcards
//   done    2.7 + 1.6   MAKE A FIST TO FLIP CARD / TAP HERE TO RESTART: the iPad's camera moves the
//                       laptop's postcards; it stays until a tap → howto again

'use strict';

const STORY = {
  howto: 5,                  // seconds on 2.2 / 1.2
  idleIn: 45,                // seconds with no hands in 2.3 → back to the start
  doneIn: 30,                // seconds with nobody at the end (2.7 / the postcards: no hands, no tap) → 2.1 / 1.1
  card: { in: [0.15, 1.35], flip: [3, 4], leave: [5.2, 6.5], end: 6.9 }, // the postcard on the iPad (2.4 – 2.6)
  arrive: 5.45,              // seconds into the card: it comes up into the postcards (as it leaves the iPad)
};

class Story {
  constructor(emit) {
    this.emit = emit;        // emit(message) → the views (and the other device)
    this.phase = 'idle';
    this.t0 = performance.now();
    this.idx = START_INDEX;  // where the fingers are on the scale (an object)
    this.pos = START_INDEX;  // the same, between objects: what the laptop shows as the fingers move
    this.a = null;           // the first one chosen
    this.rec = null;         // the postcard
    this.lastInput = this.t0;
  }
  age(now = performance.now()) { return (now - this.t0) / 1000; }
  state(now = performance.now()) {
    return { phase: this.phase, age: this.age(now), idx: this.idx, pos: this.pos, a: this.a, rec: this.rec };
  }
  go(phase, now = performance.now()) {
    this.phase = phase;
    this.t0 = now;
    this.lastInput = now;
    if (phase === 'idle' || phase === 'howto') { this.a = null; this.rec = null; this.idx = START_INDEX; }
    this.pos = this.idx;
    this.emit({ st: this.state(now) });
  }
  tap(now = performance.now()) {
    if (this.phase === 'idle' || this.phase === 'done') this.go('howto', now);
  }
  setIndex(i, now = performance.now()) {
    i = clamp(Math.round(i), 0, N - 1);
    this.lastInput = now;
    if (!(this.phase === 'browse' || this.phase === 'pair') || i === this.idx) return;
    this.idx = i;
    if (Math.abs(this.pos - i) >= 0.5) this.pos = i; // a key (not the fingers): the picture goes there too
    this.emit({ idx: i, pos: this.pos });
  }
  // the fingers, between objects (the picture follows this; the object chosen is idx)
  setPos(f, now = performance.now()) {
    if (!(this.phase === 'browse' || this.phase === 'pair')) return;
    f = Math.round(clamp(f, 0, N - 1) * 1000) / 1000;
    this.lastInput = now;
    if (f === this.pos) return;
    this.pos = f;
    this.emit({ pos: f });
  }
  step(d, now) { this.setIndex(this.idx + d, now); }
  pinch(now = performance.now()) {
    this.lastInput = now;
    if (this.phase === 'browse') {
      this.a = this.idx;
      this.go('pair', now);
      this.emit({ fx: 'pinch' });
      return true;
    }
    if (this.phase === 'pair') {
      if (this.idx === this.a) { this.emit({ fx: 'same' }); return false; }
      this.rec = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), a: ITEMS[this.a].slug, b: ITEMS[this.idx].slug, time: Date.now() };
      this.emit({ fx: 'pinch' });
      this.go('card', now);
      return true;
    }
    return false;
  }
  touch(now = performance.now()) { this.lastInput = now; }
  tick(now = performance.now()) {
    const age = this.age(now);
    if (this.phase === 'howto' && age > STORY.howto) this.go('browse', now);
    else if (this.phase === 'card' && age > STORY.card.end) this.go('done', now);
    else if ((this.phase === 'browse' || this.phase === 'pair') && (now - this.lastInput) / 1000 > STORY.idleIn) this.go('idle', now);
    else if (this.phase === 'done' && (now - this.lastInput) / 1000 > STORY.doneIn) this.go('idle', now);
  }
  reset(now) { this.go('idle', now); }
}
