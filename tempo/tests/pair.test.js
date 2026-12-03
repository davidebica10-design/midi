// Linee guida PAIR (Google People + AI Guidebook) applicate a Tempo:
// «perché a quest'ora» viene dalle regole del motore, non da ipotesi; e i rifiuti ripetuti chiedono aiuto.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NOW, TODAY, freshState } from './helpers.js';
import { applyOps } from '../js/store.js';
import { planDays, addDays } from '../js/scheduler.js';
import * as vm from '../js/viewmodel.js';

const blockOf = (plan, title) => {
  for (const p of Object.values(plan)) { const b = p.blocks.find((x) => x.item.title === title); if (b) return b; }
  return null;
};
const kinds = (b) => (b.why || []).map((w) => w.k);

test('attività senza vincoli: il motivo è il primo spazio libero', () => {
  const s = freshState();
  applyOps(s, [{ action: 'add', title: 'Mail', kind: 'task', duration_min: 30, date: TODAY }], NOW);
  const b = blockOf(planDays(s, NOW, 3), 'Mail');
  assert.equal(b.type, 'flex');
  assert.deepEqual(kinds(b), ['first']);
  assert.match(vm.whyLines(b, TODAY)[0], /primo spazio libero/);
});

test('scadenza oggi e importanza: lo dice, senza ripetere l\'importanza', () => {
  const s = freshState();
  applyOps(s, [{ action: 'add', title: 'Modulo', kind: 'task', duration_min: 30, deadline: TODAY, priority: 3 }], NOW);
  const b = blockOf(planDays(s, NOW, 3), 'Modulo');
  assert.ok(kinds(b).includes('deadline'));
  assert.ok(!kinds(b).includes('high'));
  assert.match(vm.whyLines(b, TODAY).join(' '), /Scade oggi/);
});

test('fascia chiesta: spiega la fascia; se è piena, lo dice (controfattuale)', () => {
  const s = freshState();
  applyOps(s, [{ action: 'add', title: 'Corsa', kind: 'task', duration_min: 30, window: 'sera', date: TODAY }], NOW);
  let b = blockOf(planDays(s, NOW, 3), 'Corsa');
  assert.ok(kinds(b).includes('window'));
  assert.match(vm.whyLines(b, TODAY).join(' '), /Hai chiesto la sera/);

  const t = freshState();
  applyOps(t, [
    { action: 'add', title: 'Cena', kind: 'event', date: TODAY, start_time: '18:00', duration_min: 300 },
    { action: 'add', title: 'Corsa', kind: 'task', duration_min: 30, window: 'sera', date: TODAY },
  ], NOW);
  b = blockOf(planDays(t, NOW, 3), 'Corsa');
  assert.ok(b && b.start < 18 * 60, 'finisce prima della sera');
  assert.ok(kinds(b).includes('full'));
  assert.match(vm.whyLines(b, TODAY).join(' '), /La sera non aveva spazio/);
});

test('dipendenza: viene dopo l\'attività da cui dipende, e lo nomina', () => {
  const s = freshState();
  applyOps(s, [{ action: 'add', title: 'Bozza', kind: 'task', duration_min: 60, date: TODAY }], NOW);
  const dep = s.items.find((x) => x.title === 'Bozza');
  applyOps(s, [{ action: 'add', title: 'Revisione', kind: 'task', duration_min: 30, date: TODAY, depends_on: [dep.id] }], NOW);
  const r = s.items.find((x) => x.title === 'Revisione');
  if (!r.dependsOn?.length) r.dependsOn = [dep.id];
  const plan = planDays(s, NOW, 3);
  const b = blockOf(plan, 'Revisione');
  assert.ok(b.start >= blockOf(plan, 'Bozza').end);
  assert.match(vm.whyLines(b, TODAY).join(' '), /Viene dopo «Bozza»/);
});

test('sessione troppo lunga: il resto va al giorno dopo, con la durata', () => {
  const s = freshState();
  s.prefs.maxBlock = 60;
  applyOps(s, [{ action: 'add', title: 'Tesi', kind: 'task', duration_min: 150 }], NOW);
  const b = blockOf(planDays(s, NOW, 3), 'Tesi');
  assert.equal(kinds(b).at(-1), 'split');
  assert.match(vm.whyLines(b, TODAY).at(-1), /il resto \(1 h 30'\) passa al giorno dopo/);
});

test('orario scelto da te: nessun motivo inventato', () => {
  const s = freshState();
  applyOps(s, [{ action: 'add', title: 'Palestra', kind: 'task', duration_min: 60, date: TODAY, start_time: '18:00' }], NOW);
  const b = blockOf(planDays(s, NOW, 3), 'Palestra');
  assert.equal(b.type, 'pinned');
  assert.deepEqual(vm.whyLines(b, TODAY), ['L\'orario l\'hai scelto tu: non lo sposto.']);
});

test('i motivi sono deterministici e al massimo 3 (più l\'eventuale resto)', () => {
  const s = freshState();
  s.prefs.focusWindow = 'mattina';
  applyOps(s, [{ action: 'add', title: 'Mix', kind: 'task', duration_min: 60, energy: 3, priority: 3, deadline: addDays(TODAY, 1), date: addDays(TODAY, -1) }], NOW);
  const a = blockOf(planDays(s, NOW, 3), 'Mix'), b = blockOf(planDays(s, NOW, 3), 'Mix');
  assert.deepEqual(a.why, b.why);
  assert.ok(a.why.filter((w) => w.k !== 'split').length <= 3);
  for (const l of vm.whyLines(a, TODAY)) assert.ok(!l.includes('!'), 'niente punti esclamativi');
});

test('due rifiuti in 10 minuti chiedono aiuto; uno, o due lontani, no', () => {
  assert.equal(vm.rejectedTooOften([NOW], NOW), false);
  assert.equal(vm.rejectedTooOften([NOW - 60e3, NOW], NOW), true);
  assert.equal(vm.rejectedTooOften([NOW - 11 * 60e3, NOW], NOW), false);
});
