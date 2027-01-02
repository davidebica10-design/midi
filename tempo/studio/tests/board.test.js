import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, sanitizeState, migrate, SCHEMA, addMsgs, closeMsg, addTask, deleteTask, deleteTrack, snapshotOf, demoState } from '../js/store.js';
import { people, askFrom, readPaste, trackFor, whatOf } from '../js/people.js';
import { place } from '../js/layout.js';

const NOW = new Date(2026, 11, 30, 14, 0).getTime(); // mercoledì
const state = () => { const s = emptyState(); s.me.name = 'davide'; s.tracks = [
  { id: 't1', title: 'vetro', artist: 'sara', stage: 0, createdAt: 1, release: null, finalId: null },
  { id: 't2', title: 'ambra', artist: 'kaira', stage: 0, createdAt: 2, release: null, finalId: null },
  { id: 't3', title: 'doppio fondo', artist: 'Sara', stage: 0, createdAt: 3, release: null, finalId: null }]; return s; };
const ask = (text, who = 'sara', s = state(), at = NOW) => askFrom(s, { who, text, at }, NOW);

test('messaggio: richiesta con data, durata tipica e brano dal titolo', () => {
  const a = ask('ciao davide, riesci a mandarmi il mix di vetro entro venerdì?');
  assert.deepEqual([a.type, a.what, a.due, a.trackId, a.guess], ['ask', 'mandare il mix di vetro', '2027-01-01', 't1', true]);
});
test('messaggio: la durata detta vale, e non è una stima', () => {
  const a = ask('mi serve il master per domani, 2 ore');
  assert.deepEqual([a.min, a.guess, a.due, a.what], [120, false, '2026-12-31', 'il master']);
});
test('messaggio: «ti mando» è una promessa di chi scrive', () => {
  assert.equal(ask('ti mando le voci domani sera').type, 'promise');
});
test('messaggio: un complimento non è una richiesta', () => {
  assert.equal(ask('il ritornello così è bellissimo').type, 'note');
});
test('messaggio: la data si legge dal giorno in cui è stato scritto, e se è passata non si propone', () => {
  const a = ask('mi mandi gli stem domani?', 'sara', state(), NOW - 5 * 864e5);
  assert.deepEqual([a.due, a.said, a.past, a.what], [null, '2026-12-26', true, 'mandare gli stem']);
});
test('brano: titolo intero nel testo, altrimenti il più recente della persona, altrimenti nessuno', () => {
  const s = state();
  assert.equal(trackFor(s, 'sara', 'il mix di Vetro!').id, 't1');
  assert.equal(trackFor(s, 'sara', 'il mix').id, 't3');
  assert.equal(trackFor(s, 'zeta', 'il mix'), null);
  assert.notEqual(trackFor(s, 'sara', 'vetrofania').id, 't1');
});
test('cosa: mai vuota, anche con solo un saluto o una data', () => {
  for (const t of ['ciao', 'domani?', 'ok!', '???', '🔥']) assert.ok(whatOf(t, null).length > 0, t);
});
test('incolla: righe WhatsApp, senza le mie, unite se vicine', () => {
  const l = readPaste('[30/12/26, 11:04:22] Kaira: ciao\n[30/12/26, 11:04:40] Kaira: mi servono gli stem\n[30/12/26, 11:20:00] Davide: ok\n[30/12/26, 11:21:00] Kaira: grazie', { me: 'davide', now: NOW });
  assert.deepEqual(l.map((m) => [m.who, m.text]), [['Kaira', 'ciao\nmi servono gli stem'], ['Kaira', 'grazie']]);
});
test('incolla: testo semplice, vuoto e lunghissimo', () => {
  assert.deepEqual(readPaste('  mi mandi il mix? ', { who: 'sara', now: NOW }), [{ who: 'sara', text: 'mi mandi il mix?', at: NOW }]);
  assert.deepEqual(readPaste('   '), []);
  assert.equal(readPaste('a'.repeat(5000), { who: 'x' })[0].text.length, 1000);
});
test('persone: una sola voce per nome, io escluso, prima chi ha scritto', () => {
  const s = state();
  addTask(s, 't2', { who: 'davide', what: 'mix', due: '2026-12-31', min: 60 });
  addTask(s, 't2', { who: 'kaira', what: 'voci' });
  addMsgs(s, [{ who: 'SARA', text: 'ehi', at: NOW }]);
  const p = people(s);
  assert.deepEqual(p.map((x) => [x.key, x.owe.length, x.wait.length, x.open.length, x.tracks.length]), [['sara', 0, 0, 1, 2], ['kaira', 1, 1, 0, 1]]);
});
test('messaggi: niente doppioni, collegati all’impegno, scollegati se lo elimini', () => {
  const s = state();
  const [m] = addMsgs(s, [{ who: 'sara', text: 'ehi', at: NOW }, { who: 'Sara', text: 'ehi', at: NOW + 1 }, { who: 'x', text: '  ' }]);
  assert.equal(s.msgs.length, 1);
  const k = addTask(s, 't1', { who: 'davide', what: 'mix' });
  closeMsg(s, m.id, k.id);
  assert.deepEqual([m.state, m.taskId], ['done', k.id]);
  deleteTask(s, k.id);
  assert.equal(m.taskId, null);
  m.trackId = 't1';
  deleteTrack(s, 't1');
  assert.deepEqual([s.msgs.length, m.trackId], [1, null]);
});
test('schema 3 → 4: i dati restano, i messaggi partono vuoti', () => {
  const old = { ...state(), schema: 3 };
  delete old.msgs;
  assert.deepEqual([migrate(old).schema, sanitizeState(old).msgs, sanitizeState(old).tracks.length], [SCHEMA, [], 3]);
});
test('sanitizeState: messaggi rotti o ostili', () => {
  const s = sanitizeState({ ...state(), msgs: [null, 3, { id: '<img>', text: 'x' }, { id: 'a', text: 7 }, { id: 'b', text: 'y'.repeat(4000), who: 5, trackId: 'no', taskId: 'no', state: 'boh', at: 'x' }] });
  assert.equal(s.msgs.length, 1);
  assert.deepEqual([s.msgs[0].text.length, s.msgs[0].trackId, s.msgs[0].taskId, s.msgs[0].state], [1000, null, null, 'new']);
});
test('il link di stato del brano non porta i messaggi', () => {
  const s = demoState(NOW);
  assert.ok(s.msgs.length);
  assert.ok(!JSON.stringify(snapshotOf(s, 'demo2')).includes('radio'));
});
test('board: nessuna carta si sovrappone, la prima sta al centro, le prime sono più vicine', () => {
  for (const cols of [3, 5]) for (const n of [1, 2, 7, 40]) {
    const items = Array.from({ length: n }, (_, i) => ({ id: `c${i}`, h: 120 + ((i * 97) % 300) }));
    const { pos, box } = place(items, { cols, w: 300, gap: 14 });
    const r = items.map((it) => ({ ...pos.get(it.id), h: it.h }));
    assert.deepEqual([r[0].x, r[0].y], [-150, -items[0].h / 2]);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) assert.ok(r[i].x !== r[j].x || r[i].y + r[i].h + 14 <= r[j].y + 0.01 || r[j].y + r[j].h + 14 <= r[i].y + 0.01, `${i} e ${j}`);
    assert.ok(r.every((c) => c.x >= box.l && c.y >= box.t && c.x + 300 <= box.r && c.y + c.h <= box.b));
    if (n === 40) { const d = r.map((c) => Math.hypot(c.x + 150, c.y + c.h / 2)); const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length; assert.ok(avg(d.slice(1, 9)) < avg(d.slice(-8))); }
  }
});
test('un nome con un’emoji sul taglio resta un nome valido per un link', () => {
  const s = state();
  addMsgs(s, [{ who: `${'a'.repeat(39)}🔥`, text: `${'b'.repeat(999)}🔥`, at: NOW }]);
  for (const x of [s, sanitizeState(s)]) assert.doesNotThrow(() => encodeURIComponent(people(x).find((p) => p.msgs.length).key + x.msgs[0].text));
});
test('la superficie della board non si confonde con i campi dei moduli', async () => {
  const src = await (await import('node:fs/promises')).readFile(new URL('../js/board.js', import.meta.url), 'utf8');
  assert.ok(src.includes("document.querySelector('.board > .surface')"));
  assert.ok(!/querySelector(?:All)?\('\.(?:field|card)'\)/.test(src));
});
