// La lavagna: il giorno come una board. Al centro il box del giorno (data + una pillola per ogni carta),
// intorno le carte delle attività. Funzioni pure: colori, misure e disposizione; app.js disegna.

// la tavolozza del disegno (Figma «tempo»): azzurro, viola, rosa, giallo, corallo, rosso scuro
export const BOARD_COLORS = {
  blue: '#A2B8F9', purple: '#543D71', pink: '#FF9FEF', yellow: '#FFD476', coral: '#FF7367', red: '#921A1A', green: '#9FD8B0',
};
const ORDER = ['blue', 'purple', 'pink', 'yellow', 'coral', 'red'];
// i colori delle carte che già esistono nei dati (data-c) diventano quelli della lavagna
const FROM_CARD = { sky: 'blue', lilac: 'purple', rose: 'pink', sand: 'yellow', sage: 'green' };
const HEX = /^#[0-9a-f]{6}$/i;

/** Un numero stabile da una stringa (stessa carta, stesso colore e stessa misura a ogni apertura). */
export function hashOf(s) {
  let h = 2166136261;
  for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Chiaro o scuro: decide se il testo sopra è nero o bianco. */
export function isLight(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18;
}

/** Il colore di una carta: quello scelto, poi quello del progetto, poi uno della tavolozza scelto dall'id. */
export function boardColor(c) {
  let hex = null;
  if (c?.color && FROM_CARD[c.color]) hex = BOARD_COLORS[FROM_CARD[c.color]];
  else if (c?.project?.color && HEX.test(c.project.color)) hex = c.project.color.toUpperCase();
  else hex = BOARD_COLORS[ORDER[hashOf(c?.itemId || c?.id || c?.title || '') % ORDER.length]];
  return { hex, ink: isLight(hex) ? 'dark' : 'light' };
}

/** Misura di una carta attività: cresce con il titolo, varia un poco per carta, così la lavagna non è una griglia. */
export function cardSize(c) {
  const h = hashOf(c?.id || c?.title || '');
  const len = String(c?.title || '').length;
  const w = Math.min(250, Math.max(140, 118 + len * 6 + (h % 5) * 8));
  const hh = Math.min(178, Math.max(112, 112 + ((h >> 3) % 6) * 12 + (c?.sub ? 6 : 0)));
  return { w, h: hh };
}

const hit = (a, b, gap) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/**
 * Dispone le carte intorno al box centrale (centrato in 0,0), la prima la più vicina.
 * items: [{ key, w, h }]; restituisce { rects: { [key]: {x,y,w,h} }, box, bounds }.
 * `aspect` > 1 allarga la lavagna in orizzontale, < 1 la allunga in verticale (telefono).
 */
export function layoutBoard(items, { box = { w: 223, h: 201 }, gap = 14, aspect = 1 } = {}) {
  const center = { x: -box.w / 2, y: -box.h / 2, w: box.w, h: box.h };
  const placed = [center];
  const rects = {};
  const cost = (x, y, w, h) => { const cx = x + w / 2, cy = y + h / 2; return Math.hypot(cx / Math.sqrt(aspect), cy * Math.sqrt(aspect)); };
  for (const it of items) {
    const w = Math.max(40, Math.round(it.w)), h = Math.max(40, Math.round(it.h));
    let best = null;
    for (const r of placed) {
      const xs = [r.x - gap - w, r.x + r.w + gap, r.x, r.x + r.w - w, r.x + (r.w - w) / 2];
      const ys = [r.y - gap - h, r.y + r.h + gap, r.y, r.y + r.h - h, r.y + (r.h - h) / 2];
      for (const x of xs) for (const y of ys) {
        const cand = { x: Math.round(x), y: Math.round(y), w, h };
        const k = cost(cand.x, cand.y, w, h);
        if (best && k >= best.k) continue;
        if (placed.some((p) => hit(cand, p, gap - 0.5))) continue;
        best = { ...cand, k };
      }
    }
    const { k, ...rect } = best;
    placed.push(rect);
    rects[it.key] = rect;
  }
  const bounds = placed.reduce((b, r) => ({ x0: Math.min(b.x0, r.x), y0: Math.min(b.y0, r.y), x1: Math.max(b.x1, r.x + r.w), y1: Math.max(b.y1, r.y + r.h) }), { x0: 0, y0: 0, x1: 0, y1: 0 });
  return { rects, box: center, bounds };
}

const MONTHS = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];

/** Il box del giorno: numero, mese, una pillola per carta (nell'ordine della giornata). */
export function dayBox(day, cards) {
  const [, m, d] = String(day).split('-').map(Number);
  const pills = cards.filter((c) => c.type === 'task' || c.type === 'event').map((c) => ({ key: c.id, color: boardColor(c).hex, done: !!c.done, title: c.title }));
  const done = pills.filter((p) => p.done).length;
  return { n: d, month: MONTHS[(m || 1) - 1], pills, done, total: pills.length };
}

/** Tiene la lavagna a portata di dita: almeno `keep` px del contenuto restano sempre sullo schermo. */
export function clampPan({ x, y, s }, bounds, view, keep = 120) {
  const minX = keep - bounds.x1 * s - view.w / 2, maxX = view.w / 2 - keep - bounds.x0 * s;
  const minY = keep - bounds.y1 * s - view.h / 2, maxY = view.h / 2 - keep - bounds.y0 * s;
  return { x: Math.min(maxX, Math.max(minX, x)), y: Math.min(maxY, Math.max(minY, y)), s };
}

/**
 * Il contatore ad arco del box quando c'è un'attività in corso (Figma, frame 19): 5 tratti da sinistra in basso,
 * sopra, fino a destra in basso. Ogni tratto: il percorso e quanto è pieno (0…1) per `pct` da 0 a 100.
 */
export function gaugeSegments(pct, { cx = 100, cy = 100, r = 84, n = 5, from = 200, to = -20, gap = 7 } = {}) {
  const p = Math.max(0, Math.min(100, Number(pct) || 0)) / 100;
  const span = (from - to - gap * (n - 1)) / n;
  const pt = (a) => { const rad = (a * Math.PI) / 180; return `${(cx + r * Math.cos(rad)).toFixed(2)} ${(cy - r * Math.sin(rad)).toFixed(2)}`; };
  const arc = (a0, a1) => `M ${pt(a0)} A ${r} ${r} 0 ${a0 - a1 > 180 ? 1 : 0} 1 ${pt(a1)}`;
  return Array.from({ length: n }, (_, i) => {
    const a0 = from - i * (span + gap), a1 = a0 - span;
    const fill = Math.max(0, Math.min(1, p * n - i));
    return { d: arc(a0, a1), fill, dFill: fill > 0 ? arc(a0, a0 - span * fill) : '' };
  });
}
