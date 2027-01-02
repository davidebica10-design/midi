import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, addTrack, addTask, updateTask, deleteTask, startTask, stopTask, toggleTask, setHours, sanitizeState, snapshot, undo, deleteTrack } from '../js/store.js';
import { schedule, nextOf } from '../js/orari.js';
import { dueFrom } from '../js/chat.js';
import { nameFrom, minutesFrom, kindOf, check, verdict, verdictText, freeOn, firstFit, bestMove, hurt, late, leftOf, NEW } from '../js/plan.js';

const at = (h, m = 0, d = 30) => new Date(2026, 11, d, h, m).getTime(); // mercoledì 30 dicembre 2026
const D = (n) => `2027-01-${String(n).padStart(2, '0')}`;
const base = () => { const s = emptyState(); s.me.name = 'io'; s.hours.week = [0, 240, 240, 240, 240, 240, 0]; const t = addTrack(s, { title: 'vetro', artist: 'Sara' }); return { s, t }; };
const put = (s, t, what, min, due, more = {}) => addTask(s, t.id, { what, min, due, who: 'io', ...more }, at(9));

test('durata dalle parole', () => {
  assert.equal(minutesFrom('mix 3 ore entro venerdì'), 180);
  assert.equal(minutesFrom('voci 45 min'), 45);
  assert.equal(minutesFrom('mix entro il 3 gennaio'), null);
});

test('tipo di lavoro dalle parole', () => {
  assert.equal(kindOf('mix del ritornello'), 'mix');
  assert.equal(kindOf('telefonare'), 'altro');
});

test('il conto somma le ore fino alla scadenza e il lavoro che scade prima', () => {
  const { s, t } = base();
  const a = put(s, t, 'a', 240, '2026-12-30');
  const b = put(s, t, 'b', 300, '2026-12-31');
  const c = check(s, at(10));
  assert.equal(verdict(c.get(a.id)), 'pelo');
  assert.equal(verdict(c.get(b.id)), 'no');
  assert.equal(verdictText(c.get(b.id)), 'manca 1 h');
  assert.deepEqual(late(s, at(10)).map((x) => x.task.id), [b.id]);
});

test('oggi non promette ore dopo mezzanotte', () => {
  const { s } = base();
  assert.equal(freeOn(s, '2026-12-30', at(10)), 240);
  assert.equal(freeOn(s, '2026-12-30', at(23)), 60);
});

test('sabato e domenica chiusi finché non li apri', () => {
  const { s } = base();
  assert.equal(freeOn(s, D(2), at(10)), 0);
  setHours(s, 6, 120);
  assert.equal(freeOn(s, D(2), at(10)), 120);
  setHours(s, D(2), 0);
  assert.equal(freeOn(s, D(2), at(10)), 0);
  assert.equal(freeOn(s, D(9), at(10)), 120);
});

test('due promesse sullo stesso brano restano due', () => {
  const { s, t } = base();
  put(s, t, 'mix', 60, D(1)); put(s, t, 'master', 60, D(4));
  assert.equal(check(s, at(10)).size, 2);
});

test('le cose degli altri non occupano le tue ore', () => {
  const { s, t } = base();
  const k = put(s, t, 'voci', 600, '2026-12-30', { who: 'Sara' });
  assert.equal(check(s, at(10)).has(k.id), false);
});

test('senza durata: non conta e non finge di starci', () => {
  const { s, t } = base();
  const k = put(s, t, 'boh', null, '2026-12-30');
  assert.equal(verdict(check(s, at(10)).get(k.id)), null);
});

test('una cosa scaduta pesa su oggi', () => {
  const { s, t } = base();
  const k = put(s, t, 'vecchia', 60, '2026-12-20');
  assert.equal(schedule(s, at(10)).days.get('2026-12-30')[0].id, k.id);
  assert.equal(nextOf(s, schedule(s, at(10))).k.id, k.id);
});

