// La board: la tua giornata in carte. Al centro ciò che stai facendo, sopra il già fatto, sotto ciò che viene dopo. Ogni carta è alta quanto dura.
// Qui c'è solo l'interfaccia: gli orari li decide orari.js, le abitudini habits.js, le parole intake.js, i conti plan.js e people.js, i posti in layout.js, l'aspetto delle carte in cards.js, le modifiche in store.js.
import { trackOf, addTrack, addTask, updateTask, deleteTask, startTask, stopTask, toggleTask, setHours, addMsgs, closeMsg, setDay, dropFixed, forget } from './store.js';
import {
  KINDS, TYPICAL, DAY_MAX, NEW, addDays, dowOf, isMine, kindOf, minutesFrom, nameFrom, fmtMin, spentOf, leftOf, setOn, freeOn,
  check, verdict, verdictText, hurt, late, firstFit, bestMove, queue, fixedOn, pastFixed,
} from './plan.js';
import { h, dateKey } from './util.js';
import { dueFrom, parseChat } from './chat.js';
import { waLink } from './share.js';
import { cover } from './covers.js';
import { icon } from './icons.js';
import { C } from './copy.js';
import { schedule, nextOf, clashOf } from './orari.js';
import { learned, WINDOWS } from './habits.js';
import { understand, applyActs, clock } from './intake.js';
import { people, askFrom, readPaste, keyOf } from './people.js';
import { place } from './layout.js';
import { card, face, orb, dots, skinOf, skinFor } from './cards.js';

const WD = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const LONG = 240; // oltre 4 ore di fila il cronometro chiede conferma
const today = () => dateKey(Date.now());
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** «oggi», «domani», «venerdì 2», «12 marzo» */
export function dayName(key) {
  const t = today();
  if (key === t) return 'oggi';
  if (key === addDays(t, 1)) return 'domani';
  if (key === addDays(t, -1)) return 'ieri';
  const [, m, d] = key.split('-').map(Number);
  return key > t && key < addDays(t, 14) ? `${WD[dowOf(key)]} ${d}` : `${d} ${MONTHS[m - 1]}`;
}
const dayShort = (key) => (key === today() ? 'oggi' : key === addDays(today(), 1) ? 'domani' : WD[dowOf(key)].slice(0, 3));

