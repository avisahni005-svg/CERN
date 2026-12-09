// The story, run by the iPad (or by the laptop on its own, for trying it out with the keyboard):
//
//   idle    2.1 + 1.1   Tap to Start (the iPad); the laptop's text rolls like ticker tape every 7 s
//   howto   2.2 + 1.2   the two dots split, the instructions roll in; 5 s later →
//   browse  2.3 + 1.3   the camera in the box: index fingers apart = bigger, closer = smaller; a pinch →
//   pair    2.3 + 1.4   the first is kept, the fingers choose the second; a pinch →
//   card    2.4 → 2.5 → 2.6 + 1.5 → 1.6   the postcard, its back after 5 s, and up off the iPad onto
//                       the laptop's postcards; then the iPad is back at 2.1 (2.7)
//
// The laptop keeps its postcards until 30 s with nobody there, then goes back to 1.1.

'use strict';

const STORY = {
  howto: 5,                  // seconds on 2.2 / 1.2
  idleIn: 45,                // seconds with no hands in 2.3 → back to the start
  card: { in: [0.15, 1.35], flip: [5, 6], leave: [7.2, 8.5], end: 8.9 },
  arrive: 7.45,              // seconds into the card: it comes up onto the laptop
  laptopIdle: 30,            // seconds of nobody at the laptop's postcards → 1.1
};

class Story {
  constructor(emit) {
    this.emit = emit;        // emit(message) → the views (and the other device)
    this.phase = 'idle';
    this.t0 = performance.now();
    this.idx = START_INDEX;  // where the fingers are on the scale (an object)
    this.a = null;           // the first one chosen
    this.rec = null;         // the postcard
    this.lastInput = this.t0;
  }
  age(now = performance.now()) { return (now - this.t0) / 1000; }
  state(now = performance.now()) {
    return { phase: this.phase, age: this.age(now), idx: this.idx, a: this.a, rec: this.rec };
  }
  go(phase, now = performance.now()) {
    this.phase = phase;
    this.t0 = now;
    this.lastInput = now;
    if (phase === 'idle' || phase === 'howto') { this.a = null; this.rec = null; this.idx = START_INDEX; }
    this.emit({ st: this.state(now) });
  }
  tap(now = performance.now()) {
    if (this.phase === 'idle') this.go('howto', now);
  }
  setIndex(i, now = performance.now()) {
    i = clamp(Math.round(i), 0, N - 1);
    this.lastInput = now;
    if (!(this.phase === 'browse' || this.phase === 'pair') || i === this.idx) return;
    this.idx = i;
    this.emit({ idx: i });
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
    else if (this.phase === 'card' && age > STORY.card.end) this.go('idle', now);
    else if ((this.phase === 'browse' || this.phase === 'pair') && (now - this.lastInput) / 1000 > STORY.idleIn) this.go('idle', now);
  }
  reset(now) { this.go('idle', now); }
}
