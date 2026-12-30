// «Ci sta?»: risponde senza cambiare niente, e avvisa quando una modifica fa superare una scadenza.
// NOW = martedì 6 ottobre 2026, 10:00.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NOW, TOMORROW, freshState, say } from './helpers.js';
import { applyOps } from '../js/store.js';
import { askFit, lateNote } from '../js/fits.js';

const Q = 'ci sta un mix di 3 ore entro giovedì?';
const task = (s, o) => { applyOps(s, [{ action: 'add', kind: 'task', ...o }], NOW); return s; };
const event = (s, day, from, to = '23:00', title = 'Studio') => { applyOps(s, [{ action: 'add', kind: 'event', title, date: `2026-10-${day}`, start_time: from, end_time: to }], NOW); return s; };
/** Chiede e controlla che lo stato passato resti identico. */
function ask(s, text, now = NOW, opts) {
  const before = JSON.stringify(s);
  const r = askFit(text, s, now, opts);
  assert.equal(JSON.stringify(s), before, 'lo stato non deve cambiare');
  return r;
}

test('un lavoro che entra: sì, con il momento in cui finiresti', () => {
  const r = ask(freshState(), Q);
  assert.equal(r.fit, 'yes');
  assert.match(r.reply, /domani alle 09:00.*Non ho cambiato niente/);
});

test('le varianti della domanda si capiscono allo stesso modo', () => {
  for (const t of ['ci sta un mix di 3 ore entro giovedì', '  CI STA un mix di 3 ore entro giovedì ?!', 'Tempo, ci sta un mix di 3 ore entro giovedì?',
    'secondo te ci sta un mix di 3 ore entro giovedì?', 'posso dire di sì a un mix di 3 ore entro giovedì?', 'ce la faccio a consegnare il mix di 3 ore entro giovedì?']) {
    assert.equal(ask(freshState(), t)?.fit, 'yes', t);
  }
  assert.equal(ask(freshState(), 'ci sta un’ora di mix entro giovedì?').fit, 'yes', 'apostrofo tipografico');
});

test('le frasi che non sono questa domanda restano agli altri', () => {
  for (const t of ['riesco a dormire?', 'mix per Luca entro venerdì', 'che faccio?', 'ci sta?', 'ci sta, domani alle 16 call con Marco', '', null, undefined]) {
    assert.equal(ask(freshState(), t), null, String(t));
  }
});

test('senza «?» una frase che comincia con «ci sta» in altro senso non è una domanda', () => {
  for (const t of ['ci sta che domani non vengo', 'ci sta bene il basso in questo pezzo di domani']) assert.equal(ask(freshState(), t), null, t);
});

test('se manca la data, o è passata o troppo lontana, fit è null', () => {
  for (const t of ['ci sta un mix?', 'ci sta un mix di 3 ore?', 'ci sta un mix di 3 ore il 1/10/2026?', 'ci sta un mix di 3 ore entro il 15/5/2027?']) {
    assert.equal(ask(freshState(), t).fit, null, t);
  }
  assert.equal(ask(freshState(), 'ci sta un mix di 3 ore?', NOW, { day: '2026-10-01' }).fit, null);
});

test('il giorno che stai guardando vale se la frase non ne dice uno', () => {
  assert.match(ask(freshState(), 'ci sta un mix di 3 ore?', NOW, { day: '2026-10-08' }).reply, /gio 8/);
});

test('testo ostile o lunghissimo: risponde senza rompersi', () => {
  assert.equal(ask(freshState(), 'ci sta un <img src=x onerror=alert(1)> di 1 ora entro giovedì?').fit, 'yes');
  assert.equal(ask(freshState(), `ci sta un mix ${'a'.repeat(5000)} di 1 ora entro giovedì?`).fit, 'yes');
});

test('scadenza oggi con più sessioni necessarie: tight', () => {
  const r = ask(freshState(), 'ci sta un mix di 3 ore entro oggi?');
  assert.equal(r.fit, 'tight');
  assert.match(r.reply, /più volte nello stesso giorno/);
});

test('troppe ore: no, con quanto entra e quando finirebbe', () => {
  const r = ask(freshState(), 'ci sta un mix di 20 ore entro oggi?');
  assert.equal(r.fit, 'no');
  assert.match(r.reply, /ne faresti 2 h su .*Finiresti mar 13/);
});

test('a fine giornata non entra più niente oggi', () => {
  assert.equal(ask(freshState(), 'ci sta un mix di 1 ora entro oggi?', new Date(2026, 9, 6, 22, 30).getTime()).fit, 'no');
});

