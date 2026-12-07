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

/**
 * Misura di una carta: dice qualcosa. Più dura, più è grande (15 min piccola, 2 ore e oltre grande);
 * gli impegni sono più larghi che alti, le attività più quadrate; importante = un gradino in più;
 * conclusa = più piccola. Un po' di varietà per carta, così la lavagna non è una griglia.
 */
export function cardSize(c) {
  const h = hashOf(c?.id || c?.title || '');
  const len = String(c?.title || '').length;
  const min = Math.max(5, Number(c?.minutes) || (c?.start && c?.end ? toMin(c.end) - toMin(c.start) : 30));
  let k = Math.min(1, Math.max(0, Math.log2(min / 15) / 3)); // 15' → 0, 2 h → 1
  if (c?.important) k = Math.min(1, k + 0.25);
  if (c?.done || c?.gone) k = Math.max(0, k - 0.35);
  const event = c?.type === 'event';
  const jitter = (h % 5) * 6;
  let w = 138 + k * 84 + (event ? 28 : 0) + jitter;
  let hh = 112 + k * 62 + ((h >> 3) % 3) * 8 - (event ? 8 : 0);
  w = Math.max(w, Math.min(250, 104 + len * 6.4)); // il titolo deve starci su due righe
  return { w: Math.round(Math.min(250, Math.max(132, w))), h: Math.round(Math.min(184, Math.max(108, hh))) };
}
const toMin = (hm) => { const [a, b] = String(hm).split(':').map(Number); return (a || 0) * 60 + (b || 0); };

const hit = (a, b, gap) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/**
 * Dispone le carte intorno al box (centrato in 0,0).
 * items: [{ key, w, h, near? }] in ordine di importanza; `near` è la chiave della carta che viene prima
 * nella giornata: la carta le si mette accanto, così la giornata si legge come un percorso intorno al box.
 * `prev` ({ [key]: rect }): le carte già sulla lavagna restano dove sono, se il posto è ancora libero
 * (niente salti a ogni aggiornamento); solo le nuove, o quelle che non entrano più, cercano un posto.
 * `prevBox`: la misura del box all'ultima disposizione; se cambia, le carte si allontanano o si avvicinano
 * tutte insieme lungo la loro direzione dal centro (come nel disegno), così la lavagna resta riconoscibile.
 * `aspect` > 1 allarga la lavagna in orizzontale, < 1 la allunga in verticale (telefono).
 */
export function layoutBoard(items, { box = { w: 223, h: 201 }, gap = 14, aspect = 1, prev = null, prevBox = null } = {}) {
  const center = { x: -box.w / 2, y: -box.h / 2, w: box.w, h: box.h };
  const placed = [center];
  const rects = {};
  const free = (r) => !placed.some((p) => hit(r, p, gap - 0.5));
  const sx = Math.sqrt(aspect);
  const mid = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  const dw = prevBox ? box.w - prevBox.w : 0, dh = prevBox ? box.h - prevBox.h : 0;
  // 1. quelle che restano al loro posto (spinte verso l'esterno, o richiamate, se il box ha cambiato misura)
  const todo = [];
  for (const it of items) {
    const w = Math.max(40, Math.round(it.w)), h = Math.max(40, Math.round(it.h));
    const p = prev?.[it.key];
    const r = p ? { x: Math.round(p.x + (p.w - w) / 2), y: Math.round(p.y + (p.h - h) / 2), w, h } : null; // cambia misura dal centro
    if (r && (dw || dh)) { // il box è cresciuto (o tornato piccolo): la carta si sposta lungo la sua direzione dal centro
      const cx = r.x + w / 2, cy = r.y + h / 2, len = Math.hypot(cx, cy) || 1, ux = cx / len, uy = cy / len;
      const amt = Math.abs(ux) * dw / 2 + Math.abs(uy) * dh / 2;
      r.x = Math.round(r.x + ux * amt); r.y = Math.round(r.y + uy * amt);
    }
    if (r && free(r)) { placed.push(r); rects[it.key] = r; } else todo.push({ ...it, w, h });
  }
  // 2. le altre: vicino al box e a chi le precede nella giornata
  for (const it of todo) {
    const { w, h } = it;
    const anchor = it.near && rects[it.near] ? mid(rects[it.near]) : null;
    const cost = (x, y) => {
      const cx = x + w / 2, cy = y + h / 2;
      const c0 = Math.hypot(cx / sx, cy * sx);
      return anchor ? c0 * 0.7 + Math.hypot(cx - anchor.x, cy - anchor.y) * 0.3 : c0;
    };
    let best = null;
    for (const r of placed) {
      const xs = [r.x - gap - w, r.x + r.w + gap, r.x, r.x + r.w - w, r.x + (r.w - w) / 2];
      const ys = [r.y - gap - h, r.y + r.h + gap, r.y, r.y + r.h - h, r.y + (r.h - h) / 2];
      for (const x of xs) for (const y of ys) {
        const cand = { x: Math.round(x), y: Math.round(y), w, h };
        const k = cost(cand.x, cand.y);
        if (best && k >= best.k) continue;
        if (!free(cand)) continue;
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
