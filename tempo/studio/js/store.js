// Stato di tempo studio: brani, versioni (con impronta), ok, cose da fare, registro.
// Come in Tempo: chi propone (parser della chat, AI) manda operazioni; qui vengono validate e applicate.
import { uid, dateKey } from './util.js';
import { HEX, matches } from './hash.js';
import { KINDS, DAY_MAX, kindOf } from './plan.js';
import { wordOf, WINDOWS } from './habits.js';

const KEY = 'tempo.studio.v1';
export const SCHEMA = 5;

export const STAGES = ['idea', 'beat', 'take', 'mix', 'master', 'uscita'];

export function emptyState() {
  return {
    schema: SCHEMA,
    me: { name: '', phone: '' },
    ai: { base: '', key: '', model: '', consent: '' }, // consent: servizio ai a cui hai detto sì
    tracks: [],    // { id, title, artist, stage, createdAt, sharedAt, release (YYYY-MM-DD|null), finalId (versione definitiva|null) }
    versions: [],  // { id, trackId, n, label, fileName, size, duration, hash, peaks, blobId, addedAt }
    approvals: [], // { id, trackId, versionId, hash, by, at, source, text }
    tasks: [],     // { id, trackId, who, what, due, done, at, source, doneAt (quando l'hai segnata), kind, min (stima in minuti|null), guess (stima dell'app), spent (minuti fatti), ord,
                   //   trackId può mancare. day (il giorno in cui la fai, se l'hai detto), start (ora precisa in minuti), win ('mattina'…), per (per chi, se non c'è un brano) }
    msgs: [],      // { id, who, text, at, trackId|null, state: 'new' | 'done', taskId|null }: ciò che ti hanno scritto e hai incollato
    log: [],       // { id, trackId, at, kind, who, text }
    hours: { week: [240, 480, 480, 480, 480, 480, 240], days: {}, set: false }, // minuti liberi: da domenica, eccezioni per giorno, confermate da te
    work: { day: '', min: 0 }, // minuti lavorati oggi
    day: { from: 540, to: 1440, focus: '' }, // da che ora a che ora metto le cose, e quando rendi di più
    fixed: [],     // { id, title, wd: [giorni], start, end }: impegni di ogni settimana
    sess: [],      // { at, min, kind, word, soft }: quando hai lavorato a cosa. da qui si imparano gli orari
    slots: {},     // id → [giorno, ora]: dove l'avevo messa l'ultima volta, per non rimescolare
    learn: { since: 0, words: {} }, // dimentica ciò che viene prima: tutto, o una parola
    now: null,     // { id (cosa da fare), since }: ciò che stai facendo
  };
}

// ---- validazione: anche un backup importato passa di qui
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const sid = (v) => (typeof v === 'string' && SAFE_ID.test(v) ? v : null);
// mezza emoji (tagliata a metà, o arrivata rotta) farebbe fallire i link: si toglie
const whole = (t) => t.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
const str = (v, max = 120) => (typeof v === 'string' ? whole(v.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').slice(0, max)) : v == null ? '' : whole(String(v).slice(0, max)));
const num = (v, lo, hi, d = 0) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, +v)) : d);
const arr = (v) => (Array.isArray(v) ? v : []);
const date = (v) => (typeof v === 'string' && DATE.test(v) ? v : null);
/** Stima in minuti, da 5 a 100 ore. null = non lo so. */
const minutes = (v) => (v == null || v === '' || !Number.isFinite(+v) || +v <= 0 ? null : Math.round(num(v, 5, 6000)));
const time = (v, d) => num(v, 0, 8.64e15, d);

/** Porta uno stato vecchio alla forma attuale. v1 → v2: data di uscita, variante definitiva, nome della variante. v2 → v3: stima e tempo delle cose da fare, ore libere, cosa in corso. v3 → v4: messaggi. v4 → v5: orari, impegni fissi, abitudini (i campi nuovi partono vuoti). */
export function migrate(raw) {
  const r = raw && typeof raw === 'object' ? { ...raw } : {};
  const from = Number.isInteger(r.schema) ? r.schema : 1;
  if (from < 2) {
    r.tracks = arr(r.tracks).map((t) => (t && typeof t === 'object' ? { release: null, finalId: null, ...t } : t));
    r.versions = arr(r.versions).map((v) => (v && typeof v === 'object' ? { label: '', ...v } : v));
  }
  if (from < 3) {
    r.tasks = arr(r.tasks).map((k) => (k && typeof k === 'object' ? { min: null, guess: false, spent: 0, ord: 0, kind: kindOf(k.what), ...k } : k));
  }
  if (from < 4) r.msgs = arr(r.msgs);
  // le ore che nessuno aveva confermato erano una mia ipotesi: uso quella nuova
  if (from < 5 && r.hours && typeof r.hours === 'object' && !r.hours.set) r.hours = { ...r.hours, week: emptyState().hours.week };
  r.schema = SCHEMA;
  return r;
}

function sanitizeHours(h) {
  const d = emptyState().hours;
  const week = d.week.map((x, i) => num(arr(h?.week)[i], 0, DAY_MAX, x));
  const days = {};
  if (h?.days && typeof h.days === 'object') for (const [k, v] of Object.entries(h.days).slice(-400)) if (date(k) && Number.isFinite(+v) && v !== null) days[k] = num(v, 0, DAY_MAX);
  return { week, days, set: !!h?.set };
}