test('maxBlock 0: il lavoro resta intero', () => {
  const s = freshState();
  s.prefs.maxBlock = 0;
  assert.equal(ask(s, Q).fit, 'yes');
  assert.equal(ask(s, 'ci sta un mix di 20 ore entro oggi?').fit, 'no');
});

test('tutti giorni di stacco: no', () => {
  const s = freshState();
  s.prefs.offDays = [0, 1, 2, 3, 4, 5, 6];
  assert.equal(ask(s, Q).fit, 'no');
});

test('tetto giornaliero del progetto più corto di una sessione: no', () => {
  const s = freshState();
  applyOps(s, [{ action: 'add_project', title: 'EP' }], NOW);
  s.prefs.projectDayCap = 60;
  assert.equal(ask(s, 'ci sta il mix per EP di 5 ore entro giovedì?').fit, 'no');
});

test('far superare la scadenza ad altro: tight, e dice a cosa', () => {
  const s = task(freshState(), { title: 'Master Anna', duration_min: 120, deadline: '2026-10-07', priority: 1 });
  event(s, '06', '10:00'); event(s, '07', '12:00');
  const r = ask(s, 'ci sta un mix di 2 ore entro mercoledì?');
  assert.equal(r.fit, 'tight');
  assert.match(r.reply, /«Master Anna» supererebbe la scadenza/);
});

test('se non entra ma basta rimandare una cosa, la nomina', () => {
  const s = task(freshState(), { title: 'Archivio', duration_min: 120, priority: 3, date: '2026-10-07' });
  event(s, '06', '10:00'); event(s, '07', '12:00'); event(s, '08', '08:00'); event(s, '09', '08:00');
  const r = ask(s, 'ci sta un mix di 2 ore entro venerdì?');
  assert.equal(r.fit, 'no');
  assert.match(r.reply, /Ci starebbe se rimandi «Archivio»/);
});

test('impegno con orario: no se si sovrappone, sì se comincia quando l\'altro finisce', () => {
  const s = event(freshState(), '07', '16:00', '18:00', 'Sessione con Anna');
  const no = ask(s, 'ci sta una call domani alle 17?');
  assert.equal(no.fit, 'no');
  assert.match(no.reply, /Sessione con Anna/);
  assert.equal(ask(s, 'ci sta una call domani alle 18?').fit, 'yes');
  assert.equal(ask(s, 'ci sta una call domani dalle 15 alle 19?').fit, 'no');
});

test('impegno con un orario di oggi già passato: null', () => {
  assert.equal(ask(freshState(), 'ci sta una call alle 9 oggi?').fit, null);
});

test('spostare un impegno che esiste già: valuta il nuovo orario', () => {
  const s = event(freshState(), '07', '15:00', '16:00', 'Call con Marco');
  assert.equal(ask(s, 'ci sta la call con Marco domani alle 17?').fit, 'yes');
});

test('un\'attività esistente si valuta con la sua durata, senza duplicarla', () => {
  const s = task(freshState(), { title: 'Mix per Luca', duration_min: 180 });
  const r = ask(s, 'Riesco a finire il mix per Luca entro giovedì?');
  assert.equal(r.fit, 'yes');
  assert.match(r.reply, /domani alle 09:00/);
  assert.doesNotMatch(r.reply, /Ho contato/);
});

test('un\'attività in corso si valuta senza interromperla', () => {
  const s = task(freshState(), { title: 'Mix per Luca', duration_min: 180 });
  applyOps(s, [{ action: 'start', id: s.items[0].id }], NOW - 30 * 60000);
  const r = ask(s, 'riesco a finire il mix per Luca entro giovedì?');
  assert.equal(r.fit, 'yes');
  assert.doesNotMatch(r.reply, /Ho contato/);
});

test('un\'attività esistente con scadenza oggi si riconosce', () => {
  const s = task(freshState(), { title: 'Mix per Luca', duration_min: 180 });
  const r = ask(s, 'riesco a finire il mix per Luca entro oggi?');
  assert.doesNotMatch(r.reply, /Ho contato 30 min/, 'sono 3 ore, non un lavoro nuovo da 30 minuti');
  assert.equal(r.fit, 'tight');
});

test('«entro domani» conta anche oggi', () => {
  const r = ask(freshState(), 'ci sta un mix di 4 ore entro domani?');
  assert.equal(r.fit, 'yes', `due ore oggi e due domani: ${r.reply}`);
});

