// «Ci sta?»: una data che stai per promettere regge con quello che hai già? Lo calcola il pianificatore, mai l'AI.
import { planDays, dateKey, addDays, daysBetween, dayLabel, fmtMin } from './scheduler.js';
import { applyOps } from './store.js';
import { localParse } from './parse.js';
import { durLabel } from './format.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
const HEAD = "^(?:(?:ehi\\s+)?tempo\\s*,?\\s+)?(?:(?:e|ma)\\s+)?(?:secondo\\s+te\\s*,?\\s+)?";
// «ci sta un mix…», «posso dire di sì a…»: è sempre una domanda sul tempo
const ASK = new RegExp(`${HEAD}(?:mi\\s+)?(?:ci\\s+(?:sta|stanno|starebbe|starebbero|entra|entrano)|posso\\s+(?:dire\\s+(?:di\\s+)?s[iì]\\s+(?:a|per)|promettere|accettare))\\s+`, 'i');
// «riesco a finire…», «ce la faccio a…»: lo è solo se c'è una data (altrimenti può essere un consiglio, e tocca all'AI)
const ASK_DATED = new RegExp(`${HEAD}(?:riesco|ce\\s+la\\s+faccio)\\s+a\\s+(?:(?:fare|finire|consegnare|chiudere|completare)\\s+)?`, 'i');

const horizon = (today, dues) => Math.min(120, Math.max(14, ...dues.map((d) => daysBetween(today, d) + 15)));
const openTasks = (state) => (state.items || []).filter((x) => x.kind === 'task' && x.status !== 'done');

/** Dove finisce ogni attività nel piano: id → { day, end, done (collocata per intero), parts: [{ day, min }] }. */
function endings(plan) {
  const map = new Map();
  for (const day of Object.keys(plan).sort()) for (const b of plan[day].blocks) {
    if (b.type === 'done') continue;
    const e = map.get(b.id) || { parts: [] };
    e.parts.push({ day, min: b.end - b.start });
    map.set(b.id, Object.assign(e, { day, end: b.end, done: !b.part }));
  }
  return map;
}

/** Le attività che nel piano finiscono dopo la loro scadenza: id → { item, day (null = non trova posto) }. */
function lateIn(state, today, days, plan) {
  const ends = endings(plan), last = addDays(today, days - 1), out = new Map();
  for (const it of openTasks(state)) {
    if (!it.deadline || it.deadline < today || it.deadline > last) continue;
    const e = ends.get(it.id);
    if (e?.done && e.day <= it.deadline) continue;
    out.set(it.id, { item: it, day: e?.done ? e.day : null });
  }
  return out;
}

const names = (list) => {
  const n = list.slice(0, 2).map((t) => `«${t}»`);
  const more = list.length - n.length;
  return more ? `${n.join(', ')} e ${more === 1 ? 'un\'altra' : `altre ${more}`}` : n.join(' e ');
};

/**
 * Dopo una modifica: cosa supera la scadenza e prima non la superava. Una frase, o '' se va tutto bene.
 * Le sessioni degli obiettivi hanno già il loro avviso (goals.js).
 */
export function lateNote(before, after, now) {
  const today = dateKey(new Date(now));
  const dues = openTasks(after).filter((x) => x.deadline && x.deadline >= today && !x.goalId).map((x) => x.deadline);
  if (!dues.length) return '';
  const days = horizon(today, dues);
  const late = [...lateIn(after, today, days, planDays(after, now, days)).values()].filter((x) => !x.item.goalId);
  if (!late.length) return '';
  const old = lateIn(before, today, days, planDays(before, now, days));
  // la stessa attività con una scadenza più vicina è un ritardo nuovo
  const fresh = late.filter((x) => old.get(x.item.id)?.item.deadline !== x.item.deadline);
  if (!fresh.length) return '';
  if (fresh.length > 1) return `Attenzione: ${names(fresh.map((x) => x.item.title))} superano la scadenza.`;
  const { item, day } = fresh[0];
  return `Attenzione: «${item.title}» scade ${dayLabel(item.deadline, today)}, ${day ? `ma nel piano finisce ${dayLabel(day, today)}` : 'ma nel piano non trova posto'}.`;
}

