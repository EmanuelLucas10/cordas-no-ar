export async function createAudio() {
  if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iPhone: toca mesmo no silencioso
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  ctx.resume(); // dentro do clique do usuário
  await ctx.audioWorklet.addModule('ks-worklet.js');
  const ks = new AudioWorkletNode(ctx, 'ks', { numberOfInputs: 0, outputChannelCount: [2] });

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
  const reverb = new ConvolverNode(ctx, { buffer: ir });
  const wet = new GainNode(ctx, { gain: 0.3 });
  const limiter = new DynamicsCompressorNode(ctx, { threshold: -10, ratio: 12, knee: 8, attack: 0.002, release: 0.15 });
  ks.connect(limiter); ks.connect(reverb).connect(wet).connect(limiter);
  limiter.connect(ctx.destination);

  const send = (m) => ks.port.postMessage(m);
  return {
    ctx, output: limiter,
    pluck: (id, freq, vel, pan, pos) => send({ type: 'pluck', id, freq, vel, pan, pos }),
    tune: (id, freq, pan) => send({ type: 'tune', id, freq, pan }),
    remove: (id) => send({ type: 'remove', id }),
  };
}