/** Giorno, ora precisa e fascia: l'ora senza un giorno non vuol dire niente. */
function whenOf(t) {
  const day = date(t.day);
  return { day, start: day && t.start != null && Number.isFinite(+t.start) ? Math.round(num(t.start, 0, 1435)) : null, win: WINDOWS.includes(t.win) ? t.win : null };
}
function sanitizeDay(d) {
  const from = Math.round(num(d?.from, 0, 1380, 540));
  const to = Math.round(num(d?.to, 60, 1440, 1440));
  return { from: from < to ? from : 540, to: from < to ? to : 1440, focus: WINDOWS.includes(d?.focus) ? d.focus : '' };
}
function cleanFixed(f) {
  const start = Math.round(num(f.start, 0, 1435));
  const end = Math.round(num(f.end, 5, 1440));
  const wd = [...new Set(arr(f.wd).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6))];
  const title = str(f.title, 80).trim();
  return title && wd.length && end > start ? { id: f.id, title, wd, start, end } : null;
}

export function sanitizeState(raw) {
  const s = { ...emptyState(), ...migrate(raw) };
  const withId = (list) => arr(list).filter((x) => x && typeof x === 'object' && sid(x.id));
  s.me = { name: str(s.me?.name, 40), phone: str(s.me?.phone, 20) };
  s.ai = { base: str(s.ai?.base, 200), key: str(s.ai?.key, 200), model: str(s.ai?.model, 80), consent: str(s.ai?.consent, 200) };
  s.tracks = withId(s.tracks).map((t) => ({ id: t.id, title: str(t.title, 80) || 'senza titolo', artist: str(t.artist, 40), stage: num(t.stage, 0, STAGES.length - 1, 0) | 0, createdAt: time(t.createdAt, Date.now()), sharedAt: t.sharedAt ? time(t.sharedAt, null) : null, release: date(t.release), finalId: sid(t.finalId) }));
  const tids = new Set(s.tracks.map((t) => t.id));
  s.versions = withId(s.versions).filter((v) => tids.has(v.trackId)).map((v) => ({
    id: v.id, trackId: v.trackId, n: num(v.n, 1, 999, 1) | 0, label: str(v.label, 40).trim(), fileName: str(v.fileName, 120), size: num(v.size, 0, 1e11),
    duration: num(v.duration, 0, 86400), hash: typeof v.hash === 'string' && /^[0-9a-f]{64}$/.test(v.hash) ? v.hash : null,
    peaks: arr(v.peaks).slice(0, 96).map((p) => num(p, 0, 1)), blobId: sid(v.blobId), addedAt: time(v.addedAt, Date.now()),
  })).filter((v) => v.hash);
  const vids = new Set(s.versions.map((v) => v.id));
  // la definitiva deve essere una variante dello stesso brano
  for (const t of s.tracks) if (t.finalId && !s.versions.some((v) => v.id === t.finalId && v.trackId === t.id)) t.finalId = null;
  s.approvals = withId(s.approvals).filter((a) => vids.has(a.versionId)).map((a) => ({ id: a.id, trackId: a.trackId, versionId: a.versionId, hash: str(a.hash, 64), by: str(a.by, 40), at: time(a.at, Date.now()), source: ['link', 'chat', 'mano', 'ai'].includes(a.source) ? a.source : 'mano', text: str(a.text, 300) }));
  s.tasks = withId(s.tasks).filter((t) => t.trackId == null || tids.has(t.trackId)).map((t) => ({ id: t.id, trackId: t.trackId ?? null, who: str(t.who, 40), what: str(t.what, 140), due: date(t.due), done: !!t.done, doneAt: t.done && Number.isFinite(+t.doneAt) ? +t.doneAt : null, at: time(t.at, Date.now()), source: str(t.source, 10),
    kind: KINDS.includes(t.kind) ? t.kind : kindOf(t.what), min: minutes(t.min), guess: !!t.guess, spent: num(t.spent, 0, 60000), ord: num(t.ord, -1e6, 1e6), ...whenOf(t), per: str(t.per, 40).trim(),
  }));
  s.day = sanitizeDay(s.day);
  s.fixed = withId(s.fixed).map(cleanFixed).filter(Boolean).slice(0, 60);
  s.sess = arr(s.sess).filter((x) => x && Number.isFinite(+x.at) && Number.isFinite(+x.min)).slice(-400).map((x) => ({ at: time(x.at, 0), min: num(x.min, 1, 1440, 1), kind: KINDS.includes(x.kind) ? x.kind : 'altro', word: str(x.word, 30), soft: !!x.soft, id: sid(x.id) }));
  const known = new Set(s.tasks.filter((k) => !k.done).map((k) => k.id));
  s.slots = Object.fromEntries(Object.entries(s.slots && typeof s.slots === 'object' ? s.slots : {}).filter(([id, v]) => known.has(id) && Array.isArray(v) && date(v[0]) && Number.isFinite(v[1])).map(([id, v]) => [id, [v[0], num(v[1], 0, 1440)]]));
  s.learn = { since: time(s.learn?.since, 0), words: Object.fromEntries(Object.entries(s.learn?.words && typeof s.learn.words === 'object' ? s.learn.words : {}).filter(([, v]) => Number.isFinite(v)).slice(-100).map(([w, v]) => [str(w, 30), v])) };
  const kids = new Set(s.tasks.map((k) => k.id));
  s.msgs = withId(s.msgs).filter((m) => typeof m.text === 'string' && m.text.trim()).slice(-300).map((m) => ({ id: m.id, who: str(m.who, 40).trim(), text: str(m.text, 1000), at: time(m.at, Date.now()), trackId: tids.has(m.trackId) ? m.trackId : null, state: m.state === 'done' ? 'done' : 'new', taskId: kids.has(m.taskId) ? m.taskId : null }));
  s.hours = sanitizeHours(s.hours);
  s.work = { day: date(s.work?.day) || '', min: num(s.work?.min, 0, 1440) };
  s.now = s.now && typeof s.now === 'object' && s.tasks.some((k) => k.id === s.now.id && !k.done) && Number.isFinite(+s.now.since) ? { id: s.now.id, since: time(s.now.since, Date.now()) } : null;
  s.log = withId(s.log).filter((l) => tids.has(l.trackId)).slice(-500).map((l) => ({ id: l.id, trackId: l.trackId, at: time(l.at, Date.now()), kind: str(l.kind, 12), who: str(l.who, 40), text: str(l.text, 300) }));
  s.schema = SCHEMA;
  return s;
}

