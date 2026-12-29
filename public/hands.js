// Transforma a saída crua do MediaPipe em mãos estáveis: identidade, suavização e pinça.
const PINCH_ON = 0.25, PINCH_OFF = 0.38; // distância polegar-indicador / tamanho da mão
const LOST_MS = 250;
const PALMS_TOUCH = 0.65, PALMS_NEAR = 1.1, PALMS_APART = 1.5; // distância entre as mãos / tamanho da mão
export const TIPS = [4, 8, 12, 16, 20];

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Filtro One Euro: firme com a mão parada, sem atraso perceptível em movimento rápido.
function smooth(f, x, y, dt) {
  const k = (hz) => 1 / (1 + 1 / (2 * Math.PI * hz * dt));
  const vx = (x - f.x) / dt, vy = (y - f.y) / dt, d = k(2);
  f.vx += d * (vx - f.vx); f.vy += d * (vy - f.vy);
  const a = k(2.5 + 0.03 * Math.max(Math.hypot(f.vx, f.vy), 0.5 * Math.hypot(vx, vy)));
  f.x += a * (x - f.x); f.y += a * (y - f.y);
}

export class HandTracker {
  constructor() { this.hands = []; this.nextId = 1; this.joined = false; this.touchFrames = 0; this.gapNow = null; this.closing = 0; this.closingAt = -Infinity; }

  // detections: listas de 21 pontos já em pixels do palco
  update(detections, now, width) {
    const events = [], free = new Set(this.hands);
    const dets = detections.filter((d, i) => !detections.slice(0, i).some((e) => dist(d[0], e[0]) + dist(d[9], e[9]) < width * 0.05));

    // casa cada detecção com a mão mais próxima (o rótulo esquerda/direita do modelo às vezes troca)
    const pairs = [];
    dets.forEach((d) => this.hands.forEach((h) => pairs.push({ d, h, c: dist(d[9], h.pts[9]) })));
    pairs.sort((a, b) => a.c - b.c);
    const matched = new Map();
    for (const { d, h, c } of pairs) {
      if (c > width * 0.3 || matched.has(d) || !free.has(h)) continue;
      matched.set(d, h); free.delete(h);
    }

    for (const d of dets) {
      let h = matched.get(d);
      if (!h) {
        h = { id: this.nextId++, pts: d.map((p) => ({ x: p.x, y: p.y, vx: 0, vy: 0 })), prev: null, pinching: false, fist: false, tilt: 0, openFrames: 0, muteUntil: 0 };
        this.hands.push(h); events.push({ type: 'new', hand: h });
      } else {
        const gap = now - h.seen;
        h.prev = gap < 150 ? h.pts.map((p) => ({ x: p.x, y: p.y })) : null;
        h.pts.forEach((p, i) => smooth(p, d[i].x, d[i].y, Math.max(gap, 4) / 1000));
      }
      h.dt = h.seen ? (now - h.seen) / 1000 : 0;
      h.seen = now; h.visible = true;

      const p = h.pts, size = Math.max(dist(p[0], p[9]), 1.6 * dist(p[5], p[17]));
      h.size = size; h.gap = dist(p[4], p[8]) / size;
      h.pinch = { x: (p[4].x + p[8].x) / 2, y: (p[4].y + p[8].y) / 2 };
      this.readPose(h, events);
      if (!h.pinching && !h.fist && h.gap < PINCH_ON) {
        h.pinching = true; h.openFrames = 0; events.push({ type: 'pinch', hand: h });
      } else if (h.pinching) {
        h.openFrames = h.gap > PINCH_OFF ? h.openFrames + 1 : 0;
        if (h.openFrames >= 2) { h.pinching = false; events.push({ type: 'release', hand: h }); }
      }
    }

    for (const h of free) {
      h.visible = false; h.prev = null;
      if (now - h.seen > LOST_MS) {
        if (h.pinching) { h.pinching = false; events.push({ type: 'release', hand: h }); }
        events.push({ type: 'lost', hand: h });
        this.hands.splice(this.hands.indexOf(h), 1);
      }
    }
    if (this.palmsTouch(now)) events.push({ type: 'palms' });
    return events;
  }

  // Punho: pontas dos dedos mais perto do pulso que as juntas. Exige 3 quadros, pois um dedilhado passa por ali.
  readPose(h, events) {
    const p = h.pts, far = (i) => dist(p[i], p[0]), tips = [8, 12, 16, 20];
    const curled = tips.every((i) => far(i) < far(i - 2)) && far(8) < far(5) && far(12) < far(9);
    h.poseFrames = curled === h.fist || h.held ? 0 : (h.poseFrames ?? 0) + 1;
    if (h.poseFrames >= 3) {
      h.fist = curled; h.poseFrames = 0;
      events.push({ type: curled ? 'fist' : 'unfist', hand: h });
      if (curled && h.pinching) { h.pinching = false; events.push({ type: 'release', hand: h }); }
    }
    // inclinação só vale com a mão aberta e calma; tocando, ela fica como estava
    const open = tips.every((i) => far(i) > 1.15 * far(i - 2));
    if (open && Math.hypot(p[9].vx, p[9].vy) < 450) {
      h.tilt = Math.atan2(Math.abs(p[9].x - p[0].x), p[0].y - p[9].y) * 180 / Math.PI;
    }
  }

  // Palmas juntas: pulso, base e ponta do dedo médio das duas mãos próximos, com os dedos esticados.
  // Exigir os três pontos evita confundir com pinças próximas ou uma mão passando na frente da outra.
  palmsTouch(now) {
    const [a, b] = this.hands.filter((h) => h.visible);
    if (a && b) {
      const straight = [a, b].every(({ pts: p }) => dist(p[0], p[12]) > 1.4 * dist(p[0], p[9]));
      const gap = Math.max(...[0, 9, 12].map((i) => dist(a.pts[i], b.pts[i]))) / ((a.size + b.size) / 2);
      // só conta aproximação medida em quadros seguidos com as duas mãos à vista
      const step = this.gapNow === null ? 0 : gap - this.gapNow;
      if (!straight || step > 0.02) { this.closing = 0; this.closingAt = -Infinity; }
      else if (step < -0.02 && ++this.closing >= 2 && gap < PALMS_NEAR) this.closingAt = now;
      this.gapNow = gap;
      this.touchFrames = straight && gap < PALMS_TOUCH ? this.touchFrames + 1 : 0;
      if (gap > PALMS_APART) this.joined = false;
    } else { this.touchFrames = 0; this.closing = 0; this.gapNow = null; }
    // ao encostar, uma mão cobre a outra e o modelo costuma perder uma delas: vale se estavam se fechando
    const covered = !(a && b) && now - this.closingAt < 200;
    if (this.joined || !(this.touchFrames >= 3 || covered)) return false;
    this.joined = true; this.closingAt = -Infinity;
    return true;
  }
}
