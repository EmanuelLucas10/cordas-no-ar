import { NOTES, noteForLength, TUNINGS } from './music.js';
import { TIPS } from './hands.js';

const GRAB = 51, TOO_SHORT = 40; // em unidades do palco
const MIN_SPEED = 130, MAX_STRINGS = 12;

const len = (s) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
const side = (p, a, b) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
const along = (p, a, b) => ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1);
const copy = (p) => ({ x: p.x, y: p.y });

export class StringField {
  // on: { play(string, speed, velocity, point), tune(string), remove(string), log(kind, left, right, color) }
  constructor(width, on) { this.width = width; this.on = on; this.list = []; this.nextId = 1; }

  number(s) { return this.list.indexOf(s) + 1; }
  holding(hand) { return this.list.some((s) => s.hold.a === hand || s.hold.b === hand); }

  update(hands, events, now, paused = false) {
    for (const s of this.list) s.prev = { a: copy(s.a), b: copy(s.b) };

    for (const { type, hand } of events) {
      if (type === 'pinch') {
        this.on.log('pinch', `fingers touch, gap ${hand.gap.toFixed(2)}`, 'pinch');
        hand.spent = paused; // pinça acusada com as palmas juntas não vale
        if (!paused) this.grab(hand);
      } else if (type === 'release') this.release(hand, now);
      else if (type === 'palms') {
        this.on.log('leave', 'palms touch', 'start over');
        this.clear();
        for (const h of hands) h.spent = true;
      } else if (type === 'new') this.on.log('enter', 'new hand, 21 points', 'follow it');
      else if (type === 'fist') this.on.log('pinch', 'closed fist', 'mute strings');
      else if (type === 'unfist') this.on.log('pinch', 'open hand', 'let ring');
      else if (type === 'lost') this.on.log('leave', 'hand left the picture', 'let it go');
    }

    const ready = hands.filter((h) => h.pinching && h.visible && !h.spent && !this.holding(h));
    if (!paused && ready.length === 2) this.create(ready[0], ready[1]);

    for (const s of [...this.list]) {
      for (const end of ['a', 'b']) if (s.hold[end]) Object.assign(s[end], copy(s.hold[end].pinch));
      const note = noteForLength(len(s), this.width, s.note);
      if (s.hold.a || s.hold.b) {
        s.labelAt = now;
        if (note !== s.note) { s.note = note; this.on.tune(s); }
      }
    }
    for (const h of hands) { h.held = this.holding(h); this.pluck(h, now); }
  }

  grab(hand) {
    let best = null, d = GRAB;
    for (const s of this.list) for (const end of ['a', 'b']) {
      const c = Math.hypot(s[end].x - hand.pinch.x, s[end].y - hand.pinch.y);
      if (!s.hold[end] && c < d) { d = c; best = { s, end }; }
    }
    if (best) best.s.hold[best.end] = hand;
  }

  create(h1, h2) {
    if (this.list.length >= MAX_STRINGS) this.remove(this.list[0]);
    this.add(copy(h1.pinch), copy(h2.pinch), { a: h1, b: h2 });
    this.on.log('pinch', 'both hands pinch', 'pull a string');
  }

  add(a, b, hold = { a: null, b: null }, labelAt = 0) {
    const s = { id: this.nextId++, a, b, prev: { a: copy(a), b: copy(b) }, hold, vib: 0, vibAt: 0, playedAt: 0, pos: 0.5, dir: 1, labelAt };
    s.note = noteForLength(len(s), this.width);
    this.list.push(s);
  }

  // troca tudo por uma afinação pronta
  setTuning(key, height, now) {
    this.clear();
    for (const [a, b] of TUNINGS[key].build(this.width, height)) this.add(a, b, undefined, now + 1500);
    this.on.log('enter', `${key}, ${this.list.length} strings`, 'ready to play');
  }

  // a escala mudou: cada corda assume a nota do seu comprimento na escala nova
  rescale(now) {
    for (const s of this.list) { s.note = noteForLength(len(s), this.width); s.labelAt = now + 800; this.on.tune(s); }
  }

  release(hand, now) {
    hand.muteUntil = now + 220; // abrir os dedos não deve tocar a corda recém-solta
    for (const s of [...this.list]) {
      const end = s.hold.a === hand ? 'a' : s.hold.b === hand ? 'b' : null;
      if (!end) continue;
      s.hold[end] = null;
      if (s.hold.a || s.hold.b) continue;
      const px = Math.round(len(s));
      if (px < TOO_SHORT) {
        this.on.log('pinch', `let go, ${px} px`, `string ${this.number(s)} gone`);
        this.remove(s);
      } else this.on.log('pinch', `let go, ${px} px`, `string ${this.number(s)} is ${NOTES[s.note].name}`);
    }
  }

  remove(s) {
    const i = this.list.indexOf(s);
    if (i >= 0) { this.list.splice(i, 1); this.on.remove(s); }
  }

  resize(width, kx, ky) {
    this.width = width;
    for (const s of this.list) for (const p of [s.a, s.b]) { p.x *= kx; p.y *= ky; }
  }

  clear() { for (const s of [...this.list]) this.remove(s); }

  pluck(h, now) {
    if (!h.visible || !h.prev || !h.dt || h.fist || now < h.muteUntil || this.holding(h)) return;
    for (const s of this.list) {
      let hit = null;
      for (const tip of TIPS) {
        if (h.pinching && tip <= 8) continue;
        const p0 = h.prev[tip], p1 = h.pts[tip];
        // compara o lado do dedo em relação à corda antes e agora, valendo também para corda em movimento
        const d0 = side(p0, s.prev.a, s.prev.b), d1 = side(p1, s.a, s.b);
        if ((d0 > 0) === (d1 > 0)) continue;
        const k = d0 / (d0 - d1);
        const u = (1 - k) * along(p0, s.prev.a, s.prev.b) + k * along(p1, s.a, s.b);
        if (u < 0.02 || u > 0.98) continue;
        const sx = (1 - u) * (s.a.x - s.prev.a.x) + u * (s.b.x - s.prev.b.x);
        const sy = (1 - u) * (s.a.y - s.prev.a.y) + u * (s.b.y - s.prev.b.y);
        const speed = Math.hypot(p1.x - p0.x - sx, p1.y - p0.y - sy) / h.dt;
        if (speed > MIN_SPEED && (!hit || speed > hit.speed)) hit = { speed, u, dir: Math.sign(d1) };
      }
      if (!hit || now - s.playedAt < 60) continue;
      const vel = Math.min(1, Math.max(0.05, Math.log(hit.speed / MIN_SPEED) / Math.log(4000 / MIN_SPEED)));
      s.playedAt = s.vibAt = now; s.pos = hit.u; s.dir = hit.dir; s.vib = 5 + 17 * vel;
      const point = { x: s.a.x + (s.b.x - s.a.x) * hit.u, y: s.a.y + (s.b.y - s.a.y) * hit.u };
      this.on.log('note', `flick ${Math.round(hit.speed)} px/s`, `play ${NOTES[s.note].name}`, NOTES[s.note].color);
      this.on.play(s, hit.speed, vel, point);
    }
  }
}
