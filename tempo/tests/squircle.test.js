import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cornerParams, squirclePath } from '../js/squircle.js';

// segue il contorno: restituisce i punti in cui finisce ogni comando (coordinate assolute)
function walk(d) {
  const tok = d.match(/[MLcaZ]|-?\d+(?:\.\d+)?/g);
  const pts = [];
  let x = 0, y = 0, cmd = '', i = 0;
  const num = () => Number(tok[i++]);
  while (i < tok.length) {
    if (/[MLcaZ]/.test(tok[i])) cmd = tok[i++];
    if (cmd === 'Z') break;
    if (cmd === 'M' || cmd === 'L') { x = num(); y = num(); }
    else if (cmd === 'c') { num(); num(); num(); num(); const dx = num(), dy = num(); x += dx; y += dy; }
    else if (cmd === 'a') { num(); num(); num(); num(); num(); const dx = num(), dy = num(); x += dx; y += dy; }
    pts.push([x, y, cmd]);
  }
  return pts;
}
const near = (a, b, eps = 0.05) => Math.abs(a - b) <= eps;

test('smussatura 100%, raggio 48: la curva prende 96 px di lato e non ha arco di cerchio', () => {
  const k = cornerParams(48, 1, 150);
  assert.ok(near(k.p, 96));
  assert.ok(near(k.arc, 0));
  assert.ok(near(k.a + k.b + k.c + k.arc + k.d, k.p)); // l'angolo occupa esattamente p sul lato
  assert.ok(near(k.a, 2 * k.b));
});

test('smussatura 0: è il solito angolo tondo (un quarto di cerchio di raggio 48)', () => {
  const k = cornerParams(48, 0, 150);
  assert.ok(near(k.p, 48));
  assert.ok(near(k.arc, 48));
  assert.ok(near(k.a, 0) && near(k.b, 0) && near(k.c, 0) && near(k.d, 0));
});

test('il contorno chiude il rettangolo e ogni angolo arriva sui lati giusti', () => {
  const w = 220, h = 240, d = squirclePath(w, h, 48, 1);
  assert.match(d, /^M/); assert.match(d, /Z$/);
  const pts = walk(d);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  assert.ok(Math.min(...xs) >= -0.05 && Math.max(...xs) <= w + 0.05, 'resta dentro in larghezza');
  assert.ok(Math.min(...ys) >= -0.05 && Math.max(...ys) <= h + 0.05, 'resta dentro in altezza');
  // dopo l'angolo in alto a destra si è sul lato destro, 96 px più giù
  const tr = pts[3];
  assert.ok(near(tr[0], w) && near(tr[1], 96), `angolo in alto a destra: ${tr}`);
  // l'ultimo angolo (in alto a sinistra) finisce sul lato in alto, 96 px dal bordo; Z chiude il lato
  const end = pts.at(-1);
  assert.ok(near(end[0], 96) && near(end[1], 0), `chiusura: ${end}`);
});

test('una carta bassa (113 px): la curva si accorcia a metà altezza ma resta continua', () => {
  const w = 180, h = 113, d = squirclePath(w, h, 48, 1);
  const k = cornerParams(48, 1, h / 2);
  assert.ok(near(k.p, h / 2));
  assert.ok(k.a > 0 && k.b > 0, 'maniglie positive: niente punte');
  const pts = walk(d);
  assert.ok(near(pts[3][0], w) && near(pts[3][1], h / 2));
  assert.ok(near(pts.at(-1)[0], h / 2) && near(pts.at(-1)[1], 0));
});

test('misure assurde: niente contorno o un rettangolo semplice, mai NaN', () => {
  assert.equal(squirclePath(0, 100), '');
  assert.equal(squirclePath(NaN, 100), '');
  assert.equal(squirclePath(100, 100, 0), 'M0 0H100V100H0Z');
  assert.doesNotMatch(squirclePath(20, 20, 48, 1), /NaN|Infinity/);
});