test('firstFit: il giorno proposto regge e non manda fuori altro', () => {
  const { s, t } = base();
  put(s, t, 'a', 240, '2026-12-31'); put(s, t, 'b', 400, D(1));
  const task = { who: 'io', min: 180 };
  const before = check(s, at(10));
  const due = firstFit(s, task, at(10));
  const after = check(s, at(10), { [NEW]: { ...task, due } });
  assert.notEqual(verdict(after.get(NEW)), 'no');
  assert.deepEqual(hurt(before, after, NEW), []);
  assert.equal(due, D(4));
});

test('bestMove sistema davvero ciò che dice', () => {
  const { s, t } = base();
  put(s, t, 'a', 240, '2026-12-30'); put(s, t, 'b', 180, '2026-12-30');
  const n = late(s, at(10)).length;
  const b = bestMove(s, at(10));
  updateTask(s, b.id, { due: b.due }, at(10));
  assert.equal(late(s, at(10)).length, n - b.fixed);
  assert.equal(b.total, n);
});

test('timer: una cosa alla volta, il tempo fatto scala la stima e non si conta due volte', () => {
  const { s, t } = base();
  const a = put(s, t, 'a', 120, '2026-12-30'); const b = put(s, t, 'b', 60, '2026-12-30');
  const m0 = check(s, at(10)).get(b.id).margin;
  startTask(s, a.id, at(10));
  assert.equal(leftOf(s, a, at(10, 30)), 90);
  assert.equal(check(s, at(10, 30)).get(b.id).margin, m0);
  startTask(s, b.id, at(11));
  assert.equal(a.spent, 60); assert.equal(s.now.id, b.id);
  toggleTask(s, b.id, at(11, 20));
  assert.equal(s.now, null); assert.equal(b.done, true); assert.equal(b.spent, 20); assert.equal(s.work.min, 80);
});

test('timer dimenticato: si corregge il tempo segnato', () => {
  const { s, t } = base();
  const a = put(s, t, 'a', 120, '2026-12-30');
  startTask(s, a.id, at(10)); stopTask(s, at(20), 45);
  assert.equal(a.spent, 45);
});

test('togliere cosa o brano ferma il timer', () => {
  const { s, t } = base();
  const a = put(s, t, 'a', 60, null);
  startTask(s, a.id, at(10)); deleteTask(s, a.id);
  assert.equal(s.now, null);
  const b = put(s, t, 'b', 60, null);
  startTask(s, b.id, at(10)); deleteTrack(s, t.id);
  assert.equal(s.now, null);
});

test('annulla rimette data e ore come prima', () => {
  const { s, t } = base();
  const a = put(s, t, 'a', 60, D(1));
  snapshot(s, 'sposta'); updateTask(s, a.id, { due: D(9) }); setHours(s, 1, 0);
  undo(s);
  assert.equal(s.tasks[0].due, D(1)); assert.equal(s.hours.week[1], 240);
});

test('dati della versione precedente: niente si perde', () => {
  const s = sanitizeState({ v: 2, me: { name: 'io' }, tracks: [{ id: 't1', title: 'vetro', artist: 'Sara', created: 1 }], versions: [], approvals: [], tasks: [{ id: 'k1', trackId: 't1', who: 'io', what: 'mix del ritornello', due: '2026-12-31', done: false, at: 1, source: 'mano' }], log: [] });
  assert.equal(s.tasks.length, 1);
  assert.equal(s.tasks[0].what, 'mix del ritornello'); assert.equal(s.tasks[0].due, '2026-12-31'); assert.equal(s.tasks[0].kind, 'mix');
  assert.equal(s.hours.set, false); assert.equal(s.now, null);
  assert.equal(late(s, at(10)).length, 0);
});

