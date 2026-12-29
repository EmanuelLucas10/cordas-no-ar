// Karplus-Strong (1983): um pulso de ruído circula numa linha de atraso com um filtro passa-baixa.
// Cada corda tem a própria linha, então dá para mudar a afinação enquanto ela ainda soa.
const SIZE = 8192, MASK = SIZE - 1;

// oct: transposição; sustain; noise/shape: ruído x forma da corda puxada; cut: brilho do ataque; bend: nota começa acima
const STRINGS = {
  corda: { oct: 1, sustain: 1, noise: 0.75, shape: 0.8, cut: 1, gain: 1 },
  harpa: { oct: 1, sustain: 1.3, noise: 0.15, shape: 1.2, cut: 0.3, gain: 1, pos: 0.42 },
  koto: { oct: 1, sustain: 0.65, noise: 0.9, shape: 0.7, cut: 1.7, gain: 0.9, pos: 0.09, bend: 0.03 },
  baixo: { oct: 0.5, sustain: 0.9, noise: 0.2, shape: 1.1, cut: 0.35, gain: 1.35, pos: 0.25 },
};

class Pan {
  setPan(p) { this.panL = Math.cos((p + 1) * Math.PI / 4); this.panR = Math.sin((p + 1) * Math.PI / 4); }
}

