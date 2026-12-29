import { SCALES, TUNINGS } from './music.js';
import { TIMBRES, BEATS } from './audio.js';

const DEFAULTS = { scale: 'original', timbre: 'corda', beat: 'nenhuma', bpm: 90, snap: true, drone: false, gestures: true, light: 'auto' };
const KEY = 'cordas-no-ar';
const $ = (id) => document.getElementById(id);

export const settings = { ...DEFAULTS };
try { Object.assign(settings, JSON.parse(localStorage.getItem(KEY))); } catch { /* sem armazenamento: usa o padrão */ }
for (const [key, options] of [['scale', SCALES], ['timbre', TIMBRES], ['beat', BEATS]]) if (!(settings[key] in options)) settings[key] = DEFAULTS[key];

// Liga o painel às configurações: onChange(chave) a cada mudança, onTuning(chave) nas afinações prontas.
export function initSettings({ onChange, onTuning }) {
  const fill = (id, options) => Object.entries(options).forEach(([k, o]) => $(id).add(new Option(o.label ?? o, k)));
  fill('scale', SCALES); fill('timbre', TIMBRES); fill('beat', BEATS);
  for (const [k, t] of Object.entries(TUNINGS)) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = t.label; b.onclick = () => onTuning(k); $('tunings').append(b);
  }
  const refresh = () => {
    $('bpmOut').textContent = settings.bpm;
    $('bpm').disabled = $('snap').disabled = settings.beat === 'nenhuma';
  };
  for (const key of Object.keys(DEFAULTS)) {
    const el = $(key), prop = el.type === 'checkbox' ? 'checked' : 'value';
    el[prop] = settings[key];
    el.addEventListener('input', () => {
      settings[key] = el.type === 'range' ? Number(el.value) : el[prop];
      try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* segue sem salvar */ }
      refresh(); onChange(key);
    });
  }
  refresh();
}
