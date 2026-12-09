import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardColor, cardSize, layoutBoard, dayBox, clampPan, isLight, BOARD_COLORS } from '../js/board.js';

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('layoutBoard: nessuna carta si sovrappone al box o alle altre, distanza minima rispettata', () => {
  const items = Array.from({ length: 40 }, (_, i) => ({ key: 'k' + i, ...cardSize({ id: 'id' + i, title: 'Attività numero ' + i }) }));
  const { rects, box } = layoutBoard(items, { gap: 14, aspect: 0.46 });
  const all = [box, ...items.map((it) => rects[it.key])];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j], g = 13.5;
    assert.ok(!overlap({ x: a.x - g, y: a.y - g, w: a.w + 2 * g, h: a.h + 2 * g }, b), `${i} e ${j} sono più vicine di 14 px`);
  }
});

test('layoutBoard: la prima carta è la più vicina al box, il box sta al centro', () => {
  const items = [{ key: 'a', w: 150, h: 130 }, { key: 'b', w: 150, h: 130 }, { key: 'c', w: 150, h: 130 }, { key: 'd', w: 150, h: 130 }, { key: 'e', w: 150, h: 130 }, { key: 'f', w: 150, h: 130 }];
  const { rects, box } = layoutBoard(items);
  assert.equal(box.x + box.w / 2, 0); assert.equal(box.y + box.h / 2, 0);
  const d = (r) => Math.hypot(r.x + r.w / 2, r.y + r.h / 2);
  assert.ok(d(rects.a) <= d(rects.f));
});

test('layoutBoard: stesso ingresso, stessa disposizione', () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ key: 'k' + i, ...cardSize({ id: 'x' + i, title: 'T' + i }) }));
  assert.deepEqual(layoutBoard(items, { aspect: 0.5 }), layoutBoard(items, { aspect: 0.5 }));
});

test('boardColor: colore scelto, poi progetto, poi tavolozza stabile; testo leggibile', () => {
  assert.equal(boardColor({ color: 'sky' }).hex, BOARD_COLORS.blue);
  assert.equal(boardColor({ project: { color: '#921a1a' } }).hex, '#921A1A');
  assert.equal(boardColor({ project: { color: 'red;}' } , id: 'z' }).hex.length, 7); // un colore non valido non entra nello stile
  assert.equal(boardColor({ id: 'q1' }).hex, boardColor({ id: 'q1' }).hex);
  assert.equal(boardColor({ color: 'sand' }).ink, 'dark');
  assert.equal(boardColor({ project: { color: '#543D71' } }).ink, 'light');
  assert.ok(isLight('#FFD476') && !isLight('#921A1A'));
});

test('dayBox: una pillola per attività e impegno, nell\'ordine, con le fatte', () => {
  const b = dayBox('2026-12-10', [
    { type: 'task', id: 'a', title: 'A', done: true }, { type: 'missed', id: 'm' }, { type: 'event', id: 'b', title: 'B' }, { type: 'stop', at: '22:00' },
  ]);
  assert.equal(b.n, 10); assert.equal(b.month, 'Dicembre');
  assert.deepEqual(b.pills.map((p) => [p.key, p.done]), [['a', true], ['b', false]]);
  assert.equal(b.done, 1); assert.equal(b.total, 2);
});

test('cardSize: dentro i limiti anche con titoli lunghissimi', () => {
  for (const t of ['', 'x', 'a'.repeat(300)]) {
    const s = cardSize({ id: t, title: t });
    assert.ok(s.w >= 132 && s.w <= 250 && s.h >= 100 && s.h <= 260, JSON.stringify(s));
  }
});

test('cardSize: due ore sono più grandi di un quarto d\'ora; da 40 minuti o con foto c\'è il riquadro colorato', () => {
  const area = (s) => s.w * s.h;
  const base = { id: 'same', title: 'Lavoro' };
  assert.ok(area(cardSize({ ...base, minutes: 120 })) > area(cardSize({ ...base, minutes: 15 })));
  assert.equal(cardSize({ ...base, minutes: 15 }).panel, false);
  assert.equal(cardSize({ ...base, minutes: 45 }).panel, true);
  assert.equal(cardSize({ ...base, minutes: 15, image: 'x' }).panel, true);
  assert.ok(cardSize({ ...base, title: 'Un titolo davvero molto lungo' }).h > cardSize(base).h, 'un titolo lungo aggiunge una riga');
});

