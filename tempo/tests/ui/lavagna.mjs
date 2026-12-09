// Prova nel browser della lavagna (vista del giorno predefinita). NON fa parte di `npm test`.
// Uso: node tests/ui/lavagna.mjs [--shots <cartella>]   (vedi README.md)
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const shotsDir = process.argv.includes('--shots') ? path.resolve(process.argv[process.argv.indexOf('--shots') + 1] || 'shots') : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

async function trovaPlaywright() {
  try { return await import('playwright'); } catch {}
  try { const g = execSync('npm root -g', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); return createRequire(path.join(g, '/'))('playwright'); } catch {}
  return null;
}
const pw = await trovaPlaywright();
const chromium = pw && (pw.chromium || pw.default?.chromium);
if (!chromium) { console.log('saltato: Playwright non è installato (non è una dipendenza del progetto).'); process.exit(0); }

const TZ = 'Europe/Rome';
const DAY = '2026-12-10';
const at = (h, m = 0) => Date.UTC(2026, 11, 10, h - 1, m);
const base = { priority: 2, energy: 2, durationEstimated: false, dependsOn: [], notes: '', project: null, goalId: null, theme: null, spent: 0, deadline: null, earliest: null, window: null, startedAt: null, doneAt: null, actual: null, createdAt: at(7), updatedAt: at(7) };
let n = 0;
const task = (title, duration, o = {}) => ({ ...base, id: 't' + ++n, title, kind: 'task', date: DAY, start: null, duration, status: 'todo', ...o });
const ev = (title, h, m, duration, o = {}) => ({ ...base, id: 'e' + ++n, title, kind: 'event', date: DAY, start: h * 60 + m, duration, status: 'todo', ...o });
const projects = [
  { id: 'p1', name: 'Design review', color: '#FFD476' }, { id: 'p2', name: 'Traccia 03', color: '#FF7367' }, { id: 'p3', name: 'Moodboard', color: '#921A1A' },
];
const items = () => [
  ev('Call con Luana', 9, 0, 45, { project: 'p1' }), ev('Studio IBMT', 11, 0, 60), ev('Brief Ekso', 15, 0, 60, { project: 'p3' }),
  task('Mix e master', 90, { project: 'p2' }), task('Export reel', 30, { color: 'sky' }), task('Spesa', 30, { notes: 'Lista già pronta' }),
  task('Stretching', 20, { status: 'done', doneAt: at(8, 10), actual: 20 }), task('Caffè', 15, { status: 'done', doneAt: at(8, 30), actual: 15, color: 'rose' }),
  task('Palestra', 60, { color: 'lilac' }), task('Rivedi il piano', 30, { project: 'p3' }),
];

