import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, sanitizeState, addTask, startTask, stopTask, toggleTask, addFixed, setDay, setHours, forget, addTrack, SCHEMA } from '../js/store.js';
import { schedule, slotsOf, nextOf, clashOf } from '../js/orari.js';
import { preferOf, usualMin, learned, wordOf } from '../js/habits.js';
import { understand, applyActs, spoken } from '../js/intake.js';
import { pastFixed, freeOn } from '../js/plan.js';
import { people } from '../js/people.js';
import { place } from '../js/layout.js';

const at = (d, h, m = 0) => new Date(2027, 0, d, h, m).getTime(); // 4 gennaio 2027 = lunedì
const NOW = at(4, 10, 7);
const D = (n) => `2027-01-${String(n).padStart(2, '0')}`;
const base = () => { const s = emptyState(); s.me.name = 'io'; return s; };
const put = (s, what, min, more = {}) => addTask(s, null, { what, min, who: 'io', ...more }, at(4, 9));
const blocksOf = (s, day, now = NOW) => schedule(s, now).days.get(day);
/** Tre volte lo stesso lavoro alla stessa ora, nei giorni prima. */
const habit = (s, what, hour, min = 120, n = 3) => { for (let i = 1; i <= n; i++) { const k = put(s, what, min); const t = new Date(2027, 0, 4 - i, hour).getTime(); startTask(s, k.id, t); stopTask(s, t + min * 60000); toggleTask(s, k.id, t + min * 60000); } };
const overlaps = (sch) => [...sch.days.values()].some((l) => l.some((b, i) => l.some((c, j) => j > i && b.start < c.end && c.start < b.end)));

test('orari: mai due cose insieme, mai prima di adesso, mai fuori dalla giornata', () => {
  const s = base();
  for (let i = 0; i < 20; i++) put(s, `cosa ${i}`, [15, 60, 200, 45][i % 4], { due: i % 3 ? D(4 + (i % 7)) : null, ...(i % 6 === 0 ? { day: D(5), start: 600 + i * 15 } : {}) });
  addFixed(s, { title: 'lavoro', wd: [1, 2, 3], start: 540, end: 780 });
  const sch = schedule(s, NOW);
  for (const [day, l] of sch.days) for (const b of l) { if (b.type === 'flex') { assert.ok(b.start >= s.day.from && b.end <= s.day.to); if (day === D(4)) assert.ok(b.start >= 607); } }
  const flexOnly = new Map([...sch.days].map(([d, l]) => [d, l.filter((b) => b.type === 'flex')]));
  assert.equal(overlaps({ days: flexOnly }), false);
  assert.ok([...sch.days.get(D(4))].filter((b) => b.type === 'flex').every((b) => b.start >= 780)); // non dentro «lavoro»
});
test('orari: con il cronometro acceso restano minuti interi e pezzi sensati', () => {
  const s = base();
  const a = put(s, 'telefonata', 60); startTask(s, a.id, NOW - 7777);
  put(s, 'beat', 75, { due: D(4) }); put(s, 'voce', 60, { due: D(7) }); put(s, 'master', 120, { due: D(16) }); put(s, 'logo', 180, { due: D(8) }); put(s, 'altro', 240);
  for (const now of [NOW, NOW + 61234, NOW + 999999]) for (const l of schedule(s, now).days.values()) for (const b of l) {
    assert.ok(Number.isInteger(b.start) && Number.isInteger(b.end), JSON.stringify(b));
    if (b.type === 'flex') assert.ok(b.end - b.start >= 30, JSON.stringify(b));
  }
});
test('ore libere: un appuntamento toglie la sua durata, non di più', () => {
  const s = base(); put(s, 'dentista', 60, { day: D(4), due: D(4), start: 660 });
  assert.equal(freeOn(s, D(4), NOW), 420);
});
test('orari: stessi dati, stesso risultato', () => {
  const s = base(); put(s, 'a', 60, { due: D(5) }); put(s, 'b', 90);
  assert.deepEqual([...schedule(s, NOW).days], [...schedule(s, NOW).days]);
});
test('abitudine: dopo tre volte la stessa cosa va alla sua ora, e dice perché', () => {
  const s = base();
  habit(s, 'mix di prova', 21);
  const k = put(s, 'mix di vetro', 120, { day: D(5), due: D(5) });
  const b = schedule(s, NOW).first.get(k.id);
  assert.equal(b.day, D(5));
  assert.ok(Math.abs(b.start - 21 * 60) <= 30, String(b.start));
  assert.match(b.why, /mix.*21/);
});
test('abitudine: due volte non bastano, e si può dimenticare', () => {
  const s = base();
  habit(s, 'mix di prova', 21, 120, 2);
  assert.equal(preferOf(s, { what: 'mix', kind: 'mix' }, NOW), null);
  habit(s, 'mix di prova', 21, 120, 2);
  assert.ok(preferOf(s, { what: 'mix', kind: 'mix' }, NOW));
  assert.ok(learned(s, NOW).length);
  forget(s, wordOf('mix'), NOW);
  assert.equal(preferOf(s, { what: 'mix', kind: 'mix' }, NOW), null);
});
test('ciò che dici vale più dell’abitudine', () => {
  const s = base();
  habit(s, 'mix di prova', 21);
  const k = put(s, 'mix di vetro', 60, { day: D(5), due: D(5), win: 'mattina' });
  const b = schedule(s, NOW).first.get(k.id);
  assert.ok(b.start < 720);
});
test('durata: dalle ultime volte vere, non dalla stima', () => {
  const s = base();
  habit(s, 'mix di prova', 15, 150);
  assert.equal(usualMin(s, 'mix nuovo', 'mix'), 150);
  const a = understand(s, 'domani mix di ambra', NOW).acts[0];
  assert.deepEqual([a.min, a.usual, a.guess], [150, true, true]);
});
test('un’aggiunta non rimescola ciò che era già al suo posto', () => {
  const s = base();
  const a = put(s, 'uno', 60, { due: D(8) });
  s.slots = slotsOf(schedule(s, NOW));
  const was = schedule(s, NOW).first.get(a.id);
  put(s, 'due', 60, { due: D(5) });
  const now = schedule(s, NOW).first.get(a.id);
  assert.deepEqual([now.day, now.start], [was.day, was.start]);
});
test('un giorno detto resta quel giorno anche se è pieno', () => {
  const s = base(); setHours(s, D(5), 60);
  put(s, 'a', 120, { day: D(5), due: D(5) });
  const k = put(s, 'b', 60, { day: D(5), due: D(5) });
  assert.equal(schedule(s, NOW).first.get(k.id).day, D(5));
});
test('spostata a venerdì con scadenza più avanti: si fa venerdì', () => {
  const s = base();
  const k = put(s, 'master', 60, { due: D(16) });
  applyActs(s, understand(s, 'sposta il master a venerdì', NOW).acts, NOW);
  assert.equal(s.tasks[0].due, D(16));
  assert.equal(schedule(s, NOW).first.get(k.id).day, D(8));
});
test('appuntamento: resta alla sua ora, e passato si chiede com’è andata', () => {
  const s = base();
  const k = put(s, 'dentista', 30, { day: D(4), due: D(4), start: 660 });
  assert.equal(blocksOf(s, D(4)).find((b) => b.id === k.id).start, 660);
  assert.equal(pastFixed(s, NOW).length, 0);
  assert.equal(pastFixed(s, at(4, 12)).length, 1);
});
test('ciò che viene adesso è il primo blocco, non l’impegno di ogni settimana', () => {
  const s = base(); addFixed(s, { title: 'lavoro', wd: [1], start: 600, end: 720 });
  const k = put(s, 'mix', 60);
  assert.equal(nextOf(s, schedule(s, NOW)).k.id, k.id);
  assert.equal(nextOf(base(), schedule(base(), NOW)), null);
});

