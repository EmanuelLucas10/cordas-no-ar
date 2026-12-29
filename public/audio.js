export const TIMBRES = { corda: 'Corda', harpa: 'Harpa', koto: 'Koto', sino: 'Sino', baixo: 'Baixo' };
// Cada letra é uma semicolcheia; maiúscula = acento
export const BEATS = {
  nenhuma: { label: 'Nenhuma' },
  suave: { label: 'Suave', kick: 'X.....x.X.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
  baiao: { label: 'Baião', kick: 'X..x....X..x....', snare: '......x.......x.', hat: 'xxXxxxXxxxXxxxXx' },
};

export async function createAudio() {
  if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iPhone: toca mesmo no silencioso
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  ctx.resume(); // dentro do clique do usuário
  await ctx.audioWorklet.addModule('ks-worklet.js');
  const ks = new AudioWorkletNode(ctx, 'ks', { numberOfInputs: 0, outputChannelCount: [2] });
  const limiter = new DynamicsCompressorNode(ctx, { threshold: -10, ratio: 12, knee: 8, attack: 0.002, release: 0.15 });
  limiter.connect(ctx.destination);

  // reverberação também sintetizada: ruído com queda exponencial
  const n = Math.floor(ctx.sampleRate * 2.2), ir = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c); let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      lp += (0.55 - 0.45 * t) * (Math.random() * 2 - 1 - lp);
      d[i] = lp * Math.exp(-6.5 * t) * Math.min(1, i / 400);
    }
  }
  const reverb = new ConvolverNode(ctx, { buffer: ir }), wet = new GainNode(ctx, { gain: 0.3 });
  ks.connect(limiter); ks.connect(reverb).connect(wet).connect(limiter);

  const echoIn = new GainNode(ctx, { gain: 0 }), echo = new DelayNode(ctx, { maxDelayTime: 1, delayTime: 0.36 });
  const damp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 2600 }), feedback = new GainNode(ctx, { gain: 0.5 });
  ks.connect(echoIn).connect(echo).connect(damp).connect(limiter);
  damp.connect(feedback).connect(echo);

  const ramp = (param, v, t = 0.08) => param.setTargetAtTime(v, ctx.currentTime, t);

  // ---- batida sintetizada, agendada um pouco à frente do relógio de áudio
  const noise = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
  noise.getChannelData(0).forEach((_, i, d) => { d[i] = Math.random() * 2 - 1; });
  function hit(t, dur, vol, node, filter) {
    const env = new GainNode(ctx, { gain: 0 });
    env.gain.setValueAtTime(vol, t); env.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    (filter ? node.connect(filter) : node).connect(env).connect(limiter);
    node.start(t); node.stop(t + dur);
  }
  const DRUMS = {
    kick(t, v) {
      const o = new OscillatorNode(ctx, { frequency: 125 });
      o.frequency.setValueAtTime(125, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.09);
      hit(t, 0.28, 0.42 * v, o);
    },
    snare: (t, v) => hit(t, 0.12, 0.2 * v, new AudioBufferSourceNode(ctx, { buffer: noise }), new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 1900, Q: 0.8 })),
    hat: (t, v) => hit(t, 0.045, 0.09 * v, new AudioBufferSourceNode(ctx, { buffer: noise }), new BiquadFilterNode(ctx, { type: 'highpass', frequency: 7500 })),
  };
  let beat = null, bpm = 90, next = 0, step = 0, timbre = 'corda', snap = false;
  const stepTime = () => 60 / bpm / 4;
  setInterval(() => {
    if (!beat || ctx.state !== 'running') return;
    if (next < ctx.currentTime) next = ctx.currentTime + 0.03; // ficou para trás: retoma sem despejar atrasados
    while (next < ctx.currentTime + 0.12) {
      for (const d in DRUMS) { const c = beat[d][step]; if (c !== '.') DRUMS[d](next, c === 'X' ? 1 : 0.6); }
      next += stepTime(); step = (step + 1) % 16;
    }
  }, 25);

  // Com ajuste ao ritmo: quem acabou de passar do tempo toca já; os outros esperam a próxima semicolcheia.
  function when() {
    if (!beat || !snap) return 0;
    const phase = (ctx.currentTime - next) / stepTime(), frac = phase - Math.floor(phase);
    return frac < 0.3 ? 0 : next + Math.ceil(phase) * stepTime();
  }

  let drone = null;
  const send = (m) => ks.port.postMessage(m);
  return {
    ctx, output: limiter, when,
    pluck: (id, freq, vel, pan, pos) => send({ type: 'pluck', id, freq, vel, pan, pos, timbre, at: when() }),
    tune: (id, freq, pan) => send({ type: 'tune', id, freq, pan }),
    remove: (id) => send({ type: 'remove', id }),
    setMute: (on) => send({ type: 'mute', value: on ? 1 : 0 }),
    setEcho: (v) => ramp(echoIn.gain, 0.75 * v),
    setTimbre(t) { timbre = t; },
    setBeat(style, tempo, quantize) {
      const b = BEATS[style]?.kick ? BEATS[style] : null;
      if (b && !beat) { step = 0; next = ctx.currentTime + 0.06; }
      beat = b; bpm = tempo; snap = quantize;
      ramp(echo.delayTime, Math.min(1, stepTime() * 3)); // eco em colcheia pontuada, no mesmo andamento
    },
    setDrone(on) { // dó e sol: existem em todas as escalas
      if (on && !drone) {
        const out = new GainNode(ctx, { gain: 0 }), lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 420, Q: 0.5 });
        const oscs = [[65.41, 0.5], [98, 0.3], [130.81, 0.3], [131.5, 0.25]].map(([frequency, gain]) => {
          const o = new OscillatorNode(ctx, { type: 'sawtooth', frequency });
          o.connect(new GainNode(ctx, { gain })).connect(lp); o.start(); return o;
        });
        lp.connect(out).connect(limiter); out.connect(reverb); ramp(out.gain, 0.09, 0.8);
        drone = { out, oscs };
      } else if (!on && drone) {
        ramp(drone.out.gain, 0, 0.25); drone.oscs.forEach((o) => o.stop(ctx.currentTime + 2)); drone = null;
      }
    },
  };
}