let saveError = false;
let tooNew = false;
export const saveFailed = () => saveError;
/** Dati scritti da una versione più nuova dell'app (es. cache vecchia): si leggono, non si sovrascrivono. */
export const dataTooNew = () => tooNew;

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyState();
    const j = JSON.parse(raw);
    tooNew = Number.isInteger(j?.schema) && j.schema > SCHEMA;
    return sanitizeState(j);
  } catch {
    return emptyState();
  }
}

/** Backup da file → stato. Tiene il tuo nome, numero e ai: il consenso ai non si importa mai, la chiave nel backup non c'è. */
export function fromBackup(current, raw) {
  const data = sanitizeState(raw);
  data.me = current.me?.name ? { ...current.me } : { ...data.me };
  data.ai = { ...current.ai };
  return data;
}

export function save(state) {
  if (tooNew) { saveError = true; return false; }
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    saveError = false;
  } catch {
    saveError = true;
  }
  return !saveError;
}

// ---- annulla: istantanee in memoria
const undoStack = [];
export function snapshot(state, label) {
  undoStack.push({ label, json: JSON.stringify(state) });
  if (undoStack.length > 20) undoStack.shift();
}
export const canUndo = () => undoStack.length > 0;
export function undo(state) {
  const u = undoStack.pop();
  if (!u) return null;
  const prev = JSON.parse(u.json);
  for (const k of Object.keys(state)) delete state[k];
  Object.assign(state, prev);
  return u.label;
}

// ---- letture
export const trackOf = (s, id) => s.tracks.find((t) => t.id === id) || null;
export const versionsOf = (s, tid) => s.versions.filter((v) => v.trackId === tid).sort((a, b) => b.n - a.n);
export const latestVersion = (s, tid) => versionsOf(s, tid)[0] || null;
export const approvalsOf = (s, vid) => s.approvals.filter((a) => a.versionId === vid).sort((a, b) => b.at - a.at);
export const openTasks = (s, tid) => s.tasks.filter((t) => t.trackId === tid && !t.done).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.at - b.at);
export const logOf = (s, tid) => s.log.filter((l) => l.trackId === tid).sort((a, b) => b.at - a.at);

/** Ultima versione con un ok, e l'ok più recente. */
export function approvedVersion(s, tid) {
  const nOf = (a) => s.versions.find((x) => x.id === a.versionId)?.n || 0;
  const list = s.approvals.filter((a) => a.trackId === tid).sort((a, b) => b.at - a.at || nOf(b) - nOf(a));
  for (const a of list) {
    const v = s.versions.find((x) => x.id === a.versionId);
    if (v) return { version: v, approval: a };
  }
  return null;
}

/** Riassunto di una riga per la libreria e per la vista del brano. */
export function statusOf(s, tid) {
  const last = latestVersion(s, tid);
  const ok = approvedVersion(s, tid);
  if (!last) return { kind: 'vuoto', text: 'nessun bounce' };
  if (ok && ok.version.id === last.id) return { kind: 'ok', text: `v${last.n} ok`, ok };
  if (ok) return { kind: 'attesa', text: `v${ok.version.n} ok · v${last.n} da sentire`, ok };
  return { kind: 'attesa', text: `v${last.n} senza ok` };
}

/** Cosa fare adesso: la prossima cosa aperta con scadenza, poi le altre. */
export const nextStep = (s, tid) => openTasks(s, tid)[0] || null;

/** Una versione con questa impronta, in qualsiasi brano. */
export function findByHash(s, hash) {
  const v = s.versions.find((x) => x.hash === hash);
  if (!v) return null;
  return { version: v, track: trackOf(s, v.trackId), approval: approvalsOf(s, v.id)[0] || null };
}

// ---- scritture dirette (UI)
function addLog(s, trackId, kind, who, text, at = Date.now()) {
  if (!trackId) return; // il registro è del brano
  s.log.push({ id: uid(), trackId, at, kind, who: str(who, 40), text: str(text, 300) });
}

