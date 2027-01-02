// Dici cosa devi fare, a voce o scrivendo: qui le parole diventano cose precise. Il testo lo legge il parser di Tempo, che funziona anche senza rete.
// Niente si applica da solo: prima vedi cosa ho capito e dove lo metto.
import { localParse } from '../../js/parse.js';
import { parseHM, fmtMin as clock } from '../../js/scheduler.js';
import { dateKey } from './util.js';
import { KINDS, TYPICAL, kindOf, addDays } from './plan.js';
import { usualMin, WINDOWS } from './habits.js';
import { people, keyOf, titleIn } from './people.js';
import { addTask, updateTask, deleteTask, toggleTask, setHours, addFixed, setDay } from './store.js';

const HOURS = { una: 13, due: 14, tre: 15, quattro: 16, cinque: 17, sei: 18, sette: 19, otto: 20, nove: 9, dieci: 10, undici: 11, dodici: 12, mezzogiorno: 12 };
/** Il parlato ha riempitivi e ore a parole: «ehm, verso le tre» → «alle 15». */
export function spoken(text) {
  return String(text || '').replace(/[’`´]/g, "'")
    .replace(/(?<!\p{L})(?:e+hm+|m+h+|uhm+|eee+|cioè|diciamo|praticamente|insomma|tipo che)(?!\p{L})[,\s]*/giu, ' ')
    .replace(/^\s*(?:(?:allora|ok|okay|ciao|senti|dunque|niente)(?!\p{L})[,\s]*)+/iu, '')
    .replace(/(?<!\p{L})(?:verso|attorno|intorno)\s+(?:al)?l(e|')\s*/giu, (m, x) => (x === "'" ? "all'" : 'alle '))
    .replace(/(?<!\p{L})(alle|dalle|le)\s+(due|tre|quattro|cinque|sei|sette|otto|nove|dieci|undici|dodici)(?!\p{L})(\s+e\s+mezz[ao])?(\s+d(?:i|el)\s+mattin[ao])?/giu, (m, p, n, half, am) => { const h = HOURS[n.toLowerCase()]; return p.toLowerCase() === 'le' && !half ? m : `${p} ${am && h > 12 ? h - 12 : h}${half ? ':30' : ''}${am || ''}`; })
    .replace(/(?<!\p{L})all'una(?!\p{L})(\s+e\s+mezz[ao])?/giu, (m, half) => `alle 13${half ? ':30' : ''}`)
    .replace(/(?<!\p{L})a\s+mezzogiorno(?!\p{L})/giu, 'alle 12')
    .replace(/(?<!\p{L})che\s+mi\s+(?:porta\s+via|prende)(?!\p{L})/giu, ', ci metto')
    .replace(/(?<!\p{L})un\s+paio\s+d(?:'|i\s+)ore(?!\p{L})/giu, '2 ore')
    // «entro giovedì alle 18» è una scadenza, non un appuntamento alle 18
    .replace(/(?<!\p{L})(entro\s+(?:(?:il|la)\s+)?(?:oggi|stasera|domani|dopodomani|luned[iì]|marted[iì]|mercoled[iì]|gioved[iì]|venerd[iì]|sabato|domenica|\d{1,2})(?:\s+(?:sera|mattina|pomeriggio))?)\s+alle\s+\d{1,2}(?:[:.]\d{2})?/giu, '$1')
    .replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim();
}

const NOT_NAMES = /^(?:io|lui|lei|loro|noi|voi|che|chi|non|si|mi|e|poi|già|qualcuno|nessuno|domani|oggi)$/iu;
/** «Marco mi ha chiesto il logo entro venerdì»: l'impegno è tuo, la persona è Marco. → { text, asked: [{ name, head }] } */
function whoAsked(text) {
  const asked = [];
  const out = text.replace(/(^|[,.;]\s*|(?<!\p{L})(?:e|poi)\s+)(?:(?:il|la)\s+|l')?(\p{L}{2,}(?:\s\p{Lu}\p{L}+)?)\s+(?:mi\s+(?:ha\s+)?(?:chiesto|chiede)|vuole|ha\s+bisogno|aspetta\s+da\s+me)\s+(?:di\s+|d'|del(?:la|lo|l')?\s*)?/giu, (m, pre, name, at) => {
    if (NOT_NAMES.test(name)) return m;
    const head = text.slice(at + m.length).match(/^(?:(?:il|lo|la|i|gli|le|un|una|uno)\s+|l')?(\p{L}{3,})/iu)?.[1];
    if (!head) return m;
    asked.push({ name, head: head.toLowerCase() });
    return pre || '';
  });
  return { text: out, asked };
}

const adapt = (s) => ({
  items: s.tasks.filter((k) => !k.done).map((k) => ({ id: k.id, title: k.what, kind: k.start != null ? 'event' : 'task', status: s.now?.id === k.id ? 'doing' : 'todo', priority: 2, duration: k.min || 60, spent: k.spent || 0, date: k.day || null, deadline: k.due, start: k.start, createdAt: k.at })),
  recurring: s.fixed.map((f) => ({ id: f.id, title: f.title, weekdays: f.wd, start: f.start, end: f.end })),
  projects: [], goals: [], memory: [], log: [], anchors: {}, prefs: { dayStart: s.day.from, dayEnd: s.day.to, offDays: [], availability: {} },
});
const low = (t) => { const x = String(t || '').trim(); return /^\p{Lu}\p{Ll}/u.test(x) || /^\p{Lu}\s/u.test(x) ? x[0].toLowerCase() + x.slice(1) : x; };

/** Testo → { acts, miss }. Ogni atto è una cosa sola: add, edit, done, drop, fixed, day, hours. */
export function understand(s, text, now = Date.now()) {
  const { text: src, asked } = whoAsked(spoken(text));
  const acts = [];
  const miss = [];
  if (!src) return { acts, miss };
  const today = dateKey(now);
  const d = new Date(now);
  const gone = (start) => start != null && start <= d.getHours() * 60 + d.getMinutes() && !/(?<!\p{L})(?:oggi|stamattina|stasera|stamani)(?!\p{L})/iu.test(src);
  let r = null;
  try { r = localParse(src, adapt(s), now); } catch { r = null; }
  const names = people(s).map((p) => p.name);
  const hit = (t) => names.find((n) => n.length > 1 && ` ${t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `.includes(` ${keyOf(n).replace(/[^\p{L}\p{N}]+/gu, ' ')} `));
  const task = (id) => s.tasks.find((k) => k.id === id);
  for (const o of r?.ops || []) {
    if (o.action === 'remember' || o.action === 'plan_goal') continue;
    const start = parseHM(o.start_time);
    const end = parseHM(o.end_time);
    if (o.action === 'add' || o.action === 'set_goal') {
      const what = low(o.title);
      if (!what) continue;
      const kind = kindOf(what);
      const fixed = start != null;
      // «alle 9» detto alle dieci vuol dire domani
      const day = fixed && (!o.date || o.date === today) ? (gone(start) ? addDays(today, 1) : today) : o.date || null;
      const said = o.duration_min || (fixed && end > start ? end - start : null);
      const usual = said ? null : usualMin(s, what, kind);
      const track = titleIn(s, what);
      acts.push({ do: 'add', what, kind: KINDS.includes(kind) ? kind : 'altro', day, due: o.deadline || day, start: fixed ? start : null,
        min: said || usual || (o.action === 'set_goal' ? null : TYPICAL[kind]), guess: !said, usual: !!usual, win: WINDOWS.includes(o.window) ? o.window : null, trackId: track?.id || null, per: asked.find((a) => what.toLowerCase().split(/[^\p{L}]+/u).includes(a.head))?.name || hit(what) || '' });
    } else if ((o.action === 'move' || o.action === 'update') && task(o.id)) {
      const k = task(o.id);
      const f = {};
      if (o.date) { f.day = o.date; if (!k.due || k.due < o.date) f.due = o.date; }
      if (o.deadline) { f.due = o.deadline; if (k.day > o.deadline && !o.date) f.day = k.start == null ? null : o.deadline; }
      if (start != null) { f.start = start; f.day = o.date || (k.day >= today ? k.day : null) || (k.due >= today ? k.due : today); if (!o.date && f.day === today && gone(start)) f.day = addDays(today, 1); if (!k.due || k.due < f.day) f.due = f.day; }
      if (o.duration_min) { f.min = o.duration_min; f.guess = false; }
      if (WINDOWS.includes(o.window)) f.win = o.window;
      if (Object.keys(f).length) acts.push({ do: 'edit', id: k.id, what: k.what, f }); else miss.push(`«${k.what}»: non ho capito cosa cambiare`);
    } else if (o.action === 'complete' && task(o.id)) acts.push({ do: 'done', id: o.id, what: task(o.id).what });
    else if (o.action === 'delete' && task(o.id)) acts.push({ do: 'drop', id: o.id, what: task(o.id).what });
    else if (o.action === 'add_recurring' && start != null && o.weekdays?.length) { if (end === 1439 && !/23[:.]59|mezzanotte/i.test(src)) miss.push(`«${low(o.title)}» passa la mezzanotte: per ora lo tengo solo fino a mezzanotte.`); acts.push({ do: 'fixed', title: low(o.title), wd: o.weekdays, start, end: end > start ? end : Math.min(1440, start + 60) }); }
    else if (o.action === 'set_pref' && o.pref_key === 'day_start' && parseHM(o.pref_value) != null) acts.push({ do: 'day', f: { from: parseHM(o.pref_value) } });
    else if (o.action === 'set_pref' && o.pref_key === 'day_end' && parseHM(o.pref_value) != null) acts.push({ do: 'day', f: { to: o.pref_value === '23:59' ? 1440 : parseHM(o.pref_value) } });
    else if (o.action === 'set_pref' && o.pref_key === 'focus_window' && WINDOWS.includes(o.pref_value)) acts.push({ do: 'day', f: { focus: o.pref_value } });
    else if (o.action === 'set_pref' && o.pref_key === 'off_days') acts.push({ do: 'hours', wd: [...new Set((String(o.pref_value).match(/[0-6]/g) || []).map(Number))], min: 0 });
    else if (o.action === 'set_availability' && o.date && end > start) acts.push({ do: 'hours', date: o.date, min: end - start });
    else miss.push('una parte non la so ancora fare');
  }
  if (!acts.length && !miss.length) miss.push('non ho capito. prova con «domani mix 3 ore» o «giovedì alle 15 dentista».');
  return { acts, miss: [...new Set(miss)] };
}

/** Applica ciò che hai confermato. Restituisce gli id toccati, nello stesso ordine degli atti. */
export function applyActs(s, acts, now = Date.now()) {
  return acts.map((a) => {
    if (a.do === 'add') return addTask(s, a.trackId, { who: s.me.name || 'io', what: a.what, due: a.due, day: a.day, start: a.start, min: a.min, guess: a.guess, kind: a.kind, win: a.win, per: a.per, source: 'voce' }, now)?.id || null;
    if (a.do === 'edit') return updateTask(s, a.id, a.f, now)?.id || null;
    if (a.do === 'done') { const k = s.tasks.find((x) => x.id === a.id); if (k && !k.done) toggleTask(s, a.id, now); return a.id; }
    if (a.do === 'drop') { deleteTask(s, a.id); return null; }
    if (a.do === 'fixed') { addFixed(s, a); return null; }
    if (a.do === 'day') { setDay(s, a.f); return null; }
    if (a.do === 'hours') { if (a.date) setHours(s, a.date, a.min); else for (const d of a.wd) setHours(s, d, a.min); }
    return null;
  });
}
export { clock };
