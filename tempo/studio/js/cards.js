// Le carte della board: solo l'aspetto. Ogni brano ha la sua sfumatura, ogni persona la sua faccia, ogni lavoro la sua icona.
import { h, seedOf, rng } from './util.js';
import { wordOf } from './habits.js';
import { icon } from './icons.js';

export const SKINS = 7;
/** La sfumatura di un brano: in ordine di creazione, così due brani vicini non si confondono. */
export function skinOf(s, trackId) {
  const i = [...s.tracks].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)).findIndex((t) => t.id === trackId);
  return i < 0 ? 5 : i % SKINS;
}

/** La sfumatura di una cosa: quella del brano, altrimenti una sua, sempre la stessa per la stessa persona o lo stesso lavoro. */
export const skinFor = (s, k) => (k.trackId ? skinOf(s, k.trackId) : Math.floor(rng(seedOf(k.per || wordOf(k.what) || k.what))() * SKINS));

const FACES = [['#f7c59f', '#e07a5f'], ['#b8c9f5', '#6f8fdc'], ['#cfe6a4', '#7fb069'], ['#f3bcd4', '#cf6f9d'], ['#f6de8d', '#dba63a'], ['#b6e3dc', '#58a99d'], ['#d5c7f2', '#9a80cf']];
export function initials(name) {
  const w = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return '';
  return (w.length > 1 ? [...w[0]][0] + [...w[w.length - 1]][0] : [...w[0]][0]).toUpperCase();
}
/** Una faccia senza foto: l'iniziale su un tondo sfumato, sempre uguale per lo stesso nome. */
export function face(name, size = 44) {
  const [a, b] = FACES[Math.floor(rng(seedOf(String(name || '').trim().toLowerCase()))() * FACES.length)];
  return h('span', { class: 'face', style: `--s:${size}px;--a:${a};--b:${b}`, 'aria-hidden': 'true' }, initials(name) || icon('user', Math.round(size * 0.5)));
}

/** Cornice di una carta: ombra fuori, sfondo sagomato dentro. */
export function card(cls, { skin = null, sq = 46, data = {} } = {}, ...kids) {
  return h('article', { class: `card ${cls}${skin == null ? ' plain' : ` sk${skin}`}`, dataset: data }, h('div', { class: 'skin', dataset: { sq } }), h('div', { class: 'body' }, kids));
}

export const orb = (name) => h('span', { class: 'orb', 'aria-hidden': 'true' }, icon(name, 30));

// ---- cifre a punti, 5 × 7
const GLYPH = {
  0: '01110100011001110101110011000101110', 1: '00100011000010000100001000010001110', 2: '01110100010000100010001000100011111', 3: '11111000100010000010000011000101110',
  4: '00010001100101010010111110001000010', 5: '11111100001111000001000011000101110', 6: '00110010001000011110100011000101110', 7: '11111000010001000100010000100001000',
  8: '01110100011000101110100011000101110', 9: '01110100011000101111000010001001100', h: '10000100001011011001100011000110001', '+': '00000001000010011111001000010000000', ' ': '',
};
/** Un numero scritto a punti, come un display. Il testo vero lo legge chi ascolta. */
export function dots(text, label) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  let x = 0;
  for (const ch of String(text)) {
    const g = GLYPH[ch];
    if (!g) { x += 2; continue; }
    [...g].forEach((on, i) => {
      if (on !== '1') return;
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', x + (i % 5) + 0.5); c.setAttribute('cy', Math.floor(i / 5) + 0.5); c.setAttribute('r', 0.41);
      svg.append(c);
    });
    x += 6;
  }
  svg.setAttribute('viewBox', `0 0 ${Math.max(1, x - 1)} 7`);
  svg.setAttribute('class', 'dotnum');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  return svg;
}
