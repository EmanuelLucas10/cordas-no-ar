import { FilesetResolver, HandLandmarker } from './vendor/vision_bundle.mjs';
import { createAudio } from './audio.js';
import { HandTracker } from './hands.js';
import { StringField } from './strings.js';
import { Painter } from './draw.js';
import { NOTES, setScale } from './music.js';
import { settings, initSettings } from './settings.js';

const LONG_SIDE = 1138; // lado maior do palco em unidades virtuais; o outro segue a proporção da câmera
const $ = (id) => document.getElementById(id);
const video = $('cam'), intro = $('intro'), go = $('go'), msg = $('msg');
const clip = new URLSearchParams(location.search).get('video'); // ?video=arquivo.mp4 usa um vídeo no lugar da câmera

const painter = new Painter($('stage'));
const tracker = new HandTracker();
const stats = { fps: 0, ms: 0, fx: '' };
let W = LONG_SIDE, H = 640, audio, landmarker;

// O modelo trabalha com recortes de ~200 px: enviar o quadro inteiro só gasta GPU.
let detectSide = 480;
const small = document.createElement('canvas'), smallCtx = small.getContext('2d', { alpha: false });
function detect() {
  smallCtx.drawImage(video, 0, 0, small.width, small.height);
  return landmarker.detectForVideo(small, performance.now()); // o tempo precisa ser sempre crescente
}

const pan = (s) => Math.max(-0.7, Math.min(0.7, ((s.a.x + s.b.x) / W - 1) * 0.9));
const strings = new StringField(W, {
  play(s, speed, vel, point) {
    audio.pluck(s.id, NOTES[s.note].freq, vel, pan(s), Math.min(0.5, Math.max(0.08, Math.min(s.pos, 1 - s.pos))));
    painter.burst(point, NOTES[s.note].color, vel);
  },
  tune: (s) => audio.tune(s.id, NOTES[s.note].freq, pan(s)),
  remove: (s) => audio.remove(s.id),
  log: (...a) => painter.log(...a),
});

async function loadModel() {
  const files = await FilesetResolver.forVisionTasks(new URL('vendor/wasm', location.href).href);
  const make = (delegate) => HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: 'vendor/hand_landmarker.task', delegate },
    runningMode: 'VIDEO', numHands: 2,
    minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  });
  // A primeira detecção compila shaders e trava um instante: melhor aqui que tocando.
  // Em alguns celulares a GPU só falha nessa hora, então ela faz parte do teste.
  try { landmarker = await make('GPU'); detect(); }
  catch (e) { console.warn('GPU indisponível, usando CPU', e); landmarker = await make('CPU'); detect(); }
}

async function openSource() {
  if (clip) { video.src = clip; video.loop = true; }
  else {
    if (!navigator.mediaDevices) throw new Error('este navegador não dá acesso à câmera. Abra o link no Chrome ou no Safari.');
    video.srcObject = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: 'user' },
    });
  }
  await video.play();
}

const CAMERA_ERRORS = {
  NotAllowedError: 'A câmera foi bloqueada. Libere a câmera para este site nas permissões do navegador e tente de novo. Se abriu o link dentro de outro app, abra no Chrome ou no Safari.',
  NotFoundError: 'Nenhuma câmera encontrada.',
  NotReadableError: 'A câmera está em uso por outro programa. Feche-o e tente de novo.',
};

go.onclick = async () => {
  go.disabled = true; msg.textContent = ''; go.textContent = 'Abrindo a câmera…';
  try {
    audio ??= await createAudio();
    await openSource();
    fit();
    if (!landmarker) { go.textContent = 'Carregando o rastreador de mãos (22 MB na primeira vez)…'; await loadModel(); }
    intro.hidden = true; $('bar').hidden = false; startedAt = performance.now();
    applySound();
    navigator.serviceWorker?.ready.then((r) => r.active.postMessage('guardar-modelo')).catch(() => {});
    keepAwake();
    requestAnimationFrame(loop);
  } catch (e) {
    console.error(e);
    video.srcObject?.getTracks().forEach((t) => t.stop());
    msg.textContent = CAMERA_ERRORS[e.name] || `Não foi possível iniciar: ${e.message}`;
    go.disabled = false; go.textContent = 'Tentar de novo';
  }
};

function fit() {
  if (!video.videoWidth) return;
  const k = LONG_SIDE / Math.max(video.videoWidth, video.videoHeight);
  const w = Math.round(video.videoWidth * k), h = Math.round(video.videoHeight * k);
  if (w !== W || h !== H) { // celular girou: as cordas acompanham o novo formato
    strings.resize(w, w / W, h / H); W = w; H = h;
  }
  painter.resize(W, H);
  const sw = Math.round(W * detectSide / LONG_SIDE), sh = Math.round(H * detectSide / LONG_SIDE);
  if (small.width !== sw || small.height !== sh) { small.width = sw; small.height = sh; }
}
addEventListener('resize', fit); video.addEventListener('resize', fit);

// currentTime avança até sem quadro novo; repetir quadros falsearia a velocidade do dedo
let fresh = false;
const onFrame = () => { fresh = true; video.requestVideoFrameCallback(onFrame); };
video.requestVideoFrameCallback(onFrame);

