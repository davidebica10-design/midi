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
 * Misura di una carta: larghe 232, come le carte che galleggiano sulla scrivania. Le attività lunghe
 * (da 40 minuti) o con foto hanno sotto la testata il riquadro colorato con l'ora grande (220 di altezza);
 * le brevi sono solo la testata (108). Un titolo lungo aggiunge una riga; due ore e oltre, o importante,
 * un po' più grande.
 */
export function cardSize(c) {
  const min = Math.max(5, Number(c?.minutes) || (c?.start && c?.end ? toMin(c.end) - toMin(c.start) : 30));
  const big = min >= 120 || !!c?.important;
  const panel = !c?.done && (!!c?.image || min >= 40); // fatta: diventa una conferma sottile, come una notifica
  const twoLines = String(c?.title || '').length > (big ? 18 : 16);
  const w = big ? 248 : 232;
  const h = (panel ? (big ? 236 : 216) : 104) + (twoLines ? 20 : 0);
  return { w, h, panel };
}

/** Il mazzo (Figma 36-928): le carte da fare di uno stesso progetto, se sono almeno due, stanno impilate. */
export function decksOf(cards, isGone = () => false) {
  const by = new Map();
  for (const c of cards) {
    if ((c.type !== 'task' && c.type !== 'event') || !c.project?.id || isGone(c)) continue;
    if (!by.has(c.project.id)) by.set(c.project.id, []);
    by.get(c.project.id).push(c);
  }
  return [...by.entries()].filter(([, list]) => list.length >= 2).map(([id, list]) => ({ id, project: list[0].project, cards: list }));
}

/** Le iniziali per l'avatar del mazzo: «Beat session CYA» → «BS», «CYA» → «CY». */
export function initials(name) {
  const w = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return '·';
  return (w.length === 1 ? w[0].slice(0, 2) : w[0][0] + w[1][0]).toUpperCase();
}
const toMin = (hm) => { const [a, b] = String(hm).split(':').map(Number); return (a || 0) * 60 + (b || 0); };

const hit = (a, b, gap) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/**
 * Dispone le carte intorno al box (centrato in 0,0).
 * items: [{ key, w, h, near? }] in ordine di importanza; `near` è la chiave della carta che viene prima
 * nella giornata: la carta le si mette accanto, così la giornata si legge come un percorso intorno al box.
 * `prev` ({ [key]: rect }): le carte già sulla lavagna restano dove sono, se il posto è ancora libero
 * (niente salti a ogni aggiornamento); solo le nuove, o quelle che non entrano più, cercano un posto.
 * `pinned` ({ [key]: {x, y} }): le carte che hai spostato a mano; vengono prima di tutto, le altre si scansano.
 * `prevBox`: la misura del box all'ultima disposizione; se cambia, le carte si allontanano o si avvicinano
 * tutte insieme lungo la loro direzione dal centro (come nel disegno), così la lavagna resta riconoscibile.
 * `aspect` > 1 allarga la lavagna in orizzontale, < 1 la allunga in verticale (telefono).
 */
