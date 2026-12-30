// «Ci sta?»: quanto tempo libero c'è e se ciò che hai promesso ci sta. Solo calcoli, niente schermo e niente AI.
// Regola: chi scade prima passa prima. Margine = ore libere fino a quel giorno − tutto il lavoro promesso entro quel giorno.
import { dateKey, pad2 } from './util.js';

export const KINDS = ['beat', 'voci', 'mix', 'master', 'consegna', 'altro'];
/** Durata proposta quando non la dici: un punto di partenza, l'app la mostra come stima sua. */
export const TYPICAL = { beat: 180, voci: 120, mix: 180, master: 120, consegna: 60, altro: 60 };
export const DAY_MAX = 16 * 60;

export const addDays = (key, n) => { const [y, m, d] = key.split('-').map(Number); return dateKey(new Date(y, m - 1, d + n).getTime()); };
export const dowOf = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d).getDay(); };
const midnightMin = (now) => { const d = new Date(now); return 1440 - d.getHours() * 60 - d.getMinutes(); };

/** Tocca a te? Senza nome, «io», «tu» o il tuo nome nelle impostazioni. */
export function isMine(s, k) {
  const w = (k.who || '').trim().toLowerCase();
  return !w || w === 'io' || w === 'tu' || w === (s.me?.name || '').trim().toLowerCase();
}

/** Che lavoro è, dalle parole. Serve solo a scegliere la forma e la durata tipica. */
export function kindOf(text) {
  const t = String(text || '').toLowerCase();
  const has = (re) => new RegExp(`(?<![\\p{L}])(?:${re})(?![\\p{L}])`, 'u').test(t);
  if (has('master|mastering|masterizz\\p{L}*')) return 'master';
  if (has('stem|stems|consegn\\p{L}*|export|esport\\p{L}*|bounce|mand\\p{L}*|invi\\p{L}*|strumentale')) return 'consegna';
  if (has('mix|mixare|mixaggio|livelli|eq|alz\\p{L}*|abbass\\p{L}*|modifiche')) return 'mix';
  if (has('voc[ei]|topline|doppi[ae]|cor[oi]|take|registr\\p{L}*|rec|autotune|strofa|ritornello')) return 'voci';
  if (has('beat|drum\\p{L}*|batteria|basso|808|sample|melodia|accordi|arrangi\\p{L}*|produ\\p{L}*')) return 'beat';
  return 'altro';
}