export function addTrack(s, { title, artist }, now = Date.now()) {
  const t = { id: uid(), title: str(title, 80).trim() || 'senza titolo', artist: str(artist, 40).trim(), stage: 0, createdAt: now, sharedAt: null, release: null, finalId: null };
  s.tracks.unshift(t);
  addLog(s, t.id, 'brano', s.me.name, 'brano creato', now);
  return t;
}

export function deleteTrack(s, id) {
  const blobs = s.versions.filter((v) => v.trackId === id).map((v) => v.blobId).filter(Boolean);
  s.tracks = s.tracks.filter((t) => t.id !== id);
  s.versions = s.versions.filter((v) => v.trackId !== id);
  s.approvals = s.approvals.filter((a) => a.trackId !== id);
  s.tasks = s.tasks.filter((t) => t.trackId !== id);
  if (s.now && !s.tasks.some((k) => k.id === s.now.id)) s.now = null;
  for (const m of s.msgs) { if (m.trackId === id) m.trackId = null; if (m.taskId && !s.tasks.some((k) => k.id === m.taskId)) m.taskId = null; }
  s.log = s.log.filter((l) => l.trackId !== id);
  return blobs;
}

/** Nuova versione. Se l'impronta c'è già nel brano, restituisce quella esistente con `dup: true`. */
export function addVersion(s, trackId, f, now = Date.now()) {
  if (!trackOf(s, trackId)) throw new Error('brano non trovato');
  if (!/^[0-9a-f]{64}$/.test(f.hash || '')) throw new Error('impronta non valida');
  const same = s.versions.find((v) => v.trackId === trackId && v.hash === f.hash);
  if (same) return { version: same, dup: true };
  const n = Math.max(0, ...s.versions.filter((v) => v.trackId === trackId).map((v) => v.n)) + 1;
  const v = { id: uid(), trackId, n, label: str(f.label, 40).trim(), fileName: str(f.fileName, 120), size: num(f.size, 0, 1e11), duration: num(f.duration, 0, 86400), hash: f.hash, peaks: arr(f.peaks).slice(0, 96), blobId: sid(f.blobId), addedAt: now };
  s.versions.push(v);
  addLog(s, trackId, 'versione', s.me.name, `v${n} caricata · ${v.fileName}`, now);
  return { version: v, dup: false };
}

export function deleteVersion(s, vid) {
  const v = s.versions.find((x) => x.id === vid);
  if (!v) return null;
  s.versions = s.versions.filter((x) => x.id !== vid);
  s.approvals = s.approvals.filter((a) => a.versionId !== vid);
  const t = trackOf(s, v.trackId);
  if (t?.finalId === vid) t.finalId = null;
  addLog(s, v.trackId, 'versione', s.me.name, `v${v.n} eliminata`);
  return v.blobId;
}

export function setStage(s, tid, stage) {
  const t = trackOf(s, tid);
  const st = num(stage, 0, STAGES.length - 1, t?.stage ?? 0) | 0;
  if (!t || t.stage === st) return;
  t.stage = st;
  addLog(s, tid, 'fase', s.me.name, `fase → ${String(st + 1).padStart(2, '0')} ${STAGES[st]}`);
}

export function newTask(trackId, { who, what, due, min, guess, kind, day, start, win, per, at = Date.now(), source = 'mano' }) {
  const w = str(what, 140).trim();
  return { id: uid(), trackId: trackId || null, who: str(who, 40).trim(), what: w, due: date(due), done: false, at, source, kind: KINDS.includes(kind) ? kind : kindOf(w), min: minutes(min), guess: !!guess, spent: 0, ord: 0, ...whenOf({ day, start, win }), per: str(per, 40).trim() };
}

/** Una cosa da fare scritta da te. null se manca il testo o se il brano non esiste. Senza brano va bene. */
export function addTask(s, tid, f, now = Date.now()) {
  const k = newTask(tid, { ...f, at: now });
  if ((tid && !trackOf(s, tid)) || !k.what) return null;
  s.tasks.push(k);
  addLog(s, tid, 'compito', s.me.name, `→ ${k.who ? k.who + ' · ' : ''}${k.what}${k.due ? `, entro ${k.due.split('-').reverse().join('.')}` : ''}`, now);
  return k;
}

export function updateTask(s, id, f, now = Date.now()) {
  const k = s.tasks.find((x) => x.id === id);
  if (!k) return null;
  const was = k.due;
  if (f.what != null) k.what = str(f.what, 140).trim() || k.what;
  if (f.who != null) k.who = str(f.who, 40).trim();
  if ('due' in f) k.due = date(f.due);
  if ('min' in f) { k.min = minutes(f.min); k.guess = !!f.guess; }
  if (KINDS.includes(f.kind)) k.kind = f.kind;
  if ('day' in f || 'start' in f || 'win' in f) Object.assign(k, whenOf({ ...k, ...f }));
  if (f.per != null) k.per = str(f.per, 40).trim();
  if ('ord' in f) k.ord = num(f.ord, -1e6, 1e6);
  if (k.due !== was) addLog(s, k.trackId, 'data', s.me.name, `${k.what}: ${k.due ? `entro ${k.due.split('-').reverse().join('.')}` : 'senza data'}`, now);
  return k;
}

