// La board: al centro ciò che stai facendo, intorno il resto diviso per vicinanza. Si sposta a mano o dal foglio.
// Qui c'è solo l'interfaccia: i conti stanno in plan.js, le modifiche in store.js.
import { trackOf, addTrack, addTask, updateTask, deleteTask, startTask, stopTask, toggleTask, setHours } from './store.js';
import {
  KINDS, TYPICAL, DAY_MAX, NEW, addDays, dowOf, isMine, kindOf, minutesFrom, nameFrom, fmtMin, spentOf, leftOf, setOn, freeOn,
  check, verdict, verdictText, hurt, late, firstFit, bestMove, zones, nextUp, queue,
} from './plan.js';
import { h, dateKey } from './util.js';
import { dueFrom } from './chat.js';
import { waLink } from './share.js';
import { cover } from './covers.js';
import { icon } from './icons.js';
import { C } from './copy.js';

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

  // ---------------------------------------------------------------- vista
  function view() {
    const now = Date.now();
    const z = zones(S, now);
    const c = check(S, now);
    const bad = late(S, now);
    const known = queue(S, now).some((k) => k.min != null);
    const blind = queue(S, now).filter((k) => k.min == null).length;
    const empty = !S.tasks.some((k) => !k.done);
    const main = h('main', { class: 'view board' }, h('h1', { class: 'sr' }, 'oggi'),
      h('div', { class: 'bd-c' }, center(now),
        empty ? emptyBox() : h('div', { class: 'bd-status' },
          bad.length ? h('button', { class: 'pill-no', onclick: openLate, dataset: { f: 'late' } }, bad.length === 1 ? 'una cosa non ci sta' : `${bad.length} cose non ci stanno`)
            : h('p', { class: 'muted' }, known ? 'quello che hai promesso ci sta.' : blind ? 'metti una durata e ti dico se ci sta.' : 'nessuna data promessa.'),
          blind ? h('p', { class: 'muted small' }, `${blind === 1 ? 'una cosa con una data non ha' : `${blind} cose con una data non hanno`} una durata: non ${blind === 1 ? 'la' : 'le'} conto.`) : null,
          S.hours.set ? null : h('p', { class: 'muted small' }, 'conto 4 ore libere al giorno, sabato e domenica chiusi. ', h('button', { class: 'link inline', onclick: openHours, dataset: { f: 'fix' } }, 'correggi')))));
    const zs = [
      zone('oggi', 'oggi', z.oggi, c, { day: today(), always: !empty }),
      zone('domani', 'domani', z.domani, c, { day: addDays(today(), 1), always: !empty }),
      zone('settimana', 'nei prossimi giorni', z.settimana, c, { pick: true }),
      zone('dopo', 'più avanti', z.dopo, c, { pick: true }),
      zone('senza', 'senza data', z.senza, c, { none: true }),
      zone('altri', 'aspetti da altri', z.altri, c, {})];
    // sul computer due colonne ai lati del centro, sul telefono una sola fila in ordine di tempo
    if (wide.matches) main.append(h('div', { class: 'bd-l' }, zs[0], zs[5], zs[4]), h('div', { class: 'bd-r' }, zs[1], zs[2], zs[3]));
    else main.append(...zs.filter(Boolean));
    const done = doneList(S.tasks);
    if (done) main.append(h('div', { class: 'bd-done' }, done));
    return main;
  }

  /** Le cose fatte: chiuse, ma sempre lì da riaprire. */
  let doneOpen = false;
  function doneList(tasks) {
    const all = tasks.filter((k) => k.done).sort((a, b) => (b.doneAt || b.at) - (a.doneAt || a.at));
    if (!all.length) return null;
    return h('details', { class: 'done', open: doneOpen, ontoggle: (e) => { doneOpen = e.target.open; } },
      h('summary', {}, `fatte (${all.length})`),
      h('ul', { class: 'rel-list' }, all.slice(0, 40).map((k) => h('li', { class: 'done-row' },
        h('span', { class: 'rel-text' }, h('b', {}, k.what), h('span', { class: 'mono muted' }, [titleOf(k), k.doneAt ? dayName(dateKey(k.doneAt)) : null, k.spent >= 1 ? fmtMin(k.spent) : null].filter(Boolean).join(' · '))),
        h('button', { class: 'btn', 'aria-label': `riapri ${k.what}`, onclick: () => { commit('riapri', () => toggleTask(S, k.id)); toast(`riaperta: ${k.what}.`, { undo: true }); } }, 'riapri')))));
  }

  function emptyBox() {
    return h('div', { class: 'bd-status' },
      h('h2', { class: 'focus-title' }, 'cosa hai promesso, e a chi?'),
      h('p', { class: 'muted' }, 'scrivi la prima cosa. ti dico subito se ci sta.'),
      h('div', { class: 'row mid' }, h('button', { class: 'btn primary', onclick: () => openTask({}) }, 'aggiungi'),
        S.tracks.length ? null : h('button', { class: 'btn ghost', onclick: ctx.loadDemo }, C.demo)));
  }

  function zone(id, label, list, c, { day = null, pick = false, none = false, always = false }) {
    if (!list.length && !always) return null;
    const now = Date.now();
    let head = null;
    if (day) {
      const free = freeOn(S, day, now);
      const load = list.reduce((a, k) => a + (leftOf(S, k, now) || 0), 0) + queue(S, now).filter((k) => k.id === S.now?.id && k.day === day).reduce((a, k) => a + (leftOf(S, k, now) || 0), 0);
      head = h('button', { class: 'zone-hours mono', onclick: openHours, dataset: { f: `h-${id}` }, 'aria-label': `${label}: ${fmtMin(free)} libere, ${fmtMin(load)} da fare. correggi le ore` }, setOn(S, day) ? `${fmtMin(free)} libere` : 'chiuso', load ? ` · ${fmtMin(load)} da fare` : '');
    }
    return h('section', { class: `zone z-${id}`, 'aria-label': label, dataset: { zone: id, ...(day ? { day } : {}), ...(pick ? { pick: 1 } : {}), ...(none ? { none: 1 } : {}) } },
      h('header', { class: 'zone-head' }, h('h2', {}, label), head),
      list.length ? h('div', { class: 'tiles' }, list.map((k) => tile(k, c.get(k.id), id))) : h('p', { class: 'muted zone-empty' }, S.now && day === today() ? 'nient’altro.' : 'libero.'));
  }

  function tile(k, r, zoneId) {
    const mine = isMine(S, k);
    const v = mine ? verdict(r) : null;
    const over = k.due && k.due < today();
    const size = (k.min || 60) > 180 ? 3 : (k.min || 60) > 60 ? 2 : 1;
    const when = !k.due ? null : over ? `era per ${dayName(k.due)}` : ['oggi', 'domani'].includes(zoneId) ? null : dayName(k.due);
    const dur = mine ? (k.min == null ? 'quanto dura?' : fmtMin(leftOf(S, k, Date.now()))) : null;
    const el = h('article', { class: `tile2 k-${k.kind} s${size}${v === 'no' ? ' no' : ''}${mine ? '' : ' theirs'}`, dataset: { id: k.id } },
      h('button', { class: 'tile-open', dataset: { f: `t-${k.id}` }, 'aria-label': [k.what, titleOf(k), mine ? null : `aspetti ${k.who}`, when, dur, v === 'no' || v === 'pelo' ? verdictText(r) : null].filter(Boolean).join(', ') + '. apri', onclick: (e) => { if (el.dataset.moved) { delete el.dataset.moved; e.preventDefault(); return; } openTask({ id: k.id }); } },
        h('span', { class: `shape sh-${k.kind}` }, cover(k.trackId)),
        h('span', { class: 'tile-what' }, k.what),
        h('span', { class: 'tile-track' }, mine ? [titleOf(k), artistOf(k)].filter(Boolean).join(', ') : `${k.who} · ${titleOf(k)}`),
        h('span', { class: 'tile-foot mono' }, when ? h('span', { class: over ? 'over' : '' }, when) : null, dur ? h('span', {}, dur) : null),
        v === 'no' || v === 'pelo' ? h('span', { class: `sign ${v}` }, verdictText(r)) : null),
      mine ? h('button', { class: 'check tile-check', 'aria-label': `segna fatto: ${k.what}`, onclick: () => finish(k.id) })
        : h('button', { class: 'tile-ask', 'aria-label': `chiedi a ${k.who}`, title: `chiedi a ${k.who}`, onclick: () => remind(k) }, icon('chat', 18)));
    drag(el, k);
    return el;
  }

  // ---------------------------------------------------------------- il centro
  function center(now) {
    const run = S.now && S.tasks.find((k) => k.id === S.now.id);
    const next = run ? null : nextUp(S, now);
    const d = new Date(now);
    const box = h('div', { class: `nowbox${run ? ' on' : ''}`, dataset: { now: 1 } },
      run ? arc(run, now) : h('div', { class: 'dots', 'aria-hidden': 'true' }, zones(S, now).oggi.slice(0, 7).map((k) => h('i', { class: `shape sh-${k.kind}` }, cover(k.trackId)))),
      h('div', { class: 'nowdate' }, h('b', {}, String(d.getDate())), h('span', {}, MONTHS[d.getMonth()])));
    if (!run && !next) return h('div', { class: 'now' }, box);
    const k = run || next;
    return h('div', { class: 'now' }, box,
      h('p', { class: 'now-kick mono' }, run ? 'adesso' : 'la prossima'),
      h('h2', { class: 'now-what' }, k.what),
      h('p', { class: 'muted' }, [titleOf(k), artistOf(k), k.due ? `entro ${dayName(k.due)}` : null].filter(Boolean).join(' · ')),
      h('div', { class: 'row mid' }, run
        ? [h('button', { class: 'btn primary', dataset: { f: 'done' }, onclick: () => finish(k.id) }, 'fatto'), h('button', { class: 'btn', dataset: { f: 'go' }, onclick: () => halt() }, 'pausa')]
        : h('button', { class: 'btn primary', dataset: { f: 'go' }, onclick: () => begin(k.id) }, 'inizia'),
      h('button', { class: 'btn ghost', dataset: { f: 'info' }, onclick: () => openTask({ id: k.id }) }, 'dettagli')));
  }

  /** L'arco segue solo l'attività in corso: minuti fatti sulla stima. */
  function arc(k, now) {
    const done = spentOf(S, k, now);
    const q = k.min ? Math.min(1, done / k.min) : 0;
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 230 116');
    svg.setAttribute('aria-hidden', 'true');
    const at = (a) => `${(115 - 96 * Math.cos(a)).toFixed(1)} ${(104 - 96 * Math.sin(a)).toFixed(1)}`;
    const seg = (a, b, cls) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', `M${at(a)}A96 96 0 0 1 ${at(b)}`); p.setAttribute('class', cls); svg.append(p); };
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 4 + (i ? 0.1 : 0);
      const b = ((i + 1) * Math.PI) / 4 - (i < 3 ? 0.1 : 0);
      seg(a, b, 'arc-bg');
      const e = Math.min(1, Math.max(0, q * 4 - i));
      if (e > 0.02) seg(a, a + (b - a) * e, 'arc-on');
    }
    const left = leftOf(S, k, now);
    return h('div', { class: 'arc' }, svg, h('div', { class: 'arc-t' },
      h('b', {}, left == null ? fmtMin(done) : left > 0 ? fmtMin(Math.max(1, left)) : `+${fmtMin(done - k.min)}`),
      h('span', {}, left == null ? 'finora' : left > 0 ? 'alla fine' : 'oltre la stima')));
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
    else { const was = S.now && S.tasks.find((k) => k.id === S.now.id); start(); toast(was && was.id !== id ? `iniziata. «${was.what}» è in pausa.` : 'iniziata.', { undo: true }); window.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' }); }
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
    return [`scrivi a ${first(a)}`, () => openWa(`ciao ${first(a)}, per «${titleOf(k)}»: ${k.what}. è pronto entro ${dayName(k.due)}.`)];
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
      dragging = { cancel: () => end(false), id: k.id, el, ox: sx, oy: sy, sy0: window.scrollY, target: null };
      el.classList.add('lift');
      el.style.setProperty('--w', `${r.width}px`);
      navigator.vibrate?.(8);
      tray(k);
    };
    const over = (x, y) => {
      el.style.translate = `${x - dragging.ox}px ${y - dragging.oy + window.scrollY - dragging.sy0}px`;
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
      const cards = [...t.querySelectorAll('.tile2')].filter((c) => c !== el);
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
      if (e.button || armed || dragging || e.target.closest('.check,.tile-ask')) return;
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
  function openTask({ id = null, tid = null, what: seed = '' }) {
    const old = id ? S.tasks.find((k) => k.id === id) : null;
    const f = old ? { ...old } : { trackId: tid || (S.tracks.length ? S.tracks[0].id : '+'), who: S.me.name || 'io', what: seed, due: null, min: TYPICAL.altro, guess: true, kind: 'altro' };
    const touched = { track: !!(old || tid), due: !!old, min: !!old, kind: !!old };
    const what = h('input', { class: 'field', value: f.what, placeholder: 'mix 3 ore entro venerdì', 'aria-label': 'cosa', maxlength: 140 });
    const track = h('select', { class: 'field', 'aria-label': 'brano' }, S.tracks.map((t) => h('option', { value: t.id }, [t.title, t.artist].filter(Boolean).join(', '))), h('option', { value: '+' }, '+ nuovo brano'));
    const nt = h('input', { class: 'field', placeholder: C.newTrackTitle, 'aria-label': C.newTrackTitle, maxlength: 80 });
    const na = h('input', { class: 'field', placeholder: C.newTrackWith, 'aria-label': C.newTrackWith, maxlength: 40 });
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
      const patch = { what: old ? what.value : nameFrom(what.value, dueFrom(what.value, Date.now())), who: f.who, due, min: old || mine() ? f.min : null, guess: f.guess, kind: f.kind };
      const k = commit(old ? 'modifica' : 'cosa da fare', () => {
        const trackId = f.trackId === '+' ? addTrack(S, { title: nt.value, artist: na.value }).id : f.trackId;
        if (!old) return addTask(S, trackId, patch);
        old.trackId = trackId;
        if (!mine() && S.now?.id === id) stopTask(S);
        return updateTask(S, id, patch);
      });
      saved = true;
      closeSheets();
      if (quiet) return true;
      const after = check(S, now);
      const r = after.get(k.id);
      const g = hurt(before, after, k.id);
      const m = promiseMsg(k);
      toast(!due ? (old ? 'salvato.' : 'aggiunta, senza data.') : `${dayName(due)}${r ? `: ${verdictText(r)}` : ''}.${g.length ? ` però ${nameList(g)} ${push(g.length)}.` : ''}`, { undo: true, actions: m && !g.length ? [m] : [] });
      return true;
    }

    sheet(old ? 'cosa da fare' : 'cosa prometti?', [h('form', { class: 'taskform', onsubmit: (e) => { e.preventDefault(); save(); } },
      h('label', { class: 'lab mono' }, 'cosa'), what,
      h('label', { class: 'lab mono' }, 'brano'), track, fresh,
      h('p', { class: 'lab mono' }, 'entro quando'), days, h('div', { class: 'row datebox' }, date, h('button', { type: 'button', class: 'btn ghost', onclick: () => { f.due = null; touched.due = true; draw(); } }, 'senza data')),
      say, durBox,
      h('p', { class: 'lab mono' }, 'che lavoro è'), kinds,
      h('p', { class: 'lab mono' }, 'a chi tocca'), who, h('div', { class: 'taskacts' }, short, acts),
      old ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn ghost', onclick: () => { closeSheets(); go(`#/t/${old.trackId}`); } }, 'apri il brano'),
        h('button', { type: 'button', class: 'btn danger', onclick: () => { commit('elimina', () => deleteTask(S, id)); closeSheets(); toast('tolta.', { undo: true }); } }, 'elimina')) : null)],
    { dismissed: () => { if (!old && !saved && what.value.trim()) toast('non aggiunta.', { actions: [['riprendi', () => openTask({ tid, what: what.value })]] }); } });
    hideToast();
    if (!old && seed) read(); else draw();
    if (f.due) requestAnimationFrame(() => days.querySelector('.on')?.scrollIntoView({ inline: 'center', block: 'nearest' }));
    if (!old) setTimeout(() => what.focus(), 60);
  }

  // ---------------------------------------------------------------- movimento e orologio
  let rects = null;
  let focusKey = null;
  /** Prima di ridisegnare: dove sono le carte e cosa ha il fuoco. */
  function capture() {
    dragging?.cancel();
    rects = new Map([...document.querySelectorAll('.tile2')].map((e) => [e.dataset.id, e.getBoundingClientRect()]));
    const a = document.activeElement;
    const card = a?.closest?.('.tile2');
    focusKey = a?.dataset?.f ? `[data-f="${CSS.escape(a.dataset.f)}"]` : card ? `.tile2[data-id="${CSS.escape(card.dataset.id)}"] .${a.classList.contains('tile-ask') ? 'tile-ask' : 'tile-check'}` : null;
  }
  /** Dopo: le carte scivolano dal posto vecchio al nuovo. */
  function settle() {
    seen = marks();
    if (focusKey) document.querySelector(focusKey)?.focus({ preventScroll: true });
    if (!rects?.size || reduced()) return;
    for (const e of document.querySelectorAll('.tile2')) {
      const a = rects.get(e.dataset.id);
      if (!a) { e.animate([{ opacity: 0, transform: 'scale(.94)' }, {}], { duration: 240, easing: 'ease-out' }); continue; }
      const b = e.getBoundingClientRect();
      const x = a.left - b.left;
      const y = a.top - b.top;
      if (Math.abs(x) + Math.abs(y) > 2) e.animate([{ transform: `translate(${x}px,${y}px)` }, {}], { duration: 380, easing: 'cubic-bezier(.16,1,.3,1)' });
    }
  }
  const wide = matchMedia('(min-width: 1000px)');
  wide.addEventListener('change', () => { if (document.querySelector('.board') && !dragging) ctx.render(); });
  const marks = () => { const now = Date.now(); return JSON.stringify([today(), Math.ceil(freeOn(S, today(), now) / 5), [...check(S, now)].map(([, r]) => (verdict(r) === 'no' ? verdictText(r) : verdict(r)))]); };
  let seen = '';
  function tick() {
    if (dragging || document.body.classList.contains('sheet-open')) return;
    const old = document.querySelector('.board .now');
    if (!old) return;
    // si ridisegna tutto solo se è cambiato qualcosa che si vede
    const m = marks();
    if (seen !== m) { ctx.render(); return; }
    if (!S.now) return;
    if (old.contains(document.activeElement)) { old.querySelector('.nowbox')?.replaceWith(center(Date.now()).querySelector('.nowbox')); return; }
    old.replaceWith(center(Date.now()));
  }
  setInterval(tick, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });

  return { view, openTask, finish, doneList, capture, settle };
}
