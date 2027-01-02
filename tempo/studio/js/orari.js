// Gli orari: dove mettere ogni cosa nella giornata. Calcolo puro, senza AI: stessi dati, stesso risultato.
// Prima ciò che scade prima, dentro le ore libere; fra i buchi vince l'ora in cui di solito la fai. Ciò che è già al suo posto non si muove senza motivo.
import { addDays, freeOn, openOn, setOn, queue, leftOf, isMine, subtract, fixedOn } from './plan.js';
import { dateKey } from './util.js';
import { preferOf } from './habits.js';

const STEP = 15;
const REST = 15;      // pausa fra una cosa e l'altra, se c'è spazio
const LONGEST = 180;  // oltre tre ore di fila si spezza
const SHORTEST = 30;

/** → { days: Map giorno → blocchi in ordine, first: Map id → primo blocco, lost: cose che non hanno trovato posto }. Blocco: { id, day, start, end, why, type: 'flex' | 'fixed' | 'week' | 'run' } */
export function schedule(s, now, { days = 14 } = {}) {
  const today = dateKey(now);
  const out = { days: new Map(), first: new Map(), lost: [] };
  const run = s.now && s.tasks.find((k) => k.id === s.now.id && !k.done);
  const dated = queue(s, now).filter((k) => k.id !== run?.id);
  const loose = s.tasks.filter((k) => !k.done && !k.due && k.start == null && k.id !== run?.id && isMine(s, k));
  const left = new Map();
  const todo = [...dated, ...loose].map((k) => { left.set(k.id, Math.max(5, Math.ceil((leftOf(s, k, now) ?? 60) / 5) * 5)); return { k, pref: preferOf(s, k, now), want: said(s, k, today) }; });

  for (let i = 0; i < days; i++) {
    const day = addDays(today, i);
    const blocks = fixedOn(s, day, now);
    const full = setOn(s, day) || 0;
    let cap = Math.round(freeOn(s, day, now));
    let gaps = openOn(s, day, now).map(([a, b]) => [Math.ceil(a / STEP) * STEP, b]);
    if (i === 0 && run) {
      const d = new Date(now);
      const m = d.getHours() * 60 + d.getMinutes();
      const rest = Math.max(5, Math.ceil(leftOf(s, run, now) || 0));
      const from = Math.max(0, m - Math.floor(Math.max(0, (now - s.now.since) / 60000)));
      blocks.push({ id: run.id, day, start: from, end: Math.min(1440, Math.ceil((m + rest) / 5) * 5), type: 'run', why: '' });
      cap -= rest;
      gaps = subtract(gaps, [[0, Math.ceil((m + rest) / STEP) * STEP]]);
    }
    const held = new Map(todo.filter(({ k }) => s.slots[k.id]?.[0] === day && left.get(k.id) > 0).map(({ k }) => [k.id, [s.slots[k.id][1], s.slots[k.id][1] + Math.min(LONGEST, left.get(k.id))]]));
    // prima ciò che hai detto di fare proprio oggi, poi il resto in ordine di scadenza
    for (const { k, pref, want } of [...todo.filter((x) => x.want === day), ...todo.filter((x) => !x.want || x.want < day)]) {
      let need = left.get(k.id);
      // le ore del giorno sono un limite, ma non per ciò che hai detto di fare oggi o che scade oggi: quello si mette comunque, e si vede che è troppo
      const must = want === day || (k.due && k.due <= day);
      for (let part = 0; part < 4 && need > 0 && (must || cap >= Math.min(need, SHORTEST)); part++) {
        const whole = need <= LONGEST + SHORTEST ? need : LONGEST;
        let size = must || whole <= cap ? whole : Math.floor(cap / STEP) * STEP;
        // un pezzetto oggi e il resto domani non aiuta: si spezza solo se il pezzo vale la pena, o se scade subito
        if (size < whole && size < Math.min(90, full) && !(k.due && k.due <= addDays(day, 1))) break;
        if (size < whole && need - size < SHORTEST) size = need - SHORTEST; // mai un avanzo di pochi minuti
        if (size < 5) break;
        const spot = pick(gaps, blocks, size, pref, held, k.id) || (size > SHORTEST ? widest(gaps) : null);
        if (!spot) break;
        const end = Math.min(spot[1], spot[0] + size);
        const b = { id: k.id, day, start: spot[0], end, type: 'flex', why: pref && pref.at((spot[0] + end) / 2, end - spot[0]) > 0.35 ? pref.why : '' };
        blocks.push(b);
        held.delete(k.id);
        need -= b.end - b.start;
        cap -= b.end - b.start;
        gaps = subtract(gaps, [[b.start, b.end]]);
      }
      left.set(k.id, need);
    }
    blocks.sort((a, b) => a.start - b.start || a.end - b.end);
    out.days.set(day, blocks);
    for (const b of blocks) if (!out.first.has(b.id)) out.first.set(b.id, b);
  }
  const last = addDays(today, days - 1);
  out.lost = todo.filter(({ k, want }) => left.get(k.id) > 0 && !(want > last)).map(({ k }) => k); // ciò che hai messo più in là non è perso
  return out;
}