test('layoutBoard: una carta spostata a mano resta lì, le altre si scansano', () => {
  const items = Array.from({ length: 6 }, (_, i) => ({ key: 'k' + i, w: 150, h: 130 }));
  const a = layoutBoard(items, { gap: 24 });
  const target = { x: a.rects.k1.x + 40, y: a.rects.k1.y + 30 }; // sopra a un'altra carta
  const b = layoutBoard(items, { gap: 24, prev: a.rects, pinned: { k5: target } });
  assert.equal(b.rects.k5.x, target.x); assert.equal(b.rects.k5.y, target.y);
  const rs = Object.values(b.rects);
  for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
    const p = rs[i], q = rs[j];
    assert.ok(p.x + p.w + 23 <= q.x || q.x + q.w + 23 <= p.x || p.y + p.h + 23 <= q.y || q.y + q.h + 23 <= p.y, 'si sovrappongono');
  }
});

test('layoutBoard: una carta lasciata sul box ne esce dal lato più vicino; un posto non valido si ignora', () => {
  const items = [{ key: 'a', w: 150, h: 130 }, { key: 'b', w: 150, h: 130 }];
  const r = layoutBoard(items, { gap: 24, box: { w: 200, h: 200 }, pinned: { a: { x: 10, y: -60 }, b: { x: NaN, y: 0 } } });
  const box = r.box, p = r.rects.a;
  assert.ok(p.x >= box.x + box.w + 23 || p.x + p.w <= box.x - 23 || p.y >= box.y + box.h + 23 || p.y + p.h <= box.y - 23, 'è ancora sul box');
  assert.equal(p.y, -60, 'esce di lato, alla stessa altezza');
  assert.ok(r.rects.b, 'la carta con un posto non valido trova comunque posto');
});

test('layoutBoard: le carte già sulla lavagna restano dove sono, le nuove trovano posto', () => {
  const items = Array.from({ length: 8 }, (_, i) => ({ key: 'k' + i, w: 150, h: 130 }));
  const a = layoutBoard(items, { aspect: 0.5 });
  const more = [{ key: 'nuova', w: 150, h: 130 }, ...items]; // la nuova arriva prima: di solito spingerebbe tutte
  const b = layoutBoard(more, { aspect: 0.5, prev: a.rects });
  for (const it of items) assert.deepEqual(b.rects[it.key], a.rects[it.key], `${it.key} si è spostata`);
  assert.ok(b.rects.nuova);
});

test('layoutBoard: se il box cresce, chi non entra più cerca un altro posto senza sovrapporsi', () => {
  const items = Array.from({ length: 8 }, (_, i) => ({ key: 'k' + i, w: 150, h: 130 }));
  const a = layoutBoard(items, { aspect: 0.5 });
  const b = layoutBoard(items, { aspect: 0.5, prev: a.rects, box: { w: 300, h: 232 } });
  const all = [b.box, ...items.map((it) => b.rects[it.key])];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) assert.ok(!overlap(all[i], all[j]), `${i} e ${j}`);
});

test('layoutBoard: quando il box cresce le carte si allontanano tutte dal centro, e tornano quando cala', () => {
  const items = Array.from({ length: 10 }, (_, i) => ({ key: 'k' + i, w: 150, h: 130 }));
  const small = { w: 223, h: 201 }, big = { w: 501, h: 366 };
  const a = layoutBoard(items, { aspect: 0.5, box: small });
  const b = layoutBoard(items, { aspect: 0.5, box: big, prev: a.rects, prevBox: small });
  const d = (r) => Math.hypot(r.x + r.w / 2, r.y + r.h / 2);
  for (const it of items) assert.ok(d(b.rects[it.key]) > d(a.rects[it.key]), `${it.key} non si è allontanata`);
  const all = [b.box, ...items.map((it) => b.rects[it.key])];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) assert.ok(!overlap(all[i], all[j]), `${i} e ${j}`);
  const c = layoutBoard(items, { aspect: 0.5, box: small, prev: b.rects, prevBox: big });
  const back = items.filter((it) => d(c.rects[it.key]) < d(b.rects[it.key])).length;
  assert.ok(back >= items.length / 2, `solo ${back} carte sono tornate verso il box`);
});