const TIPI = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TIPI[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/index.html`;

let ok = 0, ko = 0;
const check = (cond, msg) => { if (cond) ok++; else { ko++; console.log('  FALLITO: ' + msg); } };
const browser = await chromium.launch();

async function apri(scheme, { reduced = false, width = 390, height = 844, touch = true, time = [8, 40], quiet = true, focus = null } = {}) {
  n = 0;
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: shotsDir ? 2 : 1, isMobile: touch, hasTouch: touch, serviceWorkers: 'block', colorScheme: scheme, reducedMotion: reduced ? 'reduce' : 'no-preference', locale: 'it-IT', timezoneId: TZ });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  const fuori = [];
  await page.route((u) => new URL(u).hostname !== '127.0.0.1', (r) => { const u = r.request().url(); if (/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u)) return r.fulfill({ status: 200, contentType: 'text/css', body: '' }); fuori.push(u); r.abort(); });
  const its = items();
  const st = { schema: 5, onboarded: true, items: its, projects, focus: focus ? focus(its) : null, stats: { createdAt: at(0) - 864e5 * 20, lastOpenAt: at(...time) - 6e4, backupShownOn: DAY, exportedEdits: 0, edits: 0 } };
  await page.clock.install({ time: at(...time) });
  await page.addInitScript((x) => { try { localStorage.setItem('tempo.v1', JSON.stringify(x)); } catch {} }, st);
  await page.goto(url);
  await page.waitForSelector('#board .day-box');
  if (quiet) await quieta(page);
  return { ctx, page, errs, fuori };
}
async function quieta(page) {
  await page.clock.runFor(1500);
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
  await page.clock.runFor(300);
}
const misure = (page) => page.evaluate(() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; };
  const box = document.querySelector('.day-box');
  const ws = [...document.querySelectorAll('#board .bw')];
  const rects = [box, ...ws.map((w) => w.firstElementChild || w)].map(r); // il contenuto, non il contenitore: un contenitore schiacciato nasconderebbe le sovrapposizioni
  let overlap = 0;
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], b = rects[j];
    if (a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1) overlap++;
  }
  return {
    box: r(box), vw: innerWidth, vh: innerHeight, overlap, cards: document.querySelectorAll('#board .bc').length, decks: document.querySelectorAll('#board .deck').length,
    pills: document.querySelectorAll('.db-pill').length, pillsDone: document.querySelectorAll('.db-pill.done').length,
    done: document.querySelectorAll('#board .bc.done').length, n: document.querySelector('.db-n')?.textContent, m: document.querySelector('.db-m')?.textContent,
    plane: document.querySelector('#board-plane').style.transform, sheet: !document.querySelector('#sheet').hidden,
    checks: [...document.querySelectorAll('.bc-check')].map((b) => { const q = b.getBoundingClientRect(); return Math.min(q.width, q.height); }),
    hero: getComputedStyle(document.querySelector('#hero')).display,
  };
});

for (const scheme of ['dark', 'light']) {
  const { ctx, page, errs, fuori } = await apri(scheme);
  const s = scheme === 'dark' ? 'scuro' : 'chiaro';
  const m = await misure(page);
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `lavagna-${scheme}.png`) });
  check(m.n === '10' && m.m === 'Dicembre', `${s}: il box doveva dire 10 Dicembre (${m.n} ${m.m})`);
  check(m.cards === 8 && m.decks === 1 && m.pills === 10, `${s}: 8 carte, 1 mazzo (Moodboard, 2 carte) e 10 pillole attese (${m.cards} carte, ${m.decks} mazzi, ${m.pills} pillole)`);
  check(await page.isVisible('#tab-today') && await page.isVisible('#tab-cal') && await page.isVisible('#fab-add') && (await page.evaluate(() => getComputedStyle(document.querySelector('#composer')).opacity)) === '0', `${s}: in basso dovevano esserci Oggi, «Chiedi a Tempo» e Calendario, non la barra di scrittura`);
  check(m.done === 2 && m.pillsDone === 2, `${s}: 2 fatte e 2 pillole fatte attese (${m.done}, ${m.pillsDone})`);
  check(m.overlap === 0, `${s}: ${m.overlap} sovrapposizioni tra carte e box`);
  const cx = m.box.x + m.box.w / 2, cy = m.box.y + m.box.h / 2;
  check(Math.abs(cx - m.vw / 2) < 4 && Math.abs(cy - m.vh / 2) < 40, `${s}: il box doveva stare al centro (${Math.round(cx)},${Math.round(cy)})`);
  check(m.checks.every((c) => c >= 43.5), `${s}: spunte sotto i 44 px (${m.checks.join(', ')})`);
  check(m.hero === 'none', `${s}: il saluto doveva lasciare il posto al box`);

  // trascinare sposta la lavagna e non apre carte
  await page.mouse.move(200, 600); await page.mouse.down(); await page.mouse.move(120, 420, { steps: 8 }); await page.mouse.up();
  await quieta(page);
  const m2 = await misure(page);
  check(m2.plane !== m.plane, `${s}: il trascinamento doveva spostare la lavagna`);
  check(!m2.sheet, `${s}: il trascinamento ha aperto una carta`);
  check(await page.isVisible('#board-home'), `${s}: dopo lo spostamento doveva comparire «Torna al giorno»`);
  await page.click('#board-home'); await quieta(page);
  check(await page.isHidden('#board-home'), `${s}: «Torna al giorno» doveva riportare al centro`);

  // la spunta conclude, la pillola lo segue
  const target = await page.$('.bc:not(.done) .bc-check');
  await target.scrollIntoViewIfNeeded().catch(() => {});
  const id = await target.getAttribute('data-check');
  const posti = () => page.evaluate((k) => Object.fromEntries([...document.querySelectorAll('#board .bw')].filter((w) => w.dataset.k !== k).map((w) => [w.dataset.k, w.style.left + ',' + w.style.top])), id);
  const prima = await posti();
  await page.evaluate((k) => { const w = document.querySelector(`.bw[data-k="${k}"]`); w && w.querySelector('.bc-check').click(); }, id);
  await quieta(page);
  const m3 = await misure(page);
  const dopo = await posti();
  const fermi = Object.keys(prima).filter((k) => k !== 'now' && dopo[k] === prima[k]).length, tot = Object.keys(prima).filter((k) => k !== 'now').length;
  check(fermi >= tot - 1, `${s}: concludere una carta doveva lasciare le altre al loro posto (${fermi} di ${tot} ferme)`);
  check(m3.done === 3 && m3.pillsDone === 3 && !m3.sheet, `${s}: la spunta doveva concludere senza aprire il foglio (${m3.done} fatte, ${m3.pillsDone} pillole, foglio ${m3.sheet})`);

  // la pillola porta alla carta; il tocco sulla carta la porta in primo piano (il resto sfocato), «Modifica» apre il foglio
  await page.click('.db-pill >> nth=0'); await quieta(page);
  await page.click('.bc:not(.done) .bc-title >> nth=0'); await quieta(page);
  const fx = await page.evaluate(() => { const c = document.querySelector('#bfx-card'); const v = getComputedStyle(document.querySelector('.bfx-veil')); return { open: !document.querySelector('#bfx').hidden, blur: (v.backdropFilter || v.webkitBackdropFilter || '').includes('blur'), title: c.querySelector('#bfx-title')?.textContent, go: c.querySelector('.bfx-go')?.textContent, sq: c.style.clipPath.startsWith('path(') }; });
  check(fx.open && fx.blur && fx.title && fx.go && fx.sq && !(await misure(page)).sheet, `${s}: il tocco su una carta doveva aprire il focus sfocato, con gli angoli continui (${JSON.stringify(fx)})`);
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `focus-${scheme}.png`) });
  await page.keyboard.press('Escape'); await quieta(page);
  check(await page.isHidden('#bfx'), `${s}: Esc doveva chiudere il focus`);
  await page.click('.bc:not(.done) .bc-title >> nth=0'); await quieta(page);
  await page.click('.bfx-chip[data-bfx="edit"]'); await quieta(page);
  check((await misure(page)).sheet && await page.isHidden('#bfx'), `${s}: «Modifica» nel focus doveva aprire il foglio`);
  await page.keyboard.press('Escape'); await quieta(page);

  // da lontano compaiono le briciole; il giorno riporta vicino
  await page.evaluate(() => document.querySelector('#collage').dispatchEvent(new WheelEvent('wheel', { deltaY: 300, ctrlKey: true, clientX: 195, clientY: 422, bubbles: true, cancelable: true })));
  await quieta(page);
  check(await page.isVisible('#crumbs'), `${s}: da lontano dovevano comparire le briciole`);
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `lontano-${scheme}.png`) });
  await page.click('#crumb-day'); await quieta(page);
  check(await page.isHidden('#crumbs') && await page.isHidden('#board-home'), `${s}: il giorno nelle briciole doveva riportare vicino`);

  // il mazzo si apre con un tocco: le sue carte si spargono sulla lavagna
  await page.evaluate(() => document.querySelector('#board .deck').click()); await quieta(page);
  const aperto = await misure(page);
  check(aperto.decks === 0 && aperto.cards === 10 && aperto.overlap === 0, `${s}: aperto il mazzo dovevano esserci 10 carte senza sovrapposizioni (${aperto.cards} carte, ${aperto.decks} mazzi, ${aperto.overlap} sovrapposizioni)`);

  // «Chiedi a Tempo» apre la scrittura
  await page.click('#fab-add'); await quieta(page);
  check(await page.evaluate(() => document.querySelector('#app').classList.contains('bar-open') && document.activeElement?.id === 'input'), `${s}: «Chiedi a Tempo» doveva aprire la barra di scrittura`);
  const conv = await page.evaluate(() => ({ plane: getComputedStyle(document.querySelector('#board-plane')).opacity, sum: document.querySelector('#mini-sum').style.clipPath.startsWith('path(') }));
  check(conv.plane === '0' && conv.sum, `${s}: chiedendo, le carte dovevano lasciare il posto e il riepilogo avere gli angoli continui (${JSON.stringify(conv)})`);
  await page.keyboard.press('Escape'); await page.evaluate(() => document.activeElement?.blur()); await quieta(page);

  // il box apre il calendario
  await page.click('.db-date'); await quieta(page);
  check(await page.evaluate(() => document.querySelector('#app').classList.contains('mode-overview')), `${s}: il box doveva aprire il calendario`);
  check(errs.length === 0, `${s}: errori in console: ${errs.join(' | ')}`);
  check(fuori.length === 0, `${s}: richieste fuori: ${fuori.join(' ')}`);
  await ctx.close();
}

// carte (raggio 48, smussatura 100%) che si tengono premute e si spostano; restano dove le metti, anche riaprendo
{
  const { ctx, page, errs } = await apri('dark', { touch: false });
  const look = await page.evaluate(() => [...document.querySelectorAll('#board .bc:not(.done):not(.gone)')].map((c) => { const st = getComputedStyle(c), t = getComputedStyle(c.querySelector('.bc-tile')); return { r: st.borderTopLeftRadius, clip: c.style.clipPath, tile: t.backgroundImage, tileInk: t.color, cls: c.className }; }));
  check(look.length && look.every((l) => l.r === '48px'), `spostare: tutte le carte dovevano avere raggio 48 (${[...new Set(look.map((l) => l.r))].join(', ')})`);
  // smussatura 100%: il contorno è un path calcolato (squircle.js), non un angolo tondo; con raggio 48 la curva prende 96 px di lato
  check(look.every((l) => l.clip.startsWith('path("M')) && look.some((l) => /a 48 48 0 0 1 0 0/.test(l.clip)), `spostare: le carte dovevano avere il contorno squircle (${look.map((l) => l.clip.slice(0, 30)).join(' | ')})`);
  check(await page.evaluate(() => document.querySelector('.day-box').style.clipPath.startsWith('path(')), 'spostare: anche il box doveva avere gli angoli continui');
  check(look.every((l) => l.tile.includes('gradient')), 'spostare: la tessera doveva avere il colore del progetto');
  check(look.filter((l) => l.cls.includes('ink-light')).every((l) => l.tileInk === 'rgb(247, 248, 252)') && look.filter((l) => l.cls.includes('ink-dark')).every((l) => l.tileInk === 'rgb(21, 21, 21)'), 'spostare: sulla tessera il testo doveva essere chiaro sui colori scuri e scuro su quelli chiari');
  const k = await page.evaluate(() => [...document.querySelectorAll('#board .bw')].find((w) => w.querySelector('.bc:not(.done)'))?.dataset.k);
  const pos = () => page.evaluate((k) => { const w = document.querySelector(`.bw[data-k="${CSS.escape(k)}"]`); return { x: parseFloat(w.style.left), y: parseFloat(w.style.top) }; }, k);
  const da = await pos();
  const t = await page.$(`.bw[data-k="${k}"] .bc-title`);
  const b = await t.boundingBox();
  await page.mouse.move(b.x + 10, b.y + 5); await page.mouse.down();
  await page.clock.runFor(350);
  check(await page.evaluate((k) => document.querySelector(`.bw[data-k="${CSS.escape(k)}"]`).classList.contains('lifted'), k), 'spostare: tenendo premuto la carta doveva staccarsi');
  await page.mouse.move(b.x + 10 - 140, b.y + 5 + 330, { steps: 10 }); await page.mouse.up();
  await quieta(page);
  const a1 = await pos();
  const m = await misure(page);
  check(Math.abs(a1.x - da.x + 140) < 30 || Math.abs(a1.y - da.y - 330) < 30, `spostare: la carta doveva restare dove l'hai lasciata (${JSON.stringify(da)} → ${JSON.stringify(a1)})`);
  check(!m.sheet, 'spostare: lasciare la carta non doveva aprirla');
  check(m.overlap === 0, `spostare: ${m.overlap} sovrapposizioni dopo lo spostamento`);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('tempo.board.v1') || '{}'));
  check(saved['2026-12-10']?.[k], `spostare: il posto doveva restare sul telefono (${JSON.stringify(saved)})`);
  check(!JSON.stringify(JSON.parse(await page.evaluate(() => localStorage.getItem('tempo.v1')))).includes('board.v1') , 'spostare: i dati dell\'app non dovevano cambiare');
  await page.reload(); await page.waitForSelector('#board .day-box'); await quieta(page);
  const a2 = await pos();
  check(a2.x === a1.x && a2.y === a1.y, `spostare: riaprendo la carta doveva essere ancora lì (${JSON.stringify(a1)} → ${JSON.stringify(a2)})`);
  // da tastiera: Alt + freccia
  await page.focus(`.bw[data-k="${k}"] .bc`); await page.keyboard.press('Alt+ArrowRight'); await quieta(page);
  const a3 = await pos();
  check(a3.x >= a2.x + 20 || a3.y !== a2.y, `spostare: Alt + freccia doveva spostare la carta (${JSON.stringify(a2)} → ${JSON.stringify(a3)})`);
  check(errs.length === 0, `spostare: errori in console: ${errs.join(' | ')}`);
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, 'lavagna-spostata.png') });
  await ctx.close();
}