/** Il giorno che hai scelto tu, se l'hai scelto. (In coda `day` è la scadenza.) */
const said = (s, k, today) => { const d = s.tasks.find((x) => x.id === k.id)?.day; return d && d < today ? today : d || null; };

const widest = (gaps) => { const g = [...gaps].sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0]; return g && g[1] - g[0] >= SHORTEST ? g : null; };

/** Il punto migliore in cui entra `size`: abitudine, poi il prima possibile, lasciando una pausa e senza rubare il posto agli altri. */
function pick(gaps, blocks, size, pref, held, id) {
  let best = null;
  for (const [a, b] of gaps) {
    for (let t = a; t + size <= b; t += STEP) {
      let v = (pref ? pref.at(t + size / 2, size) : 0) - t / 2880;
      const mine = held.get(id);
      if (mine && mine[0] === t) v += 3;
      for (const [o, [x, y]] of held) if (o !== id && t < y && x < t + size) { v -= 1.5; break; }
      if (blocks.some((c) => t < c.end + REST && t + size > c.start - REST)) v -= 0.25;
      if (!best || v > best.v + 1e-9) best = { v, t };
    }
  }
  return best && [best.t, best.t + size];
}

/** Cosa c'è già a quell'ora, fra ciò che ha un'ora precisa. null se niente. */
export function clashOf(s, k) {
  if (k.start == null || !k.day) return null;
  const end = k.start + (k.min || 60);
  const b = fixedOn(s, k.day).find((x) => x.id !== k.id && x.start < end && k.start < x.end);
  return b ? (s.tasks.find((x) => x.id === b.id)?.what || s.fixed.find((f) => f.id === b.id)?.title || null) : null;
}

/** Cosa viene adesso: ciò che è in corso, altrimenti il primo blocco da qui in avanti. → { k, b } oppure null */
export function nextOf(s, sch) {
  for (const list of sch.days.values()) { const b = list.find((x) => x.type === 'run'); if (b) return { k: s.tasks.find((x) => x.id === b.id), b }; break; }
  for (const list of sch.days.values()) for (const b of list) { const k = b.type !== 'week' && s.tasks.find((x) => x.id === b.id); if (k) return { k, b }; }
  const k = sch.lost[0] && s.tasks.find((x) => x.id === sch.lost[0].id);
  return k ? { k, b: null } : null;
}

/** Il posto di ogni cosa, da ricordare: così un'aggiunta non rimescola la giornata. */
export const slotsOf = (sch) => Object.fromEntries([...sch.first].filter(([, b]) => b.type === 'flex').map(([id, b]) => [id, [b.day, b.start]]));