class StringVoice extends Pan {
  constructor(kind) {
    super();
    this.k = STRINGS[kind];
    this.buf = new Float32Array(SIZE);
    this.w = 0; this.z = 0; this.dcX = 0; this.dcY = 0;
    this.freq = this.target = 220; this.exc = null; this.excPos = 0;
    this.env = 0; this.bright = 0.5; this.dying = false; this.fade = 1; this.mute = 0;
    this.setPan(0); this.tune();
  }
  tune() {
    const f = this.freq, w = 2 * Math.PI * f / sampleRate;
    // s = 0.5 é a média de duas amostras do algoritmo original; menos nos agudos, para não morrerem cedo
    const s = this.s = Math.min(0.5, Math.max(0.06, 0.5 * Math.sqrt(150 / f) * (1.25 - 0.6 * this.bright)));
    const t60 = Math.min(7, Math.max(1.6, 5 * Math.sqrt(220 / f))) * this.k.sustain * (1 - 0.95 * this.mute);
    this.g = 10 ** (-3 / (f * t60));
    this.delay = sampleRate / f - Math.atan2(s * Math.sin(w), 1 - s + s * Math.cos(w)) / w;
  }
  retune(freq) { this.target = freq * this.k.oct; }
  pluck({ freq, vel, pan, pos }) {
    const k = this.k;
    this.target = freq * k.oct; this.freq = this.target * (1 + (k.bend ?? 0) * vel);
    this.bright = vel; this.tune();
    pos = k.pos ?? pos;
    const n = Math.round(sampleRate / this.freq), e = new Float32Array(n);
    const cutoff = Math.min(sampleRate * 0.45, this.freq * 2 + (500 + 9000 * vel * vel) * k.cut);
    const a = 1 - Math.exp(-2 * Math.PI * cutoff / sampleRate);
    let lp = 0, mean = 0, rms = 0;
    for (let j = 0; j < 2 * n; j++) { // duas voltas para o filtro assentar
      const i = j % n, u = i / n;
      const shape = u < pos ? u / pos : (1 - u) / (1 - pos);
      lp += a * ((Math.random() * 2 - 1) * k.noise + (shape * 2 - 1) * k.shape - lp);
      e[i] = lp;
    }
    for (const x of e) mean += x / n;
    for (let i = 0; i < n; i++) { e[i] -= mean; rms += e[i] * e[i] / n; }
    const gain = k.gain * (0.05 + 0.23 * vel) / (Math.sqrt(rms) || 1);
    for (let i = 0; i < n; i++) e[i] *= gain;
    this.exc = e; this.excPos = 0; this.duck = 0.45 ** (1 / n); // o dedo abafa o que já soava
    this.setPan(pan); this.env = 1;
  }
  render(L, R, mute) {
    if (Math.abs(this.target - this.freq) > 0.01 || mute !== this.mute) {
      this.freq += (this.target - this.freq) * (this.k.bend ? 0.04 : 0.12); this.mute = mute; this.tune();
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

// Sino: corda não faz som de metal, então aqui são parciais desafinados, cada um com sua queda.
const PARTIALS = [[1, 1, 5], [2, 0.55, 3.4], [2.76, 0.4, 2.2], [4.2, 0.22, 1.3], [5.4, 0.18, 0.9], [8.93, 0.08, 0.35]];
class BellVoice extends Pan {
  constructor() {
    super();
    this.p = PARTIALS.map(([ratio, amp, t60]) => ({ ratio, amp, t60, re: 1, im: 0, a: 0, to: 0 }));
    this.freq = this.target = 440; this.dying = false; this.setPan(0);
  }
  retune(freq) { this.target = freq; }
  pluck({ freq, vel, pan }) {
    this.freq = this.target = freq; this.setPan(pan);
    for (const p of this.p) p.to = p.to * 0.4 + (0.05 + 0.2 * vel) * p.amp * (p.ratio > 2 ? 0.25 + vel : 1);
  }
  render(L, R, mute) {
    this.freq += (this.target - this.freq) * 0.12;
    let peak = 0;
    for (const p of this.p) {
      const w = 2 * Math.PI * this.freq * p.ratio / sampleRate;
      if (w > 2.8) continue;
      const t60 = this.dying ? 0.12 : p.t60 * Math.min(1.3, Math.sqrt(440 / this.freq)) * (1 - 0.95 * mute);
      const g = 10 ** (-3 / (t60 * sampleRate));
      // seno por rotação de um vetor: bem mais barato que Math.sin a cada amostra
      const c = Math.cos(w), s = Math.sin(w), { panL, panR } = this;
      let { re, im, a, to } = p;
      for (let i = 0; i < L.length; i++) {
        to *= g; a += (to - a) * 0.02;
        const next = re * c - im * s; im = re * s + im * c; re = next;
        const o = im * a;
        L[i] += o * panL; R[i] += o * panR;
      }
      const norm = 1 / Math.hypot(re, im); // evita que o arredondamento acumule
      p.re = re * norm; p.im = im * norm; p.a = a; p.to = to; peak = Math.max(peak, to, a);
    }
    return peak > 1e-5;
  }
}

registerProcessor('ks', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.voices = new Map(); this.queue = []; this.mute = this.muteTo = 0;
    this.port.onmessage = ({ data: m }) => {
      if (m.type === 'pluck') {
        const same = this.queue.find((q) => q.id === m.id);
        if (same) { if (m.vel > same.vel) Object.assign(same, m); } // dois toques no mesmo tempo viram um
        else if (m.at > currentTime) this.queue.push(m);
        else this.pluck(m);
      } else if (m.type === 'mute') this.muteTo = m.value;
      else {
        if (m.type === 'remove') this.queue = this.queue.filter((q) => q.id !== m.id);
        for (const v of this.voices.values()) if (v.id === m.id) {
          if (m.type === 'tune') { v.retune(m.freq); v.setPan(m.pan); } else v.dying = true;
        }
      }
    };
  }
  pluck(m) {
    const key = `${m.id}:${m.timbre}`; // trocar de timbre não corta o que já soava
    let v = this.voices.get(key);
    if (!v) {
      v = m.timbre === 'sino' ? new BellVoice() : new StringVoice(STRINGS[m.timbre] ? m.timbre : 'corda');
      v.id = m.id; this.voices.set(key, v);
    }
    v.pluck(m);
  }
  process(_, [[L, R]]) {
    if (this.queue.length) this.queue = this.queue.filter((m) => m.at > currentTime || void this.pluck(m));
    this.mute += (this.muteTo - this.mute) * 0.08;
    if (Math.abs(this.muteTo - this.mute) < 1e-3) this.mute = this.muteTo;
    for (const [key, v] of this.voices) if (!v.render(L, R, this.mute)) this.voices.delete(key);
    return true;
  }
});