/** «3 h», «2 ore e mezza», «90 min», «mezz'ora» → minuti, oppure null. */
export function minutesFrom(text) {
  const t = String(text || '').toLowerCase().replace(/[’`´]/g, "'");
  if (/mezz'?\s?ora/.test(t) && !/ore? e mezz/.test(t)) return 30;
  const h = t.match(/(?<![\p{L}\d.,/])(\d{1,2}(?:[.,]\d)?|un'?|una|due|tre|quattro|cinque|sei|sette|otto)\s*(?:h|or[ae])(?![\p{L}])(?:\s*(\d{2})(?!\d))?(\s*e\s*mezz[ao])?/u);
  if (h) {
    const n = { un: 1, "un'": 1, una: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8 }[h[1]] ?? parseFloat(h[1].replace(',', '.'));
    const m = Math.round(n * 60) + (h[2] ? Math.min(59, +h[2]) : 0) + (h[3] ? 30 : 0);
    return m > 0 ? m : null;
  }
  const m = t.match(/(?<![\p{L}\d.,/])(\d{1,3})\s*(?:min|minut[oi]|')(?![\p{L}])/u);
  return m && +m[1] > 0 ? +m[1] : null;
}

/** «mix vetro 3 ore entro venerdì» → «mix vetro»: durata e data hanno il loro posto, nel nome mentirebbero appena le sposti. */
export function nameFrom(text, due = null) {
  const dow = '(luned[iì]|marted[iì]|mercoled[iì]|gioved[iì]|venerd[iì]|sabato|domenica)';
  const num = due ? String(+due.slice(8)) : null;
  // il numero e la data attaccati al giorno («venerdì 8 gennaio») se ne vanno con lui
  const src = String(text || '').replace(new RegExp(`${dow},?\\s+(?=\\d{1,2}(?:[/.]\\d|\\s+(?:gen|feb|mar|apr|mag|giu|lug|ago|set|ott|nov|dic)))`, 'giu'), 'il ').replace(num ? new RegExp(`${dow},?\\s+0?${num}(?![\\d.,:/])`, 'giu') : /$^/, '$1');
  const n = "(?:\\d{1,2}(?:[.,]\\d)?|un['’]?|una|due|tre|quattro|cinque|sei|sette|otto)";
  const day = '(?:oggi|stasera|domani|dopodomani|luned[iì]|marted[iì]|mercoled[iì]|gioved[iì]|venerd[iì]|sabato|domenica|(?<=(?:entro|per|il)\\s+)\\d{1,2}[/.]\\d{1,2}(?:[/.]\\d{2,4})?|\\d{1,2}\\s+(?:gen|feb|mar|apr|mag|giu|lug|ago|set|ott|nov|dic)\\p{L}*|fine settimana|weekend)';
  const out = src
    .replace(new RegExp(`(?<![\\p{L}\\d.,/])(?:in\\s+|circa\\s+)?(?:${n}\\s*(?:h|or[ae])(?:\\s*\\d{2}(?!\\d))?(?:\\s*e\\s*mezz[ao])?|mezz['’]?\\s?ora|\\d{1,3}\\s*(?:minut[oi]|min))(?![\\p{L}\\d])`, 'giu'), ' ')
    .replace(new RegExp(`(?<![\\p{L}\\d.,/])(?:(?:entro|per)\\s+)?(?:(?:il|la|sera)\\s+)?${day}(?![\\p{L}\\d])`, 'giu'), ' ')
    .replace(/\s+/g, ' ').replace(/\s+([,.;:])/g, '$1').replace(/^[\s,.;:]+|[\s,;:]+$/g, '').replace(/\s+(?:entro|per|il)$/i, '').trim();
  return /\p{L}/u.test(out) ? out : String(text || '').trim();
}

/** 180 → «3 h», 90 → «1 h 30», 20 → «20 min» */
export function fmtMin(min) {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${pad2(m % 60)}` : `${m / 60} h`;
}

// ---- il tempo che corre
export const runningMin = (s, now) => (s.now ? Math.max(0, (now - s.now.since) / 60000) : 0);
export const spentOf = (s, k, now) => (k.spent || 0) + (s.now?.id === k.id ? runningMin(s, now) : 0);
/** Minuti che mancano. null se non c'è una stima. */
export const leftOf = (s, k, now) => (k.min == null ? null : Math.max(0, k.min - spentOf(s, k, now)));

/** Minuti lavorati oggi, compresi quelli in corso. */
export function workedToday(s, now) {
  const saved = s.work?.day === dateKey(now) ? s.work.min : 0;
  return saved + Math.min(runningMin(s, now), 1440 - midnightMin(now));
}

/** Le ore che hai detto di avere quel giorno, senza guardare l'orologio. */
export const setOn = (s, key) => s.hours.days[key] ?? s.hours.week[dowOf(key)];

/** Minuti davvero liberi: oggi tolgo ciò che hai già lavorato e non vado oltre la mezzanotte. */
export function freeOn(s, key, now) {
  const base = setOn(s, key);
  if (key !== dateKey(now)) return base;
  return Math.max(0, Math.min(base - workedToday(s, now), midnightMin(now)));
}

// ---- ci sta?
const byDue = (a, b) => a.day.localeCompare(b.day) || (a.ord || 0) - (b.ord || 0) || (a.at || 0) - (b.at || 0);
export const NEW = '+';

/** Le mie cose aperte con una data, in ordine. `over` prova una modifica: { id: { due, min } }, con NEW per una cosa che non c'è ancora. */
export function queue(s, now, over = {}) {
  const today = dateKey(now);
  const list = s.tasks.filter((k) => !k.done && isMine(s, over[k.id] ? { ...k, ...over[k.id] } : k)).map((k) => ({ ...k, ...over[k.id] }));
  if (over[NEW]) list.push({ id: NEW, at: Infinity, spent: 0, ...over[NEW] });
  return list.filter((k) => k.due).map((k) => ({ ...k, day: k.due < today ? today : k.due })).sort(byDue);
}

/** id → { margin, load, free } in minuti, solo per le cose con data e stima. */
export function check(s, now, over = {}) {
  const out = new Map();
  let day = dateKey(now);
  let free = freeOn(s, day, now);
  let load = 0;
  for (const k of queue(s, now, over)) {
    const left = leftOf(s, k, now);
    if (left == null) continue;
    for (let i = 0; day < k.day && i < 1500; i++) { day = addDays(day, 1); free += freeOn(s, day, now); }
    load += left;
    out.set(k.id, { margin: free - load, load, free });
  }
  return out;
}

/** 'no' = manca tempo · 'pelo' = meno di mezz'ora di margine · 'si' */
export const verdict = (r) => (!r ? null : r.margin < -0.5 ? 'no' : r.margin < 30 ? 'pelo' : 'si');
export const missing = (r) => Math.max(5, Math.ceil(-r.margin / 5) * 5);
export function verdictText(r) {
  const v = verdict(r);
  if (!v) return 'senza stima';
  if (v !== 'no') return v === 'si' ? 'ci sta' : 'al pelo';
  const m = missing(r);
  return `${m === 60 || m === 1 ? 'manca' : 'mancano'} ${fmtMin(m)}`;
}

/** Le altre cose che con questa modifica non ci stanno più, o peggiorano. */
export const hurt = (before, after, id) => [...after].filter(([k, r]) => k !== id && verdict(r) === 'no' && (!before.has(k) || r.margin < before.get(k).margin - 0.5)).map(([k]) => k);

export const late = (s, now) => { const c = check(s, now); return queue(s, now).filter((k) => verdict(c.get(k.id)) === 'no').map((k) => ({ task: k, r: c.get(k.id) })); };

/** Il primo giorno in cui `task` ci sta senza mandare fuori altro. */
export function firstFit(s, task, now, { days = 60 } = {}) {
  const id = task.id || NEW;
  const today = dateKey(now);
  const before = s.tasks.some((k) => k.id === id) ? check(s, now) : check(s, now, {});
  for (let i = 0; i < days; i++) {
    const due = addDays(today, i);
    const after = check(s, now, { [id]: { who: task.who, min: task.min, due } });
    if (verdict(after.get(id)) !== 'no' && !hurt(before, after, id).length) return due;
  }
  return null;
}

/** Fra le cose che non ci stanno e quelle che le schiacciano: lo spostamento, uno solo, che ne sistema di più. */
export function bestMove(s, now, { days = 30 } = {}) {
  const before = check(s, now);
  const count = (c) => [...c.values()].filter((r) => verdict(r) === 'no').length;
  const n = count(before);
  if (!n) return null;
  let best = null;
  for (const k of queue(s, now)) {
    if (k.min == null) continue;
    for (let i = 1; i <= days; i++) {
      const due = addDays(k.day, i);
      const after = check(s, now, { [k.id]: { due } });
      if (verdict(after.get(k.id)) === 'no' || hurt(before, after, k.id).length) continue;
      const fixed = n - count(after);
      if (fixed > 0 && (!best || fixed > best.fixed || (fixed === best.fixed && i < best.shift))) best = { id: k.id, due, fixed, total: n, shift: i };
    }
  }
  return best;
}

/** Le cose aperte divise per vicinanza. Quella in corso resta fuori: sta al centro. */
export function zones(s, now) {
  const today = dateKey(now);
  const z = { oggi: [], domani: [], settimana: [], dopo: [], senza: [], altri: [] };
  const open = s.tasks.filter((k) => !k.done && k.id !== s.now?.id);
  for (const k of queue(s, now)) if (k.id !== s.now?.id) z[k.day === today ? 'oggi' : k.day === addDays(today, 1) ? 'domani' : k.day <= addDays(today, 7) ? 'settimana' : 'dopo'].push(k);
  for (const k of open) if (isMine(s, k) && !k.due) z.senza.push(k);
  z.altri = open.filter((k) => !isMine(s, k)).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.at - b.at);
  return z;
}

/** Cosa proporre al centro quando niente è in corso: la prima in coda, poi le cose senza data. */
export const nextUp = (s, now) => queue(s, now)[0] || s.tasks.find((k) => !k.done && !k.due && isMine(s, k)) || null;
