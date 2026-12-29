// Karplus-Strong (1983): um pulso de ruído circula numa linha de atraso com um filtro passa-baixa.
// Cada corda tem a própria linha, então dá para mudar a afinação enquanto ela ainda soa.
const SIZE = 8192, MASK = SIZE - 1;

class Voice {
  constructor() {
    this.buf = new Float32Array(SIZE);
    this.w = 0; this.z = 0; this.dcX = 0; this.dcY = 0;
    this.freq = this.target = 220;
    this.exc = null; this.excPos = 0;
    this.panL = this.panR = Math.SQRT1_2;
    this.env = 0; this.bright = 0.5; this.dying = false; this.fade = 1;
    this.tune();
  }
  tune() {
    const f = this.freq, w = 2 * Math.PI * f / sampleRate;
    // s = 0.5 é a média de duas amostras do algoritmo original; menos nos agudos, para não morrerem cedo
    const s = this.s = Math.min(0.5, Math.max(0.06, 0.5 * Math.sqrt(150 / f) * (1.25 - 0.6 * this.bright)));
    const t60 = Math.min(7, Math.max(1.6, 5 * Math.sqrt(220 / f)));
    this.g = 10 ** (-3 / (f * t60));
    this.delay = sampleRate / f - Math.atan2(s * Math.sin(w), 1 - s + s * Math.cos(w)) / w;
  }
  pluck({ freq, vel, pan, pos }) {
    this.freq = this.target = freq; this.bright = vel; this.tune();
    const n = Math.round(sampleRate / freq), e = new Float32Array(n);
    const cutoff = Math.min(sampleRate * 0.45, freq * 2 + 500 + 9000 * vel * vel);
    const a = 1 - Math.exp(-2 * Math.PI * cutoff / sampleRate);
    let lp = 0, mean = 0;
    for (let k = 0; k < 2 * n; k++) { // duas voltas para o filtro assentar
      const i = k % n, u = i / n;
      const shape = u < pos ? u / pos : (1 - u) / (1 - pos);
      lp += a * ((Math.random() * 2 - 1) * 0.75 + (shape * 2 - 1) * 0.8 - lp);
      e[i] = lp;
    }
    for (const x of e) mean += x / n;
    let rms = 0;
    for (let i = 0; i < n; i++) { e[i] -= mean; rms += e[i] * e[i] / n; }
    const gain = (0.05 + 0.23 * vel) / (Math.sqrt(rms) || 1);
    for (let i = 0; i < n; i++) e[i] *= gain;
    this.exc = e; this.excPos = 0; this.duck = 0.45 ** (1 / n); // o dedo abafa o que já soava
    this.setPan(pan); this.env = 1;
  }
  setPan(p) {
    this.panL = Math.cos((p + 1) * Math.PI / 4); this.panR = Math.sin((p + 1) * Math.PI / 4);
  }
  render(L, R) {
    if (Math.abs(this.target - this.freq) > 0.01) {
      this.freq += (this.target - this.freq) * 0.12; this.tune();
    }
    const b = this.buf; let peak = 0;
    for (let i = 0; i < L.length; i++) {
      // leitura fracionária (Lagrange de 3ª ordem) para afinar entre amostras
      const d = this.delay, di = Math.floor(d) - 1, fr = d - di, r = this.w - di;
      const y0 = b[r & MASK], y1 = b[(r - 1) & MASK], y2 = b[(r - 2) & MASK], y3 = b[(r - 3) & MASK];
      const f1 = fr - 1, f2 = fr - 2, f3 = fr - 3;
      const x = -y0 * f1 * f2 * f3 / 6 + y1 * fr * f2 * f3 / 2 - y2 * fr * f1 * f3 / 2 + y3 * fr * f1 * f2 / 6;
      let y = ((1 - this.s) * x + this.s * this.z) * this.g;
      this.z = x;
      if (this.exc) {
        y = y * this.duck + this.exc[this.excPos++];
        if (this.excPos >= this.exc.length) this.exc = null;
      }
      b[this.w & MASK] = y; this.w = (this.w + 1) & MASK;
      const out = y - this.dcX + 0.995 * this.dcY; this.dcX = y; this.dcY = out;
      if (this.dying) this.fade *= 0.9993;
      const o = out * this.fade; peak = Math.max(peak, Math.abs(o));
      L[i] += o * this.panL; R[i] += o * this.panR;
    }
    this.env = Math.max(peak, this.env * 0.9);
    return this.exc !== null || this.env > 1e-5;
  }
}

registerProcessor('ks', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.voices = new Map();
    this.port.onmessage = ({ data: m }) => {
      let v = this.voices.get(m.id);
      if (m.type === 'pluck') {
        if (!v) this.voices.set(m.id, v = new Voice());
        v.pluck(m);
      } else if (v && m.type === 'tune') { v.target = m.freq; v.setPan(m.pan); }
      else if (v && m.type === 'remove') v.dying = true;
    };
  }
  process(_, [[L, R]]) {
    for (const [id, v] of this.voices) if (!v.render(L, R)) this.voices.delete(id);
    return true;
  }
});