// dentro le carte: il pulsante solo sulla prossima, «Inizia» la fa partire; dal focus «Segna come fatta» la conclude; il box dice a che punto sei
{
  const { ctx, page, errs } = await apri('light');
  const info = await page.evaluate(() => ({ acts: [...document.querySelectorAll('#board .bc-act')].map((b) => b.closest('.bc').querySelector('.bc-title').textContent + ':' + b.dataset.cact), sum: [...document.querySelectorAll('.db-sum')].map((e) => e.textContent), chips: document.querySelectorAll('#board .bc-chip').length, desc: [...document.querySelectorAll('#board .bc-desc')].map((e) => e.textContent) }));
  check(info.acts.length === 1 && /Call con Luana:start/.test(info.acts[0]), `carte: un solo pulsante, sulla prossima cosa (${info.acts.join(', ')})`);
  check(info.sum[0] === '2 di 7 fatte' && /Poi Call con Luana alle 09:00/.test(info.sum[1] || ''), `box: doveva dire a che punto sei e cosa viene dopo (${info.sum.join(' | ')})`);
  check(info.chips >= 1 && info.desc.includes('Lista già pronta'), `carte: allegati e note attesi (${info.chips} allegati, ${info.desc.join(' | ')})`);
  await page.click('#board .bc-act'); await quieta(page);
  const st = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('tempo.v1')); return { focus: s.focus?.itemId, status: s.items.find((x) => x.title === 'Call con Luana')?.status }; });
  check(st.focus && !(await page.isVisible('#bfx')), `carte: «Inizia» doveva far partire il timer senza aprire il focus (${JSON.stringify(st)})`);
  // dal focus si conclude un'attività
  const t = await page.$('#board .bc:not(.done)[data-item^="t"] .bc-title');
  const title = await t.textContent();
  await t.click(); await quieta(page);
  await page.click('.bfx-go'); await quieta(page);
  const done = await page.evaluate((title) => JSON.parse(localStorage.getItem('tempo.v1')).items.find((x) => x.title === title)?.status, title);
  check(done === 'done' && await page.isHidden('#bfx'), `focus: «Segna come fatta» doveva concludere «${title}» (${done})`);
  check(await page.isVisible('#toast') || await page.evaluate(() => !!document.querySelector('.toast, #toast:not([hidden])')), 'focus: dopo l\'azione doveva comparire il messaggio con Annulla');
  check(errs.length === 0, `carte: errori in console: ${errs.join(' | ')}`);
  await ctx.close();
}
// in corso: la carta dell'attività ha la barra di avanzamento
{
  const { ctx, page, errs } = await apri('light', { time: [9, 20] });
  const live = await page.evaluate(() => { const c = document.querySelector('#board .bc.live'); return c ? { t: c.querySelector('.bc-title').textContent, bar: c.querySelector('.bc-bar')?.getAttribute('aria-valuenow'), meta: c.querySelector('.bc-meta').textContent } : null; });
  check(!live || (Number(live.bar) > 0 && /In corso/.test(live.meta)), `in corso: la carta doveva avere la barra (${JSON.stringify(live)})`);
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, 'carta-in-corso.png') });
  check(errs.length === 0, `in corso: errori in console: ${errs.join(' | ')}`);
  await ctx.close();
}

