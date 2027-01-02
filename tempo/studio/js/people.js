// Persone e messaggi: chi c'è intorno ai brani, cosa ti chiede un messaggio, cosa hai incollato. Solo calcoli, niente schermo.
import { dateKey } from './util.js';
import { parseChat, dueFrom, isAsk, isPromise } from './chat.js';
import { isMine, kindOf, minutesFrom, nameFrom, TYPICAL } from './plan.js';
import { usualMin } from './habits.js';

export const keyOf = (name) => String(name || '').trim().toLowerCase();
const same = (a, b) => keyOf(a) === keyOf(b);

/** Tutte le persone: artisti dei brani, chi ti deve qualcosa, chi ti ha scritto. Prima chi aspetta una tua mossa. */
export function people(s) {
  const map = new Map();
  const get = (name) => {
    const key = keyOf(name);
    if (!key || isMine(s, { who: name })) return null;
    if (!map.has(key)) map.set(key, { key, name: String(name).trim(), tracks: [], owe: [], wait: [], msgs: [] });
    return map.get(key);
  };
  for (const t of s.tracks) get(t.artist)?.tracks.push(t);
  for (const k of s.tasks) {
    if (k.done) continue;
    if (isMine(s, k)) get(k.per || s.tracks.find((t) => t.id === k.trackId)?.artist)?.owe.push(k);
    else get(k.who)?.wait.push(k);
  }
  for (const m of s.msgs) get(m.who)?.msgs.push(m);
  const due = (k) => k.due || '9999';
  const list = [...map.values()];
  for (const p of list) { p.owe.sort((a, b) => due(a).localeCompare(due(b)) || a.at - b.at); p.wait.sort((a, b) => due(a).localeCompare(due(b)) || a.at - b.at); p.msgs.sort((a, b) => b.at - a.at); p.open = p.msgs.filter((m) => m.state === 'new'); }
  const rank = (p) => (p.open.length ? 0 : p.owe.length ? 1 : p.wait.length ? 2 : 3);
  return list.sort((a, b) => rank(a) - rank(b) || due(a.owe[0] || a.wait[0] || {}).localeCompare(due(b.owe[0] || b.wait[0] || {})) || a.name.localeCompare(b.name));
}

/** Il brano nominato nel testo, se c'è. */
export const titleIn = (s, text) => { const has = mentions(text); return s.tracks.find(has) || null; };
const flat = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const mentions = (text) => { const l = ` ${flat(text)} `; return (t) => flat(t.title).length > 1 && l.includes(` ${flat(t.title)} `); };

/** Di che brano parla: il titolo nel testo, altrimenti il brano più recente di quella persona. */
export function trackFor(s, who, text) {
  const has = mentions(text);
  const own = s.tracks.filter((t) => same(t.artist, who));
  return own.find(has) || s.tracks.find(has) || [...own].sort((a, b) => b.createdAt - a.createdAt)[0] || null;
}

const HELLO = /^(?:(?:ciao|ehi|hey|ei|oh|we|wei|yo|buongiorno|buonasera|salve|senti|allora|raga|bro|fra|zio)(?![\p{L}])[\s,!.]*)+/iu;
const ASKING = /^(?:(?:mi|ci)\s+(?:serve|servono|servirebbe)|riesci(?:\s+a)?|riusciamo\s+a|puoi|potresti|ce la fai\s+a|per favore|quando riesci)(?![\p{L}])[\s,]*/iu;

/** Il cuore del messaggio: la frase che chiede, senza saluti, durata e data. */
export function whatOf(text, due, me = '') {
  const parts = String(text || '').split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean);
  let t = parts.find((x) => isAsk(x) || isPromise(x)) || parts.find((x) => dueFrom(x, Date.now())) || parts.join(' ');
  t = t.replace(HELLO, '');
  if (me && t.toLowerCase().startsWith(keyOf(me)) && !/^\p{L}/u.test(t.slice(me.trim().length))) t = t.slice(me.trim().length).replace(/^[\s,!.:]+/, '');
  t = t.replace(HELLO, '').replace(ASKING, '');
  t = t.replace(/^(?:(?:mi|ci)\s+(mand|gir|pass|invi)i|(mand|gir|pass|invi)a(?:mi|ci))(?=\s)/iu, (x, a, b) => `${(a || b).toLowerCase()}are`);
  t = t.replace(/^(\p{L}+[aei]r)(?:mi|ci|ti)(?=\s)/u, '$1e'); // «mandarmi il mix» → «mandare il mix»
  return nameFrom(t, due).replace(/[\s?!.,;:]+$/, '').slice(0, 140) || String(text || '').trim().slice(0, 140);
}

/** Un messaggio → la proposta: { type: 'ask' | 'promise' | 'note', what, due, past, min, guess, kind, trackId }. Decidi sempre tu. */
export function askFrom(s, m, now = Date.now()) {
  const said = dueFrom(m.text, m.at);
  const past = !!said && said < dateKey(now);
  const due = past ? null : said;
  const what = whatOf(m.text, said, s.me?.name);
  const kind = kindOf(what);
  const min = minutesFrom(m.text);
  // «ti mando le voci domani»: tocca a chi scrive, non a te
  const type = isPromise(m.text) && !isAsk(m.text) ? 'promise' : isAsk(m.text) || said ? 'ask' : 'note';
  const track = (m.trackId && s.tracks.find((t) => t.id === m.trackId)) || trackFor(s, m.who, m.text);
  return { type, what, due, said, past, min: min || usualMin(s, what, kind) || TYPICAL[kind], guess: !min, kind, trackId: track?.id || null };
}

/** Testo incollato → [{ who, text, at }]. Le righe copiate da WhatsApp portano nome e ora; messaggi vicini della stessa persona diventano uno solo. */
export function readPaste(text, { me = '', who = '', now = Date.now(), max = 12 } = {}) {
  const rows = parseChat(text);
  if (!rows.length) { const t = String(text || '').trim(); return t ? [{ who: who.trim(), text: t.slice(0, 1000), at: now }] : []; }
  const out = [];
  let last = '';
  for (const r of rows) {
    const p = out[out.length - 1];
    if (!same(r.who, me)) {
      if (p && last === keyOf(r.who) && r.at - p.end < 10 * 60000) { p.text += `\n${r.text}`; p.end = r.at; } else out.push({ who: r.who, text: r.text, at: Math.min(r.at, now), end: r.at });
    }
    last = keyOf(r.who);
  }
  return out.slice(-max).map(({ who: w, text: t, at }) => ({ who: w, text: t.slice(0, 1000), at }));
}
