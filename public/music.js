// Escalas a partir de dó. Sempre 24 notas; corda mais longa = mais grave.
const NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const COLORS = [
  [255, 120, 190], [255, 130, 130], [120, 255, 170], [110, 220, 255], [255, 165, 95], [165, 240, 110],
  [95, 240, 225], [255, 215, 90], [175, 135, 255], [120, 160, 255], [240, 130, 255], [255, 240, 150],
];
export const SCALES = {
  original: { label: 'Original do vídeo', semis: [0, 2, 3, 7, 8], octave: 2 },
  pentatonica: { label: 'Pentatônica', semis: [0, 2, 4, 7, 9], octave: 2 },
  maior: { label: 'Maior', semis: [0, 2, 4, 5, 7, 9, 11], octave: 3 },
  menor: { label: 'Menor', semis: [0, 2, 3, 5, 7, 8, 10], octave: 3 },
  blues: { label: 'Blues', semis: [0, 3, 5, 6, 7, 10], octave: 2 },
  nordestina: { label: 'Nordestina', semis: [0, 2, 4, 6, 7, 9, 10], octave: 3, names: { 6: 'F♯' } },
};

export let NOTES = [];
export function setScale(key) {
  const { semis, octave, names = {} } = SCALES[key] ?? SCALES.original;
  NOTES = Array.from({ length: 24 }, (_, i) => {
    const semi = semis[i % semis.length], oct = octave + Math.floor(i / semis.length);
    return { name: (names[semi] ?? NAMES[semi]) + oct, color: COLORS[semi], freq: 440 * 2 ** ((12 * (oct + 1) + semi - 69) / 12) };
  });
}
setScale('original');

const SHORTEST = 0.08, LONGEST = 0.71; // comprimento em fração da largura do quadro

// `current` dá histerese: a nota só muda quando o comprimento sai de fato da faixa dela.
export function noteForLength(len, width, current = -1) {
  const t = (len / width - SHORTEST) / (LONGEST - SHORTEST);
  const x = Math.min(1, Math.max(0, 1 - t)) * (NOTES.length - 1);
  return current >= 0 && Math.abs(x - current) < 0.65 ? current : Math.round(x);
}
export const lengthForNote = (i, width) => width * (SHORTEST + (LONGEST - SHORTEST) * (1 - i / (NOTES.length - 1)));

// Afinações prontas: devolvem as pontas das cordas; a nota vem do comprimento, como nas cordas feitas à mão.
const across = (notes, W, H) => notes.map((n, i) => {
  const l = lengthForNote(n, W), y = H * (0.16 + 0.44 * i / (notes.length - 1));
  return [{ x: (W - l) / 2, y: y + l * 0.05 }, { x: (W + l) / 2, y: y - l * 0.05 }];
});
export const TUNINGS = {
  harpa: { label: 'Harpa (8)', build: (W, H) => Array.from({ length: 8 }, (_, i) => {
    const x = W * (0.2 + 0.6 * i / 7), top = H * 0.09;
    return [{ x, y: top }, { x, y: top + lengthForNote(10 + i, W) }];
  }) },
  escada: { label: 'Escada (6)', build: (W, H) => across([9, 10, 11, 12, 13, 14], W, H) },
  graves: { label: 'Graves (4)', build: (W, H) => across([1, 3, 5, 7], W, H) },
};