export function deleteTask(s, id) {
  const k = s.tasks.find((x) => x.id === id);
  if (!k) return;
  if (s.now?.id === id) s.now = null;
  s.tasks = s.tasks.filter((x) => x !== k);
  for (const m of s.msgs) if (m.taskId === id) m.taskId = null;
  addLog(s, k.trackId, 'compito', s.me.name, `tolto: ${k.what}`);
}

// ---- messaggi: quello che ti scrivono, finché non diventa un impegno
/** Aggiunge i messaggi incollati, saltando quelli che ci sono già. Restituisce i nuovi. */
export function addMsgs(s, list) {
  const out = [];
  for (const m of arr(list)) {
    const n = { id: uid(), who: str(m.who, 40).trim(), text: str(m.text, 1000).trim(), at: time(m.at, Date.now()), trackId: trackOf(s, m.trackId) ? m.trackId : null, state: 'new', taskId: null };
    if (!n.text || s.msgs.some((x) => x.text === n.text && x.who.toLowerCase() === n.who.toLowerCase() && (x.state === 'new' || x.at === n.at))) continue;
    s.msgs.push(n);
    out.push(n);
  }
  s.msgs = s.msgs.slice(-300);
  return out;
}
/** Il messaggio ha avuto risposta: è diventato la cosa `taskId`, oppure non era un impegno. */
export function closeMsg(s, id, taskId = null) {
  const m = s.msgs.find((x) => x.id === id);
  if (m) { m.state = 'done'; m.taskId = taskId; }
  return m || null;
}

// ---- ciò che stai facendo: una cosa sola alla volta
export function startTask(s, id, now = Date.now()) {
  const k = s.tasks.find((x) => x.id === id && !x.done);
  if (!k || s.now?.id === id) return k || null;
  stopTask(s, now);
  s.now = { id, since: now };
  return k;
}

/** Ferma e segna il tempo. `min` corregge i minuti, se il cronometro è rimasto acceso per sbaglio. */
export function stopTask(s, now = Date.now(), min = null) {
  if (!s.now) return null;
  const k = s.tasks.find((x) => x.id === s.now.id);
  const m = Math.max(0, min ?? (now - s.now.since) / 60000);
  const since = s.now.since;
  s.now = null;
  if (!k) return null;
  k.spent = num((k.spent || 0) + m, 0, 60000);
  if (m >= 5) seen(s, k, since, m);
  const today = dateKey(now);
  // su oggi pesa solo la parte fatta oggi: un cronometro acceso ieri sera non mangia le ore di stamattina
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const inToday = Math.max(0, Math.min(now, since + m * 60000) - Math.max(since, midnight)) / 60000;
  if (s.work.day !== today) s.work = { day: today, min: 0 };
  s.work.min = Math.min(1440, s.work.min + inToday);
  return k;
}

/** Ore libere: per una data (AAAA-MM-GG) o per un giorno della settimana (0 = domenica). */
export function setHours(s, when, min) {
  const m = num(min, 0, DAY_MAX);
  if (typeof when === 'string') { if (!date(when)) return; s.hours.days[when] = m; } else if (when >= 0 && when <= 6) {
    s.hours.week[when] = m;
    for (const k of Object.keys(s.hours.days)) { const [y, mo, d] = k.split('-').map(Number); if (new Date(y, mo - 1, d).getDay() === when) delete s.hours.days[k]; }
  }
  s.hours.set = true;
  s.slots = {};
}

/** Ricorda a che ora hai fatto cosa. `soft`: lo deduco da quando l'hai segnata, vale la metà. */
function seen(s, k, at, min, soft = false) {
  s.sess.push({ at, min: Math.round(min), kind: k.kind, word: str(wordOf(k.what), 30), soft, id: k.id });
  s.sess = s.sess.slice(-400);
}
/** Dimentica le abitudini: di una parola, o tutte. */
export function forget(s, word = null, now = Date.now()) {
  s.sess = word ? s.sess.filter((x) => x.word !== word) : [];
  if (word) s.learn.words[word] = now; else s.learn.since = now;
  s.slots = {};
}

/** Da che ora a che ora metto le cose, e quando rendi di più. */
export function setDay(s, f) { s.day = sanitizeDay({ ...s.day, ...f }); s.slots = {}; }
/** Un impegno di ogni settimana. */
export function addFixed(s, f) {
  const c = cleanFixed({ ...f, id: uid() });
  if (c && !s.fixed.some((x) => x.title === c.title && x.start === c.start && x.end === c.end && x.wd.join() === c.wd.join())) s.fixed.push(c);
  return c;
}
export const dropFixed = (s, id) => { s.fixed = s.fixed.filter((f) => f.id !== id); };

export function toggleTask(s, id, now = Date.now()) {
  const t = s.tasks.find((x) => x.id === id);
  if (!t) return;
  const timed = s.now?.id === id || t.spent > 0;
  if (s.now?.id === id) stopTask(s, now);
  t.done = !t.done;
  if (t.done && !timed && t.min && (t.start == null || t.day === dateKey(now))) seen(s, t, t.start == null ? now - t.min * 60000 : new Date(now).setHours(0, t.start, 0, 0), t.min, true);
  if (!t.done) s.sess = s.sess.filter((x) => !(x.soft && x.id === id)); // riaperta: quell'ora non conta
  t.doneAt = t.done ? now : null;
  addLog(s, t.trackId, 'fatto', s.me.name, `${t.done ? 'fatto' : 'riaperto'}: ${t.who ? t.who + ' · ' : ''}${t.what}`);
}