test('layoutBoard: una carta si mette accanto a quella che la precede nella giornata', () => {
  const items = Array.from({ length: 10 }, (_, i) => ({ key: 'k' + i, w: 150, h: 130, near: i ? 'k' + (i - 1) : null }));
  const { rects } = layoutBoard(items, { aspect: 0.5 });
  const c = (r) => [r.x + r.w / 2, r.y + r.h / 2];
  const d = (a, b) => Math.hypot(c(a)[0] - c(b)[0], c(a)[1] - c(b)[1]);
  const steps = items.slice(1).map((it, i) => d(rects[it.key], rects['k' + i]));
  assert.ok(steps.reduce((x, y) => x + y, 0) / steps.length < 300, `in media ${Math.round(steps.reduce((x, y) => x + y, 0) / steps.length)} px tra una carta e la successiva`);
});

test('clampPan: la lavagna non si perde fuori dallo schermo', () => {
  const bounds = { x0: -500, y0: -800, x1: 500, y1: 800 }, view = { w: 390, h: 844 };
  const far = clampPan({ x: 99999, y: -99999, s: 1 }, bounds, view, 120);
  assert.equal(view.w / 2 + far.x + bounds.x0, view.w - 120); // il bordo sinistro resta a 120 px dal bordo destro
  assert.equal(view.h / 2 + far.y + bounds.y1, 120);
  assert.deepEqual(clampPan({ x: 10, y: -20, s: 1 }, bounds, view), { x: 10, y: -20, s: 1 });
});

test('layoutBoard: se il suo posto viene occupato, la carta si scosta verso l\'esterno invece di saltare altrove', () => {
  const prev = { a: { x: -100, y: -400, w: 200, h: 120 } }; // sopra il box
  // b, spostata a mano, finisce proprio sul posto di a
  const { rects } = layoutBoard([{ key: 'b', w: 200, h: 120 }, { key: 'a', w: 200, h: 120 }], { prev, pinned: { b: { x: -100, y: -380 } } });
  const a = rects.a, b = rects.b;
  assert.ok(!(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h), 'non si sovrappongono');
  assert.ok(a.y < prev.a.y && Math.abs(a.x - prev.a.x) < 20, `a resta sopra, solo un po' più in là (${JSON.stringify(a)})`);
});

test('taskProgress: l\'arco segue l\'attività in corso, non le carte di oggi', async () => {
  const { taskProgress } = await import('../js/board.js');
  const win = { start: 600, end: 720 }; // 10:00–12:00
  // dentro la fascia: quanto ne è passato
  let p = taskProgress({ win, now: 630, duration: 120 });
  assert.equal(p.pct, 25); assert.equal(p.big, '25%'); assert.equal(p.when, 'fino alle 12:00');
  // timer partito: il timer vince, anche fuori fascia
  p = taskProgress({ win, now: 900, focus: { phase: 'work', paused: false, elapsed: 30 * 60000, total: 120 * 60000 } });
  assert.equal(p.pct, 25); assert.equal(p.big, '90'); assert.equal(p.unit, 'min su 120'); assert.match(p.when, /fuori fascia: finiva alle 12:00/);
  // timer in pausa
  p = taskProgress({ win, now: 630, focus: { phase: 'work', paused: true, elapsed: 60 * 60000, total: 120 * 60000 } });
  assert.equal(p.pct, 50); assert.equal(p.unit, 'in pausa');
  // prima della fascia, timer non partito: i minuti già fatti, non 0% di una fascia che non è iniziata
  p = taskProgress({ win, now: 540, spent: 30, duration: 120, focus: { phase: 'setup', elapsed: 0, total: 120 * 60000 } });
  assert.equal(p.pct, 25); assert.equal(p.unit, 'fatto, 30 di 120 min'); assert.equal(p.when, 'fuori fascia: è alle 10:00');
  // dopo la fascia
  p = taskProgress({ win, now: 800, spent: 0, duration: 120 });
  assert.equal(p.pct, 0); assert.match(p.when, /finiva alle 12:00/);
  // timer finito
  assert.equal(taskProgress({ focus: { phase: 'done' } }).pct, 100);
  // senza fascia e senza durata
  p = taskProgress({});
  assert.equal(p.pct, 0); assert.equal(p.when, ''); assert.equal(p.unit, 'da iniziare');
  // mai fuori da 0–100
  assert.equal(taskProgress({ spent: 500, duration: 60 }).pct, 100);
});