const say = (t, s = base()) => understand(s, t, NOW);
test('parlato: più cose in una frase, con riempitivi e ore a parole', () => {
  const s = base(); addTrack(s, { title: 'vetro', artist: 'Sara' });
  const { acts, miss } = say('allora domani ehm devo registrare le voci con sara verso le tre e poi chiudere il conto che mi porta via un paio d’ore e la sera cena dai miei', s);
  assert.equal(miss.length, 0);
  assert.deepEqual(acts.map((a) => [a.what, a.day, a.start, a.win]), [['registrare le voci con sara', D(5), 900, null], ['chiudere il conto', D(5), null, null], ['cena dai miei', D(5), null, 'sera']]);
  assert.equal(acts[1].min, 120);
  assert.equal(acts[0].per, 'Sara');
});
test('parlato: una scadenza con l’ora non diventa un appuntamento', () => {
  const a = say('mandare gli stem entro giovedì alle 18').acts[0];
  assert.deepEqual([a.start, a.due, a.day], [null, D(7), null]);
});
test('parlato: impegni di ogni settimana, orari della giornata, giorni liberi', () => {
  const s = base();
  for (const t of ['lavoro dal lunedì al venerdì dalle 9 alle 18', 'mi sveglio alle 8', 'la domenica stacco', 'la mattina rendo di più']) applyActs(s, understand(s, t, NOW).acts, NOW);
  assert.deepEqual([s.fixed[0].start, s.fixed[0].end, s.fixed[0].wd], [540, 1080, [1, 2, 3, 4, 5]]);
  assert.deepEqual([s.day.from, s.hours.week[0], s.day.focus], [480, 0, 'mattina']);
});
test('parlato: chi te l’ha chiesto resta attaccato all’impegno', () => {
  const { acts } = say('Marco mi ha chiesto il logo entro venerdì, poi spesa, e la nonna vuole le foto domani');
  assert.deepEqual(acts.map((a) => [a.what, a.per, a.due]), [['logo', 'Marco', D(8)], ['spesa', '', null], ['foto', 'nonna', D(5)]]);
});
test('parlato: fatto, togli, sposta', () => {
  const s = base(); const a = put(s, 'mix di vetro', 60); put(s, 'stem per sara', 30);
  applyActs(s, understand(s, 'ho finito il mix di vetro', NOW).acts, NOW);
  assert.equal(s.tasks.find((k) => k.id === a.id).done, true);
  applyActs(s, understand(s, 'togli gli stem per sara', NOW).acts, NOW);
  assert.equal(s.tasks.length, 1);
});
test('parlato: se non capisco lo dico, non invento', () => {
  for (const t of ['', '   ']) assert.equal(say(t).acts.length, 0);
  assert.equal(say('le tre di notte').acts.every((a) => a.do), true);
  assert.equal(spoken('ok, ehm'), '');
});
test('senza brano: la persona si conosce comunque', () => {
  const s = base(); put(s, 'preventivo', 60, { per: 'Marta' });
  assert.equal(people(s)[0].name, 'Marta');
  assert.equal(people(s)[0].owe.length, 1);
});
test('dati di prima: niente si perde, i campi nuovi sono vuoti e puliti', () => {
  const s = sanitizeState({ schema: 4, tracks: [], tasks: [{ id: 'k1', trackId: null, who: 'io', what: 'a' }, { id: 'k2', trackId: 'sparito', who: 'io', what: 'b' }], hours: { week: [0, 240, 240, 240, 240, 240, 0], days: {}, set: false } });
  assert.equal(s.schema ?? SCHEMA, SCHEMA);
  assert.deepEqual(s.tasks.map((k) => [k.id, k.day, k.start, k.win]), [['k1', null, null, null]]);
  assert.equal(s.hours.week[1], 480);
  const keep = sanitizeState({ schema: 4, hours: { week: [0, 240, 240, 240, 240, 240, 0], days: {}, set: true } });
  assert.equal(keep.hours.week[1], 240);
  const bad = sanitizeState({ schema: 5, fixed: [{ id: 'f', title: 'x', wd: [9], start: 1, end: 0 }, 7], sess: ['x', { at: 'z', min: 1 }], slots: { a: 'b' }, day: { from: 900, to: 100 }, learn: 3 });
  assert.deepEqual([bad.fixed, bad.sess, bad.slots, bad.day.from], [[], [], {}, 540]);
});
test('board: fatto sta sopra, dopo sta sotto', () => {
  const { pos } = place([{ id: 'c', h: 300 }, { id: 'a', h: 100, side: 'up' }, { id: 'b', h: 100, side: 'down' }, { id: 'd', h: 100, side: 'down' }, { id: 'e', h: 100, side: 'down' }], { cols: 1, w: 300, gap: 10 });
  assert.ok(pos.get('a').y < pos.get('c').y && pos.get('b').y > pos.get('c').y && pos.get('e').y > pos.get('d').y);
});