test('due lavori da 2 ore si contano entrambi', () => {
  const s = freshState();
  event(s, '06', '13:00'); event(s, '07', '08:00'); event(s, '08', '08:00');
  const r = ask(s, 'ci stanno due mix da 2 ore entro giovedì?');
  assert.equal(r.fit, 'no', `c'è posto per uno solo: ${r.reply}`);
});

test('tre sessioni con durata e data: risponde', () => {
  const r = ask(freshState(), 'ci stanno 3 sessioni di mix da 1 ora entro venerdì?');
  assert.equal(r.fit, 'yes', r.reply);
});

// ---------------------------------------------------------------- lateNote
const big = (s, title, extra = {}) => task(s, { title, duration_min: 600, deadline: '2026-10-06', ...extra });

test('avviso per un ritardo nuovo, con scadenza e fine prevista', () => {
  const after = big(freshState(), 'Master');
  assert.equal(lateNote(freshState(), after, NOW), 'Attenzione: «Master» scade oggi, ma nel piano finisce sab 10.');
});

test('niente avviso per un ritardo che c\'era già', () => {
  const s = big(freshState(), 'Master');
  assert.equal(lateNote(s, structuredClone(s), NOW), '');
});

test('accorciare la scadenza fino a non starci è un ritardo nuovo', () => {
  const before = big(freshState(), 'Master', { deadline: '2026-10-12' });
  const after = structuredClone(before);
  after.items[0].deadline = '2026-10-06';
  assert.match(lateNote(before, after, NOW), /«Master» scade oggi/);
});

test('più ritardi nuovi: due nomi e il resto contato', () => {
  const after = big(big(big(freshState(), 'Uno'), 'Due'), 'Tre');
  assert.match(lateNote(freshState(), after, NOW), /^Attenzione: «.+», «.+» e un'altra superano la scadenza\.$/);
});

test('niente avviso per obiettivi, scadenze passate o stato vuoto', () => {
  const goal = big(freshState(), 'Sessione');
  goal.items[0].goalId = 'g1';
  assert.equal(lateNote(freshState(), goal, NOW), '');
  assert.equal(lateNote(freshState(), big(freshState(), 'Vecchia', { deadline: '2026-10-01' }), NOW), '');
  assert.equal(lateNote({}, { items: [], prefs: {} }, NOW), '');
});

test('dalla barra: un\'aggiunta che sfora produce l\'avviso', () => {
  const s = freshState(), before = structuredClone(s);
  say(s, 'devo finire il mix di 16 ore entro giovedì');
  assert.match(lateNote(before, s, NOW), /^Attenzione/);
});

test('revisione: scadenza chiesta, comandi nella stessa frase, durata mancante', () => {
  const s = freshState();
  applyOps(s, [{ action: 'add', kind: 'task', title: 'Mix di Rossi', duration_min: 900, deadline: '2026-11-20' }], NOW);
  // vale la data chiesta, non la scadenza già salvata; e l'attività è quella vera, non una da 30 minuti
  for (const t of ['ci sta il mix di Rossi domani?', 'ci sta il mix di Rossi entro domani?']) {
    const r = askFit(t, s, NOW);
    assert.ok(['no', 'tight'].includes(r.fit), t);
    assert.match(r.reply, /su 15 h/, t);
  }
  for (const t of ['ci sta bene, segna dentista domani alle 17', 'ci sta un master di 1 ora domani, sposta il mix a venerdì']) assert.equal(askFit(t, s, NOW), null, t);
  const r = askFit('posso dire di sì a un remix entro venerdì?', s, NOW);
  assert.equal(r.fit, null);
  assert.match(r.reply, /Quanto dura/);
  assert.equal(askFit('riesco a chiudere il mix?', s, NOW, { day: TOMORROW }), null);
});

test('«entro domani» è una scadenza anche quando si aggiunge, e se non regge si dice', () => {
  const s = freshState(), before = freshState();
  const r = say(s, 'beat per Nina entro domani 9 ore');
  assert.equal(s.items[0].title, 'Beat per Nina');
  assert.equal(s.items[0].deadline, TOMORROW);
  assert.equal(s.items[0].date, null);
  assert.match(lateNote(before, s, NOW), /«Beat per Nina» scade domani/);
  // con un orario resta un impegno di quel giorno
  const t = freshState();
  say(t, 'relazione entro domani alle 18');
  assert.equal(t.items[0].date, TOMORROW);
  assert.equal(t.items[0].start, 18 * 60);
});
