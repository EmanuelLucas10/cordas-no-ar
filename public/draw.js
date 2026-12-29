import { NOTES } from './music.js';

const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
const MONO = 'Menlo, Consolas, "DejaVu Sans Mono", monospace';
const LOG_COLORS = { pinch: [111, 214, 245], tip: [150, 150, 156], enter: [110, 240, 110], leave: [225, 140, 70] };
const ROWS = 10;
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export class Painter {
  constructor(canvas) {
    this.canvas = canvas; this.g = canvas.getContext('2d', { alpha: false });
    this.bloom = document.createElement('canvas'); this.bg = this.bloom.getContext('2d');
    this.sparks = []; this.rows = []; this.light = false; // modo leve: menos pixels e menos camadas
  }

  // Palco em unidades virtuais (largura fixa), então notas e velocidades não dependem da tela.
  resize(W, H) {
    const k = Math.min(innerWidth / W, innerHeight / H), dpr = Math.min(devicePixelRatio || 1, this.light ? 1 : 2);
    this.W = W; this.H = H;
    this.ui = Math.min(W / 400, Math.max(1, 0.8 / k)); // em tela pequena o texto cresce e o painel encurta
    this.shown = this.ui > 1.15 ? 4 : ROWS;
    this.canvas.style.width = `${W * k}px`; this.canvas.style.height = `${H * k}px`;
    this.canvas.width = Math.round(W * k * dpr); this.canvas.height = Math.round(H * k * dpr);
    this.bloom.width = 160; this.bloom.height = Math.round(160 * H / W);
  }

  log(kind, left, right, color = LOG_COLORS[kind]) {
    this.rows.push({ left, right, color });
    if (this.rows.length > ROWS) this.rows.shift();
  }

  burst(p, color, vel) {
    const n = Math.round((10 + 34 * vel) * (this.light ? 0.35 : 1));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = (40 + 330 * Math.random() ** 2) * (0.5 + vel);
      this.sparks.push({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: 1, rate: 0.9 + Math.random() * 1.3, color: Math.random() < 0.7 ? [255, 255, 255] : color });
    }
    if (this.sparks.length > 500) this.sparks.splice(0, this.sparks.length - 500);
  }

  frame({ video, mirror, hands, strings, stats, now, dt }) {
    const { g, W, H } = this;
    g.setTransform(this.canvas.width / W, 0, 0, this.canvas.height / H, 0, 0);
    this.drawVideo(video, mirror);
    for (const h of hands) if (h.visible) this.drawHand(h.pts);
    g.globalCompositeOperation = 'lighter';
    for (const s of strings) this.drawString(s, now);
    this.drawSparks(dt);
    g.globalCompositeOperation = 'source-over';
    for (const s of strings) this.drawLabel(s, now);
    this.drawPanel(hands, strings, stats);
  }

  drawVideo(video, mirror) {
    const { g, bg, bloom, W, H } = this;
    if (!this.light) {
      bg.filter = 'blur(3px) brightness(0.85) contrast(1.5)';
      bg.drawImage(video, 0, 0, bloom.width, bloom.height);
    }
    g.save();
    if (mirror) { g.translate(W, 0); g.scale(-1, 1); }
    g.drawImage(video, 0, 0, W, H);
    if (!this.light) { // halo suave nas luzes
      g.globalCompositeOperation = 'screen'; g.globalAlpha = 0.28;
      g.drawImage(bloom, 0, 0, W, H);
    }
    g.restore();
  }

  drawHand(p) {
    const { g } = this;
    g.strokeStyle = '#ff2015'; g.lineWidth = 2.6; g.lineCap = 'round';
    g.beginPath();
    for (const [i, j] of BONES) { g.moveTo(p[i].x, p[i].y); g.lineTo(p[j].x, p[j].y); }
    g.stroke();
    g.fillStyle = '#74f52c'; g.beginPath();
    for (const q of p) { g.moveTo(q.x + 5, q.y); g.arc(q.x, q.y, 5, 0, 7); }
    g.fill();
  }

  drawString(s, now) {
    const { g } = this, c = NOTES[s.note].color;
    const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    const t = (now - s.vibAt) / 1000, amp = s.vib * Math.exp(-1.7 * t) * Math.min(1, L / 200);
    const path = (phase, scale) => {
      g.beginPath();
      if (amp < 0.15) { g.moveTo(s.a.x, s.a.y); g.lineTo(s.b.x, s.b.y); return; }
      const w = 2 * Math.PI * 7 * t + phase, steps = this.light ? 18 : 36;
      const m = [1, 2, 3].map((k) => Math.sin(Math.PI * k * s.pos) * Math.cos(w * k) / k);
      for (let i = 0; i <= steps; i++) {
        const u = i / steps, a = Math.PI * u;
        const o = amp * scale * s.dir * (m[0] * Math.sin(a) + m[1] * Math.sin(2 * a) + m[2] * Math.sin(3 * a));
        g.lineTo(s.a.x + dx * u + nx * o, s.a.y + dy * u + ny * o);
      }
    };
    g.lineCap = 'round'; g.lineJoin = 'round';
    if (amp > 0.6) for (let i = 1; i <= (this.light ? 1 : 5); i++) {
      path(-i * 0.75, 1.5); g.strokeStyle = rgba([255, 255, 255], 0.42 - i * 0.06); g.lineWidth = 0.9; g.stroke();
    }
    path(0, 1);
    const hot = Math.min(1, amp / 10);
    for (const [w, a] of this.light ? [[9, 0.35]] : [[20, 0.07], [12, 0.13], [7, 0.28]]) { g.strokeStyle = rgba(c, a * (1 + hot)); g.lineWidth = w * (1 + 0.3 * hot); g.stroke(); }
    g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 2.6 + hot; g.stroke();
    g.lineWidth = 2; g.beginPath();
    for (const e of [s.a, s.b]) { g.moveTo(e.x + nx * 7, e.y + ny * 7); g.lineTo(e.x - nx * 7, e.y - ny * 7); }
    g.stroke();
  }

  drawLabel(s, now) {
    const a = Math.min(1, 1.6 - (now - s.labelAt) / 700);
    if (a <= 0) return;
    const { g } = this;
    g.font = `900 ${Math.round(19 * this.ui)}px ${MONO}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.fillStyle = `rgba(255,255,255,${a})`; g.shadowColor = `rgba(0,0,0,${0.6 * a})`; g.shadowBlur = 5;
    g.fillText(NOTES[s.note].name, (s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2 - 14);
    g.shadowBlur = 0; g.textAlign = 'left';
  }

  drawSparks(dt) {
    const { g } = this;
    g.lineWidth = 1.8; g.lineCap = 'round';
    this.sparks = this.sparks.filter((p) => {
      p.life -= p.rate * dt; if (p.life <= 0) return false;
      const drag = Math.exp(-2.2 * dt);
      p.vx *= drag; p.vy = p.vy * drag + 260 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      const v = Math.hypot(p.vx, p.vy) || 1, l = 2 + Math.min(6, v * 0.02);
      g.strokeStyle = rgba(p.color, Math.min(1, p.life * 1.6));
      g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx / v * l, p.y - p.vy / v * l); g.stroke();
      return true;
    });
  }

  drawPanel(hands, strings, stats) {
    const { g, ui, shown } = this, w = 358, h = 56 + shown * 15.6;
    const x = this.W / ui - w - 1, y = this.H / ui - h - 1, rows = this.rows.slice(-shown);
    g.save(); g.scale(ui, ui);
    const n = hands.filter((q) => q.visible).length;
    g.fillStyle = 'rgba(4,4,6,.93)'; g.fillRect(x, y, w, h);
    g.strokeStyle = '#d8d8dc'; g.lineWidth = 1; g.strokeRect(x, y, w, h);
    g.beginPath(); g.moveTo(x, y + 21); g.lineTo(x + w, y + 21); g.stroke();
    g.font = `12px ${MONO}`; g.textBaseline = 'middle';
    const text = (s, tx, ty, color) => { g.fillStyle = color; g.fillText(s, tx, ty); };
    text('live tracking', x + 9, y + 11, '#f2f2f4');
    g.textAlign = 'right'; text(`${stats.fps} fps  ${stats.ms} ms`, x + w - 8, y + 11, '#7dff8a'); g.textAlign = 'left';
    [`hands ${n}`, `points ${n * 21}`, `strings ${strings.length}`, stats.fx].forEach((s, i) => text(s, x + 9 + [0, 66, 152, 246][i], y + 35, '#ffdf80'));
    rows.forEach((r, i) => {
      const age = rows.length - 1 - i, a = 1 - 0.65 * age / shown, ry = y + 54 + i * 15.6;
      text(`> ${r.left}`, x + 9, ry, rgba(r.color, a));
      text(`→ ${r.right}`, x + 206, ry, `rgba(255,255,255,${a})`);
    });
    g.restore();
  }
}