// «ci sta bene», «ci sta che domani piove»: è un commento, non una domanda
const COMMENT = /^(?:che|bene|benissimo|benone|male|dentro|tutto|alla\s+grande|dai|perfetto|un\s+sacco)\b/i;
// «ci sta un master domani, sposta la call a venerdì»: c'è anche un comando, e non va perso
const COMMAND = /[,;.]\s*(?:e\s+|poi\s+)*(?:sposta|segna|aggiungi|metti|togli|elimina|cancella|rimanda|ricordami)\b/i;
const DUE_DAY = /\b(?:entro|per)\s+(oggi|stasera|stanotte|domani|dopodomani)(?:\s+(?:sera|mattina|pomeriggio))?(?![a-zà-ù])/i;
const NUM = '(?:due|tre|quattro|cinque|sei|\\d{1,2})';
// «due mix da 2 ore» → «due sessioni di mix da 2 ore»: sono due lavori, non uno
const MANY = new RegExp(`^(${NUM})\\s+(?!sessioni\\b|or[ae]\\b|h\\b|min)(\\p{L}+)\\s+(?:da|di)\\s+(?=${NUM}\\s*(?:or[ae]|h\\b|min)|un'ora|mezz'ora)`, 'iu');

/** La domanda senza la parte «ci sta…»: { text, sure } oppure null se non è una domanda di questo tipo. */
export function fitQuestion(text) {
  const t = String(text || '').replace(/[’`´]/g, "'").trim();
  for (const [re, sure] of [[ASK, true], [ASK_DATED, false]]) {
    const m = t.match(re);
    if (!m) continue;
    const rest = t.slice(m[0].length).replace(/[?!.\s]+$/, '');
    return COMMENT.test(rest) || COMMAND.test(rest) ? null : { text: rest, sure };
  }
  return null;
}

/**
 * Risponde a «ci sta un mix di 3 ore entro giovedì?» senza cambiare niente.
 * → { fit: 'yes' | 'tight' | 'no' | null, reply } oppure null se non è una domanda per lui.
 * fit null = manca qualcosa per calcolare. `day` = il giorno che si sta guardando, se la frase non ne dice uno.
 */
export function askFit(text, state, now, { day = null } = {}) {
  const q = fitQuestion(text);
  if (!q) return null;
  const today = dateKey(new Date(now));
  const tail = ' Non ho cambiato niente.';
  const help = q.sure ? { fit: null, reply: 'Dimmi un lavoro, quanto dura e per quando. Per esempio: «ci sta un mix di 3 ore entro giovedì?»' } : null;

  // «entro domani» è una scadenza: vale anche il tempo libero di oggi
  let rest = q.text, dueDay = null;
  const dd = rest.match(DUE_DAY);
  if (dd) {
    dueDay = addDays(today, { domani: 1, dopodomani: 2 }[dd[1].toLowerCase()] || 0);
    const [y, m, d] = dueDay.split('-').map(Number);
    rest = rest.replace(dd[0], `entro il ${d}/${m}/${y}`);
  }
  rest = rest.replace(MANY, '$1 sessioni di $2 da ');
  // «un mix», «una call»: è una cosa nuova, anche se ce n'è già una con quel nome
  const fresh = /^(?:un|una|uno|un'|altr[eio])(?:\s|(?<='))/i.test(rest) || new RegExp(`^${NUM}\\s`, 'i').test(rest);
  const ops = (localParse(rest, fresh ? { ...state, items: [] } : state, now).ops || []).map((o) => ({ ...o }));
  if (!ops.length) return help;
  // un comando, o più cose insieme («…, sposta il mix a domani»): non è solo una domanda
  if (!ops.every((o) => o.action === 'add' && o.kind === 'task') && !(ops.length === 1 && ['add', 'update'].includes(ops[0].action))) return null;
  const known = (state.items || []).find((x) => x.id === ops[0].id);
  for (const o of ops) {
    if (dueDay && !o.start_time) { o.deadline = dueDay; o.date = null; } else if (dueDay) o.date = dueDay;
    if (!o.date && !o.deadline && !(known && o.start_time) && day && q.sure) o.date = day;
  }
  const o = ops[0];
  const due = o.start_time ? o.date || known?.date : o.deadline || o.date;
  if (!due || due < today) return help;
  if (o.action === 'add' && !o.start_time && !o.duration_min) return q.sure ? { fit: null, reply: `Quanto dura? Per esempio: «ci sta un mix di 3 ore entro ${dayLabel(due, today)}?»` } : null;
  if (daysBetween(today, due) > 104) return { fit: null, reply: `È troppo lontano: posso calcolare solo i prossimi tre mesi.${tail}` };

  const draft = clone(state);
  const res = applyOps(draft, ops, now);
  const had = new Set((state.items || []).map((x) => x.id));
  const its = known ? draft.items.filter((x) => x.id === known.id) : draft.items.filter((x) => !had.has(x.id));
  if (its.length !== ops.length || res.errors.length) return help;
  const mine = new Set(its.map((x) => x.id));

  const days = horizon(today, [due, ...openTasks(draft).map((x) => x.deadline).filter((d) => d && d >= today)]);
  const plan = planDays(draft, now, days);
  const old = lateIn(state, today, days, planDays(state, now, days));
  const newlyLate = (s, p) => [...lateIn(s, today, days, p).values()].filter((x) => !mine.has(x.item.id.split('~')[0]) && !old.has(x.item.id)).map((x) => x.item.title);
  const hurt = newlyLate(draft, plan);
  const cost = hurt.length ? ` Però ${names(hurt)} ${hurt.length > 1 ? 'supererebbero' : 'supererebbe'} la scadenza.` : '';
  const when = dayLabel(due, today);

  // un impegno con un orario: conta solo se in quell'orario sei libero
  const it = its[0];
  if (it.start != null) {
    const n = new Date(now);
    if (due === today && it.start <= n.getHours() * 60 + n.getMinutes()) return { fit: null, reply: `Le ${fmtMin(it.start)} di oggi sono già passate.${tail}` };
    const clash = plan[due].conflicts.filter((c) => c.includes(it.id)).map((c) => c.find((id) => id !== it.id));
    const b = plan[due].blocks.find((x) => clash.includes(x.id));
    if (b) return { fit: 'no', reply: `No: ${when} dalle ${fmtMin(b.start)} alle ${fmtMin(b.end)} hai «${b.item.title}».${tail}` };
    return { fit: hurt.length ? 'tight' : 'yes', reply: `Sì, ${when} alle ${fmtMin(it.start)} non hai altri impegni.${cost}${tail}` };
  }

  const ends = endings(plan);
  const onTime = (map, ids) => ids.every((id) => map.get(id)?.done && map.get(id).day <= due);
  const ids = its.map((x) => x.id);
  const all = ids.map((id) => ends.get(id));
  const last = all.every((e) => e?.done) ? all.reduce((a, b) => (b.day > a.day || (b.day === a.day && b.end > a.end) ? b : a)) : null;
  if (onTime(ends, ids)) return { fit: hurt.length ? 'tight' : 'yes', reply: `Sì, ${its.length > 1 ? 'ci stanno' : 'ci sta'}: finiresti ${dayLabel(last.day, today)} alle ${fmtMin(last.end)}.${cost}${tail}` };

  const leftOf = (x) => Math.max(5, (x.duration || 30) - (x.spent || 0));
  const left = its.reduce((s, x) => s + leftOf(x), 0);
  const inTime = all.flatMap((e) => e?.parts || []).filter((p) => p.day <= due).reduce((s, p) => s + p.min, 0);
  const end = last ? ` Finiresti ${dayLabel(last.day, today)} alle ${fmtMin(last.end)}.` : '';

  // il piano mette una sola sessione al giorno dello stesso lavoro: con più sessioni al giorno ci starebbe?
  const max = draft.prefs?.maxBlock || 0;
  if (max > 0 && its.some((x) => leftOf(x) > max)) {
    const s = clone(draft);
    const parts = its.flatMap((x) => Array.from({ length: Math.ceil(leftOf(x) / max) }, (_, i) => ({ ...x, id: `${x.id}~${i}`, spent: 0, duration: Math.min(max, leftOf(x) - i * max) })));
    s.items = [...s.items.filter((x) => !mine.has(x.id)), ...parts];
    const p = planDays(s, now, days);
    if (onTime(endings(p), parts.map((x) => x.id)) && !newlyLate(s, p).length) {
      return { fit: 'tight', reply: `Solo se ci lavori più volte nello stesso giorno. Con una sessione al giorno da ${durLabel(max)} al massimo, entro ${when} ${inTime ? `ne faresti ${durLabel(inTime)} su ${durLabel(left)}` : 'non trova posto'}.${tail}` };
    }
  }

  // cosa rimandare, una cosa sola: solo attività senza scadenza o con una scadenza più lontana
  const busy = new Map();
  for (const [d, p] of Object.entries(plan)) if (d <= due) for (const b of p.blocks) if (b.type === 'flex' && !mine.has(b.id)) busy.set(b.id, (busy.get(b.id) || 0) + b.end - b.start);
  const movable = openTasks(draft).filter((x) => busy.has(x.id) && !(x.deadline && x.deadline <= due)).sort((a, b) => busy.get(b.id) - busy.get(a.id)).slice(0, 6);
  let swap = '';
  for (const m of movable) {
    const s = clone(draft);
    Object.assign(s.items.find((x) => x.id === m.id), { date: null, earliest: addDays(due, 1) });
    const p = planDays(s, now, days);
    if (onTime(endings(p), ids) && !newlyLate(s, p).length) { swap = ` Ci starebbe se rimandi «${m.title}».`; break; }
  }
  const why = inTime ? `entro ${when} ne faresti ${durLabel(inTime)} su ${durLabel(left)}` : `entro ${when} non trova posto`;
  return { fit: 'no', reply: `No: ${why}.${end}${swap}${tail}` };
}
