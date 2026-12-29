// 24 notas de C2 a G6 na escala C, D, E♭, G, A♭. Corda mais longa = mais grave.
const SCALE = [
  { name: 'C', semi: 0, color: [255, 120, 190] },
  { name: 'D', semi: 2, color: [120, 255, 170] },
  { name: 'E♭', semi: 3, color: [110, 220, 255] },
  { name: 'G', semi: 7, color: [255, 215, 90] },
  { name: 'A♭', semi: 8, color: [175, 135, 255] },
];
export const NOTES = Array.from({ length: 24 }, (_, i) => {
  const s = SCALE[i % 5], octave = 2 + Math.floor(i / 5);
  const midi = 12 * (octave + 1) + s.semi;
  return { name: s.name + octave, color: s.color, freq: 440 * 2 ** ((midi - 69) / 12) };
});

const SHORTEST = 0.08, LONGEST = 0.71; // comprimento em fração da largura do quadro

// `current` dá histerese: a nota só muda quando o comprimento sai de fato da faixa dela.
export function noteForLength(len, width, current = -1) {
  const t = (len / width - SHORTEST) / (LONGEST - SHORTEST);
  const x = Math.min(1, Math.max(0, 1 - t)) * (NOTES.length - 1);
  return current >= 0 && Math.abs(x - current) < 0.65 ? current : Math.round(x);
}