// spenta nelle Impostazioni si torna alle colonne
{
  const { ctx, page, errs } = await apri('dark');
  await page.click('#open-settings'); await quieta(page);
  await page.click('#ui-board'); await quieta(page);
  await page.keyboard.press('Escape'); await quieta(page);
  const cols = await page.evaluate(() => ({ board: !!document.querySelector('#board'), cols: document.querySelectorAll('#collage > .col').length, mode: document.querySelector('#app').classList.contains('board-mode') }));
  check(!cols.board && !cols.mode && cols.cols === 2, `impostazioni: spenta la lavagna dovevano tornare le colonne (${JSON.stringify(cols)})`);
  check(errs.length === 0, `impostazioni: errori in console: ${errs.join(' | ')}`);
  await ctx.close();
}

// attività in corso: il box gioca la sequenza (frame 13 → 19) e finisce con l'arco
for (const scheme of ['dark', 'light']) {
  const { ctx, page, errs } = await apri(scheme, { time: [9, 10], quiet: false });
  await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 5); // il tempo va avanti solo con runFor: le foto (lente) non fanno saltare passi
  const passi = [];
  for (let k = 0; k < 8; k++) {
    passi.push(await page.evaluate(() => document.querySelector('.day-box')?.dataset.step ?? null));
    if (shotsDir && scheme === 'dark') await page.locator('.day-box').screenshot({ path: path.join(shotsDir, `box-passo-${k}.png`) });
    await page.clock.runFor(450);
  }
  await quieta(page);
  const fine = await page.evaluate(() => {
    const b = document.querySelector('.day-box');
    return { live: b.classList.contains('live'), step: b.dataset.step, pct: b.querySelector('.db-pct b')?.textContent, cur: !!b.querySelector('.db-pill.cur'), label: b.querySelector('.db-live')?.getAttribute('aria-label'), gauge: getComputedStyle(b.querySelector('.db-live')).opacity };
  });
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `lavagna-in-corso-${scheme}.png`) });
  check(fine.live && fine.cur, `in corso (${scheme}): il box doveva diventare «dal vivo» con la pillola in corso`);
  check(fine.step === '6' && fine.gauge === '1', `in corso (${scheme}): la sequenza doveva finire con l'arco visibile (passo ${fine.step}, opacità ${fine.gauge})`);
  check(['-1', '0'].includes(passi[0]) && new Set(passi).size >= 5, `in corso (${scheme}): pochi passi visti (${passi.join(',')})`);
  check(fine.pct === '22%' && /Call con Luana/.test(fine.label || ''), `in corso (${scheme}): l'arco doveva dire quanto è passato di «Call con Luana» (10 min di 45), non le carte di oggi (${fine.pct}, ${fine.label})`);
  // ridisegnare (un minuto dopo) non rigioca la sequenza
  await page.clock.runFor(61000); await quieta(page);
  check(await page.evaluate(() => document.querySelector('.day-box').dataset.step) === '6', `in corso (${scheme}): la sequenza si è rigiocata da sola`);
  check(errs.length === 0, `in corso (${scheme}): errori in console: ${errs.join(' | ')}`);
  await ctx.close();
}
// un timer acceso su un'attività fuori dalla sua fascia: l'arco segue il timer di quell'attività
{
  const t0 = at(9, 10);
  const { ctx, page, errs } = await apri('dark', { time: [9, 10], focus: (its) => { const it = its.find((x) => x.title === 'Mix e master'); return { itemId: it.id, title: it.title, theme: 'generic', mode: 'timer', phase: 'work', minutes: 60, startedAt: t0 - 15 * 60000, pausedAt: null, paused: 0, worked: 0, round: 1, createdAt: t0 - 16 * 60000 }; } });
  const b = await page.evaluate(() => { const x = document.querySelector('.day-box'); return { live: x.classList.contains('live'), big: x.querySelector('.db-pct b')?.textContent, small: x.querySelector('.db-pct small')?.textContent, now: x.querySelector('.db-now')?.textContent, when: x.querySelector('.db-when')?.textContent || '', label: x.querySelector('.db-live')?.getAttribute('aria-label') }; });
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, 'lavagna-timer-fuori-fascia.png') });
  check(b.live && b.big === '45' && b.small === 'min su 60' && b.now === 'Mix e master' && /fuori fascia/.test(b.when), `timer fuori fascia: l'arco doveva seguire il timer di «Mix e master» (${JSON.stringify(b)})`);
  check(errs.length === 0, `timer fuori fascia: errori in console: ${errs.join(' | ')}`);
  await ctx.close();
}
// il box cresce quando parte un'attività e le carte intorno si spostano per fargli spazio (Figma 56-5786)
{
  const { ctx, page, errs } = await apri('dark', { time: [8, 59] });
  const prima = await page.evaluate(() => ({ box: document.querySelector('.day-box').getBoundingClientRect().width, posti: Object.fromEntries([...document.querySelectorAll('#board .bw')].map((w) => [w.dataset.k, [parseFloat(w.style.left), parseFloat(w.style.top)]])) }));
  await page.evaluate(() => { window.__flip = 0; new MutationObserver((ms) => { for (const m of ms) if (m.target.classList?.contains('flip')) window.__flip++; }).observe(document.querySelector('#collage'), { subtree: true, attributes: true, attributeFilter: ['class'] }); });
  await page.clock.runFor(60000);
  await page.clock.runFor(200);
  const metà = await page.evaluate(() => ({ live: document.querySelector('.day-box').classList.contains('live'), flip: window.__flip }));
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, 'spazio-meta.png') });
  await page.clock.runFor(3500); await quieta(page);
  const dopo = await page.evaluate(() => ({ box: document.querySelector('.day-box').getBoundingClientRect().width, posti: Object.fromEntries([...document.querySelectorAll('#board .bw')].map((w) => [w.dataset.k, [parseFloat(w.style.left), parseFloat(w.style.top)]])) }));
  const m = await misure(page);
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, 'spazio-dopo.png') });
  const comuni = Object.keys(prima.posti).filter((k) => dopo.posti[k]);
  const fuori = comuni.filter((k) => Math.hypot(...dopo.posti[k]) > Math.hypot(...prima.posti[k]) + 4).length;
  check(metà.live && metà.flip > 0, `fare spazio: all'inizio dell'attività il box doveva diventare dal vivo e le carte spostarsi (live ${metà.live}, in movimento ${metà.flip})`);
  check(dopo.box > prima.box + 60, `fare spazio: il box doveva crescere (${Math.round(prima.box)} → ${Math.round(dopo.box)} px)`);
  check(fuori >= Math.ceil(comuni.length / 2), `fare spazio: le carte dovevano allontanarsi dal centro (${fuori} di ${comuni.length})`);
  check(m.overlap === 0, `fare spazio: ${m.overlap} sovrapposizioni dopo la crescita`);
  check(errs.length === 0, `fare spazio: errori in console: ${errs.join(' | ')}`);
  await ctx.close();
}
{
  const { ctx, page } = await apri('dark', { time: [9, 10], reduced: true });
  check(await page.evaluate(() => document.querySelector('.day-box').dataset.step) === '6', 'in corso, movimento ridotto: doveva andare subito all\'ultimo passo');
  await ctx.close();
}

// movimento ridotto: nessuna animazione d'ingresso
{
  const { ctx, page } = await apri('dark', { reduced: true });
  const anim = await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.closest?.('#board')).length);
  check(anim === 0, `movimento ridotto: ${anim} animazioni sulla lavagna`);
  await ctx.close();
}

await browser.close();
server.close();
console.log(`lavagna: ${ok} ok, ${ko} falliti`);
process.exit(ko ? 1 : 0);