// ---- casi trovati rileggendo
test('cronometro acceso durante un appuntamento: al centro resta ciò che stai facendo', () => {
  const s = base(); put(s, 'riunione', 120, { day: D(4), due: D(4), start: 570 });
  const k = put(s, 'mix', 60); startTask(s, k.id, NOW - 60000);
  assert.equal(nextOf(s, schedule(s, NOW)).k.id, k.id);
});
test('parlato: un’ora già passata vuol dire domani, se non dici oggi', () => {
  assert.equal(say('alle 9 chiamo marco').acts[0].day, D(5));
  assert.equal(say('alle 18 chiamo marco').acts[0].day, D(4));
  const s = base(); put(s, 'dentista', 30, { day: D(3), due: D(3), start: 660 });
  assert.deepEqual(understand(s, 'sposta il dentista alle 17', NOW).acts[0].f, { start: 1020, day: D(4), due: D(4) });
});
test('due cose alla stessa ora precisa: lo so dire', () => {
  const s = base();
  const ids = applyActs(s, understand(s, 'domani alle 15 dentista, domani alle 15 call', NOW).acts, NOW);
  assert.ok(clashOf(s, s.tasks.find((k) => k.id === ids[1])));
});
test('oltre due settimane: non è la prossima cosa e non è persa', () => {
  const s = base(); put(s, 'viaggio', 60, { day: '2027-02-10', due: '2027-02-10' });
  const sch = schedule(s, NOW);
  assert.equal(nextOf(s, sch), null); assert.equal(sch.lost.length, 0);
  assert.equal(schedule(s, NOW, { days: 40 }).first.size, 1);
});
test('fatto e riaperto: l’abitudine non si gonfia, e dimenticare vale anche per la durata', () => {
  const s = base(); const k = put(s, 'spesa', 60);
  for (let i = 0; i < 6; i++) toggleTask(s, k.id, NOW);
  assert.equal(s.sess.length, 0);
  habit(s, 'mix di prova', 15, 150);
  forget(s, 'mix', NOW);
  assert.equal(usualMin(s, 'mix nuovo', 'altro'), null);
});