/** ctx: { S, commit, sheet, closeSheets, toast, go, render, loadDemo } */
export function createBoard(ctx) {
  const { S, commit, sheet, closeSheets, toast, hideToast, go } = ctx;
  const titleOf = (k) => trackOf(S, k.trackId)?.title || '';
  const artistOf = (k) => k.per || trackOf(S, k.trackId)?.artist || '';
  const about = (k) => titleOf(k) || k.what; // di cosa si parla, quando scrivi a qualcuno
  const span = (b) => `${clock(b.start)}–${clock(b.end)}`;
  const many = (n, one, more) => (n === 1 ? one : `${n} ${more}`);
  let sch = null; // gli orari, calcolati a ogni disegno
  const nameList = (ids) => { const l = ids.map((id) => S.tasks.find((k) => k.id === id)?.what).filter(Boolean); return l.length > 2 ? `«${l[0]}» e altre ${l.length - 1}` : l.map((x) => `«${x}»`).join(' e '); };
  const push = (n) => (n > 1 ? 'non ci stanno più' : 'non ci sta più');

  // ---------------------------------------------------------------- viste
  // una sola superficie: la giornata. Un altro giorno si apre dal calendario, una persona dalla sua faccia
  let at = { name: 'oggi' };
  const listOf = (route) => (route.name === 'persona' ? people(S).find((p) => p.key === keyOf(route.arg)) : null);
  const dayAt = () => (at.name === 'giorno' ? at.arg : today());
  /** Gli orari fino al giorno che stai guardando. */
  const planTo = (key, now) => schedule(S, now, { days: Math.min(62, Math.max(14, Math.round((Date.parse(key) - Date.parse(today())) / 864e5) + 1)) });

  function view(route = { name: 'oggi' }) {
    at = route.name === 'giorno' && route.arg === today() ? { name: 'oggi' } : route;
    const now = Date.now();
    sch = planTo(dayAt(), now);
    const who = listOf(at);
    const kids = at.name === 'persone' ? peopleKids() : at.name === 'persona' ? personKids(who, now) : at.name === 'giorno' ? dayKids(at.arg, now) : todayKids(now);
    const field = h('div', { class: `surface f-${at.name}`, tabindex: 0, role: 'region', 'aria-label': `board: ${who?.name || (at.name === 'giorno' ? dayName(at.arg) : at.name)}. scorri in ogni direzione` }, h('div', { class: 'canvas' }, kids));
    pan(field);
    field.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(home); }, { passive: true });
    return h('main', { class: 'board' }, header(at, who, now), field,
      h('button', { class: 'recenter glass round', hidden: true, 'aria-label': 'torna al centro', title: 'torna al centro', onclick: () => center(true) }, icon('target', 22)));
  }

  /** In alto a sinistra le persone che ti hanno chiesto qualcosa, a destra tu. Sotto, il giorno. */
  function header(route, who, now) {
    const key = dayAt();
    const isDay = route.name === 'oggi' || route.name === 'giorno';
    const load = (sch.days.get(key) || []).reduce((a, b) => a + (b.type === 'week' ? 0 : b.end - b.start), 0);
    const d = new Date(`${key}T12:00`);
    const date = `${WD[d.getDay()]} ${d.getDate()}${key.slice(0, 7) === today().slice(0, 7) ? '' : ` ${MONTHS[d.getMonth()]}`}`;
    const free = `${setOn(S, key) ? `${fmtMin(freeOn(S, key, now))} libere` : 'chiuso'}${load ? ` · ${fmtMin(load)} da fare` : ''}`;
    const all = people(S).filter((p) => p.open.length || p.owe.length);
    const room = matchMedia('(min-width: 700px)').matches ? 7 : 4;
    const shown = all.length > room ? all.slice(0, room - 1) : all;
    return h('header', { class: 'bhead' },
      h('div', { class: 'bhead-top' },
        h('nav', { class: 'bhead-faces', 'aria-label': 'chi ti ha chiesto qualcosa' },
          shown.map((p) => h('a', { class: `bface${who?.key === p.key ? ' on' : ''}`, href: who?.key === p.key ? '#/' : `#/persone/${encodeURIComponent(p.key)}`, dataset: { f: `face-${p.key}` }, title: p.name, 'aria-label': `${p.name}: ${[p.open.length ? many(p.open.length, 'un messaggio nuovo', 'messaggi nuovi') : null, p.owe.length ? many(p.owe.length, 'un impegno', 'impegni') : null].filter(Boolean).join(', ')}` }, face(p.name, 46), p.open.length ? h('span', { class: 'dot-new' }) : null)),
          all.length > shown.length ? h('a', { class: 'bface more', href: '#/persone', 'aria-label': `tutte le persone, altre ${all.length - shown.length}` }, `+${all.length - shown.length}`) : null),
        h('button', { class: 'bhead-me', onclick: ctx.openSettings, 'aria-label': 'profilo, brani e impostazioni' }, face(S.me.name, 46))),
      isDay ? h('button', { class: 'bhead-day', onclick: openHours, dataset: { f: 'hours' }, 'aria-label': `${date}. ${free}. correggi le ore` }, h('h1', {}, date), h('span', { class: 'soft' }, free))
        : h('div', { class: 'bhead-day' }, h('h1', {}, who?.name || 'persone')));
  }

  const week = (key) => (sch.days.get(key) || fixedOn(S, key)).filter((b) => b.type === 'week');
  const real = (id) => S.tasks.find((k) => k.id === id);
  /** I blocchi di un giorno con la loro cosa. Una cosa lunga può averne più d'uno. */
  const rows = (key) => (sch.days.get(key) || fixedOn(S, key)).filter((b) => b.type !== 'week').map((b) => ({ b, k: real(b.id) })).filter((x) => x.k);
  const others = () => S.tasks.filter((k) => !k.done && !isMine(S, k)).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.at - b.at);
  const release = (key) => S.tracks.filter((t) => t.release === key).map((t) => card('mini', { skin: skinOf(S, t.id), sq: 36, data: { id: `r-${t.id}` } }, whoRow(t.artist, 'esce', null), h('a', { class: 'card-title card-open', href: `#/t/${t.id}` }, t.title)));

  /** Oggi: sopra ciò che è andato, al centro adesso, sotto il resto della giornata e poi i giorni dopo. */
  function todayKids(now) {
    const c = check(S, now);
    const t = today();
    const soon = addDays(t, 1);
    const next = nextOf(S, sch);
    const msgs = openMsgs();
    const wait = others();
    const mine = rows(t).filter((x) => x.b !== next?.b);
    const later = [...sch.first].filter(([id, b]) => b.day > t && b.type !== 'week' && id !== next?.k.id).sort(([, a], [, b]) => a.day.localeCompare(b.day) || a.start - b.start).map(([id, b]) => ({ k: real(id), b }));
    const beyond = S.tasks.filter((k) => !k.done && isMine(S, k) && k.day > addDays(t, 13)).length;
    const gone = S.tasks.filter((k) => k.done && k.doneAt && dateKey(k.doneAt) === t).sort((a, b) => b.doneAt - a.doneAt);
    const past = pastFixed(S, now).filter((k) => k.id !== next?.k.id);
    const bad = late(S, now);
    const anyDone = S.tasks.some((k) => k.done);
    if (!next && !beyond && !msgs.length && !wait.length && !past.length && !gone.length) return [startCard(), ...week(t).map(weekCard), anyDone ? doneCard() : null];
    return [
      next ? focal(next.k, next.b, c.get(next.k.id), now) : calmCard(),
      msgs.slice(0, 4).map((m) => mid(msgCard(m, now))),
      bad.length ? mid(lateCard(bad, now)) : null,
      past.map((k) => askedCard(k)),
      gone.slice(0, 4).map(goneCard),
      msgs.length > 4 ? moreCard(msgs.length - 4) : null,
      [...mine.map(({ b, k }, i) => ({ at: b.start, e: () => taskCard(k, c.get(k.id), now, { b, i }) })), ...week(t).map((b) => ({ at: b.start, e: () => weekCard(b) }))].sort((a, b) => a.at - b.at).map((x) => x.e()),
      release(t),
      wait.filter((k) => k.due && k.due <= soon).map((k) => taskCard(k, null, now)),
      S.hours.set || !next ? null : hoursCard(),
      later.slice(0, 12).map(({ k, b }) => taskCard(k, c.get(k.id), now, { b, size: 'mini' })),
      wait.filter((k) => !k.due || k.due > soon).map((k) => taskCard(k, null, now, { size: 'mini' })),
      sch.lost.filter((k) => !sch.first.has(k.id) && k.id !== next?.k.id).map((k) => taskCard(real(k.id), c.get(k.id), now, { size: 'mini' })),
      later.length > 12 || beyond ? smallCard('i-later', 'grid', many(Math.max(0, later.length - 12) + beyond, 'un’altra più avanti', 'altre più avanti'), () => go('#/cal')) : null,
      anyDone ? doneCard() : null];
  }

  /** Un altro giorno: le sue ore, cosa scade, cosa aspetti, cosa esce. */
  function dayKids(key, now) {
    const c = check(S, now);
    const list = rows(key);
    const ids = new Set(list.map((x) => x.k.id));
    const due = S.tasks.filter((k) => !k.done && k.due === key && !ids.has(k.id));
    const kids = [
      ...[...list.map(({ b, k }, i) => ({ at: b.start, e: () => taskCard(k, c.get(k.id), now, { b, i }) })), ...week(key).map((b) => ({ at: b.start, e: () => weekCard(b) }))].sort((a, b) => a.at - b.at).map((x) => x.e()),
      ...release(key),
      ...due.map((k) => taskCard(k, c.get(k.id), now, { b: sch.first.get(k.id), size: 'mini' }))];
    return kids.length ? kids : [infoCard('i-free', setOn(S, key) ? 'giorno libero' : 'giorno chiuso', 'qui non c’è ancora niente.', [h('button', { class: 'cta', onclick: () => openSay() }, 'aggiungi')], 'focal')];
  }

  function peopleKids() {
    const list = people(S);
    if (!list.length) return [card('info', { data: { id: 'p0' } }, h('h2', { class: 'card-title' }, 'ancora nessuno'), h('p', {}, 'le persone arrivano dai messaggi che incolli, dalle cose che aspetti e da «con chi» nei brani.'), h('div', { class: 'card-acts' }, h('button', { class: 'cta', onclick: () => openPaste() }, 'incolla un messaggio')))];
    return list.map((p) => {
      const line = [p.open.length ? (p.open.length === 1 ? 'un messaggio' : `${p.open.length} messaggi`) : null, p.owe.length ? `devi ${p.owe.length === 1 ? 'una cosa' : `${p.owe.length} cose`}` : null, p.wait.length ? `aspetti ${p.wait.length === 1 ? 'una cosa' : `${p.wait.length} cose`}` : null].filter(Boolean);
      const next = p.owe[0] || p.wait[0];
      return card('person', { skin: p.tracks[0] ? skinOf(S, p.tracks[0].id) : null, data: { id: `p-${p.key}` } },
        h('div', { class: 'person-top' }, face(p.name, 76), p.open.length ? h('span', { class: 'tag' }, 'ti ha scritto') : null),
        h('a', { class: 'card-title card-open', href: `#/persone/${encodeURIComponent(p.key)}`, dataset: { f: `p-${p.key}` } }, p.name),
        h('p', { class: 'card-sub' }, line.join(' · ') || 'niente in sospeso'),
        next ? h('p', { class: 'person-next' }, next.what, next.due ? `, ${dayName(next.due)}` : '') : null);
    });
  }

  /** Una persona al centro e intorno tutto ciò che la riguarda. */
  function personKids(p, now) {
    if (!p) return [card('info', { data: { id: 'p0' } }, h('h2', { class: 'card-title' }, 'non c’è più niente qui'), h('div', { class: 'card-acts' }, h('a', { class: 'cta', href: '#/persone' }, 'torna alle persone')))];
    const c = check(S, now);
    const n = p.owe.length + p.wait.length + p.open.length;
    return [
      card('focal person', { skin: p.tracks[0] ? skinOf(S, p.tracks[0].id) : null, data: { id: `p-${p.key}` } },
        h('div', { class: 'person-top' }, face(p.name, 92), h('a', { class: 'round-btn', href: '#/persone', 'aria-label': 'tutte le persone', title: 'tutte le persone' }, icon('x', 19))),
        h('h2', { class: 'card-title big-t' }, p.name),
        h('p', { class: 'card-sub' }, n ? [p.owe.length ? `devi ${p.owe.length === 1 ? 'una cosa' : `${p.owe.length} cose`}` : null, p.wait.length ? `aspetti ${p.wait.length === 1 ? 'una cosa' : `${p.wait.length} cose`}` : null].filter(Boolean).join(' · ') || 'ti ha scritto' : 'niente in sospeso'),
        p.tracks.length ? h('ul', { class: 'person-tracks' }, p.tracks.slice(0, 5).map((t) => h('li', {}, h('a', { href: `#/t/${t.id}` }, t.title)))) : null,
        h('div', { class: 'card-acts' }, h('button', { class: 'cta', onclick: () => openPaste(p.name) }, 'ti ha scritto?'), h('button', { class: 'cta soft-cta', onclick: () => openWa(`ciao ${first(p.name)}, `) }, 'scrivi'))),
      p.open.map((m) => msgCard(m, now)),
      p.owe.map((k) => taskCard(k, c.get(k.id), now, { b: sch.first.get(k.id) })),
      p.wait.map((k) => taskCard(k, null, now)),
      p.msgs.filter((m) => m.state === 'done').slice(0, 3).map((m) => card('mini said', { data: { id: m.id } }, h('p', { class: 'card-sub' }, `ha scritto, ${dayName(dateKey(m.at))}`), h('p', { class: 'said-t' }, m.text)))];
  }

  // ---------------------------------------------------------------- carte
  const openMsgs = () => S.msgs.filter((m) => m.state === 'new').sort((a, b) => b.at - a.at);
  const personOf = (k) => (isMine(S, k) ? artistOf(k) : k.who);

  /** In alto: la persona, e sotto il brano. Toccandola la board si raccoglie intorno a lei. */
  function whoRow(name, sub, btns) {
    const inner = [face(name || S.me.name, 44), h('span', { class: 'who-t' }, h('b', {}, name || 'solo tu'), sub ? h('span', {}, sub) : null)];
    const linked = name && !isMine(S, { who: name }); // tu non sei fra le persone
    return h('div', { class: 'who' }, linked ? h('a', { class: 'who-a', href: `#/persone/${encodeURIComponent(keyOf(name))}`, 'aria-label': `${name}${sub ? `, ${sub}` : ''}. vedi tutto di ${name}` }, inner) : h('span', { class: 'who-a' }, inner), h('div', { class: 'who-b' }, btns));
  }
  const round = (ic, label, fn, cls = '') => h('button', { class: `round-btn ${cls}`, 'aria-label': label, title: label, onclick: fn }, icon(ic, 19));
  const whenOf = (k) => (!k.due ? 'senza data' : k.due < today() ? `era per ${dayName(k.due)}` : dayName(k.due));
  /** Quando la fai: l'ora, e il giorno se non è quello che stai guardando. */
  const timeOf = (k, b) => (b ? `${b.day === dayAt() && (at.name === 'oggi' || at.name === 'giorno') ? '' : `${dayName(b.day)} `}${span(b)}` : whenOf(k));
  const openCard = (el, id) => (e) => { if (el().dataset.moved) { delete el().dataset.moved; e.preventDefault(); return; } openTask({ id }); };
  /** La carta è alta quanto dura. Fino a un'ora è una striscia, poi cresce; oltre le 4 ore non cresce più. */
  const SMALL = 60;
  const tall = (min) => Math.round((min <= SMALL ? 84 : 120) + Math.min(240, min) * 1.1);
  const mid = (el) => { el.dataset.mid = '1'; return el; };
  const side = (el, v) => { el.dataset.side = v; return el; };

  function taskCard(k, r, now, { b = null, size: want = '', i = null } = {}) {
    const mine = isMine(S, k);
    const v = mine ? verdict(r) : null;
    const over = k.due && k.due < today();
    const running = S.now?.id === k.id;
    const min = b ? b.end - b.start : 0;
    const size = want || (b && min <= SMALL ? 'mini' : '');
    const dur = !mine ? null : k.min == null ? null : fmtMin(b && !want ? min : leftOf(S, k, now));
    const state = running ? 'in corso' : !mine ? (over ? 'in ritardo' : 'lo aspetti') : k.start != null ? 'appuntamento' : k.min == null ? 'quanto dura?' : v === 'no' ? verdictText(r) : k.due && k.due !== b?.day ? (over ? whenOf(k) : `entro ${dayName(k.due)}`) : k.due ? verdictText(r) : 'quando puoi';
    const name = personOf(k);
    let el = null;
    const self = () => el;
    const time = !mine ? whenOf(k) : b && want ? `${dayName(b.day)} ${clock(b.start)}` : timeOf(k, b);
    const part = b && sch.first.get(k.id) !== b;
    const title = h('button', { class: 'card-title card-open', dataset: { f: `t-${k.id}${part ? `~${b.start}` : ''}` }, 'aria-label': `${[k.what, titleOf(k), mine ? null : `lo aspetti da ${k.who}`, time, dur, mine ? state : null].filter(Boolean).join(', ')}. apri`, onclick: openCard(self, k.id) }, k.what);
    const sub = h('p', { class: 'card-sub' }, b && mine ? h('b', {}, time) : time, dur ? ` · ${dur}` : null);
    const act = mine ? round('check', `segna fatto: ${k.what}`, () => finish(k.id), 'b-check') : round('chat', `chiedi a ${k.who}`, () => remind(k), 'b-ask');
    const pill = h('span', { class: `pill v-${v || 'x'}` }, state);
    el = card(`job ${size || 'mid'}${mine ? '' : ' theirs'}${v === 'no' || over ? ' no' : ''}`, { skin: skinFor(S, k), sq: size ? 36 : 46, data: { id: part ? `${k.id}~${b.day}~${b.start}` : k.id } },
      whoRow(name, titleOf(k) || (part ? 'continua' : ''), act),
      size ? [title, h('div', { class: 'mini-foot' }, sub, v === 'no' || v === 'pelo' || !mine || k.min == null || running || (k.due && b && k.due !== b.day) ? pill : null)]
        : [h('div', { class: 'mid-row' }, orb(k.kind), h('div', { class: 'mid-t' }, title, sub)),
          h('div', { class: 'card-foot' }, h('div', { class: 'foot-l' }, h('span', { class: 'foot-lab' }, 'stato'), pill),
            mine && !running ? round('play', `inizia: ${k.what}`, () => begin(k.id), 'b-play') : mine ? null : round('check', `arrivato: ${k.what}`, () => finish(k.id), 'b-check'))]);
    if (b && !want) el.style.setProperty('--tall', `${tall(min)}px`);
    if (i != null) side(el, 'down');
    drag(el, k);
    return el;
  }

  /** La carta al centro: ciò che stai facendo, o la prossima. */
  function focal(k, b, r, now) {
    const run = S.now?.id === k.id;
    const v = verdict(r);
    let el = null;
    const self = () => el;
    const min = b ? b.end - b.start : leftOf(S, k, now);
    el = card(`focal job${run ? ' run' : ''}${v === 'no' ? ' no' : ''}`, { skin: skinFor(S, k), sq: 52, data: { id: k.id, now: 1 } },
      whoRow(artistOf(k), titleOf(k), round('open', `apri ${k.what}`, () => openTask({ id: k.id }), 'b-open')),
      run ? runBox(k, now) : h('div', { class: 'focal-orb' }, orb(k.kind)),
      h('p', { class: 'focal-kick' }, run ? `adesso, fino alle ${clock(b.end)}` : b && b.day === today() && b.start <= new Date(now).getHours() * 60 + new Date(now).getMinutes() ? `adesso, ${span(b)}` : b ? `la prossima, ${b.day === today() ? '' : `${dayName(b.day)} `}${span(b)}` : 'la prossima'),
      h('button', { class: 'card-title big-t card-open', dataset: { f: `t-${k.id}` }, 'aria-label': `${k.what}. apri`, onclick: openCard(self, k.id) }, k.what),
      h('p', { class: 'card-sub' }, [run || k.min == null ? null : fmtMin(min), k.min == null ? 'quanto dura?' : k.due && k.start == null ? `${k.due < today() ? whenOf(k) : `entro ${dayName(k.due)}`}, ${verdictText(r)}` : null, run ? null : b?.why].filter(Boolean).join(' · ')),
      h('div', { class: 'card-acts' }, run
        ? [h('button', { class: 'cta', dataset: { f: 'done' }, onclick: () => finish(k.id) }, 'fatto'), h('button', { class: 'cta soft-cta', dataset: { f: 'go' }, onclick: () => halt() }, 'pausa')]
        : [h('button', { class: 'cta', dataset: { f: 'go' }, onclick: () => begin(k.id) }, 'inizia'), round('check', `segna fatto: ${k.what}`, () => finish(k.id), 'b-check big-b')]));
    el.style.setProperty('--tall', `${Math.round(330 + Math.min(240, min || 60) * 0.6)}px`);
    drag(el, k);
    return el;
  }

  /** Un impegno di ogni settimana: c'è, occupa posto, non si segna. */
  function weekCard(b) {
    const f = S.fixed.find((x) => x.id === b.id);
    const el = card('mini weekly', { sq: 36, data: { id: `${b.id}~${b.day}` } }, h('button', { class: 'card-title card-open', dataset: { f: `w-${b.id}` }, onclick: openHabits }, f.title), h('p', { class: 'card-sub' }, h('b', {}, span(b)), ' · ogni settimana'));
    el.style.setProperty('--tall', `${tall(Math.min(120, b.end - b.start))}px`);
    return side(el, 'down');
  }
  /** Un appuntamento passato: solo tu sai com'è andata. */
  const askedCard = (k) => side(card('mini asked', { sq: 36, data: { id: k.id } }, h('p', { class: 'card-sub' }, `${k.day === today() ? 'alle' : `${dayName(k.day)} alle`} ${clock(k.start)}`), h('h2', { class: 'card-title' }, k.what),
    h('div', { class: 'card-acts' }, h('button', { class: 'cta', onclick: () => finish(k.id) }, 'fatto'), h('button', { class: 'cta soft-cta', onclick: () => openTask({ id: k.id }) }, 'sposta'))), 'up');
  const goneCard = (k) => side(card('mini gone', { sq: 36, data: { id: k.id } }, h('p', { class: 'card-sub' }, `fatto alle ${clock(new Date(k.doneAt).getHours() * 60 + new Date(k.doneAt).getMinutes())}`), h('p', { class: 'card-title' }, k.what),
    h('button', { class: 'quiet', onclick: () => { commit('riapri', () => toggleTask(S, k.id)); toast(`riaperta: ${k.what}.`, { undo: true }); } }, 'riapri', h('span', { class: 'sr' }, `: ${k.what}`))), 'up');

  /** Quanto manca, a punti, e la barra: minuti fatti sulla stima di questa cosa. */
  function runBox(k, now) {
    const done = spentOf(S, k, now);
    const left = leftOf(S, k, now);
    const m = Math.round(left == null ? done : left > 0 ? Math.max(1, left) : done - k.min);
    const plus = left != null && left <= 0;
    const text = `${plus ? '+' : ''}${m < 60 ? m : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`}`;
    const say = left == null ? 'finora' : plus ? 'oltre la stima' : 'alla fine';
    const q = k.min ? Math.min(1, done / k.min) : 0;
    return h('div', { class: 'runbox' }, dots(text, `${plus ? 'più ' : ''}${fmtMin(m)} ${say}`), h('span', { class: 'run-lab' }, `${m < 60 ? (m === 1 ? 'minuto ' : 'minuti ') : ''}${say}`),
      k.min ? h('div', { class: 'runbar', style: `--q:${(q * 100).toFixed(1)}%` }, h('i', {})) : null);
  }

  /** Un messaggio incollato: la richiesta, il conto già fatto e la risposta pronta. */
  function msgCard(m, now) {
    const a = askFrom(S, m, now);
    const t = a.trackId ? trackOf(S, a.trackId) : null;
    const name = m.who || 'qualcuno';
    const yes = (due) => accept(m, a, due);
    let line = '';
    let acts = [];
    const btn = (label, fn, soft) => h('button', { class: `cta${soft ? ' soft-cta' : ''}`, onclick: fn }, label);
    if (a.type === 'promise') {
      line = `si prende l’impegno${a.due ? ` per ${dayName(a.due)}` : ''}. lo tengo tra le cose che aspetti?`;
      acts = [btn('sì, lo aspetto', () => accept(m, a, a.due)), btn('cambia', () => openTask({ msg: m }), 1)];
    } else if (a.type === 'note') {
      line = 'non ci vedo una richiesta.';
      acts = [btn('è un impegno', () => openTask({ msg: m })), btn('letto', () => drop(m, 'letto.'), 1)];
    } else {
      const est = `${fmtMin(a.min)}${a.guess ? ', stima mia' : ''}`;
      const task = { who: S.me.name || 'io', min: a.min };
      const before = check(S, now);
      const after = a.due ? check(S, now, { [NEW]: { ...task, due: a.due } }) : null;
      const r = after?.get(NEW);
      const g = r ? hurt(before, after, NEW) : [];
      const ok = r && verdict(r) !== 'no' && !g.length;
      const alt = ok ? null : firstFit(S, task, now);
      const lead = a.past ? `chiedeva per ${dayName(a.said)}, è già passato. ` : '';
      if (ok) { line = `${dayName(a.due)}: ${verdictText(r)}. (${est})`; acts = [btn(`sì, ${dayName(a.due)}`, () => yes(a.due)), btn('altro giorno', () => openTask({ msg: m }), 1)]; }
      else {
        line = `${lead}${!a.due ? (alt ? `ci sta per ${dayName(alt)}.` : 'nei prossimi 60 giorni non ci sta.') : `${dayName(a.due)} ${verdict(r) === 'no' ? `no, ${verdictText(r)}` : `toglie posto a ${nameList(g)}`}.${alt ? ` ${dayName(alt)} sì.` : ''}`} (${est})`;
        acts = [alt ? btn(a.due ? `proponi ${dayName(alt)}` : `sì, ${dayName(alt)}`, () => yes(alt)) : btn('scegli tu', () => openTask({ msg: m })), a.due ? btn(`${dayName(a.due)} lo stesso`, () => yes(a.due), 1) : btn('altro giorno', () => openTask({ msg: m }), 1)];
      }
    }
    return card('note', { data: { id: m.id } },
      whoRow(m.who, t ? t.title : 'ti ha scritto', h('span', { class: 'tag' }, 'nuovo')),
      h('blockquote', { class: m.text.length > 90 ? 'long' : '' }, m.text),
      h('p', { class: 'msg-line' }, line),
      h('div', { class: 'card-acts' }, acts),
      a.type === 'note' ? null : h('button', { class: 'quiet', onclick: () => drop(m, 'tolto dalla board.') }, 'non è un impegno', h('span', { class: 'sr' }, `: messaggio di ${name}`)));
  }

  const infoCard = (id, title, text, acts, cls = '') => card(`info ${cls}`, { data: { id } }, h('h2', { class: 'card-title' }, title), text ? h('p', {}, text) : null, h('div', { class: 'card-acts' }, acts));
  const startCard = () => infoCard('i-start', 'cosa devi fare?', 'dimmelo come lo diresti a una persona. l’ora la metto io, e imparo dalle tue abitudini.', [
    h('button', { class: 'cta', onclick: () => openSay() }, 'dillo'), h('button', { class: 'cta soft-cta', onclick: () => openPaste() }, 'incolla un messaggio'),
    S.tracks.length ? null : h('button', { class: 'quiet', onclick: ctx.loadDemo }, C.demo)], 'focal');
  const calmCard = () => infoCard('i-calm', 'niente da fare adesso', 'se ti viene in mente qualcosa, dimmelo.', [h('button', { class: 'cta', onclick: () => openSay() }, 'aggiungi')], 'focal');
  const lateCard = (bad, now) => infoCard('i-late', bad.length === 1 ? 'una cosa non ci sta' : `${bad.length} cose non ci stanno`, `«${bad[0].task.what}», ${dayName(bad[0].task.day)}: ${verdictText(bad[0].r)}.`, [h('button', { class: 'cta', dataset: { f: 'late' }, onclick: openLate }, bestMove(S, now) ? 'cosa sposto?' : 'vedi')], 'alarm');
  const hoursCard = () => infoCard('i-hours', '8 ore al giorno?', 'è quanto conto adesso, 4 nel fine settimana, dalle 9 in poi. se non è vero, sbaglio anche gli orari.', [
    h('button', { class: 'cta', dataset: { f: 'fix' }, onclick: openHours }, 'correggi'), h('button', { class: 'cta soft-cta', onclick: () => { commit('ore libere', () => { S.hours.set = true; }); toast('bene, conto così.', { undo: true }); } }, 'è giusto')]);
  const smallCard = (id, ic, text, fn) => card('mini tool-card', { sq: 36, data: { id } }, h('button', { class: 'card-open', dataset: { f: id }, onclick: fn }, icon(ic, 22), h('span', {}, text)));
  const moreCard = (n) => smallCard('i-more', 'chat', n === 1 ? 'un altro messaggio' : `altri ${n} messaggi`, () => go('#/persone'));
  const doneCard = () => { const n = S.tasks.filter((k) => k.done).length; return smallCard('i-done', 'check', `fatte (${n})`, () => sheet('fatte', [doneRows(S.tasks.filter((k) => k.done))])); };

  /** Le cose fatte: chiuse, ma sempre lì da riaprire. */
  let doneOpen = false;
  const doneRows = (list) => h('ul', { class: 'rel-list' }, [...list].sort((a, b) => (b.doneAt || b.at) - (a.doneAt || a.at)).slice(0, 60).map((k) => h('li', { class: 'done-row' },
    h('span', { class: 'rel-text' }, h('b', {}, k.what), h('span', { class: 'mono muted' }, [titleOf(k), k.doneAt ? dayName(dateKey(k.doneAt)) : null, k.spent >= 1 ? fmtMin(k.spent) : null].filter(Boolean).join(' · '))),
    h('button', { class: 'btn', 'aria-label': `riapri ${k.what}`, onclick: () => { closeSheets(true); commit('riapri', () => toggleTask(S, k.id)); toast(`riaperta: ${k.what}.`, { undo: true }); } }, 'riapri'))));
  function doneList(tasks) {
    const all = tasks.filter((k) => k.done);
    if (!all.length) return null;
    return h('details', { class: 'done', open: doneOpen, ontoggle: (e) => { doneOpen = e.target.open; } }, h('summary', {}, `fatte (${all.length})`), doneRows(all));
  }

  // ---------------------------------------------------------------- la superficie: si scorre in ogni direzione
  let raf = 0;
  const keep = new Map(); // dove eri rimasto in ogni vista, rispetto al centro
  let origin = { x: 0, y: 0 };
  const fieldEl = () => document.querySelector('.board > .surface');
  function home() {
    raf = 0;
    const f = fieldEl();
    const b = document.querySelector('.recenter');
    if (!f || !b) return;
    keep.set(keyAt(), { x: f.scrollLeft - origin.x, y: f.scrollTop - origin.y });
    b.hidden = Math.hypot(f.scrollLeft - origin.x, f.scrollTop - origin.y) < 420;
  }
  const keyAt = () => `${at.name}/${at.arg || ''}`;
  const center = (smooth) => fieldEl()?.scrollTo({ left: origin.x, top: origin.y, behavior: smooth && !reduced() ? 'smooth' : 'auto' });

  /** Porta una carta al centro dello schermo, se non si vede già tutta. */
  function reveal(id) {
    const f = fieldEl();
    const e = f?.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
    if (!e) return;
    const r = e.getBoundingClientRect();
    if (r.top > 130 && r.left > 0 && r.right < f.clientWidth && r.bottom < f.clientHeight - 100) return;
    f.scrollTo({ left: f.scrollLeft + r.left + r.width / 2 - f.clientWidth / 2, top: f.scrollTop + r.top + r.height / 2 - f.clientHeight / 2, behavior: reduced() ? 'auto' : 'smooth' });
  }

  /** Mette le carte al loro posto, dopo averle misurate. */
  function lay() {
    const f = fieldEl();
    if (!f) return;
    const canvas = f.firstElementChild;
    const vw = f.clientWidth;
    const vh = f.clientHeight;
    const cs = getComputedStyle(f);
    const top = parseFloat(cs.getPropertyValue('--top')) || 150;
    const bot = parseFloat(cs.getPropertyValue('--bot')) || 120;
    {
      const items = [...canvas.children].map((e) => ({ id: e.dataset.id, h: e.offsetHeight, side: e.dataset.side || (vw < 700 && e.dataset.mid ? 'up' : undefined), only: vw >= 700 || at.name !== 'oggi' ? undefined : e.dataset.mid || e.dataset.side || e.dataset.now || e.classList.contains('focal') ? 'mid' : 'side', e }));
      const w = items[0]?.e.offsetWidth || 300;
      const gap = 14;
      const cols = vw < 700 ? 3 : vw >= 1000 && items.length > 7 ? 5 : 3;
      const { pos, box } = place(items, { cols, w, gap, ky: vw < 700 ? 0.8 : 1.3 });
      const half = Math.max(vw / 2, box.r + 28, -box.l + 28);
      const view = vh - top - bot; // lo spazio che si vede davvero, fra testata e barra
      const up = Math.max(view / 2, -box.t + 20);
      const down = Math.max(view / 2, box.b + 20);
      canvas.style.width = `${Math.round(half * 2)}px`;
      canvas.style.height = `${Math.round(top + up + down + bot)}px`;
      for (const it of items) { const p = pos.get(it.id); it.e.style.left = `${Math.round(half + p.x)}px`; it.e.style.top = `${Math.round(top + up + p.y)}px`; }
      // se ci sta tutto nello schermo si centra l'insieme, altrimenti la prima carta
      const off = box.b - box.t <= view ? (box.t + box.b) / 2 : 0;
      origin = { x: Math.round(half - vw / 2), y: Math.max(0, Math.round(up + off - view / 2)) };
    }
    const k = keep.get(keyAt()) || { x: 0, y: 0 };
    f.scrollLeft = origin.x + k.x;
    f.scrollTop = origin.y + k.y;
    home();
  }

  /** Con il mouse: prendi lo sfondo e sposta la board. */
  function pan(f) {
    f.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button || e.target.closest('.card,button,a')) return;
      const s = { x: e.clientX, y: e.clientY, l: f.scrollLeft, t: f.scrollTop };
      f.classList.add('panning');
      f.setPointerCapture(e.pointerId);
      const mv = (v) => { f.scrollLeft = s.l - (v.clientX - s.x); f.scrollTop = s.t - (v.clientY - s.y); };
      const up = () => { f.classList.remove('panning'); f.removeEventListener('pointermove', mv); f.removeEventListener('pointerup', up); f.removeEventListener('pointercancel', up); };
      f.addEventListener('pointermove', mv); f.addEventListener('pointerup', up); f.addEventListener('pointercancel', up);
    });
  }

  // ---------------------------------------------------------------- azioni
  /** Ferma il cronometro. Se è rimasto acceso a lungo chiede quanto hai lavorato davvero. */
  function stopThen(label, fn, text) {
    const run = S.now;
    const el = run ? (Date.now() - run.since) / 60000 : 0;
    const go_ = (min) => { commit(label, () => { stopTask(S, Date.now(), min); fn?.(); }); toast(text(), { undo: true }); };
    if (el <= LONG) { go_(null); return; }
    const k = S.tasks.find((x) => x.id === run.id);
    let m = Math.round(Math.min(el, Math.max(30, leftOf({ ...S, now: null }, k, Date.now()) || 60)) / 15) * 15;
    const out = h('output', {}, fmtMin(m));
    const step = (d) => { m = Math.min(Math.floor(el), Math.max(0, m + d)); out.textContent = fmtMin(m); };
    sheet('quanto hai lavorato davvero?', [
      h('p', { class: 'muted' }, `il cronometro di «${k.what}» è acceso da ${fmtMin(el)}.`),
      stepper(out, () => step(-15), () => step(15), 'tempo'),
      h('button', { class: 'btn primary wide', onclick: () => { closeSheets(); go_(m); } }, 'segna questo'),
      h('button', { class: 'btn ghost wide', onclick: () => { closeSheets(); go_(el); } }, `no, proprio ${fmtMin(el)}`)]);
  }
  const begin = (id) => {
    const start = () => commit('inizio', () => startTask(S, id));
    if (S.now && S.now.id !== id && Date.now() - S.now.since > LONG * 60000) stopThen('inizio', () => startTask(S, id), () => 'iniziata.');
    else { const was = S.now && S.tasks.find((k) => k.id === S.now.id); start(); toast(was && was.id !== id ? `iniziata. «${was.what}» è in pausa.` : 'iniziata.', { undo: true }); if (at.name === 'oggi') center(true); else go('#/'); }
  };
  const halt = () => stopThen('pausa', null, () => 'in pausa. il tempo fatto è segnato.');
  const finish = (id) => {
    const k = S.tasks.find((x) => x.id === id);
    const text = () => { const n = nextOf(S, schedule(S, Date.now())); return `fatto: ${k.what}.${n ? ` poi c’è «${n.k.what}»${n.b ? `, ${n.b.day === today() ? '' : `${dayName(n.b.day)} `}alle ${clock(n.b.start)}` : ''}.` : ' non resta altro.'}`; };
    if (S.now?.id === id) stopThen('fatto', () => toggleTask(S, id), text);
    else { commit('fatto', () => toggleTask(S, id)); toast(text(), { undo: true }); }
  };
  const first = (name) => { const w = String(name || '').trim(); const f = w.split(/\s+/)[0]; return f.length < 3 ? w : f; };
  const openWa = (text) => window.open(waLink('', text), '_blank', 'noopener');
  const remind = (k) => openWa(`ciao ${first(k.who)}, ${titleOf(k) ? `per «${titleOf(k)}» ` : ''}aspetto: ${k.what}${k.due ? `. eravamo d’accordo per ${dayName(k.due)}` : ''}. a che punto siamo?`);
  /** Il messaggio si offre solo se la data regge: l'app non fa promettere ciò che non ci sta. */
  function promiseMsg(k) {
    const a = artistOf(k);
    const r = check(S, Date.now()).get(k.id);
    if (!a || !k.due || !isMine(S, k) || !r || verdict(r) === 'no') return null;
    const m = S.msgs.find((x) => x.taskId === k.id);
    const said = m && askFrom(S, m).said;
    const text = said && said !== k.due && said >= today() ? `ciao ${first(a)}, per «${about(k)}» ${dayName(said)} non ce la faccio. ${dayName(k.due)} sì: ti va bene?` : `ciao ${first(a)}, ${titleOf(k) ? `per «${titleOf(k)}»: ` : ''}${k.what}. è pronto entro ${dayName(k.due)}.`;
    return [`scrivi a ${first(a)}`, () => openWa(text)];
  }

  // ---------------------------------------------------------------- messaggi
  let morph = null; // la carta del messaggio diventa la carta dell'impegno
  function accept(m, a, due) {
    const now = Date.now();
    const before = check(S, now);
    const mine = a.type !== 'promise';
    const k = commit('impegno', () => {
      const n = addTask(S, a.trackId, { who: mine ? S.me.name || 'io' : m.who, what: a.what, due, min: mine ? a.min : null, guess: a.guess, kind: a.kind, per: mine && !a.trackId ? m.who : '' });
      closeMsg(S, m.id, n.id);
      morph = [n.id, m.id];
      return n;
    });
    said(k, before, now, due ? 'segnato' : 'segnato, senza data');
  }
  /** Dopo una promessa: com'è andata, annulla e la risposta pronta se la data regge. */
  function said(k, before, now, plain) {
    const after = check(S, now);
    const r = after.get(k.id);
    const g = hurt(before, after, k.id);
    const p = promiseMsg(k);
    const b = isMine(S, k) && !k.done ? schedule(S, now).first.get(k.id) : null;
    toast(!k.due && !b ? `${plain}.` : `${b ? `${dayName(b.day)} alle ${clock(b.start)}` : dayName(k.due)}${r ? `, ${verdictText(r)}` : ''}.${g.length ? ` però ${nameList(g)} ${push(g.length)}.` : ''}`, { undo: true, actions: p && !g.length ? [p] : [] });
  }
  const drop = (m, text) => { commit('messaggio', () => closeMsg(S, m.id)); toast(text, { undo: true }); };

  function openPaste(from = '', seed = '') {
    const text = h('textarea', { class: 'field', rows: 5, placeholder: 'ciao! riesci a mandarmi il mix entro venerdì?', 'aria-label': 'messaggio', maxlength: 20000 }, seed);
    const who = h('input', { class: 'field', value: from, placeholder: 'chi te l’ha scritto', 'aria-label': 'chi te l’ha scritto', maxlength: 40 });
    const names = people(S).map((p) => p.name).slice(0, 10);
    const chips = h('div', { class: 'chips' });
    const whoBox = h('div', {}, h('p', { class: 'lab mono' }, 'chi te l’ha scritto'), chips, who);
    const found = h('p', { class: 'muted small', 'aria-live': 'polite' });
    let sent = false;
    const parsed = () => readPaste(text.value, { me: S.me.name, who: who.value });
    const draw = () => {
      chips.replaceChildren(...names.map((n) => h('button', { type: 'button', class: `chip${keyOf(n) === keyOf(who.value) ? ' on' : ''}`, 'aria-pressed': String(keyOf(n) === keyOf(who.value)), onclick: () => { who.value = n; draw(); } }, n)));
      const l = readPaste(text.value, { me: S.me.name });
      const chat = parseChat(text.value).length > 0;
      whoBox.hidden = chat;
      found.textContent = chat ? (l.length ? `${l.length === 1 ? 'un messaggio' : `${l.length} messaggi`} di ${[...new Set(l.map((x) => x.who))].join(', ')}.` : 'qui ci sono solo messaggi tuoi.') : '';
    };
    text.addEventListener('input', draw);
    who.addEventListener('input', draw);
    const grab = navigator.clipboard?.readText ? h('button', { type: 'button', class: 'btn', onclick: async () => { try { const t = await navigator.clipboard.readText(); if (t) text.value = t; draw(); } catch { text.focus(); toast('il browser non mi lascia leggere gli appunti. incolla tu.'); } } }, 'prendi dagli appunti') : null;
    const add = () => {
      const list = parsed();
      if (!list.length) { text.focus(); text.classList.add('bad'); return; }
      if (!list[0].who) { who.focus(); who.classList.add('bad'); return; }
      sent = true;
      const n = commit('messaggi', () => addMsgs(S, list));
      closeSheets();
      if (at.name !== 'oggi' && at.name !== 'persona') go('#/');
      if (n.length) requestAnimationFrame(() => reveal(n[n.length - 1].id));
      toast(n.length ? (n.length === 1 ? 'eccolo sulla board.' : `${n.length} messaggi sulla board.`) : 'questo c’era già.', { undo: n.length > 0 });
    };
    sheet('ti hanno scritto?', [h('form', { class: 'taskform', onsubmit: (e) => { e.preventDefault(); add(); } },
      h('p', { class: 'muted' }, 'incolla qui il messaggio. leggo cosa ti chiede e per quando, e ti preparo la risposta. resta su questo dispositivo.'),
      text, h('div', { class: 'row pasterow' }, grab), found, whoBox,
      h('div', { class: 'taskacts' }, h('button', { type: 'submit', class: 'btn primary wide' }, 'metti sulla board')))],
    { dismissed: () => { if (!sent && text.value.trim()) toast('messaggio non aggiunto.', { actions: [['riprendi', () => openPaste(who.value, text.value)]] }); } });
    draw();
    setTimeout(() => text.focus(), 60);
  }

  /** Spostare cambia il giorno in cui la fai. La scadenza si tocca solo se il giorno nuovo viene dopo. */
  function moveTo(id, day) {
    const now = Date.now();
    const k = real(id);
    const mine = isMine(S, k);
    const before = check(S, now);
    commit('sposta', () => updateTask(S, id, !mine ? { due: day } : { day, due: !k.due || k.due < day ? day : k.due }));
    if (!mine) { toast(`${k.who}: ${dayName(day)}.`, { undo: true }); return; }
    const after = check(S, now);
    const r = after.get(id);
    const g = hurt(before, after, id);
    const m = promiseMsg(k);
    const b = schedule(S, now, { days: 62 }).first.get(id);
    toast(`${dayName(day)}${b?.day === day ? ` alle ${clock(b.start)}` : ''}${r ? `, ${verdictText(r)}` : ''}.${g.length ? ` però ${nameList(g)} ${push(g.length)}.` : ''}`, { undo: true, actions: m && !g.length ? [m] : [] });
  }

  // ---------------------------------------------------------------- spostare a mano
  let dragging = null;
  function drag(el, k) {
    let sx = 0, sy = 0, timer = null, armed = false, pid = null;
    const lift = () => {
      if (!el.isConnected || dragging) return;
      const r = el.getBoundingClientRect();
      dragging = { cancel: () => end(false), id: k.id, el, ox: sx, oy: sy, f: fieldEl(), sl: fieldEl()?.scrollLeft || 0, st: fieldEl()?.scrollTop || 0, target: null };
      el.classList.add('lift');
      el.style.setProperty('--w', `${r.width}px`);
      navigator.vibrate?.(8);
      tray(k);
    };
    const over = (x, y) => {
      const f = dragging.f;
      el.style.translate = `${x - dragging.ox + (f ? f.scrollLeft - dragging.sl : 0)}px ${y - dragging.oy + (f ? f.scrollTop - dragging.st : 0)}px`;
      const under = document.elementsFromPoint(x, y).filter((e) => !el.contains(e));
      // sopra i giorni conta solo il giorno: gli spazi fra uno e l'altro non fanno niente
      const hit = under.some((e) => e.closest('.tray')) ? under.find((e) => e.closest('.slot')) : under.find((e) => e.closest('[data-day],[data-now]'));
      const t = hit?.closest('[data-day],[data-now]') || null;
      if (t !== dragging.target) { dragging.target?.classList.remove('hot'); t?.classList.add('hot'); dragging.target = t; }
      dragging.x = x; dragging.y = y;
    };
    const up = (e) => { if (e.pointerId === pid) end(true); };
    const cancel = (e) => { if (e.pointerId === pid) end(false); };
    const end = (ok) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      clearTimeout(timer);
      armed = false;
      if (dragging?.el !== el) return;
      const { target: t, x } = dragging;
      dragging = null;
      el.classList.remove('lift');
      el.style.translate = '';
      document.querySelector('.tray')?.remove();
      document.body.classList.remove('dragging-task');
      t?.classList.remove('hot');
      if (x != null) { el.dataset.moved = '1'; setTimeout(() => delete el.dataset.moved, 60); }
      if (!ok || !t) return;
      if (t.dataset.now) { if (isMine(S, k)) begin(k.id); return; }
      const day = t.dataset.day;
      if (day !== (isMine(S, k) ? sch.first.get(k.id)?.day : k.due)) moveTo(k.id, day);
    };
    el.addEventListener('pointerdown', (e) => {
      if (e.button || armed || dragging || e.target.closest('.round-btn,.cta')) return;
      // si ascolta la finestra: una presa vicino al bordo, o un gesto veloce, non si perde
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', cancel);
      sx = e.clientX; sy = e.clientY; pid = e.pointerId; armed = true;
      if (e.pointerType !== 'mouse') timer = setTimeout(() => { if (armed) lift(); }, 260);
    });
    const move = (e) => {
      if (!armed || e.pointerId !== pid) return;
      const far = Math.hypot(e.clientX - sx, e.clientY - sy);
      if (dragging?.el === el) { if (e.pointerType === 'mouse' && !e.buttons) { end(false); return; } over(e.clientX, e.clientY); return; }
      if (e.pointerType === 'mouse') { if (!e.buttons) { end(false); return; } if (far > 6) { lift(); over(e.clientX, e.clientY); } } else if (far > 9) { end(false); }
    };
    el.addEventListener('touchmove', (e) => { if (dragging?.el === el) e.preventDefault(); }, { passive: false });
    el.addEventListener('contextmenu', (e) => { if (armed || dragging) e.preventDefault(); });
    el.addEventListener('dragstart', (e) => e.preventDefault());
  }

  /** Mentre sposti: i prossimi giorni in basso, ognuno dice subito se ci sta. */
  function tray(k) {
    document.querySelector('.tray')?.remove();
    const mine = isMine(S, k);
    const now = Date.now();
    const before = check(S, now);
    const cell = (day) => {
      const after = check(S, now, { [k.id]: { due: day, start: null } });
      const r = after.get(k.id);
      const g = mine ? hurt(before, after, k.id) : [];
      const bad = mine && (verdict(r) === 'no' || g.length);
      return h('div', { class: `slot${bad ? ' no' : ''}`, dataset: { day } }, h('b', {}, dayShort(day)), h('span', {}, day.slice(8).replace(/^0/, '')), h('small', {}, !mine ? '' : verdict(r) === 'no' ? verdictText(r) : g.length ? `toglie posto a ${g.length}` : verdictText(r)));
    };
    document.body.append(h('div', { class: 'tray', 'aria-hidden': 'true' }, mine ? h('div', { class: 'slot now-slot', dataset: { now: 1 } }, h('b', {}, 'adesso'), h('small', {}, 'inizia')) : null, Array.from({ length: 7 }, (_, i) => cell(addDays(today(), i)))));
    document.body.classList.add('dragging-task');
  }

  // ---------------------------------------------------------------- fogli
  const stepper = (out, less, more, what) => h('div', { class: 'stepper' }, h('button', { type: 'button', class: 'icon-btn big', 'aria-label': `meno ${what}`, onclick: less }, '−'), out, h('button', { type: 'button', class: 'icon-btn big', 'aria-label': `più ${what}`, onclick: more }, '+'));

  // ---------------------------------------------------------------- dillo: a voce o scrivendo
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const wdText = (wd) => { const l = [1, 2, 3, 4, 5, 6, 0].filter((d) => wd.includes(d)); return l.length === 7 ? 'ogni giorno' : l.join() === '1,2,3,4,5' ? 'dal lunedì al venerdì' : `ogni ${l.map((d) => WD[d]).join(', ')}`; };

  /** Parli o scrivi, vedi cosa ho capito e dove lo metto, confermi. Prima della conferma non cambia niente. */
  function openSay(seed = '') {
    const text = h('textarea', { class: 'field say-in', rows: 3, placeholder: 'domani devo finire il mix, ci metto 3 ore, poi palestra. alle 18 chiamo marco', 'aria-label': 'cosa devi fare', maxlength: 2000 }, seed);
    const out = h('ul', { class: 'say-list' });
    const note = h('p', { class: 'muted small', role: 'status' });
    const ok = h('button', { type: 'submit', class: 'btn primary wide' }, 'metti sulla board');
    const skip = new Set();
    let acts = [];
    let sent = false;
    let rec = null;
    const keyOfAct = (a) => JSON.stringify(a);

    const draw = () => {
      const now = Date.now();
      const u = text.value.trim() ? understand(S, text.value, now) : { acts: [], miss: [] };
      acts = u.acts.filter((a) => !skip.has(keyOfAct(a)));
      const far = Math.min(62, Math.max(30, ...acts.map((a) => Math.round((Date.parse(a.day || a.f?.day || today()) - Date.parse(today())) / 864e5) + 1)));
      const was = schedule(S, now, { days: far });
      const next = structuredClone(S);
      const ids = applyActs(next, acts, now);
      const then = schedule(next, now, { days: far });
      const c = check(next, now);
      out.replaceChildren(...acts.map((a, i) => {
        const b = ids[i] && then.first.get(ids[i]);
        const k = ids[i] && next.tasks.find((x) => x.id === ids[i]);
        const r = k && !k.done ? c.get(k.id) : null;
        const when = b ? `${dayName(b.day)} ${span(b)}` : k?.day ? `${dayName(k.day)}${k.start != null ? ` alle ${clock(k.start)}` : ''}` : k?.due ? `entro ${dayName(k.due)}, più avanti` : 'non trovo ancora un posto';
        const clash = k && !k.done ? clashOf(next, k) : null;
        const no = clash ? `a quell’ora c’è già «${clash}»` : verdict(r) === 'no' ? `è troppo, ${verdictText(r)}` : '';
        const [name, line, why] = a.do === 'add' ? [a.what, when, [no, a.min == null ? 'durata da decidere' : a.usual ? `${fmtMin(a.min)}, di solito ci metti così` : a.guess ? `${fmtMin(a.min)}, stima mia` : fmtMin(a.min), b?.why, a.due && b && a.due !== b.day ? `entro ${dayName(a.due)}` : ''].filter(Boolean).join(' · ')]
          : a.do === 'edit' ? [a.what, `cambio: ${when}`, no] : a.do === 'done' ? [a.what, 'segno fatto', ''] : a.do === 'drop' ? [a.what, 'tolgo', '']
            : a.do === 'fixed' ? [a.title, `${wdText(a.wd)}, ${clock(a.start)}–${clock(a.end)}`, 'lo tengo occupato ogni settimana']
              : a.do === 'day' ? ['la tua giornata', a.f.from != null ? `comincia alle ${clock(a.f.from)}` : a.f.to != null ? `finisce ${a.f.to >= 1440 ? 'a mezzanotte' : `alle ${clock(a.f.to)}`}` : `${a.f.focus === 'pomeriggio' ? 'il' : 'la'} ${a.f.focus} rendi di più`, '']
                : ['ore libere', `${a.date ? dayName(a.date) : a.wd.map((d) => WD[d]).join(', ')}: ${a.min ? fmtMin(a.min) : 'chiuso'}`, ''];
        return h('li', { class: `say-row${no ? ' no' : ''}` }, h('div', {}, h('b', {}, name), h('span', {}, line), why ? h('small', {}, why) : null),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': `lascia stare: ${name}`, title: 'lascia stare', onclick: () => { skip.add(keyOfAct(a)); draw(); } }, icon('x', 18)));
      }));
      const moved = [...then.first].filter(([id, b]) => b.type === 'flex' && !ids.includes(id) && was.first.has(id) && (was.first.get(id).day !== b.day || was.first.get(id).start !== b.start)).map(([id]) => id);
      const msg = [...u.miss, moved.length ? `per fare posto ${moved.length === 1 ? 'si sposta' : 'si spostano'} ${nameList(moved)}.` : ''].filter(Boolean).join(' ');
      if (note.textContent !== msg) note.textContent = msg;
      ok.disabled = !acts.length;
    };
    let wait = 0;
    text.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(draw, 180); });

    const micT = h('span', {}, 'parla');
    const mic = SR ? h('button', { type: 'button', class: 'btn wide mic', 'aria-pressed': 'false' }, icon('voci', 20), micT) : null;
    const hush = () => { rec?.stop(); };
    const ended = () => { rec = null; if (mic) { mic.classList.remove('on'); mic.setAttribute('aria-pressed', 'false'); micT.textContent = 'parla'; } };
    mic?.addEventListener('click', () => {
      if (rec) { hush(); return; }
      const start = text.value.trim();
      rec = new SR();
      const me = rec;
      me.lang = 'it-IT'; me.interimResults = true; me.continuous = true;
      me.onresult = (e) => { if (rec !== me) return; text.value = [start, [...e.results].map((x) => x[0].transcript.trim()).join(' ')].filter(Boolean).join(', ').slice(0, 2000); draw(); };
      me.onerror = (e) => { if (e.error !== 'aborted' && e.error !== 'no-speech') note.textContent = e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'il browser non mi dà il microfono. scrivi pure, o usa il microfono della tastiera.' : 'non riesco ad ascoltare adesso. scrivi pure.'; };
      me.onend = () => { if (rec === me) ended(); };
      try { me.start(); mic.classList.add('on'); mic.setAttribute('aria-pressed', 'true'); micT.textContent = 'ti ascolto, tocca per finire'; } catch { ended(); }
    });

    const send = () => {
      clearTimeout(wait);
      draw();
      if (!acts.length) { text.focus(); return; }
      sent = true;
      const now = Date.now();
      const ids = commit('ciò che hai detto', () => applyActs(S, acts, now));
      closeSheets();
      const put = ids.map((id) => id && schedule(S, now, { days: 30 }).first.get(id)).filter(Boolean).sort((a, b) => a.day.localeCompare(b.day) || a.start - b.start);
      if (put.length) requestAnimationFrame(() => reveal(put[0].id));
      const one = ids.length === 1 && S.tasks.find((k) => k.id === ids[0] && !k.done && k.day);
      toast(!put.length && one ? `segnato per ${dayName(one.day)}.` : put.length ? `${put.length === 1 ? 'a posto' : `${put.length} cose a posto, la prima`}: ${dayName(put[0].day)} alle ${clock(put[0].start)}.` : 'fatto.', { undo: true });
    };
    sheet('cosa devi fare?', [h('form', { class: 'taskform', onsubmit: (e) => { e.preventDefault(); send(); } },
      text, mic, mic ? h('p', { class: 'muted small' }, 'la voce la trascrive il browser, che può mandarla al suo servizio. il testo resta qui.') : null,
      out, note, h('div', { class: 'taskacts' }, ok)),
    h('div', { class: 'row say-more' }, h('button', { class: 'btn', onclick: () => { sent = true; openPaste(); } }, 'incolla un messaggio'), h('button', { class: 'btn ghost', onclick: () => { sent = true; openTask({ what: text.value }); } }, 'scelgo io i dettagli'))],
    { dismissed: () => { clearTimeout(wait); const me = rec; rec = null; me?.abort(); if (!sent && text.value.trim()) toast('non ho aggiunto niente.', { actions: [['riprendi', () => openSay(text.value)]] }); } });
    hideToast();
    draw();
    setTimeout(() => text.focus(), 60);
  }

  /** Cosa so di te: quello che hai detto e quello che ho visto. Si cambia e si dimentica. */
  function openHabits() {
    const now = Date.now();
    const hhmm = (m) => clock(m % 1440).padStart(5, '0');
    const time = (label, key) => { const e = h('input', { class: 'field', type: 'time', step: 900, value: hhmm(S.day[key]), 'aria-label': label }); e.addEventListener('change', () => { if (!e.value) return; const [x, y] = e.value.split(':').map(Number); const m = x * 60 + y || (key === 'to' ? 1440 : 0); commit('la tua giornata', () => setDay(S, { [key]: m })); openHabits(); toast('salvato.', { undo: true }); }); return h('label', {}, h('span', {}, label), e); };
    const redo = (label, fn, text) => { commit(label, fn); openHabits(); toast(text, { undo: true }); };
    const seen = learned(S, now);
    sheet('le tue abitudini', [
      h('p', { class: 'lab mono' }, 'la tua giornata'),
      h('div', { class: 'row daytimes' }, time('dalle', 'from'), time('alle', 'to')),
      h('p', { class: 'lab mono' }, 'quando rendi di più'),
      h('div', { class: 'chips' }, ['', ...WINDOWS].map((w) => h('button', { class: `chip${S.day.focus === w ? ' on' : ''}`, 'aria-pressed': String(S.day.focus === w), onclick: () => redo('quando rendi di più', () => setDay(S, { focus: w }), 'salvato.') }, w || 'non so'))),
      h('p', { class: 'lab mono' }, 'ogni settimana'),
      S.fixed.length ? h('ul', { class: 'say-list' }, S.fixed.map((f) => h('li', { class: 'say-row' }, h('div', {}, h('b', {}, f.title), h('span', {}, `${wdText(f.wd)}, ${clock(f.start)}–${clock(f.end)}`)), h('button', { class: 'icon-btn', 'aria-label': `togli ${f.title}`, title: 'togli', onclick: () => redo('impegno fisso', () => dropFixed(S, f.id), 'tolto.') }, icon('x', 18)))))
        : h('p', { class: 'muted' }, 'niente di fisso. puoi dirmi «lavoro dal lunedì al venerdì dalle 9 alle 18».'),
      h('p', { class: 'lab mono' }, 'cosa ho imparato'),
      seen.length ? h('ul', { class: 'say-list' }, seen.map((x) => h('li', { class: 'say-row' }, h('div', {}, h('b', {}, x.word), h('span', {}, x.why), h('small', {}, `visto ${x.n} volte${x.min ? ` · ci metti ${fmtMin(x.min)}` : ''}`)), h('button', { class: 'icon-btn', 'aria-label': `dimentica ${x.word}`, title: 'dimentica', onclick: () => redo('abitudine', () => forget(S, x.word, now), 'dimenticata.') }, icon('x', 18)))))
        : h('p', { class: 'muted' }, 'ancora niente. dopo tre volte che fai la stessa cosa so a che ora la fai, e quanto ci metti se usi «inizia».'),
      S.sess.length ? h('button', { class: 'btn ghost wide', onclick: () => redo('abitudini', () => forget(S, null, Date.now()), 'dimenticato tutto.') }, 'dimentica tutto') : null]);
  }

  function openLate() {
    const now = Date.now();
    const list = late(S, now);
    const b = bestMove(S, now);
    const bt = b && S.tasks.find((k) => k.id === b.id);
    sheet(list.length === 1 ? 'una cosa non ci sta' : `${list.length} cose non ci stanno`, [
      b ? h('div', { class: 'advice' },
        h('p', {}, `lo spostamento che aiuta di più: «${bt.what}» (${[titleOf(bt), artistOf(bt)].filter(Boolean).join(', ')}) da ${dayName(bt.due)} a ${dayName(b.due)}. ${b.fixed === b.total ? 'così ci sta tutto.' : `ne sistema ${b.fixed} su ${b.total}.`}`),
        h('button', { class: 'btn primary', onclick: () => { closeSheets(); moveTo(b.id, b.due); } }, `sposta a ${dayName(b.due)}`))
        : h('p', { class: 'muted' }, 'spostarne una sola non basta. togli qualcosa, accorcia una stima o libera delle ore.'),
      h('ul', { class: 'rel-list' }, list.map(({ task: k, r }) => h('li', {}, h('button', { class: 'rel-row', onclick: () => openTask({ id: k.id }) },
        h('span', { class: `shape sh-${k.kind} mid` }, cover(k.trackId)),
        h('span', { class: 'rel-text' }, h('b', {}, k.what), h('span', { class: 'mono muted' }, [titleOf(k), artistOf(k), k.due < today() ? `era per ${dayName(k.due)}` : dayName(k.due)].filter(Boolean).join(' · '))),
        h('span', { class: 'mono' }, verdictText(r)))))),
      h('button', { class: 'btn ghost wide', onclick: openHours }, 'correggi le ore')]);
  }

  function openHours() {
    const draft = { week: [...S.hours.week], days: { ...S.hours.days } };
    let weekly = !S.hours.set;
    let dirty = false;
    const t = today();
    const week = Array.from({ length: 7 }, (_, i) => addDays(t, i));
    const extra = new Set(Object.keys(draft.days).filter((d) => d > week[6]));
    const other = h('input', { class: 'field', type: 'date', min: t, 'aria-label': 'un altro giorno' });
    const otherBox = h('label', { class: 'other-day' }, h('span', {}, 'un altro giorno'), other);
    const list = h('div', { class: 'hours' });
    const note = h('p', { class: 'muted small', 'aria-live': 'polite' });
    const mode = h('div', { class: 'chips' });
    const val = (d) => (weekly ? draft.week[dowOf(d)] : draft.days[d] ?? draft.week[dowOf(d)]);
    const put = (d, m) => {
      dirty = true;
      const v = Math.min(DAY_MAX, Math.max(0, m));
      if (weekly) { draft.week[dowOf(d)] = v; for (const x of Object.keys(draft.days)) if (dowOf(x) === dowOf(d)) delete draft.days[x]; } else draft.days[d] = v;
    };
    const say = () => {
      const now = Date.now();
      const n = late({ ...S, hours: { ...draft, set: true } }, now).length;
      const cap = 1440 - new Date().getHours() * 60 - new Date().getMinutes();
      note.textContent = `${val(t) > cap ? `di oggi conto ${fmtMin(cap)}: poi è mezzanotte. ` : ''}${n ? `con queste ore ${n === 1 ? 'una cosa non ci sta' : `${n} cose non ci stanno`}.` : 'con queste ore ci sta tutto.'}`;
    };
    const draw = () => {
      mode.replaceChildren(...[[true, 'ogni settimana'], [false, 'solo questi giorni']].map(([v, l]) => h('button', { type: 'button', class: `chip${weekly === v ? ' on' : ''}`, 'aria-pressed': String(weekly === v), onclick: () => { weekly = v; draw(); } }, l)));
      otherBox.hidden = weekly;
      list.replaceChildren(...(weekly ? week : [...week, ...[...extra].sort()]).map((d) => {
        const out = h('output', {});
        const paint = () => { out.textContent = val(d) ? fmtMin(val(d)) : 'chiuso'; say(); };
        const row = h('div', { class: 'hour-row', dataset: { d } }, h('span', {}, weekly ? WD[dowOf(d)] : dayName(d)), stepper(out, () => { put(d, val(d) - 30); paint(); }, () => { put(d, val(d) + 30); paint(); }, `ore ${weekly ? WD[dowOf(d)] : dayName(d)}`));
        paint();
        return row;
      }));
    };
    draw();
    other.addEventListener('change', () => {
      const d = other.value;
      if (!d || d < t) return;
      if (!week.includes(d)) { extra.add(d); put(d, 0); }
      other.value = '';
      draw();
      list.querySelector(`[data-d="${d}"]`)?.scrollIntoView({ block: 'nearest' });
    });
    const saveHours = () => {
      dirty = false;
      commit('ore libere', () => {
        draft.week.forEach((m, i) => { if (m !== S.hours.week[i]) setHours(S, i, m); });
        S.hours.days = {};
        for (const [d, m] of Object.entries(draft.days)) if (d >= t) setHours(S, d, m);
        S.hours.set = true;
      });
      closeSheets();
      toast('ore salvate.', { undo: true });
    };
    sheet('ore libere', [mode, list, otherBox, h('button', { class: 'btn ghost wide', onclick: () => { if (dirty) saveHours(); openHabits(); } }, 'orari, impegni fissi e abitudini'), h('div', { class: 'taskacts' }, note, h('button', { class: 'btn primary wide', onclick: saveHours }, 'salva'))],
      { dismissed: () => { if (dirty) toast('le ore nuove non sono salvate.', { actions: [['salva', saveHours]] }); } });
  }

  /** Aggiungi o cambia una cosa da fare: la risposta arriva mentre scegli il giorno. { id } per cambiare, { tid, what } per aggiungere. */
  function openTask({ id = null, tid = null, what: seed = '', msg = null, due: wish }) {
    const ask = msg && askFrom(S, msg);
    const old = id ? S.tasks.find((k) => k.id === id) : null;
    const f = old ? { ...old } : { trackId: tid || '', per: '', start: null, who: S.me.name || 'io', what: seed, due: null, min: TYPICAL.altro, guess: true, kind: 'altro' };
    if (ask) Object.assign(f, { what: ask.what, trackId: ask.trackId || '', per: ask.trackId || ask.type === 'promise' ? '' : msg.who, due: wish ?? ask.due, min: ask.min, guess: ask.guess, kind: ask.kind, who: ask.type === 'promise' ? msg.who : f.who });
    f.trackId ||= '';
    const touched = { track: !!(old || tid || ask), due: !!(old || ask), min: !!(old || ask), kind: !!(old || ask) };
    const what = h('input', { class: 'field', value: f.what, placeholder: 'mix 3 ore entro venerdì', 'aria-label': 'cosa', maxlength: 140 });
    const track = h('select', { class: 'field', 'aria-label': 'brano' }, h('option', { value: '' }, 'nessun brano'), S.tracks.map((t) => h('option', { value: t.id }, [t.title, t.artist].filter(Boolean).join(', '))), h('option', { value: '+' }, '+ nuovo brano'));
    const nt = h('input', { class: 'field', placeholder: C.newTrackTitle, 'aria-label': C.newTrackTitle, maxlength: 80 });
    const na = h('input', { class: 'field', value: msg && !ask.trackId ? msg.who : '', placeholder: C.newTrackWith, 'aria-label': C.newTrackWith, maxlength: 40 });
    const fresh = h('div', { class: 'row fresh' }, nt, na);
    const per = h('input', { class: 'field', value: f.per || '', placeholder: 'per chi, se serve', 'aria-label': 'per chi', maxlength: 40 });
    const hour = h('input', { class: 'field', type: 'time', step: 300, 'aria-label': 'ora precisa' });
    const hours = h('div', { class: 'row hourbox' });
    const slot = h('p', { class: 'muted small' });
    const who = h('div', { class: 'chips' });
    const kinds = h('div', { class: 'chips' });
    const days = h('div', { class: 'daystrip', role: 'group', 'aria-label': 'entro quando' });
    const date = h('input', { class: 'field', type: 'date', 'aria-label': 'altra data' });
    const dur = h('output', {});
    const guess = h('p', { class: 'muted small' });
    const say = h('div', { class: 'answer' });
    const acts = h('div', { class: 'row' });
    const short = h('p', { class: 'short', role: 'status' });
    const hourBox = h('div', {}, h('p', { class: 'lab mono' }, 'a che ora'), hours, slot);
    const durBox = h('div', {}, h('p', { class: 'lab mono' }, 'quanto ci vuole'), stepper(dur, () => bump(-30), () => bump(30), 'tempo'), guess);
    const KEY = id || NEW;
    let saved = false;
    const artist = () => (f.trackId === '+' ? na.value.trim() : f.trackId ? trackOf(S, f.trackId)?.artist || '' : per.value.trim());
    /** Ciò che si salverebbe adesso: serve anche per dire a che ora finirebbe. */
    const patchOf = (due) => ({ what: old || ask ? what.value : nameFrom(what.value, dueFrom(what.value, Date.now())), who: f.who, due, min: old || mine() ? f.min : null, guess: f.guess, kind: f.kind, per: f.trackId ? '' : per.value, start: f.start, day: f.start != null ? (old?.day && old.start != null && due === old.due ? old.day : due) : old && old.start == null && due === old.due ? old.day : null });
    const where = (due) => { const n = Date.now(); const k = { id: KEY, at: n, spent: 0, trackId: null, done: false, win: null, ...old, ...patchOf(due) }; return schedule({ ...S, tasks: [...S.tasks.filter((x) => x.id !== KEY), k] }, n).first.get(KEY); };
    const mine = () => isMine(S, f);
    const bump = (d) => { f.min = Math.min(6000, Math.max(15, f.min == null ? TYPICAL[f.kind] : f.min + d)); if (f.min === 45 && d > 0) f.min = 30; f.guess = false; touched.min = true; draw(); };
    const over = (due) => ({ [KEY]: { who: f.who, min: f.min, due, start: f.start } });
    const chip = (label, on, fn) => h('button', { type: 'button', class: `chip${on ? ' on' : ''}`, 'aria-pressed': String(on), onclick: fn }, label);

    function draw() {
      // rifare i bottoni senza perdere il fuoco della tastiera
      const a = document.activeElement;
      const box = [who, kinds, days, hours, acts].find((b) => b.contains(a));
      const at = box ? [...box.querySelectorAll('button')].indexOf(a) : -1;
      const now = Date.now();
      const before = check(S, now);
      fresh.hidden = f.trackId !== '+';
      per.hidden = !!f.trackId || !mine();
      track.value = f.trackId;
      who.replaceChildren(...[...new Set([S.me.name || 'io', artist(), mine() ? '' : f.who].filter(Boolean))].map((p) => chip(p === (S.me.name || 'io') ? 'io' : p, mine() ? p === (S.me.name || 'io') : p === f.who, () => { f.who = p; draw(); })));
      kinds.replaceChildren(...KINDS.map((x) => chip(x, x === f.kind, () => { f.kind = x; touched.kind = true; if (!touched.min) { f.min = TYPICAL[x]; f.guess = true; } draw(); })));
      durBox.hidden = !mine();
      dur.textContent = f.min == null ? '?' : fmtMin(f.min);
      guess.textContent = f.min == null ? 'senza una durata non posso dirti se ci sta.' : f.guess ? 'è una stima mia, non tua. correggila.' : old?.spent ? `già fatti ${fmtMin(spentOf(S, old, now))}.` : '';
      const t = today();
      const list = Array.from({ length: 14 }, (_, i) => addDays(t, i));
      const keep = days.scrollLeft;
      days.replaceChildren(...list.map((d) => {
        const after = check(S, now, over(d));
        const r = mine() ? after.get(KEY) : null;
        const bad = r && (verdict(r) === 'no' || hurt(before, after, KEY).length);
        const free = fmtMin(freeOn(S, d, now));
        return h('button', { type: 'button', class: `slot${f.due === d ? ' on' : ''}${bad ? ' no' : ''}`, 'aria-pressed': String(f.due === d), 'aria-label': `${dayName(d)}${r ? `, ${verdict(r) === 'no' ? verdictText(r) : bad ? 'toglie posto ad altro' : verdictText(r)}` : `, ${free} libere`}`, onclick: () => { f.due = f.due === d && f.start == null ? null : d; touched.due = true; draw(); } },
          h('b', {}, dayShort(d)), h('span', {}, d.slice(8).replace(/^0/, '')), h('small', {}, r ? (verdict(r) === 'no' ? 'no' : bad ? 'stretto' : verdict(r) === 'pelo' ? 'al pelo' : 'ci sta') : ''));
      }));
      days.scrollLeft = keep;
      date.value = f.due || '';
      hourBox.hidden = !mine();
      if (document.activeElement !== hour) hour.value = f.start == null ? '' : clock(f.start).padStart(5, '0');
      hours.replaceChildren(chip('la sceglie tempo', f.start == null, () => { f.start = null; hour.value = ''; draw(); }), hour);
      const b = mine() && f.start == null ? where(f.due) : null;
      const clash = f.start != null && mine() ? clashOf(S, { ...patchOf(f.due), id: KEY }) : null;
      slot.textContent = f.start != null ? (clash ? `a quell’ora c’è già «${clash}».` : 'ora precisa: non la sposto.') : b ? `${dayName(b.day)} alle ${clock(b.start)}${b.why ? `: ${b.why}` : ''}.` : 'non trovo ancora un posto.';
      const after = check(S, now, over(f.due));
      const r = mine() && f.due ? after.get(KEY) : null;
      const v = verdict(r);
      const g = r ? hurt(before, after, KEY) : [];
      const bad = v === 'no' || g.length > 0;
      const alt = bad ? firstFit(S, { id: KEY, who: f.who, min: f.min }, now) : null;
      say.className = `answer${bad ? ' no' : ''}`;
      say.hidden = !r;
      const line = !r ? '' : `${f.due < t ? `era per ${dayName(f.due)}. oggi` : dayName(f.due)}: ${v === 'no' ? `no, ${verdictText(r)}` : g.length ? `sì, ma ${nameList(g)} ${push(g.length)}` : verdictText(r)}`;
      if (short.textContent !== line) short.textContent = line;
      if (r) {
        say.replaceChildren(h('span', {}, `fino a ${dayName(f.due)} hai ${fmtMin(r.free)} libere e ${fmtMin(r.load)} di lavoro, contando ciò che scade prima.`),
          why(over(f.due), KEY));
      }
      acts.replaceChildren(...[
        alt && alt !== f.due ? h('button', { type: 'button', class: 'btn primary', onclick: () => save(alt) }, `${dayName(alt)}, ci sta`) : null,
        h('button', { type: 'submit', class: `btn${alt && alt !== f.due ? '' : ' primary'}` }, old ? 'salva' : bad ? 'aggiungi lo stesso' : 'aggiungi'),
        old && mine() && S.now?.id !== id ? h('button', { type: 'button', class: 'btn', onclick: () => { if (save(f.due, true)) begin(id); } }, 'inizia') : null,
        old ? h('button', { type: 'button', class: 'btn', onclick: () => { closeSheets(); finish(id); } }, 'fatto') : null,
      ].filter(Boolean));
      if (at >= 0) [...box.querySelectorAll('button')][Math.min(at, box.querySelectorAll('button').length - 1)]?.focus({ preventScroll: true });
    }

    /** Il conto, in chiaro. */
    let shown = false;
    function why(ov, key) {
      const now = Date.now();
      const rows = [];
      for (const k of queue(S, now, ov)) {
        const l = leftOf(S, k, now);
        if (l != null) rows.push(h('li', { class: k.id === key ? 'me' : '' }, h('span', {}, `${k.id === NEW ? (f.what || 'questa') : k.what}, ${dayName(k.day)}`), h('span', { class: 'mono' }, fmtMin(l))));
        if (k.id === key) break;
      }
      return h('details', { open: shown, ontoggle: (e) => { shown = e.target.open; } }, h('summary', {}, 'fammi vedere il conto'), h('ul', {}, rows));
    }

    // si scrive in una riga: data, durata, brano e tipo si capiscono dalle parole, finché non li tocchi tu
    const read = () => {
      f.what = what.value;
      const low = f.what.toLowerCase();
      if (!touched.kind) f.kind = kindOf(f.what);
      if (!touched.due) f.due = dueFrom(f.what, Date.now());
      if (!touched.min) { const m = minutesFrom(f.what); f.min = m || TYPICAL[f.kind]; f.guess = !m; }
      if (!touched.track) { const t = S.tracks.find((x) => x.title.length > 2 && low.includes(x.title.toLowerCase())) || S.tracks.find((x) => x.artist.length > 2 && low.includes(x.artist.toLowerCase())); if (t) f.trackId = t.id; }
      draw();
    };
    what.addEventListener('input', read);
    track.addEventListener('change', () => { const was = artist(); f.trackId = track.value; touched.track = true; if (!mine() && f.who === was) f.who = artist() || S.me.name || 'io'; draw(); if (f.trackId === '+') nt.focus(); });
    na.addEventListener('input', draw);
    per.addEventListener('input', draw);
    hour.addEventListener('change', () => { const [x, y] = hour.value.split(':').map(Number); f.start = hour.value ? x * 60 + y : null; if (f.start != null && !f.due) { f.due = today(); touched.due = true; } draw(); });
    date.addEventListener('change', () => { f.due = date.value || null; if (!f.due) f.start = null; touched.due = true; draw(); });

    function save(due = f.due, quiet = false) {
      if (!what.value.trim()) { what.focus(); what.classList.add('bad'); return false; }
      if (f.trackId === '+' && !nt.value.trim()) { nt.focus(); nt.classList.add('bad'); return false; }
      const now = Date.now();
      const before = check(S, now);
      const patch = patchOf(due);
      const k = commit(old ? 'modifica' : 'cosa da fare', () => {
        const trackId = f.trackId === '+' ? addTrack(S, { title: nt.value, artist: na.value }).id : f.trackId || null;
        if (!old) { const n = addTask(S, trackId, patch); if (msg && n) { closeMsg(S, msg.id, n.id); morph = [n.id, msg.id]; } return n; }
        old.trackId = trackId;
        if (!mine() && S.now?.id === id) stopTask(S);
        return updateTask(S, id, patch);
      });
      saved = true;
      closeSheets();
      if (quiet) return true;
      said(k, before, now, old ? 'salvato' : 'aggiunta, senza data');
      return true;
    }

    const reply = old && !old.done ? promiseMsg(old) : null;
    sheet(old ? 'cosa da fare' : 'cosa devi fare?', [msg ? h('blockquote', { class: 'quoted' }, h('b', {}, msg.who || 'qualcuno'), msg.text) : null, h('form', { class: 'taskform', onsubmit: (e) => { e.preventDefault(); save(); } },
      h('label', { class: 'lab mono' }, 'cosa'), what,
      h('label', { class: 'lab mono' }, 'brano'), track, fresh, per,
      h('p', { class: 'lab mono' }, 'entro quando'), days, h('div', { class: 'row datebox' }, date, h('button', { type: 'button', class: 'btn ghost', onclick: () => { f.due = null; f.start = null; touched.due = true; draw(); } }, 'senza data')),
      say, hourBox, durBox,
      h('p', { class: 'lab mono' }, 'che lavoro è'), kinds,
      h('p', { class: 'lab mono' }, 'a chi tocca'), who, h('div', { class: 'taskacts' }, short, acts),
      old ? h('div', { class: 'row' }, reply ? h('button', { type: 'button', class: 'btn', onclick: () => { closeSheets(); reply[1](); } }, reply[0]) : null, old.trackId ? h('button', { type: 'button', class: 'btn ghost', onclick: () => { closeSheets(); go(`#/t/${old.trackId}`); } }, 'apri il brano') : null,
        h('button', { type: 'button', class: 'btn danger', onclick: () => { commit('elimina', () => deleteTask(S, id)); closeSheets(); toast('tolta.', { undo: true }); } }, 'elimina')) : null)],
    { dismissed: () => { if (!old && !saved && what.value.trim()) toast('non aggiunta.', { actions: [['riprendi', () => openTask({ tid, msg, what: what.value })]] }); } });
    hideToast();
    if (!old && !msg && seed) read(); else draw();
    if (f.due) requestAnimationFrame(() => days.querySelector('.on')?.scrollIntoView({ inline: 'center', block: 'nearest' }));
    if (!old) setTimeout(() => what.focus(), 60);
  }

  // ---------------------------------------------------------------- movimento e orologio
  let rects = null;
  let focusKey = null;
  /** Prima di ridisegnare: dove sono le carte e cosa ha il fuoco. */
  function capture() {
    dragging?.cancel();
    rects = new Map([...document.querySelectorAll('.board .card')].map((e) => [e.dataset.id, e.getBoundingClientRect()]));
    const a = document.activeElement;
    const box = a?.closest?.('.board .card');
    const cls = a && ['b-check', 'b-ask', 'b-play', 'b-open'].find((x) => a.classList.contains(x));
    focusKey = a?.dataset?.f ? `[data-f="${CSS.escape(a.dataset.f)}"]` : box ? `.board .card[data-id="${CSS.escape(box.dataset.id)}"] .${cls || 'card-open'}` : null;
  }
  /** Dopo: le carte scivolano dal posto vecchio al nuovo. */
  function settle() {
    seen = marks();
    lay();
    if (morph) { const r = rects?.get(morph[1]); if (r) rects.set(morph[0], r); morph = null; }
    if (focusKey) document.querySelector(focusKey)?.focus({ preventScroll: true });
    if (!rects?.size || reduced()) return;
    for (const e of document.querySelectorAll('.board .card')) {
      const a = rects.get(e.dataset.id);
      if (!a) { e.animate([{ opacity: 0, transform: 'scale(.94)' }, {}], { duration: 240, easing: 'ease-out' }); continue; }
      const b = e.getBoundingClientRect();
      const x = a.left - b.left;
      const y = a.top - b.top;
      if (Math.abs(x) + Math.abs(y) > 2) e.animate([{ transform: `translate(${x}px,${y}px)` }, {}], { duration: 380, easing: 'cubic-bezier(.16,1,.3,1)' });
    }
  }
  let rz = 0;
  window.addEventListener('resize', () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { if (!dragging) lay(); }); });
  const marks = () => { const now = Date.now(); return JSON.stringify([today(), Math.ceil(freeOn(S, today(), now) / 5), [...schedule(S, now).first].filter(([, b]) => b.day === today()).map(([id, b]) => [id, b.start]), pastFixed(S, now).length, [...check(S, now)].map(([, r]) => (verdict(r) === 'no' ? verdictText(r) : verdict(r)))]); };
  let seen = '';
  function tick() {
    if (dragging || document.body.classList.contains('sheet-open')) return;
    if (!fieldEl()) return;
    // si ridisegna tutto solo se è cambiato qualcosa che si vede
    const m = marks();
    if (seen !== m) { ctx.render(); return; }
    const k = S.now && S.tasks.find((x) => x.id === S.now.id);
    if (k) document.querySelector('.runbox')?.replaceWith(runBox(k, Date.now()));
  }
  setInterval(tick, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });

  return { view, openSay, openHabits, openTask, openPaste, finish, doneList, capture, settle };
}