test('un backup rotto non rompe ore e timer', () => {
  const s = sanitizeState({ v: 3, tracks: [], tasks: [], hours: { week: ['x', -5, 1e9], days: { '<img>': 5, '2027-01-01': 'z' } }, now: { id: 'manca', since: 'boh' }, work: 7 });
  assert.equal(s.hours.week.length, 7);
  assert.ok(s.hours.week.every((m) => m >= 0 && m <= 960));
  assert.equal(s.now, null);
  assert.ok(!('<img>' in s.hours.days));
});

test('una durata con la virgola non diventa una data', () => {
  assert.equal(dueFrom('mix 1.5 ore', at(10)), null);
  assert.equal(minutesFrom('mix 1.5 ore'), 90);
  assert.equal(dueFrom('mix 1.5 ore entro il 7.1', at(10)), '2027-01-07');
  assert.equal(dueFrom('consegna 5.1', at(10)), '2027-01-05');
});

test('date con il mese scritto', () => {
  assert.equal(dueFrom('mix entro il 3 gennaio', at(10)), '2027-01-03');
  assert.equal(dueFrom('master 31 dic', at(10)), '2026-12-31');
  assert.equal(dueFrom('ho 3 mari da passare', at(10)), null);
});

test('un cronometro acceso ieri sera non toglie ore a oggi', () => {
  const { s, t } = base();
  const a = put(s, t, 'a', 300, null);
  startTask(s, a.id, at(20, 0, 29)); stopTask(s, at(10), 120);
  assert.equal(a.spent, 120);
  assert.equal(freeOn(s, '2026-12-30', at(10)), 240);
});

test('il nome non tiene data e durata', () => {
  assert.equal(nameFrom('mix vetro 3 ore entro venerdì'), 'mix vetro');
  assert.equal(nameFrom('master 1.5 h per il 3 gennaio'), 'master');
  assert.equal(nameFrom('voci, 45 min, domani'), 'voci');
  assert.equal(nameFrom('rifare la strofa 2'), 'rifare la strofa 2');
  assert.equal(nameFrom('alzare la voce di 1.5 dB'), 'alzare la voce di 1.5 dB');
  assert.equal(nameFrom('master entro il 7.1'), 'master');
  assert.equal(dueFrom('alzare la voce di 1.5 dB', at(10)), null);
  assert.equal(nameFrom('consegna 16 tracce'), 'consegna 16 tracce');
  assert.equal(nameFrom('entro domani'), 'entro domani');
});

test('il numero dopo il giorno della settimana vince, se la data esiste', () => {
  const d = (x) => dueFrom(x, at(10));
  assert.equal(d('mix entro venerdì 8 gennaio'), D(8));
  assert.equal(d('mix entro venerdì 8'), D(8));
  assert.equal(d('voci martedì 12'), D(12));
  assert.equal(d('voci venerdì 8/1'), D(8));
  assert.equal(d('mix venerdì'), D(1));
  assert.equal(d('consegna venerdì 16 tracce'), D(1));
  assert.equal(d('mix venerdì 8 ore'), D(1));
  assert.equal(d('mix venerdì alle 9.10'), D(1));
  const n = (x) => nameFrom(x, d(x));
  assert.equal(n('mix entro venerdì 8 gennaio'), 'mix');
  assert.equal(n('mix 3 ore entro venerdì 8'), 'mix');
  assert.equal(n('voci, venerdì 8/1'), 'voci');
  assert.equal(n('consegna venerdì 16 tracce'), 'consegna 16 tracce');
});

test('fatto si riapre, anche dopo aver salvato', () => {
  const { s, t } = base();
  const a = put(s, t, 'a', 60, D(4));
  toggleTask(s, a.id, at(11));
  const r = sanitizeState(JSON.parse(JSON.stringify(s)));
  assert.equal(r.tasks[0].doneAt, at(11));
  toggleTask(r, a.id, at(12));
  assert.equal(r.tasks[0].done, false); assert.equal(r.tasks[0].doneAt, null); assert.equal(r.tasks[0].due, D(4));
});