/** Fissa (o toglie, con `vid` null o già fissata) la variante definitiva: la scelta di chi produce, distinta dall'ok dell'artista. */
export function setFinal(s, tid, vid) {
  const t = trackOf(s, tid);
  if (!t) return null;
  const v = vid ? s.versions.find((x) => x.id === vid && x.trackId === tid) : null;
  if (vid && !v) return null;
  if (!v || t.finalId === v.id) {
    if (!t.finalId) return null;
    const old = s.versions.find((x) => x.id === t.finalId);
    t.finalId = null;
    addLog(s, tid, 'definitiva', s.me.name, `⚑ tolta la definitiva${old ? ` (v${old.n})` : ''}`);
    return null;
  }
  t.finalId = v.id;
  addLog(s, tid, 'definitiva', s.me.name, `⚑ v${v.n} fissata come definitiva`);
  return v;
}

export const finalVersion = (s, tid) => { const t = trackOf(s, tid); return (t?.finalId && s.versions.find((v) => v.id === t.finalId)) || null; };

/** Data di uscita (YYYY-MM-DD) o null per toglierla. */
export function setRelease(s, tid, day) {
  const t = trackOf(s, tid);
  if (!t) return;
  const d = date(day);
  if (t.release === d) return;
  t.release = d;
  addLog(s, tid, 'uscita', s.me.name, d ? `uscita fissata: ${d.split('-').reverse().join('.')}` : 'data di uscita tolta');
}

export function renameVersion(s, vid, label) {
  const v = s.versions.find((x) => x.id === vid);
  if (v) v.label = str(label, 40).trim();
}

/** Nome da mostrare per una variante: quello scelto, o il file senza estensione. */
export const variantName = (v) => v.label || String(v.fileName || '').replace(/\.[a-z0-9]{1,5}$/i, '') || `versione ${v.n}`;

/** Uscite in un mese (month 0–11), ordinate per giorno. */
export function releasesIn(s, year, month) {
  const pre = `${year}-${String(month + 1).padStart(2, '0')}-`;
  return s.tracks.filter((t) => t.release && t.release.startsWith(pre)).sort((a, b) => a.release.localeCompare(b.release));
}

/** Scadenze aperte in un mese, per i puntini del calendario. */
export function duesIn(s, year, month) {
  const pre = `${year}-${String(month + 1).padStart(2, '0')}-`;
  return s.tasks.filter((k) => !k.done && k.due && k.due.startsWith(pre));
}

/** Collaboratori: i nomi scritti in «con chi», con quanti brani. Restano su questo dispositivo. */
export function collaborators(s) {
  const m = new Map();
  for (const t of s.tracks) {
    const name = t.artist.trim();
    if (!name) continue;
    const k = name.toLowerCase();
    const c = m.get(k) || { name, tracks: 0 };
    c.tracks++;
    m.set(k, c);
  }
  return [...m.values()].sort((a, b) => b.tracks - a.tracks || a.name.localeCompare(b.name));
}

export function renameTrack(s, id, { title, artist }) {
  const t = trackOf(s, id);
  if (!t) return;
  if (title != null) t.title = str(title, 80).trim() || t.title;
  if (artist != null) t.artist = str(artist, 40).trim();
}

// ---- operazioni proposte (chat, link, AI, mano)
const ACTIONS = ['approve', 'request', 'task', 'decide', 'stage'];

