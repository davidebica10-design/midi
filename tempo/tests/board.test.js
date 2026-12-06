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
    assert.ok(s.w >= 140 && s.w <= 250 && s.h >= 112 && s.h <= 178, JSON.stringify(s));
  }
});

test('clampPan: la lavagna non si perde fuori dallo schermo', () => {
  const bounds = { x0: -500, y0: -800, x1: 500, y1: 800 }, view = { w: 390, h: 844 };
  const far = clampPan({ x: 99999, y: -99999, s: 1 }, bounds, view, 120);
  assert.equal(view.w / 2 + far.x + bounds.x0, view.w - 120); // il bordo sinistro resta a 120 px dal bordo destro
  assert.equal(view.h / 2 + far.y + bounds.y1, 120);
  assert.deepEqual(clampPan({ x: 10, y: -20, s: 1 }, bounds, view), { x: 10, y: -20, s: 1 });
});