let lastFrame = 0, lastTip = 0, tipTurn = 0;
function track(now) {
  const t0 = performance.now();
  const result = detect();
  stats.msAvg = (stats.msAvg ?? 11) * 0.9 + (performance.now() - t0) * 0.1; stats.ms = Math.round(stats.msAvg);
  const dets = result.landmarks.map((l) => l.map((p) => ({ x: (clip ? p.x : 1 - p.x) * W, y: p.y * H })));
  const events = tracker.update(dets, now, LONG_SIDE);
  if (events.some((e) => e.type === 'palms')) {
    for (const s of strings.list) painter.burst({ x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 }, NOTES[s.note].color, 1);
  }
  strings.update(tracker.hands, events, now, tracker.joined);
  gestureEffects();

  const seen = tracker.hands.filter((h) => h.visible);
  if (seen.length && now - lastTip > 550) {
    lastTip = now;
    const h = seen[tipTurn++ % seen.length], tip = h.pts[8];
    painter.log('tip', `index tip ${(tip.x / W).toFixed(3)}, ${(tip.y / H).toFixed(3)}`, `gap ${h.gap.toFixed(2)}`);
  }
}

let prev = 0;
function loop(now) {
  requestAnimationFrame(loop);
  if (video.readyState < 2) return;
  if (fresh) {
    fresh = false;
    if (lastFrame) stats.avg = (stats.avg ?? 33) * 0.92 + (now - lastFrame) * 0.08;
    stats.fps = Math.round(1000 / (stats.avg ?? 33)); lastFrame = now;
    autoLight(now);
    track(now);
  }
  painter.frame({ video, mirror: !clip, hands: tracker.hands, strings: strings.list, stats, now, dt: Math.min(0.05, (now - prev) / 1000) });
  prev = now;
}

addEventListener('keydown', (e) => {
  if (!intro.hidden || e.target.closest('#panel') || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'backspace') strings.remove(strings.list.at(-1));
  else if (k === 'c') strings.clear();
  else if (k === 'f') toggleFullscreen();
  else if (k === 'a') togglePanel();
});

// ---- ajustes
function applySound() {
  audio.setTimbre(settings.timbre);
  audio.setBeat(settings.beat, settings.bpm, settings.snap);
  audio.setDrone(settings.drone);
}
function setLight(on) {
  if (painter.light === on) return;
  painter.light = on; detectSide = on ? 320 : 480; fit();
}
setScale(settings.scale); setLight(settings.light === 'on');
initSettings({
  onChange(key) {
    if (key === 'scale') { setScale(settings.scale); strings.rescale(performance.now()); }
    else if (key === 'light') { setLight(settings.light === 'on'); startedAt = performance.now(); }
    else if (key !== 'gestures') applySound();
  },
  onTuning: (key) => strings.setTuning(key, H, performance.now()),
});
function togglePanel() {
  $('panel').hidden = !$('panel').hidden;
  $('settings').setAttribute('aria-expanded', String(!$('panel').hidden));
}
$('settings').onclick = togglePanel;

// No automático, entra no modo leve se o aparelho não acompanha a câmera; não volta sozinho para não ficar oscilando.
let startedAt = 0;
function autoLight(now) {
  if (settings.light !== 'auto' || painter.light || now - startedAt < 6000 || stats.fps >= 18) return;
  setLight(true); painter.log('leave', `slow device, ${stats.fps} fps`, 'light mode on');
}

// Mão aberta inclinada abre o eco; punho fechado abafa.
let echo = 0, muted = false;
function gestureEffects() {
  const seen = settings.gestures ? tracker.hands.filter((h) => h.visible) : [];
  const target = Math.max(0, ...seen.map((h) => Math.min(1, Math.max(0, (h.tilt - 30) / 40))));
  echo += (target - echo) * 0.12;
  if (echo < 0.01) echo = 0;
  audio.setEcho(echo);
  const mute = seen.some((h) => h.fist);
  if (mute !== muted) { muted = mute; audio.setMute(mute); }
  stats.fx = muted ? 'mute' : echo > 0.05 ? `echo ${Math.round(echo * 100)}%` : '';
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}
$('clear').onclick = () => strings.clear();
$('full').onclick = toggleFullscreen;
$('full').hidden = !document.fullscreenEnabled; // iPhone não oferece tela cheia para páginas

const keepAwake = () => navigator.wakeLock?.request('screen').catch(() => {});
document.addEventListener('visibilitychange', () => { // ao voltar de outro app, o celular deixa tudo pausado
  if (!intro.hidden) return;
  if (document.hidden) { audio.ctx.suspend(); return; }
  audio.ctx.resume(); video.play().catch(() => {}); keepAwake();
});


// ---- instalar como app
let installPrompt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; $('install').hidden = false; });
addEventListener('appinstalled', () => { $('install').hidden = true; });
$('install').onclick = async () => { await installPrompt?.prompt(); installPrompt = null; $('install').hidden = true; };
const isIOS = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
$('iosInstall').hidden = !isIOS || navigator.standalone === true;
navigator.serviceWorker?.register('sw.js').catch((e) => console.warn('sem uso offline', e));