/** Tiene solo operazioni ben formate. Tutto ciò che arriva dall'AI o da una chat passa di qui. */
export function sanitizeOps(raw) {
  return arr(raw).slice(0, 60).map((o) => {
    if (!o || typeof o !== 'object' || !ACTIONS.includes(o.action)) return null;
    const op = { action: o.action, at: time(o.at, Date.now()), by: str(o.by, 40).trim() };
    if (o.action === 'approve' || o.action === 'request') {
      op.version = o.version == null ? null : String(o.version).toLowerCase().replace(/^#/, '').slice(0, 64);
      op.source = ['link', 'chat', 'mano', 'ai'].includes(o.source) ? o.source : 'chat';
      op.text = str(o.text, 300);
    }
    if (o.action === 'task') {
      op.who = str(o.who, 40).trim(); op.what = str(o.what, 140).trim(); op.due = date(o.due);
      if (!op.what) return null;
    }
    if (o.action === 'decide') { op.text = str(o.text, 300).trim(); if (!op.text) return null; }
    if (o.action === 'stage') { op.stage = +o.stage; if (!Number.isInteger(op.stage) || op.stage < 0 || op.stage >= STAGES.length) return null; }
    if (o.action === 'request') op.text = str(o.text, 300).trim();
    return op;
  }).filter(Boolean);
}

/** v3, 3, #a1b2c3d4… → versione del brano. Senza riferimento: l'ultima caricata prima di `at`. */
export function resolveVersion(s, tid, ref, at = Date.now()) {
  const list = versionsOf(s, tid);
  if (ref) {
    const r = String(ref).toLowerCase().replace(/^#/, '');
    if (HEX.test(r) && r.length >= 8) return list.find((v) => matches(v.hash, r)) || null;
    const n = +(r.match(/^v?(\d{1,3})$/)?.[1] || 0);
    if (n) return list.find((v) => v.n === n) || null;
    return null;
  }
  return list.find((v) => v.addedAt <= at) || list[list.length - 1] || null;
}

/** Applica le operazioni al brano `tid`. Restituisce cosa è successo e cosa no. */
export function applyOps(s, tid, ops, now = Date.now()) {
  const done = [];
  const errors = [];
  if (!trackOf(s, tid)) return { done, errors: ['brano non trovato'] };
  for (const op of sanitizeOps(ops)) {
    if (op.action === 'approve') {
      const v = resolveVersion(s, tid, op.version, op.at);
      if (!v) { errors.push(`versione ${op.version || ''} non trovata`.replace('  ', ' ')); continue; }
      if (s.approvals.some((a) => a.versionId === v.id && a.by.toLowerCase() === op.by.toLowerCase())) { errors.push(`ok di ${op.by || '?'} su v${v.n} già registrato`); continue; }
      s.approvals.push({ id: uid(), trackId: tid, versionId: v.id, hash: v.hash, by: op.by, at: op.at, source: op.source, text: op.text });
      addLog(s, tid, 'ok', op.by, `✓ ok su v${v.n} (${op.source})`, op.at);
      done.push(`✓ v${v.n} · ${op.by || '?'}`);
    } else if (op.action === 'request') {
      const v = resolveVersion(s, tid, op.version, op.at);
      const what = `modifiche${v ? ` v${v.n}` : ''}${op.text ? `: ${op.text}` : ''}`.slice(0, 140);
      if (s.tasks.some((t) => t.trackId === tid && t.what === what)) { errors.push('richiesta già registrata'); continue; }
      s.tasks.push(newTask(tid, { who: s.me.name || 'io', what, at: op.at, source: op.source }));
      addLog(s, tid, 'modifica', op.by, `✎ ${what}`, op.at);
      done.push(`✎ ${what}`);
    } else if (op.action === 'task') {
      if (s.tasks.some((t) => t.trackId === tid && t.what === op.what && !t.done)) { errors.push(`già in lista: ${op.what}`); continue; }
      s.tasks.push(newTask(tid, { who: op.who, what: op.what, due: op.due, at: op.at, source: 'chat' }));
      addLog(s, tid, 'compito', op.by, `→ ${op.who ? op.who + ' · ' : ''}${op.what}`, op.at);
      done.push(`→ ${op.who || '?'} · ${op.what}`);
    } else if (op.action === 'decide') {
      if (s.log.some((l) => l.trackId === tid && l.kind === 'decisione' && l.text === op.text)) { errors.push('decisione già nel registro'); continue; }
      addLog(s, tid, 'decisione', op.by, op.text, op.at);
      done.push(`◆ ${op.text}`);
    } else if (op.action === 'stage') {
      setStage(s, tid, op.stage);
      done.push(`fase ${STAGES[op.stage]}`);
    }
  }
  return { done, errors };
}

export const todayKey = (now = Date.now()) => dateKey(now);

// ---- condividi: una foto dello stato del brano, da mandare al collaboratore
/** Dati compatti per il link di stato. `since` = quando era partito il link precedente (per «novità»). */
export function snapshotOf(s, tid, { audio = null, now = Date.now() } = {}) {
  const t = trackOf(s, tid);
  if (!t) return null;
  return {
    v: 1,
    k: t.id,
    t: t.title,
    w: t.artist,
    by: s.me.name,
    p: s.me.phone,
    st: t.stage,
    fi: finalVersion(s, tid)?.n || undefined,
    re: t.release || undefined,
    at: now,
    sn: t.sharedAt || null,
    a: audio || undefined,
    vs: versionsOf(s, tid).slice(0, 12).map((v) => {
      const ok = approvalsOf(s, v.id)[0];
      return [v.n, v.fileName, v.duration, v.hash.slice(0, 12), ok ? ok.by : null, ok ? ok.at : null, v.addedAt];
    }),
    ts: openTasks(s, tid).slice(0, 12).map((k) => [k.who, k.what, k.due]),
    lg: logOf(s, tid).slice(0, 12).map((l) => [l.at, l.who, l.kind, l.text]),
  };
}

/** Novità rispetto al link precedente: voci di registro dopo `sn`. */
export const changesSince = (snap) => (snap.sn ? snap.lg.filter((l) => l[0] > snap.sn) : []);

export function markShared(s, tid, now = Date.now()) {
  const t = trackOf(s, tid);
  if (t) t.sharedAt = now;
}

// ---- demo: un brano finto per vedere com'è, senza audio sul dispositivo
export function demoState(now = Date.now()) {
  const s = emptyState();
  s.me.name = 'davide';
  const H = 3600e3;
  const D = 24 * H;
  const hex = (seed) => { let x = seed, o = ''; while (o.length < 64) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; o += x.toString(16).padStart(8, '0'); } return o.slice(0, 64); };
  const wave = (seed, len = 48) => Array.from({ length: len }, (_, i) => Math.round((0.35 + 0.65 * Math.abs(Math.sin(i * 0.37 + seed) * Math.cos(i * 0.11 + seed * 2))) * 100) / 100);
  const k0 = (d) => dateKey(now + d * D);
  const t1 = { id: 'demo1', title: 'notte a ortigia', artist: 'midi', stage: 3, createdAt: now - 12 * D, sharedAt: now - 3 * D, release: k0(18), finalId: 'd1v2' };
  const t2 = { id: 'demo2', title: 'vetro', artist: 'sara', stage: 1, createdAt: now - 4 * D, sharedAt: null, release: null, finalId: null };
  const t3 = { id: 'demo3', title: 'scirocco', artist: 'midi', stage: 5, createdAt: now - 40 * D, sharedAt: null, release: k0(-9), finalId: 'd3v1' };
  s.tracks = [t1, t2, t3];
  s.versions = [
    { id: 'd1v1', trackId: 'demo1', n: 1, label: 'rec 1', fileName: 'ortigia_demo.wav', size: 41.2e6, duration: 214, hash: hex(11), peaks: wave(1), blobId: null, addedAt: now - 10 * D },
    { id: 'd1v2', trackId: 'demo1', n: 2, label: 'rec 2', fileName: 'ortigia_mix2.wav', size: 44.9e6, duration: 222, hash: hex(12), peaks: wave(2), blobId: null, addedAt: now - 5 * D },
    { id: 'd1v3', trackId: 'demo1', n: 3, label: 'rec 3 voce su', fileName: 'ortigia_mix3_voxup.wav', size: 45.1e6, duration: 222, hash: hex(13), peaks: wave(3), blobId: null, addedAt: now - 1 * D },
    { id: 'd2v1', trackId: 'demo2', n: 1, fileName: 'vetro_beat_140.wav', size: 30.4e6, duration: 168, hash: hex(21), peaks: wave(4), blobId: null, addedAt: now - 3 * D },
    { id: 'd3v1', trackId: 'demo3', n: 1, fileName: 'scirocco_master.wav', size: 52.3e6, duration: 189, hash: hex(31), peaks: wave(5), blobId: null, addedAt: now - 30 * D },
  ];
  s.approvals = [
    { id: 'da1', trackId: 'demo1', versionId: 'd1v2', hash: hex(12), by: 'midi', at: now - 4 * D, source: 'link', text: '' },
    { id: 'da3', trackId: 'demo3', versionId: 'd3v1', hash: hex(31), by: 'midi', at: now - 29 * D, source: 'chat', text: '' },
  ];
  const k = (d) => dateKey(now + d * D);
  s.tasks = [
    { id: 'dt1', trackId: 'demo1', who: 'midi', what: 'rifare la doppia della strofa 2', due: k(1), done: false, at: now - 1 * D, source: 'chat' },
    { id: 'dt2', trackId: 'demo1', who: 'davide', what: 'alzare la voce nel ritornello di 1 dB', due: k(3), done: false, at: now - 1 * D, source: 'chat', kind: 'mix', min: 60 },
    { id: 'dt4', trackId: 'demo2', who: 'davide', what: 'beat, seconda versione', due: k(0), done: false, at: now - 2 * D, source: 'mano', kind: 'beat', min: 120, spent: 45 },
    { id: 'dt5', trackId: 'demo1', who: 'davide', what: 'master per l’uscita', due: k(12), done: false, at: now - 1 * D, source: 'mano', kind: 'master', min: 120 },
    { id: 'dt3', trackId: 'demo2', who: 'sara', what: 'mandare il topline del ritornello', due: k(2), done: false, at: now - 2 * D, source: 'chat' },
  ];
  s.msgs = [{ id: 'dm1', who: 'sara', text: 'ciao! riesci a mandarmi il mix di vetro entro domani? lo devo far sentire in radio', at: now - 2 * H, trackId: 'demo2', state: 'new', taskId: null }];
  s.log = [
    { id: 'dl1', trackId: 'demo1', at: now - 12 * D, kind: 'brano', who: 'davide', text: 'brano creato' },
    { id: 'dl2', trackId: 'demo1', at: now - 10 * D, kind: 'versione', who: 'davide', text: 'v1 caricata · ortigia_demo.wav' },
    { id: 'dl3', trackId: 'demo1', at: now - 6 * D, kind: 'decisione', who: 'midi', text: 'teniamo il beat a 92, niente cambio di tonalità' },
    { id: 'dl4', trackId: 'demo1', at: now - 5 * D, kind: 'versione', who: 'davide', text: 'v2 caricata · ortigia_mix2.wav' },
    { id: 'dl5', trackId: 'demo1', at: now - 4 * D, kind: 'ok', who: 'midi', text: '✓ ok su v2 (link)' },
    { id: 'dl6', trackId: 'demo1', at: now - 1 * D, kind: 'versione', who: 'davide', text: 'v3 caricata · ortigia_mix3_voxup.wav' },
    { id: 'dl7', trackId: 'demo2', at: now - 4 * D, kind: 'brano', who: 'davide', text: 'brano creato' },
    { id: 'dl8', trackId: 'demo3', at: now - 29 * D, kind: 'ok', who: 'midi', text: '✓ ok su v1 (chat)' },
  ];
  return sanitizeState(s);
}
