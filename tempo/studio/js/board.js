// La board: al centro ciò che stai facendo, intorno il resto diviso per vicinanza. Si sposta a mano o dal foglio.
// Qui c'è solo l'interfaccia: i conti stanno in plan.js e people.js, i posti in layout.js, l'aspetto delle carte in cards.js, le modifiche in store.js.
import { trackOf, addTrack, addTask, updateTask, deleteTask, startTask, stopTask, toggleTask, setHours, addMsgs, closeMsg } from './store.js';
import {
  KINDS, TYPICAL, DAY_MAX, NEW, addDays, dowOf, isMine, kindOf, minutesFrom, nameFrom, fmtMin, spentOf, leftOf, setOn, freeOn,
  check, verdict, verdictText, hurt, late, firstFit, bestMove, zones, nextUp, queue,
} from './plan.js';
import { h, dateKey } from './util.js';
import { dueFrom, parseChat } from './chat.js';
import { waLink } from './share.js';
import { cover } from './covers.js';
import { icon } from './icons.js';
import { C } from './copy.js';
import { people, askFrom, readPaste, keyOf } from './people.js';
import { place } from './layout.js';
import { card, face, orb, dots, skinOf } from './cards.js';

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
  const artistOf = (k) => trackOf(S, k.trackId)?.artist || '';
  const nameList = (ids) => { const l = ids.map((id) => S.tasks.find((k) => k.id === id)?.what).filter(Boolean); return l.length > 2 ? `«${l[0]}» e altre ${l.length - 1}` : l.map((x) => `«${x}»`).join(' e '); };
  const push = (n) => (n > 1 ? 'non ci stanno più' : 'non ci sta più');

  // ---------------------------------------------------------------- viste
  // tre modi di guardare le stesse carte: oggi (intorno a ciò che fai), settimana (ogni giorno un posto), persone
  let at = { name: 'oggi' };
  const listOf = (route) => (route.name === 'persona' ? people(S).find((p) => p.key === keyOf(route.arg)) : null);

  function view(route = { name: 'oggi' }) {
    at = route;
    const now = Date.now();
    const who = listOf(route);
    const kids = route.name === 'settimana' ? weekKids(now) : route.name === 'persone' ? peopleKids() : route.name === 'persona' ? personKids(who, now) : todayKids(now);
    const field = h('div', { class: `surface f-${route.name}`, tabindex: 0, role: 'region', 'aria-label': `board: ${who?.name || route.name}. scorri in ogni direzione` }, h('div', { class: 'canvas' }, kids));
    pan(field);
    field.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(home); }, { passive: true });
    return h('main', { class: 'board' }, header(route, who, now), field,
      h('button', { class: 'recenter glass round', hidden: true, 'aria-label': 'torna al centro', title: 'torna al centro', onclick: () => center(true) }, icon('target', 22)));
  }

  function header(route, who, now) {
    const t = today();
    const mine = queue(S, now).filter((k) => k.day === t);
    const load = mine.reduce((a, k) => a + (leftOf(S, k, now) || 0), 0);
    const tab = (name, n) => {
      const on = route.name === name || (name === 'persone' && route.name === 'persona');
      return h('a', { class: `lens${on ? ' on' : ''}`, href: name === 'oggi' ? '#/' : `#/${name}`, 'aria-current': on ? 'page' : null, onclick: () => { if (route.name === name) center(true); } }, name, on && n ? h('small', {}, String(n)) : null, name === 'persone' && !on && openMsgs().length ? h('span', { class: 'dot-new' }, h('span', { class: 'sr' }, 'messaggi nuovi')) : null);
    };
    const d = new Date(now);
    return h('header', { class: 'bhead' },
      h('div', { class: 'bhead-top' },
        h('button', { class: 'bhead-hours', onclick: openHours, dataset: { f: 'hours' }, 'aria-label': `${WD[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}. ${fmtMin(freeOn(S, t, now))} libere, ${fmtMin(load)} da fare. correggi le ore` },
          h('span', {}, `${WD[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`),
          h('span', { class: 'soft' }, setOn(S, t) ? `${fmtMin(freeOn(S, t, now))} libere` : 'oggi chiuso', load ? ` · ${fmtMin(load)} da fare` : '')),
        h('button', { class: 'bhead-me', onclick: ctx.openSettings, 'aria-label': 'profilo e impostazioni' }, face(S.me.name, 46))),
      h('h1', { class: 'sr' }, who?.name || route.name),
      h('nav', { class: 'lenses', 'aria-label': 'viste della board' }, tab('oggi', mine.length), tab('settimana', 0), tab('persone', route.name === 'persone' ? people(S).length : 0)));
  }

  /** Le carte di oggi, dalla più vicina al centro alla più lontana. */
  function todayKids(now) {
    const c = check(S, now);
    const run = S.now && S.tasks.find((k) => k.id === S.now.id);
    const k0 = run || nextUp(S, now);
    const msgs = openMsgs();
    const all = queue(S, now);
    const rest = all.filter((k) => k !== k0 && k.id !== k0?.id);
    const z = zones(S, now);
    const far = addDays(today(), 7);
    const soon = addDays(today(), 1);
    const bad = late(S, now);
    if (!k0 && !msgs.length && !z.altri.length) return [startCard(), S.tasks.some((k) => k.done) ? doneCard() : null];
    return [
      k0 ? focal(S.tasks.find((k) => k.id === k0.id), c.get(k0.id), now) : calmCard(),
      bad.length ? lateCard(bad, now) : null,
      msgs.slice(0, 4).map((m) => msgCard(m, now)),
      msgs.length > 4 ? moreCard(msgs.length - 4) : null,
      rest.filter((k) => k.day <= soon).map((k) => taskCard(k, c.get(k.id), now)),
      z.altri.filter((k) => k.due && k.due <= soon).map((k) => taskCard(k, null, now)),
      S.hours.set || !all.length ? null : hoursCard(),
      rest.filter((k) => k.day > soon && k.day <= far).map((k) => taskCard(k, c.get(k.id), now)),
      z.altri.filter((k) => !k.due || k.due > soon).map((k) => taskCard(k, null, now, 'mini')),
      z.senza.filter((k) => k.id !== k0?.id).map((k) => taskCard(k, null, now, 'mini')),
      rest.filter((k) => k.day > far).map((k) => taskCard(k, c.get(k.id), now, 'mini')),
      pasteCard(), S.tasks.some((k) => k.done) ? doneCard() : null];
  }

  /** La settimana: ogni giorno è un posto, le carte stanno dove scadono. */
  function weekKids(now) {
    const c = check(S, now);
    const t = today();
    const q = queue(S, now);
    const others = S.tasks.filter((k) => !k.done && !isMine(S, k));
    const isle = (key, title, sub, list, data) => h('section', { class: `isle${key === t ? ' is-today' : ''}`, 'aria-label': title.join(' '), dataset: data },
      h('header', {}, h('h2', {}, title[0], title[1] ? h('small', {}, title[1]) : null), data.day ? h('button', { class: 'isle-hours', onclick: openHours, dataset: { f: `h-${key}` }, 'aria-label': `${title.join(' ')}: ${sub}. correggi le ore` }, sub) : h('p', {}, sub)),
      list.map((k) => taskCard(k, c.get(k.id), now, 'mini')),
      list.length || !data.day ? null : h('p', { class: 'isle-empty' }, setOn(S, key) ? 'libero' : 'chiuso'));
    const days = Array.from({ length: 7 }, (_, i) => addDays(t, i)).map((d) => {
      const list = [...q.filter((k) => k.day === d), ...others.filter((k) => k.due && (k.due < t ? t : k.due) === d)];
      const load = q.filter((k) => k.day === d).reduce((a, k) => a + (leftOf(S, k, now) || 0), 0);
      return isle(d, [d === t ? 'oggi' : d === addDays(t, 1) ? 'domani' : WD[dowOf(d)], d.slice(8).replace(/^0/, '')], `${setOn(S, d) ? `${fmtMin(freeOn(S, d, now))} libere` : 'chiuso'}${load ? ` · ${fmtMin(load)} da fare` : ''}`, list, { day: d });
    });
    const last = addDays(t, 6);
    const dopo = [...q.filter((k) => k.day > last), ...others.filter((k) => k.due > last)];
    const senza = S.tasks.filter((k) => !k.done && !k.due);
    return [...days,
      dopo.length ? isle('dopo', ['più avanti'], dopo.length === 1 ? 'una cosa' : `${dopo.length} cose`, dopo, { pick: 1 }) : null,
      isle('senza', ['senza data'], senza.length === 1 ? 'una cosa' : senza.length ? `${senza.length} cose` : 'lascia qui per togliere la data', senza, { none: 1, ...(senza.length ? {} : { empty: 1 }) })];
  }

  function peopleKids() {
    const list = people(S);
    if (!list.length) return [card('info', { data: { id: 'p0' } }, h('h2', { class: 'card-title' }, 'ancora nessuno'), h('p', {}, 'le persone arrivano da «con chi» nei brani, dalle cose che aspetti e dai messaggi che incolli.'), h('div', { class: 'card-acts' }, h('button', { class: 'cta', onclick: () => openPaste() }, 'incolla un messaggio')))];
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
      p.owe.map((k) => taskCard(k, c.get(k.id), now)),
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
  const openCard = (el, id) => (e) => { if (el().dataset.moved) { delete el().dataset.moved; e.preventDefault(); return; } openTask({ id }); };

  function taskCard(k, r, now, size = '') {
    const mine = isMine(S, k);
    const v = mine ? verdict(r) : null;
    const over = k.due && k.due < today();
    const running = S.now?.id === k.id;
    const dur = mine ? (k.min == null ? null : fmtMin(leftOf(S, k, now))) : null;
    const state = running ? 'in corso' : !mine ? (over ? 'in ritardo' : 'lo aspetti') : k.min == null ? 'quanto dura?' : k.due ? verdictText(r) : 'senza data';
    const name = personOf(k);
    let el = null;
    const self = () => el;
    const title = h('button', { class: 'card-title card-open', dataset: { f: `t-${k.id}` }, 'aria-label': `${[k.what, titleOf(k), mine ? null : `lo aspetti da ${k.who}`, whenOf(k), dur, k.due && mine ? state : null].filter(Boolean).join(', ')}. apri`, onclick: openCard(self, k.id) }, k.what);
    const sub = h('p', { class: 'card-sub' }, [whenOf(k), dur].filter(Boolean).join(' · '));
    const act = mine ? round('check', `segna fatto: ${k.what}`, () => finish(k.id), 'b-check') : round('chat', `chiedi a ${k.who}`, () => remind(k), 'b-ask');
    const pill = h('span', { class: `pill v-${v || 'x'}` }, state);
    el = card(`job ${size || 'mid'}${mine ? '' : ' theirs'}${v === 'no' || over ? ' no' : ''}`, { skin: skinOf(S, k.trackId), sq: size ? 36 : 46, data: { id: k.id } },
      whoRow(name, titleOf(k), act),
      size ? [title, h('div', { class: 'mini-foot' }, sub, v === 'no' || v === 'pelo' || !mine || k.min == null || running ? pill : null)]
        : [h('div', { class: 'mid-row' }, orb(k.kind), h('div', { class: 'mid-t' }, title, sub)),
          h('div', { class: 'card-foot' }, h('div', { class: 'foot-l' }, h('span', { class: 'foot-lab' }, 'stato'), pill),
            mine && !running ? round('play', `inizia: ${k.what}`, () => begin(k.id), 'b-play') : mine ? null : round('check', `arrivato: ${k.what}`, () => finish(k.id), 'b-check'))]);
    drag(el, k);
    return el;
  }

  /** La carta al centro: ciò che stai facendo, o la prossima. */
  function focal(k, r, now) {
    const run = S.now?.id === k.id;
    const v = verdict(r);
    let el = null;
    const self = () => el;
    el = card(`focal job${run ? ' run' : ''}${v === 'no' ? ' no' : ''}`, { skin: skinOf(S, k.trackId), sq: 52, data: { id: k.id, now: 1 } },
      whoRow(artistOf(k), titleOf(k), round('open', `apri ${k.what}`, () => openTask({ id: k.id }), 'b-open')),
      run ? runBox(k, now) : h('div', { class: 'focal-orb' }, orb(k.kind)),
      h('p', { class: 'focal-kick' }, run ? 'adesso' : 'la prossima'),
      h('button', { class: 'card-title big-t card-open', dataset: { f: `t-${k.id}` }, 'aria-label': `${k.what}. apri`, onclick: openCard(self, k.id) }, k.what),
      h('p', { class: 'card-sub' }, [whenOf(k), run || k.min == null ? null : fmtMin(leftOf(S, k, now)), r && k.due ? verdictText(r) : k.min == null ? 'quanto dura?' : null].filter(Boolean).join(' · ')),
      h('div', { class: 'card-acts' }, run
        ? [h('button', { class: 'cta', dataset: { f: 'done' }, onclick: () => finish(k.id) }, 'fatto'), h('button', { class: 'cta soft-cta', dataset: { f: 'go' }, onclick: () => halt() }, 'pausa')]
        : [h('button', { class: 'cta', dataset: { f: 'go' }, onclick: () => begin(k.id) }, 'inizia'), round('check', `segna fatto: ${k.what}`, () => finish(k.id), 'b-check big-b')]));
    drag(el, k);
    return el;
  }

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
    const yes = (due) => (t ? accept(m, a, due) : openTask({ msg: m, due }));
    let line = '';
    let acts = [];
    const btn = (label, fn, soft) => h('button', { class: `cta${soft ? ' soft-cta' : ''}`, onclick: fn }, label);
    if (a.type === 'promise') {
      line = `si prende l’impegno${a.due ? ` per ${dayName(a.due)}` : ''}. lo tengo tra le cose che aspetti?`;
      acts = [btn('sì, lo aspetto', () => (t ? accept(m, a, a.due) : openTask({ msg: m }))), btn('cambia', () => openTask({ msg: m }), 1)];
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
      whoRow(m.who, t ? t.title : 'quale brano?', h('span', { class: 'tag' }, 'nuovo')),
      h('blockquote', { class: m.text.length > 90 ? 'long' : '' }, m.text),
      h('p', { class: 'msg-line' }, line),
      h('div', { class: 'card-acts' }, acts),
      a.type === 'note' ? null : h('button', { class: 'quiet', onclick: () => drop(m, 'tolto dalla board.') }, 'non è un impegno', h('span', { class: 'sr' }, `: messaggio di ${name}`)));
  }

  const infoCard = (id, title, text, acts, cls = '') => card(`info ${cls}`, { data: { id } }, h('h2', { class: 'card-title' }, title), text ? h('p', {}, text) : null, h('div', { class: 'card-acts' }, acts));
  const startCard = () => infoCard('i-start', 'cosa hai promesso, e a chi?', 'scrivi la prima cosa, o incolla il messaggio di chi te l’ha chiesta. ti dico subito se ci sta.', [
    h('button', { class: 'cta', onclick: () => openTask({}) }, 'aggiungi'), h('button', { class: 'cta soft-cta', onclick: () => openPaste() }, 'incolla'),
    S.tracks.length ? null : h('button', { class: 'quiet', onclick: ctx.loadDemo }, C.demo)], 'focal');
  const calmCard = () => infoCard('i-calm', 'niente da fare adesso', 'il resto tocca ad altri.', [h('button', { class: 'cta', onclick: () => openTask({}) }, 'aggiungi')], 'focal');
  const lateCard = (bad, now) => infoCard('i-late', bad.length === 1 ? 'una cosa non ci sta' : `${bad.length} cose non ci stanno`, `«${bad[0].task.what}», ${dayName(bad[0].task.day)}: ${verdictText(bad[0].r)}.`, [h('button', { class: 'cta', dataset: { f: 'late' }, onclick: openLate }, bestMove(S, now) ? 'cosa sposto?' : 'vedi')], 'alarm');
  const hoursCard = () => infoCard('i-hours', '4 ore al giorno?', 'è quello che conto adesso, sabato e domenica chiusi. se non è vero, neanche i miei «ci sta» lo sono.', [
    h('button', { class: 'cta', dataset: { f: 'fix' }, onclick: openHours }, 'correggi'), h('button', { class: 'cta soft-cta', onclick: () => { commit('ore libere', () => { S.hours.set = true; }); toast('bene, conto così.', { undo: true }); } }, 'è giusto')]);
  const smallCard = (id, ic, text, fn) => card('mini tool-card', { sq: 36, data: { id } }, h('button', { class: 'card-open', dataset: { f: id }, onclick: fn }, icon(ic, 22), h('span', {}, text)));
  const pasteCard = () => smallCard('i-paste', 'paste', 'incolla un messaggio', () => openPaste());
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
    if (at.name === 'settimana') { origin = { x: 0, y: 0 }; } else {
      const items = [...canvas.children].map((e) => ({ id: e.dataset.id, h: e.offsetHeight, e }));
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
    const text = () => { const n = nextUp(S, Date.now()); return `fatto: ${k.what}.${n ? ` poi c’è «${n.what}».` : ' non resta altro.'}`; };
    if (S.now?.id === id) stopThen('fatto', () => toggleTask(S, id), text);
    else { commit('fatto', () => toggleTask(S, id)); toast(text(), { undo: true }); }
  };
  const first = (name) => { const w = String(name || '').trim(); const f = w.split(/\s+/)[0]; return f.length < 3 ? w : f; };
  const openWa = (text) => window.open(waLink('', text), '_blank', 'noopener');
  const remind = (k) => openWa(`ciao ${first(k.who)}, per «${titleOf(k)}» aspetto: ${k.what}${k.due ? `. eravamo d’accordo per ${dayName(k.due)}` : ''}. a che punto siamo?`);
  /** Il messaggio si offre solo se la data regge: l'app non fa promettere ciò che non ci sta. */
  function promiseMsg(k) {
    const a = artistOf(k);
    const r = check(S, Date.now()).get(k.id);
    if (!a || !k.due || !isMine(S, k) || !r || verdict(r) === 'no') return null;
    const m = S.msgs.find((x) => x.taskId === k.id);
    const said = m && askFrom(S, m).said;
    const text = said && said !== k.due && said >= today() ? `ciao ${first(a)}, per «${titleOf(k)}» ${dayName(said)} non ce la faccio. ${dayName(k.due)} sì: ti va bene?` : `ciao ${first(a)}, per «${titleOf(k)}»: ${k.what}. è pronto entro ${dayName(k.due)}.`;
    return [`scrivi a ${first(a)}`, () => openWa(text)];
  }

  // ---------------------------------------------------------------- messaggi
  let morph = null; // la carta del messaggio diventa la carta dell'impegno
  function accept(m, a, due) {
    const now = Date.now();
    const before = check(S, now);
    const mine = a.type !== 'promise';
    const k = commit('impegno', () => {
      const n = addTask(S, a.trackId, { who: mine ? S.me.name || 'io' : m.who, what: a.what, due, min: mine ? a.min : null, guess: a.guess, kind: a.kind });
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
    toast(!k.due ? `${plain}.` : `${dayName(k.due)}${r ? `: ${verdictText(r)}` : ''}.${g.length ? ` però ${nameList(g)} ${push(g.length)}.` : ''}`, { undo: true, actions: p && !g.length ? [p] : [] });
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

  function moveTo(id, due, order = null) {
    const now = Date.now();
    const k = S.tasks.find((x) => x.id === id);
    const before = check(S, now);
    commit('sposta', () => { updateTask(S, id, { due }); order?.forEach((x, i) => updateTask(S, x, { ord: i + 1 })); });
    if (!isMine(S, k)) { toast(due ? `${k.who}: ${dayName(due)}.` : 'senza data.', { undo: true }); return; }
    const after = check(S, now);
    const r = after.get(id);
    const g = hurt(before, after, id);
    const m = promiseMsg(k);
    toast(!due ? 'tolta la data.' : `${dayName(due)}: ${verdictText(r)}.${g.length ? ` però ${nameList(g)} ${push(g.length)}.` : ''}`, { undo: true, actions: m && !g.length ? [m] : [] });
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
      const hit = under.some((e) => e.closest('.tray')) ? under.find((e) => e.closest('.slot')) : under.find((e) => e.closest('[data-day],[data-now],[data-pick],[data-none]'));
      const t = hit?.closest('[data-day],[data-now],[data-pick],[data-none]') || null;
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
      const { target: t, x, y } = dragging;
      dragging = null;
      el.classList.remove('lift');
      el.style.translate = '';
      document.querySelector('.tray')?.remove();
      document.body.classList.remove('dragging-task');
      t?.classList.remove('hot');
      if (x != null) { el.dataset.moved = '1'; setTimeout(() => delete el.dataset.moved, 60); }
      if (!ok || !t) return;
      if (t.dataset.now) { if (isMine(S, k)) begin(k.id); return; }
      if (t.dataset.pick) { openTask({ id: k.id }); return; }
      if (t.dataset.none) { if (k.due) moveTo(k.id, null); return; }
      const day = t.dataset.day;
      const cards = [...t.querySelectorAll('.card.job')].filter((c) => c !== el);
      let order = null;
      if (cards.length) {
        let i = cards.findIndex((c) => { const r = c.getBoundingClientRect(); return y < r.top || (y < r.bottom && x < r.left + r.width / 2); });
        if (i < 0) i = cards.length;
        order = cards.map((c) => c.dataset.id);
        order.splice(i, 0, k.id);
      }
      const same = (k.due && k.due < today() ? today() : k.due) === day;
      if (same) { if (order) { commit('ordine', () => order.forEach((id, i) => updateTask(S, id, { ord: i + 1 }))); toast('ordine cambiato.', { undo: true }); } return; }
      moveTo(k.id, day, order);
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
      const after = check(S, now, { [k.id]: { due: day } });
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
      h('button', { class: 'btn ghost wide', onclick: openHours }, 'correggi le ore libere')]);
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
    sheet('ore libere per la musica', [mode, list, otherBox, h('div', { class: 'taskacts' }, note, h('button', { class: 'btn primary wide', onclick: saveHours }, 'salva'))],
      { dismissed: () => { if (dirty) toast('le ore nuove non sono salvate.', { actions: [['salva', saveHours]] }); } });
  }

  /** Aggiungi o cambia una cosa da fare: la risposta arriva mentre scegli il giorno. { id } per cambiare, { tid, what } per aggiungere. */
  function openTask({ id = null, tid = null, what: seed = '', msg = null, due: wish }) {
    const ask = msg && askFrom(S, msg);
    const old = id ? S.tasks.find((k) => k.id === id) : null;
    const f = old ? { ...old } : { trackId: tid || (S.tracks.length ? S.tracks[0].id : '+'), who: S.me.name || 'io', what: seed, due: null, min: TYPICAL.altro, guess: true, kind: 'altro' };
    if (ask) Object.assign(f, { what: ask.what, trackId: ask.trackId || '+', due: wish ?? ask.due, min: ask.min, guess: ask.guess, kind: ask.kind, who: ask.type === 'promise' ? msg.who : f.who });
    const touched = { track: !!(old || tid || ask), due: !!(old || ask), min: !!(old || ask), kind: !!(old || ask) };
    const what = h('input', { class: 'field', value: f.what, placeholder: 'mix 3 ore entro venerdì', 'aria-label': 'cosa', maxlength: 140 });
    const track = h('select', { class: 'field', 'aria-label': 'brano' }, S.tracks.map((t) => h('option', { value: t.id }, [t.title, t.artist].filter(Boolean).join(', '))), h('option', { value: '+' }, '+ nuovo brano'));
    const nt = h('input', { class: 'field', placeholder: C.newTrackTitle, 'aria-label': C.newTrackTitle, maxlength: 80 });
    const na = h('input', { class: 'field', value: msg && !ask.trackId ? msg.who : '', placeholder: C.newTrackWith, 'aria-label': C.newTrackWith, maxlength: 40 });
    const fresh = h('div', { class: 'row fresh' }, nt, na);
    const who = h('div', { class: 'chips' });
    const kinds = h('div', { class: 'chips' });
    const days = h('div', { class: 'daystrip', role: 'group', 'aria-label': 'entro quando' });
    const date = h('input', { class: 'field', type: 'date', 'aria-label': 'altra data' });
    const dur = h('output', {});
    const guess = h('p', { class: 'muted small' });
    const say = h('div', { class: 'answer' });
    const acts = h('div', { class: 'row' });
    const short = h('p', { class: 'short', role: 'status' });
    const durBox = h('div', {}, h('p', { class: 'lab mono' }, 'quanto ci vuole'), stepper(dur, () => bump(-30), () => bump(30), 'tempo'), guess);
    const KEY = id || NEW;
    let saved = false;
    const artist = () => (f.trackId === '+' ? na.value.trim() : trackOf(S, f.trackId)?.artist || '');
    const mine = () => isMine(S, f);
    const bump = (d) => { f.min = Math.min(6000, Math.max(15, f.min == null ? TYPICAL[f.kind] : f.min + d)); if (f.min === 45 && d > 0) f.min = 30; f.guess = false; touched.min = true; draw(); };
    const over = (due) => ({ [KEY]: { who: f.who, min: f.min, due } });
    const chip = (label, on, fn) => h('button', { type: 'button', class: `chip${on ? ' on' : ''}`, 'aria-pressed': String(on), onclick: fn }, label);

    function draw() {
      // rifare i bottoni senza perdere il fuoco della tastiera
      const a = document.activeElement;
      const box = [who, kinds, days, acts].find((b) => b.contains(a));
      const at = box ? [...box.querySelectorAll('button')].indexOf(a) : -1;
      const now = Date.now();
      const before = check(S, now);
      fresh.hidden = f.trackId !== '+';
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
        return h('button', { type: 'button', class: `slot${f.due === d ? ' on' : ''}${bad ? ' no' : ''}`, 'aria-pressed': String(f.due === d), 'aria-label': `${dayName(d)}${r ? `, ${verdict(r) === 'no' ? verdictText(r) : bad ? 'toglie posto ad altro' : verdictText(r)}` : `, ${free} libere`}`, onclick: () => { f.due = f.due === d ? null : d; touched.due = true; draw(); } },
          h('b', {}, dayShort(d)), h('span', {}, d.slice(8).replace(/^0/, '')), h('small', {}, r ? (verdict(r) === 'no' ? 'no' : bad ? 'stretto' : verdict(r) === 'pelo' ? 'al pelo' : 'ci sta') : ''));
      }));
      days.scrollLeft = keep;
      date.value = f.due || '';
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
    date.addEventListener('change', () => { f.due = date.value || null; touched.due = true; draw(); });

    function save(due = f.due, quiet = false) {
      if (!what.value.trim()) { what.focus(); what.classList.add('bad'); return false; }
      if (f.trackId === '+' && !nt.value.trim()) { nt.focus(); nt.classList.add('bad'); return false; }
      const now = Date.now();
      const before = check(S, now);
      const patch = { what: old || ask ? what.value : nameFrom(what.value, dueFrom(what.value, Date.now())), who: f.who, due, min: old || mine() ? f.min : null, guess: f.guess, kind: f.kind };
      const k = commit(old ? 'modifica' : 'cosa da fare', () => {
        const trackId = f.trackId === '+' ? addTrack(S, { title: nt.value, artist: na.value }).id : f.trackId;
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
    sheet(old ? 'cosa da fare' : 'cosa prometti?', [msg ? h('blockquote', { class: 'quoted' }, h('b', {}, msg.who || 'qualcuno'), msg.text) : null, old || msg || tid ? null : h('button', { class: 'btn wide paste-in', onclick: () => { saved = true; closeSheets(true); openPaste('', ''); } }, icon('paste', 18), 'incolla un messaggio'), h('form', { class: 'taskform', onsubmit: (e) => { e.preventDefault(); save(); } },
      h('label', { class: 'lab mono' }, 'cosa'), what,
      h('label', { class: 'lab mono' }, 'brano'), track, fresh,
      h('p', { class: 'lab mono' }, 'entro quando'), days, h('div', { class: 'row datebox' }, date, h('button', { type: 'button', class: 'btn ghost', onclick: () => { f.due = null; touched.due = true; draw(); } }, 'senza data')),
      say, durBox,
      h('p', { class: 'lab mono' }, 'che lavoro è'), kinds,
      h('p', { class: 'lab mono' }, 'a chi tocca'), who, h('div', { class: 'taskacts' }, short, acts),
      old ? h('div', { class: 'row' }, reply ? h('button', { type: 'button', class: 'btn', onclick: () => { closeSheets(); reply[1](); } }, reply[0]) : null, h('button', { type: 'button', class: 'btn ghost', onclick: () => { closeSheets(); go(`#/t/${old.trackId}`); } }, 'apri il brano'),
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
  const marks = () => { const now = Date.now(); return JSON.stringify([today(), Math.ceil(freeOn(S, today(), now) / 5), [...check(S, now)].map(([, r]) => (verdict(r) === 'no' ? verdictText(r) : verdict(r)))]); };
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

  return { view, openTask, openPaste, finish, doneList, capture, settle };
}