export function layoutBoard(items, { box = { w: 223, h: 201 }, gap = 14, aspect = 1, prev = null, prevBox = null, pinned = null } = {}) {
  const center = { x: -box.w / 2, y: -box.h / 2, w: box.w, h: box.h };
  const placed = [center];
  const rects = {};
  const free = (r) => !placed.some((p) => hit(r, p, gap - 0.5));
  const sx = Math.sqrt(aspect);
  const mid = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  const dw = prevBox ? box.w - prevBox.w : 0, dh = prevBox ? box.h - prevBox.h : 0;
  // 0. quelle che hai messo tu: restano lì (se finiscono sul box, ne escono dal lato più vicino)
  const todo = [];
  const rest = [];
  for (const it of items) {
    const pin = pinned?.[it.key];
    if (!pin || !Number.isFinite(pin.x) || !Number.isFinite(pin.y)) { rest.push(it); continue; }
    const w = Math.max(40, Math.round(it.w)), h = Math.max(40, Math.round(it.h));
    const r = { x: Math.round(pin.x), y: Math.round(pin.y), w, h };
    if (hit(r, center, gap - 0.5)) {
      const out = [center.x - gap - w - r.x, center.x + center.w + gap - r.x, center.y - gap - h - r.y, center.y + center.h + gap - r.y];
      const k = out.map(Math.abs).indexOf(Math.min(...out.map(Math.abs)));
      if (k < 2) r.x += out[k]; else r.y += out[k];
    }
    if (free(r)) { placed.push(r); rects[it.key] = r; } else todo.push({ ...it, w, h });
  }
  // 1. quelle che restano al loro posto (spinte verso l'esterno, o richiamate, se il box ha cambiato misura)
  for (const it of rest) {
    const w = Math.max(40, Math.round(it.w)), h = Math.max(40, Math.round(it.h));
    const p = prev?.[it.key];
    const r = p ? { x: Math.round(p.x + (p.w - w) / 2), y: Math.round(p.y + (p.h - h) / 2), w, h } : null; // cambia misura dal centro
    if (r && (dw || dh)) { // il box è cresciuto (o tornato piccolo): la carta si sposta lungo la sua direzione dal centro
      const cx = r.x + w / 2, cy = r.y + h / 2, len = Math.hypot(cx, cy) || 1, ux = cx / len, uy = cy / len;
      const amt = Math.abs(ux) * dw / 2 + Math.abs(uy) * dh / 2;
      r.x = Math.round(r.x + ux * amt); r.y = Math.round(r.y + uy * amt);
    }
    if (r && !free(r)) { // il posto è occupato (una vicina è cresciuta, o il box): si scosta verso l'esterno, senza saltare dall'altra parte
      const cx = r.x + w / 2, cy = r.y + h / 2, len = Math.hypot(cx, cy) || 1, ux = cx / len, uy = cy / len;
      for (let d = 12; d <= 480; d += 12) {
        const t = { ...r, x: Math.round(r.x + ux * d), y: Math.round(r.y + uy * d) };
        if (free(t)) { r.x = t.x; r.y = t.y; break; }
      }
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

const hm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.round(m) % 60).padStart(2, '0')}`;

/**
 * Quanto è avanti l'attività in corso, per l'arco del box (non le carte di oggi).
 * - timer partito: il tempo del timer (minuti che restano su quelli scelti);
 * - dentro la sua fascia di oggi: quanto della fascia è passato;
 * - fuori dalla fascia (prima, dopo) o senza fascia: i minuti già fatti su quelli previsti.
 * `focus` = { phase, paused, elapsed, total } (ms, da focusView); `win` = { start, end } in minuti del giorno;
 * `spent` e `duration` in minuti. Esce { pct 0–100, big, unit, when }: il numero grande, la riga sotto, la fascia.
 */
export function taskProgress({ focus = null, win = null, now = 0, spent = 0, duration = 0 } = {}) {
  const clamp = (x) => Math.max(0, Math.min(100, Math.round(Number(x) || 0)));
  const hasWin = !!win && win.end > win.start;
  const inWin = hasWin && win.start <= now && now < win.end;
  const when = !hasWin ? '' : now < win.start ? `fuori fascia: è alle ${hm(win.start)}` : now >= win.end ? `fuori fascia: finiva alle ${hm(win.end)}` : `fino alle ${hm(win.end)}`;
  if (focus && (focus.phase === 'work' || focus.phase === 'break') && focus.total > 0) {
    const tot = Math.round(focus.total / 60000), left = Math.max(0, Math.ceil((focus.total - focus.elapsed) / 60000));
    const unit = focus.paused ? 'in pausa' : focus.phase === 'break' ? `min di pausa su ${tot}` : `min su ${tot}`;
    return { pct: clamp((focus.elapsed / focus.total) * 100), big: String(left), unit, when };
  }
  if (focus && focus.phase === 'done') return { pct: 100, big: '100%', unit: 'timer finito', when };
  if (inWin) {
    const pct = clamp(((now - win.start) / (win.end - win.start)) * 100);
    return { pct, big: `${pct}%`, unit: 'del tempo previsto', when };
  }
  const d = Math.max(0, Number(duration) || 0), sp = Math.max(0, Number(spent) || 0);
  const pct = d ? clamp((sp / d) * 100) : 0;
  return { pct, big: `${pct}%`, unit: d ? `fatto, ${Math.round(Math.min(sp, d))} di ${d} min` : 'da iniziare', when };
}
