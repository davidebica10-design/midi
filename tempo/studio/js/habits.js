// Abitudini: a che ora fai davvero le cose e quanto durano. Si impara solo da ciò che hai fatto qui, si vede e si dimentica.
import { kindWord } from '../../js/learn.js';
import { kindOf } from './plan.js';

export const MIN_SEEN = 3;   // sotto le 3 volte non è un'abitudine
const MIN_ALL = 6;           // per dire «di solito lavori verso le…» su tutto ne servono di più
const KEEP = 120 * 864e5;    // conta solo gli ultimi quattro mesi
const WIN = { mattina: [6 * 60, 12 * 60], pomeriggio: [12 * 60, 18 * 60], sera: [18 * 60, 24 * 60] };
export const WINDOWS = Object.keys(WIN);

const median = (xs) => { const a = [...xs].sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const clock = (m) => (m % 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : String(Math.floor(m / 60)));
const nearHour = (m) => { const r = (Math.round(m / 30) * 30) % 1440; const h = Math.floor(r / 60); return h === 1 ? `verso l’${clock(r)}` : h === 0 && !(r % 60) ? 'verso mezzanotte' : `verso le ${clock(r)}`; };
const inWin = (m, w) => m >= WIN[w][0] && m < WIN[w][1];

/** La parola che distingue un lavoro dall'altro: «mix di vetro» → «mix». */
export const wordOf = (what) => kindWord(what) || '';

/** Le volte che hai fatto una cosa simile: stessa parola, altrimenti stesso tipo di lavoro. */
function seenFor(s, what, kind, now) {
  const fresh = s.sess.filter((x) => x.at > now - KEEP && x.at <= now);
  const w = wordOf(what);
  const sum = (l) => l.reduce((a, x) => a + (x.soft ? 0.5 : 1), 0);
  const byWord = w ? fresh.filter((x) => x.word === w) : [];
  if (sum(byWord) >= MIN_SEEN) return { list: byWord, name: w };
  const byKind = kind && kind !== 'altro' ? fresh.filter((x) => x.kind === kind) : [];
  if (sum(byKind) >= MIN_SEEN) return { list: byKind, name: kind };
  return sum(fresh) >= MIN_ALL ? { list: fresh, name: '' } : null;
}

const midOf = (x) => { const d = new Date(x.at); return d.getHours() * 60 + d.getMinutes() + Math.min(x.min, 180) / 2; };
const bell = (d) => Math.exp(-((d / 75) ** 2) / 2);

/** Quando conviene metterla: { at(metà, durata) → 0…1, why } oppure null se non so niente. Ciò che hai detto tu vale più di ciò che ho visto. */
export function preferOf(s, k, now) {
  if (WIN[k.win]) return { at: (m, len = 0) => (inWin(m - len / 2, k.win) ? 1 : 0), why: `${k.win === 'pomeriggio' ? 'il' : 'la'} ${k.win}, come hai chiesto` };
  const seen = seenFor(s, k.what, k.kind || kindOf(k.what), now);
  if (seen) {
    const mids = seen.list.map((x) => ({ m: midOf(x), w: x.soft ? 0.5 : 1 }));
    const raw = (t) => mids.reduce((a, x) => a + x.w * bell(t - x.m), 0);
    let top = 0;
    let best = 0;
    for (let t = 0; t < 1440; t += 15) { const v = raw(t); if (v > top) { top = v; best = t; } }
    const len = median(seen.list.map((x) => Math.min(x.min, 180)));
    return { at: (t) => (top ? raw(t) / top : 0), why: seen.name ? `di solito «${seen.name}» lo fai ${nearHour(best - len / 2)}` : `di solito lavori ${nearHour(best - len / 2)}` };
  }
  const f = s.day.focus;
  return WIN[f] ? { at: (m, len = 0) => (inWin(m - len / 2, f) ? 1 : 0), why: `${f === 'pomeriggio' ? 'il' : 'la'} ${f} rendi di più, me l’hai detto` } : null;
}

/** Quanto ci metti di solito, in minuti: dalle ultime cose simili finite col cronometro. null se non so. */
export function usualMin(s, what, kind) {
  const ignore = s.learn?.since || 0;
  const done = s.tasks.filter((k) => k.done && k.spent >= 5 && (k.doneAt || 0) > Math.max(ignore, s.learn?.words?.[wordOf(k.what)] || 0)).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const w = wordOf(what);
  const a = w ? done.filter((k) => wordOf(k.what) === w) : [];
  const b = kind !== 'altro' ? done.filter((k) => k.kind === kind) : [];
  const l = a.length >= MIN_SEEN ? a : b.length >= MIN_SEEN ? b : null;
  return l ? Math.max(15, Math.round(median(l.slice(0, 9).map((k) => k.spent)) / 15) * 15) : null;
}

/** Tutto ciò che ho imparato, in parole: una riga per lavoro. */
export function learned(s, now) {
  const words = new Map();
  for (const x of s.sess) if (x.at > now - KEEP && x.word) words.set(x.word, (words.get(x.word) || 0) + 1);
  const rows = [];
  for (const [w, n] of [...words].sort((a, b) => b[1] - a[1]).slice(0, 8)) {
    const p = seenFor(s, w, null, now);
    if (!p || p.name !== w) continue;
    const u = usualMin(s, w, 'altro');
    rows.push({ word: w, n, why: preferOf(s, { what: w, kind: 'altro' }, now).why, min: u });
  }
  return rows;
}
