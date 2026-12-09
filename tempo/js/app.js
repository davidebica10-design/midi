import { refreshToday, planDays, planDay, updateAnchors, diffPlans, positions, fmtMin, parseHM, dateKey, addDays, dayLabel, WINDOWS } from './scheduler.js';
import { glowSoon, bindCards, dragging, setActPalette, setScenePalette, flipCapture, flipPlay, bump, SPRING } from './motion.js';
import { themeOf } from './themes.js';
import { focusSetup, focusStart, focusPause, focusResume, focusView, focusNext, workedMin, clock, gaugeSvg, gaugeParts, dotRingSvg, pctAt, POMO_ROUNDS } from './focus.js';
import { load, save, applyOps, pushUndo, popUndo, canUndo, hasUndo, lastUndo, computeStats, uid, prefLabel, projectDue, projectOf, migrate, safeColor, saveStatus, SCHEMA, archiveCandidates, applyArchive, sanitizeState, checklistOwner, sanitizeOps } from './store.js';
import { makeInvite, makeReply, inviteText, findInvite, localSlot, fitInvite, inviteOp, encodeInvite } from './invite.js';
import { createDirect, idbKeystore, localJson, directMsg, withContactCode } from './direct.js';
import { findContactCode } from './e2e.js';
import { nowAdvice, briefing, pickObservations, answerObservation, contextReview, contextOps, markShown, closeObservation, backupDue as backupDueOf, noteOpen, welcomeArchive, sessionDoneNote } from './companion.js';
import { understoodOf } from './parse.js';
import { goalFit, planSummary, horizonFor, trackLate } from './goals.js';
import { validatePlan } from './templates.js';
import { learnedObservations, learnedList, forgetLearned, updateDurations, dropRestDay } from './learn.js';
import * as vm from './viewmodel.js';
import { boardColor, cardSize, layoutBoard, dayBox, clampPan, gaugeSegments, decksOf, initials } from './board.js';
import { watchSquircles } from './squircle.js';
import { plural, windowLabel, durLabel } from './format.js';
import { runTurn, localParse, MODELS, claudeGoalPlan, withTimeout, askSystem, claudeAsk } from './ai.js';
import { runOpenTurn, openGoalPlan, openAsk, preloadLocal, listModels, testOnline, presetOf, DEFAULT_PRESET, LOCAL_MODELS, ONLINE_PRESETS, webgpuAvailable, localModelLoaded, onlineComplete, heavyComplete } from './ai-open.js';
import { sceneFor, widgetLabel, skinPrompt, sanitizeSkin, stateSpec, LAYOUTS, MOODS } from './genui.js';
import { decide, sceneGoalOptions, stateText, DECIDERS } from './decide.js';
import { monthRecap, monthKeyOf, prevMonthKey, recapPrompt, sanitizeRecapAi, recapHash, timeChatSystem, recapText, monthName } from './recap.js';
import { putImage, deleteImage, imageUrl, cachedImageUrl, compressImage } from './images.js';
import { archivePut, archiveAll } from './archive.js';
import * as native from './native.js';
import { syncNow, signIn, signOut, cloudCall, DEFAULT_CLOUD_URL } from './cloud.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** «l'11 novembre», «il 3 novembre»; con prep 'del': «dell'8 novembre», «del 3 novembre». */
function itDate(d, prep = 'il', withYear = false) {
  d = d instanceof Date ? d : new Date(d);
  const n = d.getDate(), elide = n === 8 || n === 11;
  const art = prep === 'del' ? (elide ? 'dell\'' : 'del ') : (elide ? 'l\'' : 'il ');
  return `${art}${n} ${d.toLocaleDateString('it-IT', { month: 'long', ...(withYear ? { year: 'numeric' } : {}) })}`;
}
/** Una data valida o niente: mai «Invalid Date» nella pagina. */
/** Testo per un guasto di Tempo Cloud: le frasi scritte da noi passano, tutto il resto diventa una frase con il prossimo passo. */
const cloudMsg = (e) => {
  const st = e && typeof e.status === 'number' ? e.status : null;
  if (st === 401) return 'Accesso scaduto. Entra di nuovo.';
  if (st !== null && st >= 500) return 'Tempo Cloud ha un problema suo. Riprova tra qualche minuto.';
  const m = st !== null && e.message ? String(e.message).slice(0, 140) : '';
  return m && !/^errore \d+$/i.test(m) && m !== 'conflict' ? m : 'Non sono riuscito a parlare con Tempo Cloud. Riprova tra poco.';
};
const validDate = (v) => { if (v == null || v === '') return null; const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d; };
/** Titolo corto per i messaggi di una riga: al massimo 28 caratteri, poi «…». */
const shortTitle = (t) => { t = String(t ?? '').replace(/\s+/g, ' ').trim(); return [...t].length > 28 ? [...t].slice(0, 28).join('').trimEnd() + '…' : t; };

// Dati illeggibili all'avvio: load() ripartirebbe da uno stato vuoto e il primo salvataggio cancellerebbe l'originale.
// Prima di tutto, quindi, ne tengo una copia a parte (al massimo due: l'ultima e la precedente).
const BROKEN_KEY = 'tempo.v1.rotto', BROKEN_KEY2 = 'tempo.v1.rotto2';
const brokenData = (() => {
  try {
    const raw = localStorage.getItem('tempo.v1');
    if (raw == null || raw === '') return null;
    let ok = false;
    try { const v = JSON.parse(raw); ok = !!v && typeof v === 'object' && !Array.isArray(v); if (ok) migrate(v); } catch { ok = false; }
    if (ok) return null;
    const info = { raw, at: Date.now(), saved: false };
    try {
      const old = localStorage.getItem(BROKEN_KEY);
      if (old === raw) { info.saved = true; info.at = +localStorage.getItem(BROKEN_KEY + '.at') || info.at; return info; }
      // c'è già un'altra copia non ancora scaricata o eliminata: passa al secondo posto
      if (old) { localStorage.setItem(BROKEN_KEY2, old); localStorage.setItem(BROKEN_KEY2 + '.at', localStorage.getItem(BROKEN_KEY + '.at') || '0'); }
      localStorage.setItem(BROKEN_KEY, raw); localStorage.setItem(BROKEN_KEY + '.at', String(info.at));
      info.saved = true;
    } catch {}
    return info; // se la copia non entra, resta in memoria per questa sessione
  } catch { return null; }
})();
const state = load();
let plan = {};
let mode = 'day'; // 'day' | 'overview'
const DAYS = 14;
let selDay = dateKey(new Date());
let lastToday = selDay; // l'ultimo «oggi» visto: serve a accorgersi di mezzanotte
let busy = false;
let pending = null; // proposta in attesa di conferma: { draft, msgId }

// ---------------------------------------------------------------- piano
let planCache = {};
/** Piano di un giorno qualsiasi: i primi giorni vengono dal piano completo, gli altri si calcolano al volo. */
function planFor(k) {
  return plan[k] || (planCache[k] ||= planDay(k, state.items, { ...state.prefs, projectDue: projectDue(state) }, Date.now(), [], state.recurring, state.anchors || {}));
}
// dataRev cambia quando cambiano i dati (non a ogni tick): il piano lungo si ricalcola solo allora, o quando cambia il giorno
let dataRev = 0, fitCache = null, lastSavedOpenAt = 0;
/** Dove finiscono le sessioni di ogni obiettivo (orizzonte lungo, calcolato solo quando serve). */
function goalFits() {
  if (fitCache?.rev === dataRev && fitCache.day === today()) return fitCache.fits;
  const now = Date.now();
  const goals = (state.goals || []).filter((g) => state.items.some((x) => x.goalId === g.id && x.status !== 'done'));
  const long = goals.length ? planDays(state, now, horizonFor(state, now)) : {};
  const fits = Object.fromEntries(goals.map((g) => [g.id, goalFit(state, g, now, long)]));
  trackLate(state, fits, now, plan); // «non entra» solo se il ritardo dura da due giorni
  fitCache = { rev: dataRev, day: today(), fits, long };
  return fits;
}
function replan() {
  planCache = {};
  dataRev++;
  const now = Date.now();
  plan = planDays(state, now, DAYS);
  updateAnchors(state, plan, now);
}
const today = () => dateKey(new Date());

/** Una ripianificazione fatta dal companion, non chiesta da te (per la statistica). */
function countAutoReplan() {
  const t = today();
  state.stats.replans[t] = (state.stats.replans[t] || 0) + 1;
}

function commit(label, mutate, { auto = false } = {}) {
  const undoId = pushUndo(state, label);
  mutate();
  state.stats.edits = (state.stats.edits || 0) + 1; // per sapere se il backup è ancora aggiornato
  if (auto) countAutoReplan();
  replan();
  save(state);
  renderAll();
  scheduleSync();
  return undoId;
}

// ---------------------------------------------------------------- chat
/** Quale motore usare: 'claude', 'online', 'local' oppure 'base' (senza AI). */
function aiMode() {
  const S = state.settings;
  const p = S.provider || (S.apiKey ? 'claude' : 'base');
  if (p === 'claude') return S.apiKey ? 'claude' : 'base';
  if (p === 'online') return S.openBaseUrl && (S.openModel || presetOf(S) !== 'custom') ? 'online' : 'base';
  if (p === 'local') return 'local';
  return 'base';
}
const clone = (x) => JSON.parse(JSON.stringify(x));
const DRAFT_KEYS = ['items', 'prefs', 'recurring', 'memory', 'anchors', 'goals', 'projects', 'log'];
const pick = (d) => Object.fromEntries(DRAFT_KEYS.map((k) => [k, d[k]]));
const draftOf = () => clone(pick(state));
function addMsg(m) {
  const msg = { id: uid(), ts: Date.now(), ...m };
  if (msg.role === 'assistant') replyId = msg.id;
  state.chat.push(msg);
  if (state.chat.length > 60) state.chat = state.chat.slice(-60);
  save(state);
  renderChat();
  return msg;
}

let lastUserMsgId = null;
async function send(text) {
  text = text.trim();
  if (!text || busy) return;
  // una proposta incollata, o «proponi a…»: si gestisce qui, senza AI e senza chat (il testo non diventa mai un'attività)
  if (handleContactText(text) || handleInviteText(text) || handleProposeText(text)) { $('#input').blur(); setComposing(false); return; }
  if (/^annulla( l'ultima modifica)?\.?$/i.test(text)) { addMsg({ role: 'user', text }); doUndo(); return; }
  // "che faccio?": la risposta è deterministica e immediata, niente attese
  if (/^(e\s+)?(adesso\s+|ora\s+)?(che|cosa)\s+(faccio|devo fare|fare)(\s+(adesso|ora|stasera|oggi))?\s*\??$/i.test(text) && selDay === today()) {
    $('#input').blur(); setComposing(false);
    addMsg({ role: 'user', text });
    const a = nowAdvice(state, plan, Date.now());
    addMsg({ role: 'assistant', text: a ? [a.title, a.why].filter(Boolean).join(' ') : 'Oggi è libero.' });
    return;
  }
  const prior = state.chat.slice();
  // la barra modifica il giorno che stai guardando: l'AI lo deve sapere
  const aiText = selDay !== today() ? `[Sto guardando ${dayLabel(selDay, today())} (${selDay})] ${text}` : text;
  $('#input').blur();
  setComposing(false);
  lastUserMsgId = addMsg({ role: 'user', text }).id;
  if (pending) { discardPending(true); toast('La proposta di prima è messa da parte.'); }
  const mode = aiMode();

  if (mode === 'online' || mode === 'local') {
    busy = true;
    renderComposer();
    const typing = addMsg({ role: 'assistant', pending: true });
    const before = plan;
    const itemsBefore = clone(state.items);
    let lastPaint = 0;
    try {
      const run = (signal) => runOpenTurn({
        state, plan, now: Date.now(), userText: aiText, chat: prior, signal,
        onProgress: (f) => {
          typing.progress = f;
          if (Date.now() - lastPaint > 400 || f >= 1) { lastPaint = Date.now(); renderChat(); }
        },
      });
      // il modello sul telefono la prima volta si scarica: niente tempo massimo
      const out = mode === 'local' ? await run() : await withTimeout(run, AI_TIMEOUT);
      removeMsg(typing.id);
      if (out.ops.length) {
        const draft = draftOf();
        const res = applyOps(draft, out.ops);
        const deletesFixed = out.ops.some((o) => o.action === 'delete' && itemsBefore.find((x) => x.id === o.id)?.kind === 'event');
        finishChange({ text: outcomeText(out.text, res), draft, log: res.log, confirm: out.confirm || deletesFixed, before, itemsBefore });
      } else addMsg({ role: 'assistant', text: out.text });
    } catch (e) {
      removeMsg(typing.id);
      baseTurn(text, e);
    } finally {
      busy = false;
      renderComposer();
    }
    return;
  }

  if (mode === 'base') { baseTurn(text); return; }

  busy = true;
  renderComposer();
  const typing = addMsg({ role: 'assistant', pending: true });
  const before = plan;
  const itemsBefore = JSON.parse(JSON.stringify(state.items));
  let draft = null, log = [], confirm = false;
  const understood = [], errs = [];

  const hooks = {
    apply(input) {
      draft ||= draftOf();
      const known = { items: [...itemsBefore, ...draft.items], recurring: [...state.recurring, ...draft.recurring] };
      const res = applyOps(draft, input.ops);
      log.push(...res.log);
      errs.push(...res.errors);
      try { understood.push(...understoodOf(input.ops, { items: [...known.items, ...draft.items], recurring: [...known.recurring, ...draft.recurring] }, today())); } catch {}
      const deletesFixed = input.ops.some((o) => (o.action === 'delete' && itemsBefore.find((x) => x.id === o.id)?.kind === 'event') || o.action === 'remove_recurring');
      confirm ||= !!input.requires_confirmation || deletesFixed;
      const p = planDays(draft, Date.now(), 7);
      const moved = diffPlans(before, p, itemsBefore, draft.items, today());
      const t = today(), tm = addDays(t, 1);
      const sum = (d) => {
        const x = p[d];
        return `${d}: ${x.blocks.map((b) => `${fmtMin(b.start)}-${fmtMin(b.end)} ${b.item.title}${b.type === 'flex' ? '' : ' [' + b.type + ']'}`).join(' | ') || 'vuoto'}` +
          (x.unscheduled.length ? `\n  non entra: ${x.unscheduled.map((u) => `${u.item.title} (${u.reason})`).join(', ')}` : '') +
          ((x.deferred || []).length ? `\n  slitta al giorno dopo: ${x.deferred.map((u) => u.title).join(', ')}` : '') +
          (x.conflicts.length ? `\n  CONFLITTI: ${x.conflicts.map(([a, b]) => `${title(draft, a)} / ${title(draft, b)}`).join(', ')}` : '') +
          `\n  tempo libero residuo: ${x.free} min`;
      };
      return {
        text: [
          res.log.length ? 'Applicato in bozza:\n' + res.log.join('\n') : 'Nessuna modifica.',
          res.errors.length ? 'Errori:\n' + res.errors.join('\n') : '',
          moved.length ? 'Spostamenti:\n' + moved.join('\n') : '',
          'Nuovo piano:\n' + sum(t) + '\n' + sum(tm),
          confirm ? 'Le modifiche richiedono conferma: l\'utente vedrà i pulsanti Applica/Annulla. Descrivi brevemente cosa cambierà.' : 'Le modifiche verranno applicate subito (l\'utente può annullarle).',
        ].filter(Boolean).join('\n\n'),
        error: !!res.errors.length && !res.log.length,
      };
    },
  };

  try {
    const out = await withTimeout((signal) => runTurn({ state, plan, now: Date.now(), userText: aiText, hooks, chat: prior, signal }), AI_TIMEOUT * 2);
    removeMsg(typing.id);
    if (draft) finishChange({ text: outcomeText(out.text, { log, errors: errs }), draft, log, confirm, before, itemsBefore, understood });
    else addMsg({ role: 'assistant', text: out.text });
  } catch (e) {
    removeMsg(typing.id);
    baseTurn(text, e);
  } finally {
    busy = false;
    renderComposer();
  }
}

const AI_TIMEOUT = 25000;
/**
 * Modalità base. Con `aiError` è il ripiego quando l'AI sbaglia o non risponde in tempo:
 * la frase viene capita senza AI, con una nota chiara.
 */
function baseTurn(text, aiError = null) {
  const before = plan;
  const itemsBefore = clone(state.items);
  const r = localParse(text, state, Date.now());
  if (r.ops && selDay !== today()) for (const o of r.ops) if (o.action === 'add' && !o.date) o.date = selDay;
  if (!r.ops && aiError) {
    // niente è cambiato: la frase torna nella barra e l'avviso dice perché e che fare
    state.chat = state.chat.filter((m) => m.id !== lastUserMsgId);
    save(state); renderChat();
    aiFailNotice(aiError, text);
    return;
  }
  if (!r.ops) { addMsg({ role: 'assistant', text: r.reply }); return; }
  const note = aiError ? `${errorInfo(aiError).what} Ho capito la frase senza assistente. ` : '';
  const draft = draftOf();
  const res = applyOps(draft, r.ops);
  finishChange({ text: note + outcomeText(r.reply, res), draft, log: res.log, confirm: r.confirm, before, itemsBefore, understood: r.understood });
}

/**
 * Il testo di risposta quando qualche operazione non è passata: quante e perché, in parole semplici.
 * Se nessuna è passata non si dice mai «Fatto». (Le operazioni scartate prima, da sanitizeOps, non arrivano qui.)
 */
function outcomeText(text, res) {
  const errs = res?.errors || [];
  if (!errs.length) return text;
  const reasons = [...new Set(errs.map((e) => (/^Non trovo «/.test(e) ? 'l\'attività non esiste più' : String(e).replace(/[.\s]+$/, '').replace(/^./, (c) => c.toLowerCase()))))].slice(0, 2).join('; ');
  const n = errs.length;
  const lost = `${n === 1 ? '1 modifica non applicata' : n + ' modifiche non applicate'}: ${reasons}.`;
  return res.log.length ? `${text}\n${lost}` : `Non è cambiato niente. ${lost}`;
}

const title = (s, id) => (s.items.find((x) => x.id === id) || {}).title || (String(id).startsWith('rec:') ? 'ricorrente' : id);

/** Testi di ogni guasto dell'AI: cosa è successo, perché, cosa fare. Mai il testo del motore o del server. */
function errorInfo(e) {
  const st = e?.status, msg = e?.message || '';
  const svc = ONLINE_PRESETS[presetOf(state.settings)]?.label || 'servizio online';
  const local = aiMode() === 'local';
  const secs = Math.round((aiMode() === 'claude' ? AI_TIMEOUT * 2 : AI_TIMEOUT) / 1000);
  const set = 'settings';
  if (e?.code === 'webgpu') return { code: 'webgpu', what: 'Questo iPhone non può far girare il modello in locale.', why: 'Serve Safari con WebGPU (iOS 26 o successivo).', next: 'Aggiorna iOS oppure scegli «Online · gratis» in Impostazioni, sotto Assistente AI.', action: set };
  if (local && /memory|out of memory|device lost|allocation/i.test(msg)) return { code: 'memoria', what: 'Il modello è troppo pesante per questo telefono.', why: 'La memoria non basta.', next: 'Scegli un modello più piccolo in Impostazioni, sotto Assistente AI.', action: set };
  if (local && /fetch|network|load/i.test(msg)) return { code: 'scarico', what: 'Non riesco a scaricare il modello.', why: 'La connessione non regge.', next: 'Riprova con il Wi-Fi.', action: 'retry' };
  if (!local && navigator.onLine === false) return { code: 'offline', what: 'Non ho raggiunto l\'assistente.', why: 'Non c\'è connessione.', next: 'Riprova quando sei online.', action: 'retry' };
  if (e?.code === 'timeout') return { code: 'timeout', what: `L'assistente non ha risposto in ${secs} secondi.`, why: 'Il servizio è lento o la rete è debole.', next: 'Riprova, o scrivi la frase più semplice.', action: 'retry' };
  if (e?.code === 'nokey') return { code: 'nokey', what: `Manca la chiave di ${svc}.`, why: 'Senza chiave l\'assistente online non può rispondere.', next: 'Creala gratis e incollala in Impostazioni, sotto Assistente AI.', action: set };
  if (st === 403 && e?.code !== 'badkey') return { code: '403', what: 'Il servizio rifiuta la richiesta.', why: 'La chiave non è valida, oppure il servizio non è disponibile dalla tua zona.', detail: 'Codice 403', next: 'Controlla la chiave in Impostazioni e tocca «Prova».', action: set };
  if (e?.code === 'badkey' || st === 401) return { code: 'badkey', what: 'Il servizio non accetta la chiave.', why: 'È sbagliata o scaduta.', detail: `Codice ${st === 403 ? 403 : 401}`, next: 'Ricopiala per intero in Impostazioni e tocca «Prova».', action: set };
  if (st === 429) return { code: '429', what: 'Il servizio ti ha fermato per un po\'.', why: 'Troppe richieste in poco tempo.', next: 'Aspetta un minuto e riprova.', action: 'retry' };
  if (!local && (st === 404 || st === 400)) return { code: 'modello', what: 'Il servizio non riconosce il modello.', why: 'Il nome del modello è sbagliato o non c\'è più.', next: 'Controllalo in Impostazioni, sotto Assistente AI.', action: set };
  if (e?.code === 'nofree' && presetOf(state.settings) !== 'custom') return { code: 'nofree', what: 'Nessun modello gratuito ha risposto.', why: 'I modelli gratuiti a volte sono sovraccarichi.', next: 'Riprova tra qualche minuto.', action: 'retry' };
  if (st >= 500) return { code: '5xx', what: 'Il servizio non funziona ora.', why: 'Ha un problema suo.', detail: `Codice ${st}`, next: 'Riprova tra qualche minuto.', action: 'retry' };
  if (e instanceof SyntaxError || /formato|json|risposta vuota/i.test(msg)) return { code: 'risposta', what: 'Non ho capito la risposta dell\'assistente.', why: 'Non era in un formato che posso applicare.', next: 'Riprova o riformula la frase.', action: 'retry' };
  console.warn('errore AI non classificato', e?.code ?? e?.status ?? '?');
  return { code: 'altro', what: 'L\'assistente non mi ha dato una risposta utilizzabile.', why: 'Non so dirti il motivo.', next: 'Riprova tra poco.', action: 'retry' };
}
/** Una frase sola, per i punti dove non c'è spazio per un avviso (stato delle Impostazioni, racconto del mese). */
function errorText(e) {
  const i = errorInfo(e);
  return `${i.what} ${i.next}`;
}

// ---------------------------------------------------------------- avvisi
const NOTICE_HOSTS = { top: '#notices-top', reply: '#notices-reply' };
const noticeTimers = {};
/**
 * Un avviso con forma fissa: cosa è successo → perché → cosa puoi fare ora, al massimo un bottone.
 * `key` identifica l'avviso (uno nuovo con la stessa chiave prende il posto del vecchio).
 * `action`: { label, fn, keep? } o un elenco di due (dopo il tocco l'avviso si chiude, salvo `keep`).
 * `detail`: un dettaglio tecnico piccolo (un codice), mai nel testo principale.
 * `sticky`: resta finché non lo chiudi o non è risolto. `alert`: per perdite di dati (role="alert").
 * `host`: 'reply' sopra la barra, 'top' in alto sopra tutto (anche pannelli e presentazione).
 */
function notice({ key, what, why, next, detail = '', action = null, sticky = false, alert = false, host = 'reply' }) {
  const box = $(NOTICE_HOSTS[host] || NOTICE_HOSTS.reply);
  if (!box) return null;
  key ||= 'n' + Date.now();
  const acts = !action ? [] : [].concat(action);
  dismissNotice(key, true);
  const el = document.createElement('div');
  el.className = 'reply-card error notice anim';
  el.setAttribute('role', alert ? 'alert' : 'status');
  el.dataset.notice = key;
  el.innerHTML = `<button type="button" class="r-x" aria-label="Chiudi">×</button><p class="n-what">${esc(what)}</p>${why ? `<p class="n-why">${esc(why)}</p>` : ''}${next ? `<p class="n-next">${esc(next)}</p>` : ''}${detail ? `<p class="n-code">${esc(detail)}</p>` : ''}${acts.length ? `<div class="r-actions">${acts.map((a, k) => `<button type="button" class="btn${k === 0 ? ' primary' : ''}">${esc(a.label)}</button>`).join('')}</div>` : ''}`;
  el.querySelector('.r-x').addEventListener('click', () => dismissNotice(key));
  el.querySelectorAll('.r-actions .btn').forEach((b, k) => b.addEventListener('click', () => { if (!acts[k].keep) dismissNotice(key); acts[k].fn(); }));
  if (host === 'top') { dockNotices(); if (!sticky && !acts.length) el.dataset.tied = dockedOn; }
  box.append(el);
  if (!sticky && !acts.length) noticeTimers[key] = setTimeout(() => dismissNotice(key), 14000);
  return el;
}
/** Gli avvisi in alto non coprono mai l'intestazione di una scheda o di una schermata: dentro, sotto la testata. */
const SURFACES = [['#sheet', '.sheet-top'], ['#onb', '.onb-top'], ['#recap', '.sum-head'], ['#summary', '.sum-head'], ['#panel', '.panel-head']];
let dockedOn = '';
function dockNotices() {
  const host = $('#notices-top');
  if (!host) return;
  let anchor = null, name = '';
  for (const [sel, head] of SURFACES) {
    const el = $(sel);
    if (el && !el.hidden && !el.classList.contains('closing') && (anchor = el.querySelector(head))) { name = sel; break; }
    anchor = null;
  }
  if (name !== dockedOn) { // la superficie è cambiata: gli avvisi senza scelta legati alla vecchia si chiudono con lei
    for (const el of host.querySelectorAll('[data-tied]')) if (dockedOn && el.dataset.tied === dockedOn && !el.querySelector('.r-actions')) el.remove();
    dockedOn = name;
  }
  if (anchor) { if (host.previousElementSibling !== anchor) anchor.after(host); host.classList.add('docked'); }
  else if (host.classList.contains('docked')) { host.classList.remove('docked'); document.body.insertBefore(host, $('#toast')); }
}
function watchSurfaces() {
  const mo = new MutationObserver(dockNotices);
  for (const [sel] of SURFACES) { const el = $(sel); if (el) mo.observe(el, { attributes: true, attributeFilter: ['hidden', 'class'] }); }
}
function dismissNotice(key, now = false) {
  clearTimeout(noticeTimers[key]);
  if (key === 'invito' && !now) {
    directDone(); setTimeout(showNextDirect, 600);
    if (guestMode && !state.onboarded) { guestMode = false; setTimeout(() => { if (!state.onboarded && $('#onb').hidden) openOnboarding(); }, 700); }
  }
  for (const el of document.querySelectorAll('[data-notice]')) {
    if (el.dataset.notice !== key) continue;
    if (now || matchMedia('(prefers-reduced-motion: reduce)').matches) el.remove();
    else { el.classList.add('out'); setTimeout(() => el.remove(), 260); }
  }
}
const hasNotice = (key) => !!document.querySelector(`[data-notice="${key}"]`);
/** L'avviso di un guasto dell'AI: la frase resta nella barra, nessuna modifica è stata fatta. */
function aiFailNotice(e, text) {
  const i = errorInfo(e);
  const input = $('#input');
  if (!input.value.trim()) { input.value = text; input.dispatchEvent(new Event('input')); }
  renderComposer();
  const retry = { label: 'Riprova', fn: () => { const v = input.value.trim() || text; input.value = ''; input.dispatchEvent(new Event('input')); send(v); renderComposer(); } };
  const settings = { label: 'Apri le impostazioni', fn: () => openSettings() };
  notice({
    key: 'ai', what: i.what, why: i.why, detail: i.detail, next: i.next,
    action: i.action === 'settings' ? settings : retry, host: 'reply',
  });
}

function removeMsg(id) {
  state.chat = state.chat.filter((m) => m.id !== id);
  renderChat();
}

function finishChange({ text, draft, log, confirm, before, itemsBefore, understood = [] }) {
  const after = planDays(draft, Date.now(), 7);
  const moved = diffPlans(before, after, itemsBefore, draft.items, today());
  // dove sono finite le attività nuove
  const placed = [];
  for (const it of draft.items) {
    if (itemsBefore.find((x) => x.id === it.id) || it.kind !== 'task' || it.start != null) continue;
    let where = null;
    for (const [d, p] of Object.entries(after)) {
      const b = p.blocks.find((x) => x.id === it.id);
      if (b) { where = `${dayLabel(d, today())} ${fmtMin(b.start)}`; break; }
    }
    placed.push(`↦ ${it.title}: ${where || 'non entra nei prossimi giorni'}`);
  }
  // cosa ho capito, voce per voce («Impegno · Dentista · giovedì 15 alle 17:00»); poi dove sono finite le cose nuove
  const said = understood.length > 0;
  const changes = said ? [...understood, ...placed] : [...log, ...placed, ...moved.map((m) => '↦ ' + m)];
  if (!changes.length) { addMsg({ role: 'assistant', text }); return; }
  if (confirm) {
    const msg = addMsg({ role: 'assistant', text, changes, applied: null, said });
    const asked = state.chat.find((x) => x.id === lastUserMsgId);
    pending = { draft, msgId: msg.id, base: clone(pick(state)), day: today(), text: asked?.text || '' };
    renderChat();
    return;
  }
  markChanged(itemsBefore, draft.items);
  rejects.length = 0;
  const undoId = commit(log[0] || 'Modifica', () => Object.assign(state, pick(draft)));
  addMsg({ role: 'assistant', text, changes, applied: true, undoId, said });
}

/** Quante cose sono cambiate dopo che la proposta è stata preparata (attività, obiettivi, preferenze…). */
function changedSince(base) {
  let n = 0;
  const cur = new Map(state.items.map((x) => [x.id, JSON.stringify(x)]));
  const old = new Map(base.items.map((x) => [x.id, JSON.stringify(x)]));
  for (const [id, j] of cur) if (old.get(id) !== j) n++;
  for (const id of old.keys()) if (!cur.has(id)) n++;
  for (const k of ['prefs', 'recurring', 'memory']) if (JSON.stringify(state[k]) !== JSON.stringify(base[k])) n++;
  const brief = (list, f) => JSON.stringify((list || []).map(f)); // di obiettivi e progetti conta ciò che scrivi tu, non i conti interni
  if (brief(state.goals, (g) => [g.id, g.title, g.due]) !== brief(base.goals, (g) => [g.id, g.title, g.due])) n++;
  if (brief(state.projects, (p) => [p.id, p.name]) !== brief(base.projects, (p) => [p.id, p.name])) n++;
  return n;
}
function applyPending() {
  if (!pending) return;
  const m = state.chat.find((x) => x.id === pending.msgId);
  const n = changedSince(pending.base), dayMoved = pending.day !== today();
  if (n || dayMoved) { // i dati sono cambiati: applicarla ora cancellerebbe quello che hai fatto nel frattempo
    const said = pending.text;
    pending = null;
    if (m) m.applied = false;
    save(state);
    renderChat();
    notice({
      key: 'proposta', what: 'La proposta non vale più.',
      why: dayMoved ? 'Il giorno è cambiato.' : `Nel frattempo hai cambiato ${n === 1 ? 'una cosa' : n + ' cose'}.`,
      next: 'Rifai la richiesta.',
      action: { label: 'Rifai', fn: () => { openBar(); const inp = $('#input'); inp.value = said; inp.dispatchEvent(new Event('input')); inp.focus(); } },
    });
    return;
  }
  const draft = pending.draft;
  pending = null;
  rejects.length = 0; // una proposta accettata interrompe la serie di rifiuti
  markChanged(state.items, draft.items);
  const undoId = commit('Modifica confermata', () => Object.assign(state, pick(draft)));
  if (m) { m.applied = true; m.undoId = undoId; }
  save(state);
  renderChat();
}
function discardPending(silent) {
  if (!pending) return;
  const m = state.chat.find((x) => x.id === pending.msgId);
  if (m) m.applied = false;
  pending = null;
  save(state);
  if (!silent) { renderChat(); noteReject(); }
}

/** Quando hai rifiutato proposte dell'assistente (annullate o scartate): solo in memoria, per questa sessione. */
const rejects = [];
function noteReject() {
  rejects.push(Date.now());
  if (!vm.rejectedTooOften(rejects, Date.now())) return;
  rejects.length = 0;
  notice({
    key: 'rifiuti', what: 'Hai rifiutato due proposte di fila.',
    why: 'Forse non ho capito cosa intendi.',
    next: 'Scrivi una cosa per volta, con giorno e ora. Oppure aggiungila tu.',
    action: { label: 'Aggiungi a mano', fn: () => openSheet(null) },
  });
}
function doUndo(id) {
  const fromAi = state.chat.some((m) => m.role === 'assistant' && m.undoId === id);
  const e = popUndo(state, id);
  if (!e) { toast('Niente da annullare'); return; }
  for (const m of state.chat) if (m.undoId && !undoExists(m.undoId)) { m.undoId = null; m.undone = true; }
  const back = focusUndo.get(e.id);
  if (back && !state.focus && state.items.some((x) => x.id === back.itemId && x.status === 'doing')) { state.focus = back; focusOpen = back.phase !== 'ready'; heroKey = ''; }
  focusUndo.delete(e.id);
  replan();
  save(state);
  renderAll();
  toast('Modifica annullata');
  if (fromAi) noteReject();
}
const undoExists = hasUndo;

// ---------------------------------------------------------------- utilità
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const hash = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
const tilt = (id) => ((hash(id) % 60) / 10 - 3).toFixed(1); // da -3° a +3°, sempre uguale per la stessa carta
const dateOf = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const ICON_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const ICON_PLAY = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg>';
const ICON_CAL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/></svg>';
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

// carte cambiate dall'ultima modifica: lampeggiano una volta
let changedIds = new Set();
function markChanged(before, after) {
  changedIds = new Set(after.filter((x) => {
    const o = before.find((y) => y.id === x.id);
    return !o || JSON.stringify(o) !== JSON.stringify(x);
  }).map((x) => x.id));
  setTimeout(() => { changedIds = new Set(); }, 2500);
}

const seenMsgs = new Set();
/** Riproduce l'animazione d'ingresso di un contenitore (solo quando serve, non a ogni aggiornamento). */
function animateIn(el, ms = 900) {
  if (!el) return;
  el.classList.remove('enter');
  void el.offsetWidth;
  el.classList.add('enter');
  clearTimeout(el._enterT);
  el._enterT = setTimeout(() => el.classList.remove('enter'), ms);
}

function fillImages(root) {
  root.querySelectorAll('img[data-img]').forEach((img) => {
    if (img.getAttribute('src')) return;
    imageUrl(img.dataset.img).then((u) => { if (u) img.src = u; }).catch(() => {});
  });
}
const imgTag = (id) => `<img data-img="${esc(id)}" ${cachedImageUrl(id) ? `src="${cachedImageUrl(id)}"` : ''} alt="">`;

// ---------------------------------------------------------------- scrivere al giorno
// La barra non è una chat: modifica il giorno. Mentre scrivi vedi solo un riassunto;
// dopo l'invio compare una breve nota con l'esito, poi sparisce.
let replyId = null, replyTimer = 0, composing = false;
const seenReply = new Set();

function setComposing(on) {
  composing = on;
  $('#app').classList.toggle('composing', on);
  if (on) { closePlus(); renderMiniSummary(); }
  syncBar();
}

// La barra è sempre in basso (agganciata); «bar-open» è la composizione aperta, che si richiude quando non serve più
let barForced = false, plusAt = 0;
function syncBar() {
  const input = $('#input');
  const open = barForced || composing || busy || !$('#reply').hidden || !$('#plus-menu').hidden || !!input.value.trim() || !!rec;
  $('#app').classList.toggle('bar-open', open);
  $('#plus').setAttribute('aria-expanded', open);
  $('#plus').setAttribute('aria-label', 'Aggiungi un\'attività');
  if (!open) barForced = false;
}
function openBar() {
  barForced = true;
  syncBar();
  $('#input').focus({ preventScroll: true });
  setTimeout(() => { barForced = false; }, 400);
}

function renderMiniSummary() {
  const t = today();
  const p = planFor(selDay);
  const isToday = selDay === t;
  const d = dateOf(selDay);
  const n = nowMin();
  const tasks = p.blocks.filter((b) => b.item.kind === 'task');
  const doneN = tasks.filter((b) => b.type === 'done').length;
  const total = tasks.length + p.unscheduled.length;
  const cur = isToday ? currentBlock() : null;
  const nxt = p.blocks.find((b) => b.type !== 'done' && (isToday ? b.start > n : true) && b !== cur);
  const name = isToday ? 'Oggi' : selDay === addDays(t, 1) ? 'Domani' : cap(d.toLocaleDateString('it-IT', { weekday: 'long' }));
  const lines = [];
  if (cur) lines.push(`Adesso <b>${esc(cur.item.title)}</b> fino alle ${fmtMin(cur.end)}`);
  if (nxt) lines.push(`${cur ? 'Poi' : isToday ? 'Prossimo' : 'Si parte con'} <b>${esc(nxt.item.title)}</b> alle ${fmtMin(nxt.start)}`);
  if (p.unscheduled.length) lines.push(`<span class="warn">${plural(p.unscheduled.length, 'attività non entra', 'attività non entrano')}</span>`);
  $('#mini-sum').innerHTML = `
    <div class="ms-top"><b>${esc(name)}</b><span>${d.getDate()} ${esc(d.toLocaleDateString('it-IT', { month: 'short' }).replace('.', ''))}${isToday ? ' · ' + fmtMin(n) : ''}</span></div>
    <div class="ms-bar"><i style="width:${total ? Math.round((doneN / total) * 100) : 0}%"></i></div>
    <div class="ms-cap">${total ? `${doneN} di ${total} fatte` : 'Nessuna attività'} · ${durLabel(p.free)} libere</div>
    ${lines.length ? `<div class="ms-lines">${lines.map((l) => `<div>${l}</div>`).join('')}</div>` : ''}
    ${aiMode() === 'base' ? '<div class="ms-hint">Modalità base: capisco frasi semplici. <a href="#" data-goto="settings">Scegli un\'AI gratuita</a></div>' : ''}`;
}

function renderChat() { renderReply(); }
/** «Impegno · Dentista · giovedì 15 alle 17:00» → la prima parola come etichetta. */
function saidLine(c) {
  const i = c.indexOf(' · ');
  if (i < 0 || /^[↦+~−✓◎⟳☆◷↷▶↺◐▣]/.test(c)) return esc(c);
  return `<span class="r-k">${esc(c.slice(0, i))}</span>${esc(c.slice(i + 3))}`;
}

function renderReply() {
  const el = $('#reply');
  const m = replyId ? state.chat.find((x) => x.id === replyId) : null;
  if (!m) { el.innerHTML = ''; el.hidden = true; syncBar(); return; }
  el.hidden = false;
  const isNew = !seenReply.has(m.id + (m.pending ? 'p' : ''));
  seenReply.add(m.id + (m.pending ? 'p' : ''));
  let body;
  if (m.pending) {
    body = m.progress != null && m.progress < 1
      ? `<div class="r-typing"><span>Preparo il modello sul telefono… ${Math.round(m.progress * 100)}%</span></div><div class="r-note">Solo la prima volta: il modello viene scaricato e salvato sul telefono.</div>`
      : `<div class="r-typing"><i></i><i></i><i></i><span>Sto sistemando la giornata…</span></div>`;
  } else {
    body = `<div class="r-text">${esc(m.text)}</div>`;
    if (m.changes?.length) {
      const shown = m.changes.slice(0, 4);
      body += `<ul class="r-changes${m.said ? ' said' : ''}">${shown.map((c) => `<li>${saidLine(c)}</li>`).join('')}${m.changes.length > 4 ? `<li class="more">e altre ${m.changes.length - 4} modifiche</li>` : ''}</ul>`;
      if (m.applied === null && pending?.msgId === m.id) body += `<div class="r-actions"><button class="btn primary" data-act="apply">Applica</button><button class="btn" data-act="discard">Lascia com'è</button></div>`;
      else if (m.applied === false) body += `<div class="r-note">Non applicate.</div>`;
      else if (m.undone) body += `<div class="r-note">Annullate.</div>`;
      else if (m.undoId && undoExists(m.undoId)) body += `<div class="r-actions"><button class="btn" data-act="undo" data-id="${esc(m.undoId)}">${m.said ? 'Non è questo' : 'Annulla'}</button></div>`;
    }
  }
  el.innerHTML = `<div class="reply-card${m.error ? ' error' : ''}${isNew ? ' anim' : ''}">${m.pending ? '' : '<button type="button" class="r-x" data-act="dismiss" aria-label="Chiudi">×</button>'}${body}</div>`;
  // la nota sparisce da sola, tranne quando aspetta una conferma
  clearTimeout(replyTimer);
  if (!m.pending && !(m.applied === null && pending?.msgId === m.id)) replyTimer = setTimeout(hideReply, m.error ? 12000 : 9000);
  syncBar();
}
function hideReply() {
  const el = $('#reply');
  if (el.hidden) return;
  const card = el.querySelector('.reply-card');
  if (card) card.classList.add('out');
  setTimeout(() => { replyId = null; renderReply(); }, 260);
}

let rec = null;
function renderComposer() {
  const has = $('#input').value.trim().length > 0;
  $('#app').classList.toggle('writing', has);
  $('#app').classList.toggle('thinking', busy);
  $('#send').disabled = busy;
  $('#mic').hidden = !SR || (has && !rec);
  $('#send').hidden = !!SR && !has && !busy;
  syncBar();
}

function toggleMic() {
  if (!SR) return;
  if (rec) { rec.stop(); return; }
  rec = new SR();
  rec.lang = 'it-IT';
  rec.interimResults = true;
  const input = $('#input');
  const base = input.value ? input.value.trim() + ' ' : '';
  rec.onresult = (e) => {
    let t = '';
    for (const r of e.results) t += r[0].transcript;
    input.value = base + t;
    input.dispatchEvent(new Event('input'));
  };
  rec.onerror = (e) => { if (e.error !== 'aborted') toast(e.error === 'not-allowed' ? 'Consenti il microfono a Safari nelle Impostazioni' : e.error === 'no-speech' ? 'Non ho sentito niente. Riprova vicino al microfono.' : 'Dettatura non disponibile: usa il microfono della tastiera'); };
  rec.onend = () => { rec = null; $('#mic').classList.remove('rec'); renderComposer(); };
  try { rec.start(); $('#mic').classList.add('rec'); } catch { rec = null; }
}

// ---------------------------------------------------------------- giorno
function currentBlock() {
  const p = plan[today()];
  if (!p) return null;
  const n = nowMin();
  return p.blocks.find((b) => b.type !== 'done' && b.start <= n && n < b.end) || null;
}

/** Le carte del giorno (dati da viewmodel.today), nello stile delle carte di Dot. */
const projMark = (p) => p ? `<span class="pc-mark" style="--pc:${safeColor(p.color) || 'var(--accent)'}" aria-hidden="true">${esc(p.name.charAt(0).toUpperCase())}</span>` : '';
function cardHtml(c, i) {
  const st = `--r:${c.r ?? 0}deg;--i:${i}`;
  if (c.type === 'rest') {
    return `<div class="pc rest" role="button" tabindex="0" data-rest="1" style="${st}" aria-label="${esc(`${c.title}, dalle ${c.start} alle ${c.end}. Cambia la pausa`)}">
      <div class="pc-body"><div class="pc-title">${esc(c.title)}</div><div class="pc-desc">${c.start} – ${c.end}</div></div>
      <div class="pc-label">${esc(c.note)}</div></div>`;
  }
  if (c.type === 'missed') {
    return `<div class="pc note-card" style="${st}">
      <div class="pc-body"><div class="pc-title">Hai fatto «${esc(c.title)}»?</div><div class="pc-desc">Era previsto alle ${c.start}.</div>
      <div class="pc-actions"><button class="mini-btn primary" data-act2="done" data-id="${esc(c.id)}">Sì</button><button class="mini-btn" data-act2="part" data-id="${esc(c.id)}" data-min="${c.minutes}">In parte</button><button class="mini-btn" data-act2="notyet" data-id="${esc(c.id)}" data-start="${c.start}">No</button></div></div></div>`;
  }
  if (c.type === 'unscheduled') {
    return `<div class="pc note-card" role="button" tabindex="0" data-item="${esc(c.id)}" style="${st}" aria-label="${esc(`${c.title}: non entra`)}">
      <div class="pc-body"><div class="pc-title">${esc(c.title)}</div><div class="pc-desc">Non entra ${c.moveTo === 'domani' ? 'oggi' : 'in questa giornata'}: ${esc(c.reason)}.</div>
      <div class="pc-actions"><button class="mini-btn primary" data-act2="move" data-id="${esc(c.id)}">Sposta a ${c.moveTo}</button></div></div></div>`;
  }
  if (c.type === 'conflict') {
    return `<div class="pc note-card" style="${st}"><div class="pc-body"><div class="pc-title">Si sovrappongono</div><div class="pc-desc">${esc(c.a)} e ${esc(c.b)}.</div></div></div>`;
  }
  if (c.type === 'stop') {
    return `<div class="pc quote stop" style="${st}"><div class="pc-body"><div class="pc-quote">${esc(c.text)}</div></div><div class="pc-label">${c.at}</div></div>`;
  }
  if (c.type === 'obs') {
    const acts = c.actions ? `<div class="pc-actions">${c.actions.map((ac) => `<button class="mini-btn" data-brief="${esc(ac.act)}" data-arg="${esc(ac.arg)}">${esc(ac.label)}</button>`).join('')}</div>` : '';
    return `<div class="pc obs" style="${st}" data-bid="${esc(c.id)}"><button type="button" class="obs-x" data-obs-close="${esc(c.id)}" aria-label="Chiudi">×</button><div class="pc-body"><div class="pc-desc strong">${esc(c.text)}</div>${acts}</div><div class="pc-label">Osservazione</div></div>`;
  }
  if (c.type === 'welcome') {
    const goals = c.goals.map((g) => `<div class="wl-goal"><div class="pc-desc">${esc(g.text)}</div><div class="pc-actions">${g.actions.map((ac) => `<button class="mini-btn" data-brief="${esc(ac.act)}" data-arg="${esc(ac.arg)}">${esc(ac.label)}</button>`).join('')}</div></div>`).join('');
    const arch = c.archive.length ? `<div class="wl-arch"><div class="pc-desc">${c.archive.length === 1 ? `Un'attività di prima è ancora aperta: «${esc(c.archive[0].title)}».` : `${c.archive.length} attività di prima sono ancora aperte, senza scadenza.`}</div><div class="pc-actions"><button class="mini-btn" data-welcome="archive">${c.archive.length === 1 ? 'Archiviala' : 'Archiviale'}</button></div></div>` : '';
    return `<div class="pc obs welcome" style="${st}" data-bid="welcome"><div class="pc-body"><div class="pc-quote">${esc(c.text)}</div>${arch}${goals}
      <div class="pc-actions"><button class="mini-btn primary" data-brief="welcome-close" data-arg="">Va bene</button></div></div><div class="pc-label">Bentornato</div></div>`;
  }
  const isEvent = c.type === 'event';
  const isTask = c.type === 'task';
  const done = !!c.done;
  const when = done ? `Fatto alle ${c.doneAt}` : isEvent ? `${c.start} – ${c.end}` : `${c.start}${c.pinned ? ' · orario fissato' : ''} · ${durLabel(c.minutes)}`;
  const desc = [when, c.pauseBefore ? `dopo ${c.pauseBefore}' di pausa` : null, isTask && !done ? (c.part ? 'una parte' : c.resumed ? 'si riprende' : c.estimated ? 'durata stimata' : null) : null].filter(Boolean).join(' · ');
  const foot = isEvent ? (c.recurring ? 'Impegno ricorrente' : 'Impegno fisso') : c.project ? c.project.name : c.energy >= 3 ? 'Concentrazione' : c.energy <= 1 ? 'Leggera' : 'Attività';
  const cls = ['pc', isEvent ? 'event' : 'task', done ? 'done' : '', c.image ? 'photo' : '', changedIds.has(c.itemId) ? 'flash' : ''].join(' ');
  const waiting = inviteWaiting(c.itemId || c.id);
  const label = `${c.title}, ${when}${waiting ? ', in attesa di risposta' : ''}${c.project ? ', ' + c.project.name : ''}`;
  const tint = !c.color && c.project ? ` data-proj style="--pc:${safeColor(c.project.color) || 'var(--accent)'};${st}"` : ` style="${st}"`;
  const open = `role="button" tabindex="0" data-item="${esc(c.id)}" data-c="${c.color || ''}" aria-label="${esc(label)}"${tint}`;
  const ckList = isEvent && c.checklist?.length ? checklistHtml(c) : '';
  const check = isTask ? `<button class="pc-check" data-check="${esc(c.id)}" aria-label="${done ? 'Riapri' : 'Segna come fatta'}: ${esc(c.title)}" aria-pressed="${done}">${ICON_CHECK}</button>` : '';
  const th = themeFor(state.items.find((x) => x.id === c.itemId) || { title: c.title, project: c.project?.id });
  const ic = `<i class="act-ic" style="--m:url(icons/act/${th.icon}.svg)" aria-hidden="true"></i>`;
  const title = `${c.important ? '<i class="imp" title="Importante"></i>' : ''}${esc(c.title)}`;
  if (c.image) {
    return `<div class="${cls}" ${open}>${imgTag(c.image)}${check}
      <div class="ph-cap"><b>${title}</b><span>${esc(desc)}${waiting ? ' · in attesa di risposta' : ''}</span></div></div>`;
  }
  if (!ckList) { // tessera compatta: titolo, una riga (ora · durata), icona, spunta a destra; il tipo sta nel nome accessibile
    const kind = isEvent ? (c.recurring ? 'Impegno ricorrente' : 'Impegno fisso') : 'Attività';
    const extra = isTask && !done ? (c.part ? ' · una parte' : c.resumed ? ' · si riprende' : '') : '';
    const meta = done ? `Fatto alle ${c.doneAt}` : isEvent ? `${c.start} – ${c.end}` : `${c.start} · ${durLabel(c.minutes)}${extra}`;
    const dot = isTask && c.project ? `<i class="pc-dot" style="width:7px;height:7px;border-radius:50%;flex:none;background:${safeColor(c.project.color) || 'var(--accent)'}" aria-hidden="true"></i>` : '';
    const name = `${kind}: ${c.title}, ${desc}${waiting ? ', in attesa di risposta' : ''}${c.project ? ', ' + c.project.name : ''}`;
    return `<div class="${cls.replace('pc ', 'pc compact ')}" ${open.replace(/aria-label="[^"]*"/, `aria-label="${esc(name)}"`)}>
      <div class="pc-body"><div class="pc-title">${title}</div><div class="pc-meta">${ic.replace('class="act-ic"', 'class="act-ic mi"')}<span>${esc(meta)}</span>${dot}</div>${waiting ? '<div class="inv-mark">in attesa di risposta</div>' : ''}</div>${check}
    </div>`;
  }
  return `<div class="${cls}" ${open}>
    <div class="pc-body">${ic}<div class="pc-title">${title}</div><div class="pc-desc">${esc(desc)}</div>${waiting ? '<div class="inv-mark">in attesa di risposta</div>' : ''}${ckList}</div>
    <div class="pc-foot">${isTask ? projMark(c.project) : ''}<span>${esc(foot)}</span>${check}</div>
  </div>`;
}

/** La lista dentro una carta-impegno: quelle da fare sopra, le fatte barrate; massimo 6 righe. */
function checklistHtml(c) {
  const todo = c.checklist.filter((x) => !x.done), done = c.checklist.filter((x) => x.done);
  const rows = [...todo, ...done].slice(0, 6);
  const more = c.checklist.length - rows.length;
  return `<ul class="pc-ck" aria-label="Da fare dentro ${esc(c.title)}: ${todo.length} su ${c.checklist.length}">${rows.map((x) => `<li class="${x.done ? 'done' : ''}"><button type="button" class="ck-b" data-ck="${esc(c.ownerId)}|${esc(x.id)}" role="checkbox" aria-checked="${x.done}" aria-label="${esc(x.text)}"><i aria-hidden="true"></i><span>${esc(x.text)}</span></button></li>`).join('')}${more > 0 ? `<li class="more">+ ${more} ${more === 1 ? 'altra' : 'altre'}</li>` : ''}</ul>`;
}

function dayModel() {
  return vm.today({ state, plan, planFor, now: Date.now(), day: selDay, fits: goalFits(), backupDue: backupDue(), env: { online: navigator.onLine, ai: aiMode() } });
}

// la pila delle carte concluse: chiusa come le notifiche dell'iPhone, si apre con un tocco
let doneOpen = false;
const FLIP_SEL = '.pc, .ds-card, .ds-head';
function doneStackHtml(cards, v) {
  if (!cards.length) return '';
  const open = doneOpen || v.past;
  const n = cards.length;
  const label = `<span class="ds-n">${n}</span> ${n === 1 ? 'conclusa' : 'concluse'}`;
  if (open) {
    const cols = [[], []];
    cards.forEach((c, j) => cols[j % 2].push(cardHtml({ ...c, r: 0 }, j)));
    return `<section class="done-stack open" aria-label="Concluse">
      <button type="button" class="ds-head" data-ds="close" data-k="ds-head" aria-expanded="true"><span>${label}</span><span class="ds-hint">${v.past ? '' : 'Nascondi'}</span></button>
      <div class="ds-grid"><div class="col">${cols[0].join('')}</div><div class="col">${cols[1].join('')}</div></div></section>`;
  }
  const top = cards.slice(-3).reverse();
  return `<section class="done-stack" aria-label="Concluse">
    <button type="button" class="ds-head" data-ds="open" data-k="ds-head" aria-expanded="false"><span>${label}</span><span class="ds-hint">Mostra</span></button>
    <button type="button" class="ds-pile" data-ds="open" aria-label="Mostra ${n} ${n === 1 ? 'conclusa' : 'concluse'}">
      ${top.map((c, j) => `<span class="ds-card" data-k="${esc(c.id)}" style="--j:${j}" data-c="${c.color || ''}">
        <i class="ds-ok" aria-hidden="true">${ICON_CHECK}</i><span class="ds-t"><b>${esc(c.title)}</b><small>${esc(c.done && c.doneAt ? `Fatto alle ${c.doneAt}` : `${c.start} – ${c.end}`)}</small></span></span>`).join('')}
    </button></section>`;
}

// «Il resto di oggi» aperto: vale per un solo giorno, solo in memoria (si azzera cambiando giorno)
let expandedDay = null, lastDayHtml = '';
function renderDayView(animate, opts = {}) {
  const t = today();
  const v = dayModel();
  // osservazioni mostrate oggi: si ricordano (massimo 2 al giorno)
  if (v.isToday && JSON.stringify(v.seen) !== JSON.stringify(state.seenObs)) {
    state.seenObs = v.seen;
    markShown(state, v.observations, t); // le stime aggiornate si segnano «dette» solo quando chiudi o rispondi
    save(state);
  }

  const sum = v.summary;
  const sc = currentScene(v);
  applyScene(sc);
  const evN = v.cards.filter((c) => c.type === 'event').length + (v.now?.block?.kind === 'event' ? 1 : 0);
  const prog = sum.total ? `${sum.done} di ${sum.total} fatte` : evN ? plural(evN, 'impegno', 'impegni') : 'giornata libera';
  $('#hero-time').textContent = `${v.header.time} · ${prog}`;
  renderHero(v);
  const g = v.header.greeting;
  const ht = $('#hero-title');
  if (ht.dataset.g !== g || animate) {
    ht.innerHTML = g.split(' ').map((w, i) => `<span style="animation-delay:${i * 90}ms">${esc(w)}</span>`).join('<br>');
    ht.dataset.g = g;
    if (animate) animateIn(ht, 1200);
  }

  // collage su due colonne (come Dot): in ordine di lettura sinistra, destra, sinistra…
  const cols = [[], []];
  let i = 1;
  const put = (html) => { cols[(i - 1) % 2].push(html); i++; };
  const rot = (id) => (+tilt(id) * 0.8).toFixed(1);

  // 0. bentornato: prima di tutto, a tutta larghezza
  const top = v.welcome ? `<div class="top-wide">${cardHtml({ ...v.welcome, type: 'welcome', r: -0.6 }, 0)}</div>` : '';

  // le carte della giornata; quelle concluse (fatte, o impegni già finiti) vanno nella pila in fondo
  const nowHM = fmtMin(nowMin());
  const concluded = (c) => c.type === 'task' ? !!c.done : c.type === 'event' && (v.past || (v.isToday && c.end <= nowHM));
  const doneCards = [], live = [], pauses = new Map();
  let pauseBefore = 0;
  for (const c of v.cards) {
    if (c.type === 'pause') { pauseBefore = c.minutes; continue; } // la pausa va sulla carta che segue
    if (concluded(c)) { doneCards.push(c); pauseBefore = 0; continue; }
    live.push(c); pauses.set(c, pauseBefore);
    pauseBefore = 0;
  }
  // lo stato decide quante carte si vedono e quale azione è quella primaria (genui.stateSpec)
  if (expandedDay && expandedDay !== v.day) expandedDay = null;
  const expanded = expandedDay === v.day;
  const spec = stateSpec(sc, { now: v.now, cards: live, isToday: v.isToday }, { expanded });
  const collapsedMore = expanded ? stateSpec(sc, { now: v.now, cards: live, isToday: v.isToday }).more : spec.more;

  // 1. «Adesso»: l'ancora, a tutta larghezza sotto la fascia fissa, con l'unica azione primaria
  let anchor = '';
  const a = v.now || (v.isToday && sc?.mood === 'empty' ? { title: 'Giornata libera', why: v.emptyText, mood: 'rest', block: null, action: null } : null);
  if (a) {
    const pr = spec.primary;
    const act = !pr ? '' : pr.type === 'add'
      ? `<button type="button" class="adv-go" data-adv="add"><i class="ic ic-plus" aria-hidden="true"></i><span>${esc(pr.label)}</span></button>`
      : `<button type="button" class="adv-go" data-adv="${esc(pr.type)}" data-id="${esc(pr.id)}">${pr.type === 'complete' ? ICON_CHECK : ICON_PLAY}<span>${esc(pr.label)}</span></button>`;
    const blk = a.block ? `<div class="pc-progress" role="progressbar" aria-valuenow="${a.block.pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(a.block.title)}"><i style="--w:${a.block.pct}%"></i></div><div class="pc-desc">${esc(a.block.title)} · fino alle ${a.block.until} · ${a.block.left} rimasti</div>` : '';
    const blkList = a.block?.checklist ? checklistHtml({ title: a.block.title, ownerId: a.block.ownerId, checklist: a.block.checklist }) : '';
    const nowId = a.block?.kind === 'rest' ? null : a.block?.itemId || a.block?.id || a.action?.id || null;
    const open = nowId ? ` role="button" tabindex="0" data-item="${esc(nowId)}"` : a.block?.kind === 'rest' ? ' role="button" tabindex="0" data-rest="1"' : '';
    anchor = `<div class="pc quote adv now-anchor mood-${esc(a.mood)}"${open} style="--r:-0.5deg;--i:0" aria-live="polite">
      <div class="pc-body"><div class="pc-quote">${esc(a.title)}</div>${a.why ? `<div class="pc-desc">${esc(a.why)}</div>` : ''}${blk}${blkList}${act}</div>
      <div class="pc-label">Adesso</div></div>`;
  }

  // la lavagna (vista predefinita): il box del giorno al centro, tutte le carte intorno
  if (boardMode()) {
    renderBoard(v, sc, { anchor, concluded, animate });
    $('#undo-btn').hidden = !canUndo();
    pushSnapshot(v, sc);
    glowSoon();
    return;
  }
  $('#app').classList.remove('board-mode');

  // 1b. la scena: i widget scelti per l'obiettivo che dà il tono (pipeline, conto alla rovescia…), dopo «Adesso»
  for (const w of sc?.widgets || []) put(sceneCardHtml(w, sc, i, rot(w.id)));

  // 2. osservazioni (massimo 2) come carte
  for (const o of v.observations) put(cardHtml({ ...o, type: 'obs', r: rot(o.id) }, i));

  // 3. le carte in vista
  for (const c of spec.visible) put(cardHtml({ ...c, pauseBefore: pauses.get(c) || 0, r: rot((c.type === 'missed' ? 'm' : c.type === 'unscheduled' ? 'u' : '') + (c.id || c.at)) }, i));

  const chev = '<svg class="mh-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  const handle = spec.more ? `<button type="button" class="more-handle" data-more="open" aria-expanded="false"><span>${esc(spec.more.label)}</span>${chev}</button>`
    : expanded && collapsedMore ? `<button type="button" class="more-handle open" data-more="close" aria-expanded="true"><span>Mostra meno</span>${chev}</button>` : '';
  const hint = v.emptyText && !doneCards.length && !(anchor && spec.state === 'empty') ? `<p class="empty-hint">${esc(v.emptyText)}</p>` : '';
  const grid = cols[0].length || cols[1].length ? `<div class="col">${cols[0].join('')}</div><div class="col">${cols[1].join('')}</div>` : '';
  const html = `${top}${anchor}${grid}${handle}${doneStackHtml(doneCards, v)}${hint}`;

  const col = $('#collage');
  if (opts.skipSame && !animate && html === lastDayHtml && col.childElementCount) { // l'orologio non ridisegna a vuoto
    $('#undo-btn').hidden = !canUndo();
    pushSnapshot(v, sc);
    return;
  }
  lastDayHtml = html;
  const before = animate || opts.flip === false ? null : flipCapture(col, FLIP_SEL);
  const had = col.querySelector('.done-stack .ds-n')?.textContent;
  col.innerHTML = html;
  flipPlay(col, FLIP_SEL, before);
  const stackEl = col.querySelector('.done-stack');
  if (before && stackEl && had !== stackEl.querySelector('.ds-n')?.textContent) bump(stackEl.querySelector('.ds-pile, .ds-head'), 1.05);
  fillImages(col);
  if (animate) animateIn(col, 300 + i * 70 + 800);
  $('#undo-btn').hidden = !canUndo();
  pushSnapshot(v, sc);
  glowSoon();
}

// ---------------------------------------------------------------- la lavagna (board.js)
// Il giorno come una lavagna a puntini: il box del giorno al centro (data + una pillola per carta),
// le carte intorno, la più vicina è la prima. Si sposta con un dito, si ingrandisce con due.
const boardMode = () => state.prefs.ui?.board !== false;
const BOARD_S = { min: 0.4, max: 1.6 };
// gli elementi con gli angoli continui (raggio da data-sq, altrimenti 48)
const SQ_SEL = '.bc, .bc-tile, .bc-panel, .day-box, .deck > i, .dk-card, .bw > .pc, #bfx-card, .bfx-date, #app.board-mode .mini-sum, #app.board-mode .reply-card';
let boardCardMap = new Map();
let bp = { x: 0, y: -24, s: 1 }, boardRects = {}, boardBox = null, boardBounds = null, boardFor = '', boardKeys = new Set(), boardPills = new Set(), lastBoardHtml = '';
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Le carte della lavagna, come le carte di un sistema che lavora per te: in alto la tessera nel colore del
// progetto, il titolo e quando, la spunta a destra. Le carte «ricche» (lunghe, con note, lista, foto o persone)
// hanno sotto una riga che spiega, gli allegati (progetto, lista, con chi) e, solo sulla prossima cosa da fare
// o su quella in corso, il pulsante per farla. Le fatte diventano conferme sottili.
// Angoli continui ovunque: raggio 48, smussatura 100% (squircle.js).
const INV_SAY = { attesa: 'in attesa di risposta', si: 'ha detto sì', no: 'non può', altro: 'propone un altro orario', spostata: 'spostata' };
function boardCardInfo(c) {
  const it = state.items.find((x) => x.id === (c.itemId || c.id)) || null;
  const inv = it ? invites().filter((x) => x.itemId === it.id).slice(0, 1)[0] || null : null;
  const notes = String(it?.notes || '').trim().split('\n')[0].slice(0, 140);
  return { it, inv, notes };
}
function boardCardHtml(c, i, gone, rich, { next = false, live = null } = {}) {
  const { hex, ink } = boardColor(c);
  const isTask = c.type === 'task', isEvent = c.type === 'event', done = !!c.done;
  const { inv, notes } = boardCardInfo(c);
  const waiting = inviteWaiting(c.itemId || c.id);
  const isLive = !!live && !done;
  const span = isEvent ? `${c.start}–${c.end}` : `${c.start} · ${durLabel(c.minutes)}`;
  const sub = done ? `Fatto alle ${c.doneAt}` : isLive ? `In corso · fino alle ${live.until}` : waiting ? `${span} · in attesa` : span;
  const kind = isEvent ? (c.recurring ? 'Impegno ricorrente' : 'Impegno fisso') : 'Attività';
  const when = done ? `fatta alle ${c.doneAt}` : isEvent ? `dalle ${c.start} alle ${c.end}` : `alle ${c.start}, ${durLabel(c.minutes)}`;
  const name = `${kind}: ${c.title}, ${when}${isLive ? ', in corso' : ''}${waiting ? ', in attesa di risposta' : ''}${c.project ? ', ' + c.project.name : ''}`;
  const cls = ['bc', 'ink-' + ink, rich ? 'rich' : 'compact', done ? 'done' : '', gone && !done ? 'gone' : '', waiting ? 'waiting' : '', isLive ? 'live' : '', next ? 'next' : '', changedIds.has(c.itemId) ? 'flash' : ''].filter(Boolean).join(' ');
  const check = isTask ? `<button type="button" class="bc-check" data-check="${esc(c.id)}" aria-label="${done ? 'Riapri' : 'Segna come fatta'}: ${esc(c.title)}" aria-pressed="${done}"><i>${ICON_CHECK}</i></button>` : '';
  const tile = `<span class="bc-tile" data-sq="15" aria-hidden="true">${esc(initials(c.project?.name || c.title))}</span>`;
  const head = `<div class="bc-head">${tile}<span class="bc-txt"><b class="bc-title">${c.important ? '<i class="imp" title="Importante"></i>' : ''}${esc(c.title)}</b><span class="bc-meta"><span>${esc(sub)}</span></span></span>${check}</div>`;
  if (!rich) return `<div class="${cls}" role="button" tabindex="0" data-item="${esc(c.id)}" style="--bc:${hex};--i:${i}" aria-label="${esc(name)}">${head}</div>`;
  // la riga che spiega: le note, o a che punto è la proposta
  const desc = waiting ? `Hai proposto ${inv?.to ? `a ${inv.to}` : 'questo impegno'}. Aspetti la risposta.` : notes;
  // gli allegati: al massimo due, nell'ordine progetto, lista, con chi
  const att = [];
  if (c.project) att.push(`<span class="bc-chip"><i class="bc-dot" style="background:${safeColor(c.project.color) || hex}" aria-hidden="true"></i><span><b>${esc(c.project.name)}</b><small>Progetto</small></span></span>`);
  if (c.checklist?.length) att.push(`<span class="bc-chip"><i class="bc-dot list" aria-hidden="true">${ICON_CHECK}</i><span><b>Lista</b><small>${c.checklist.filter((x) => x.done).length} di ${c.checklist.length}</small></span></span>`);
  if (inv) { const who = inv.role === 'inviata' ? inv.to || 'Proposta' : inv.from || 'Un contatto'; att.push(`<span class="bc-chip"><i class="bc-av" aria-hidden="true">${esc(initials(who))}</i><span><b>${esc(who)}</b><small>${esc(inv.role === 'inviata' ? INV_SAY[inv.status] || '' : 'te l\'ha proposta')}</small></span></span>`); }
  // in corso: quanto ne è passato
  let bar = '';
  if (isLive) {
    const s0 = parseHM(c.start), e0 = isEvent ? parseHM(c.end) : s0 + (Number(c.minutes) || 30);
    const pct = Math.max(2, Math.min(100, Math.round(((nowMin() - s0) / Math.max(1, e0 - s0)) * 100)));
    bar = `<div class="bc-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${pct}% passato"><i style="width:${pct}%"></i></div>`;
  }
  // il pulsante: solo sulla prossima cosa o su quella in corso
  const act = done ? null : isLive ? (isTask ? ['complete', 'Fatto'] : null) : next ? ['start', 'Inizia'] : null;
  return `<div class="${cls}" role="button" tabindex="0" data-item="${esc(c.id)}" style="--bc:${hex};--i:${i}" aria-label="${esc(name)}">${head}
    ${c.image ? `<div class="bc-panel" data-sq="36">${imgTag(c.image)}</div>` : ''}
    ${desc ? `<p class="bc-desc">${esc(desc)}</p>` : ''}${bar}
    ${att.length ? `<div class="bc-att">${att.slice(0, 2).join('')}</div>` : ''}
    ${act ? `<button type="button" class="bc-act" data-cact="${act[0]}" data-id="${esc(c.itemId || c.id)}">${act[1]}<span class="sr-only">: ${esc(c.title)}</span></button>` : ''}
  </div>`;
}

// Le carte che sposti a mano restano dove le metti, giorno per giorno. È solo aspetto della pagina:
// sta in un posto a parte del telefono (non nei tuoi dati, non nella sincronizzazione) e dopo due settimane si dimentica.
const PINS_KEY = 'tempo.board.v1';
function readPins() { try { const o = JSON.parse(localStorage.getItem(PINS_KEY) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } }
function pinsFor(day) {
  const d = readPins()[day], out = {};
  if (d && typeof d === 'object') for (const [k, p] of Object.entries(d)) if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) out[k] = { x: p.x, y: p.y };
  return out;
}
function savePin(day, key, p) {
  const all = readPins();
  all[day] = { ...(all[day] && typeof all[day] === 'object' ? all[day] : {}) };
  if (p) all[day][key] = { x: Math.round(p.x), y: Math.round(p.y) }; else delete all[day][key];
  const cut = addDays(today(), -14);
  for (const d of Object.keys(all)) if (d < cut || !Object.keys(all[d] || {}).length) delete all[d];
  try { localStorage.setItem(PINS_KEY, JSON.stringify(all)); } catch { /* spazio pieno: resta per questa volta */ }
}

// Il mazzo di un progetto: due tessere inclinate nel colore del progetto, l'ora e la spunta della prossima,
// sotto la nota con le iniziali, il progetto e il titolo. Un tocco lo apre: le carte si spargono sulla lavagna.
let openDecks = new Set();
function deckHtml(d, i) {
  // il mazzo come una pila di carte: in cima la prossima (tessera del progetto, titolo, quando), sotto si vedono le altre
  const next = d.cards[0];
  const { hex, ink } = boardColor(next);
  const col = safeColor(d.project.color) || hex;
  const check = next.type === 'task' ? `<button type="button" class="bc-check" data-check="${esc(next.id)}" aria-label="Segna come fatta: ${esc(next.title)}" aria-pressed="false"><i>${ICON_CHECK}</i></button>` : '';
  const label = `${d.project.name}: ${d.cards.length} carte, la prossima è ${next.title} alle ${next.start}. Apri il mazzo`;
  return `<div class="deck" role="button" tabindex="0" data-deck="${esc(d.id)}" style="--dc:${col};--bc:${col};--i:${i}" aria-label="${esc(label)}">
    <i class="dk-l2" data-sq="44" aria-hidden="true"></i><i class="dk-l1" data-sq="46" aria-hidden="true"></i>
    <div class="dk-card ink-${ink}" data-sq="48"><span class="bc-tile" data-sq="15" aria-hidden="true">${esc(initials(d.project.name))}</span><span class="bc-txt"><b class="bc-title">${esc(next.title)}</b><span class="bc-meta">${esc(next.start || '')} · ${esc(d.project.name)}</span></span>${check}<span class="dk-n" aria-hidden="true">${d.cards.length}</span></div>
  </div>`;
}

/** «2 di 7 fatte»: conta le attività (gli impegni fissi non si «fanno»), come il riepilogo della barra. */
function tasksDone(v) {
  const t = v.cards.filter((c) => c.type === 'task');
  return t.length ? `${t.filter((c) => c.done).length} di ${t.length} fatte` : 'niente da fare';
}
function dayBoxHtml(b, v, fresh, enter, live, next = null) {
  const pills = b.pills.map((p, j) => `<button type="button" class="db-pill${p.done ? ' done' : ''}${live && p.key === live.key ? ' cur' : ''}${fresh.has(p.key) ? ' new' : ''}" data-pill="${esc(p.key)}" style="--pc:${p.color};--j:${j}" aria-label="${esc(`${p.title}${p.done ? ', fatta' : ''}${live && p.key === live.key ? ', in corso' : ''}: mostrala sulla lavagna`)}"></button>`).join('');
  const what = b.total ? `${b.done} di ${b.total} fatte` : 'niente in programma';
  const pct = b.total ? Math.round((b.done / b.total) * 100) : 0;
  // con un'attività in corso il box diventa la sua «attività dal vivo»: la pillola scende, il box prende il colore, compare l'arco
  const gauge = live ? `<div class="db-glow" aria-hidden="true"></div>
    <div class="db-live" role="group" aria-label="${esc(`${pct}% delle carte di oggi fatte. In corso: ${live.title}, fino alle ${live.until}`)}">
      <svg class="db-gauge" viewBox="0 0 200 140" aria-hidden="true">${gaugeSegments(pct).map((g) => `<path class="g-tr" d="${g.d}"/>${g.dFill ? `<path class="g-on" d="${g.dFill}"/>` : ''}`).join('')}</svg>
      <div class="db-pct" aria-hidden="true"><b>${pct}%</b><small>carte di oggi</small><small class="db-now">${esc(live.title)} · fino alle ${esc(live.until)}</small></div>
    </div>` : '';
  return `<div class="dbx" data-k="boxw"><div class="day-box${b.pills.length > 8 ? ' many' : ''}${enter ? ' in' : ''}${live ? ' live' : ''}" data-k="box"${live ? ` style="--lc:${live.color}" data-step="${live.key === livePlayed ? liveStep : -1}"` : ''}>
    ${gauge}<button type="button" class="db-date" data-box="1" aria-label="${esc(`${b.n} ${b.month}, ${what}. Apri il calendario`)}"><b class="db-n">${b.n}</b><span class="db-m">${esc(b.month)}</span></button>
    ${pills ? `<div class="db-pills" role="group" aria-label="Le carte di oggi">${pills}</div>` : ''}
    <div class="db-sum" aria-hidden="true">${esc(tasksDone(v))}</div>${next ? `<div class="db-sum">Poi ${esc(next.title)} alle ${esc(next.start)}</div>` : ''}
  </div></div>`;
}

/** L'attività in corso per il box (solo oggi, non le pause): chiave, colore, titolo, fino a quando. */
function liveOf(v) {
  const b = v.isToday ? v.now?.block : null;
  if (!b || b.kind === 'rest') return null;
  const it = state.items.find((x) => x.id === (b.itemId || b.id));
  const pr = it?.project ? projectOf(state, it.project) : null;
  return { key: String(b.id), itemId: it?.id || b.itemId || b.id, title: b.title, until: b.until, color: boardColor({ itemId: it?.id || b.id, id: b.id, title: b.title, color: it?.color || null, project: pr ? { color: pr.color } : null }).hex };
}

// la sequenza del box (box piccolo → frame 13 → 19): ogni passo è una classe; la si gioca una volta per attività in corso
const LIVE_STEPS = [0, 760, 1150, 1600, 2050, 2450, 2850]; // 0: il box cresce (0,74 s), poi la sequenza dei frame 14-19
let livePlayed = '', liveStep = 6, liveTimers = [];
function playLive(key) {
  const set = (n) => { liveStep = n; const el = $('#board .day-box.live'); if (el) el.dataset.step = String(n); };
  if (key === livePlayed) { set(liveStep); return; }
  livePlayed = key;
  liveTimers.forEach(clearTimeout);
  if (reduceMotion()) { set(6); return; }
  set(-1); // prima il box piccolo di sempre, poi si allarga (frame 13)
  liveTimers = LIVE_STEPS.map((ms, i) => setTimeout(() => set(i), ms + 60));
}

function renderBoard(v, sc, { anchor, concluded, animate }) {
  const app = $('#app'), col = $('#collage');
  const first = !app.classList.contains('board-mode');
  app.classList.add('board-mode');
  lastDayHtml = ''; // tornando alle colonne si ridisegna
  if (boardFor !== v.day) { boardFor = v.day; bp = { x: 0, y: homeY(), s: bp.s }; boardKeys = new Set(); boardPills = new Set(); boardRects = {}; boardBox = null; openDecks = new Set(); animate = true; }

  // le voci della lavagna, nell'ordine in cui si avvicinano al centro
  const entries = [];
  if (v.welcome) entries.push({ key: 'welcome', w: 280, html: cardHtml({ ...v.welcome, type: 'welcome', r: 0 }, 0) });
  if (anchor) entries.push({ key: 'now', w: 270, html: anchor });
  for (const w of sc?.widgets || []) entries.push({ key: 'w:' + w.id, w: 230, html: sceneCardHtml(w, sc, entries.length, 0) });
  for (const o of v.observations) entries.push({ key: 'o:' + o.id, w: 240, html: cardHtml({ ...o, type: 'obs', r: 0 }, entries.length) });
  // vicino al box quello che resta da fare; le concluse più in là (le pillole restano in ordine di orario)
  // ogni carta si mette accanto a quella che la precede nella giornata (near): un percorso intorno al box;
  // le carte da fare di uno stesso progetto stanno in un mazzo finché non lo apri
  const decks = new Map();
  for (const d of decksOf(v.cards, concluded)) if (!openDecks.has(d.id)) for (const c of d.cards) decks.set(c.id, d);
  const onBoard = [], later = [], dealt = new Set();
  let prevKey = null;
  const live = liveOf(v);
  // la prossima cosa da fare (da adesso in poi, non conclusa): solo lei ha il pulsante «Inizia»
  const nowHM0 = fmtMin(nowMin());
  const nextCard = v.isToday ? v.cards.find((c) => (c.type === 'task' || c.type === 'event') && !c.done && !concluded(c) && (!live || (c.itemId || c.id) !== live.itemId) && (c.end || c.start || '') >= nowHM0) : null;
  for (const c of v.cards) {
    if (c.type === 'pause') continue;
    if (c.type === 'task' || c.type === 'event') {
      onBoard.push(c);
      const d = decks.get(c.id);
      if (d) {
        if (!dealt.has(d.id)) { dealt.add(d.id); entries.push({ key: 'deck:' + d.id, near: prevKey, w: 232, h: 136, html: deckHtml(d, entries.length) }); prevKey = 'deck:' + d.id; }
        continue;
      }
      const gone = concluded(c);
      const isLive = !!live && (c.itemId || c.id) === live.itemId;
      const { notes, inv } = boardCardInfo(c);
      const sz = cardSize({ ...c, gone });
      // ricca: lunga, con foto, note, lista o persone, oppure la prossima / quella in corso; l'altezza la decide il contenuto
      const rich = !c.done && (sz.panel || !!notes || !!c.checklist?.length || !!inv || isLive || c === nextCard);
      (gone ? later : entries).push({ key: c.id, gone, near: prevKey, w: sz.w, h: rich ? 0 : sz.h, html: boardCardHtml(c, entries.length + later.length, gone, rich, { next: c === nextCard, live: isLive ? live : null }) });
      prevKey = c.id;
    } else entries.push({ key: (c.type === 'missed' ? 'm:' : c.type === 'unscheduled' ? 'u:' : 'x:') + (c.id || c.at || c.a), w: 230, html: cardHtml({ ...c, r: 0 }, entries.length) });
  }
  entries.push(...later);
  if (!entries.length && v.emptyText) entries.push({ key: 'empty', w: 230, html: `<div class="pc note-card"><div class="pc-body"><div class="pc-desc">${esc(v.emptyText)}</div></div></div>` });

  boardCardMap = new Map(onBoard.map((c) => [String(c.id), c]));
  const cd = $('#crumb-day'); if (cd) cd.textContent = dateOf(v.day).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  const box = dayBox(v.day, onBoard);
  if (live && !box.pills.some((p) => p.key === live.key)) { // al suo posto nell'ordine della giornata
    const nowHM = fmtMin(nowMin()), at = onBoard.findIndex((c) => (c.start || '') > nowHM);
    box.pills.splice(at < 0 ? box.pills.length : onBoard.slice(0, at).filter((c) => c.type === 'task' || c.type === 'event').length, 0, { key: live.key, color: live.color, done: false, title: live.title });
    box.total++;
  } // l'attività in corso ha sempre la sua pillola
  const freshPills = new Set(boardPills.size ? box.pills.map((p) => p.key).filter((k) => !boardPills.has(k)) : []);
  const html = `<div class="board" id="board" aria-label="${esc(`Lavagna del ${box.n} ${box.month}`)}"><div class="board-plane" id="board-plane">${dayBoxHtml(box, v, freshPills, animate, live, nextCard)}${entries.map((e) => `<div class="bw${e.h ? ' sz' : ''}${animate || (boardKeys.size && !boardKeys.has(e.key)) ? ' in' : ''}" data-k="${esc(e.key)}" style="width:${e.w}px;${e.h ? `height:${e.h}px;` : ''}--i:${entries.indexOf(e)}">${e.html}</div>`).join('')}</div></div>`;
  if (!animate && !first && html === lastBoardHtml && col.querySelector('#board')) return;
  lastBoardHtml = html;
  col.innerHTML = html;
  fillImages(col);
  boardKeys = new Set(entries.map((e) => e.key));
  boardPills = new Set(box.pills.map((p) => p.key));

  // misura, disponi, posiziona
  const board = $('#board');
  const vw = board.clientWidth || innerWidth, vh = board.clientHeight || innerHeight;
  const boxEl = col.querySelector('.day-box');
  // la misura del box è quella finale, anche mentre sta ancora crescendo
  const step = boxEl.dataset.step;
  boxEl.style.transition = 'none'; delete boxEl.dataset.step;
  const bsz = { w: boxEl.offsetWidth || 223, h: boxEl.offsetHeight || 201 };
  if (step != null) boxEl.dataset.step = step;
  void boxEl.offsetWidth; boxEl.style.transition = '';
  const byKey = new Map(entries.map((e) => [e.key, e]));
  const items = [...col.querySelectorAll('.bw')].map((el) => { const e = byKey.get(el.dataset.k) || {}; return { key: el.dataset.k, el, w: el.offsetWidth, h: el.offsetHeight, near: e.near, gone: !!e.gone }; });
  // le carte che c'erano restano al loro posto, salvo quelle appena concluse o riaperte (cambiano zona)
  const prev = {};
  for (const it of items) { const p = boardRects[it.key]; if (p && p.gone === it.gone) prev[it.key] = p; }
  const area = visibleArea(board);
  const { rects, box: br, bounds } = layoutBoard(items, { box: bsz, gap: 32, /* carte che galleggiano, con aria intorno */ prev, pinned: pinsFor(v.day), prevBox: boardBox, aspect: area.w < 520 ? 0.22 /* telefono: una colonna da scorrere, carte intere */ : Math.min(2, Math.max(0.45, area.w / Math.max(1, area.h))) });
  boxEl.parentElement.style.left = `${br.x + br.w / 2}px`; boxEl.parentElement.style.top = `${br.y + br.h / 2}px`; // il box si posiziona dal centro: cresce e cala restando lì
  boardBox = { w: bsz.w, h: bsz.h };
  const moved = [];
  for (const it of items) {
    const r = rects[it.key], old = boardRects[it.key];
    it.el.style.left = `${r.x}px`; it.el.style.top = `${r.y}px`;
    if (old && !animate && (old.x !== r.x || old.y !== r.y || old.w !== r.w || old.h !== r.h)) moved.push([it.el, old.x + old.w / 2 - (r.x + r.w / 2), old.y + old.h / 2 - (r.y + r.h / 2), old.w / r.w, old.h / r.h]);
  }
  // FLIP: chi cambia posto ci scivola, con la molla di sistema
  if (moved.length && !reduceMotion()) {
    for (const [el, dx, dy, sx, sy] of moved) { el.classList.remove('in'); el.style.transform = `translate(${dx}px, ${dy}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`; }
    void board.offsetWidth;
    // come nel disegno: prima le vicine al box, poi le altre (ritardo per distanza dal centro)
    for (const [el] of moved) {
      const d = Math.hypot(parseFloat(el.style.left) + el.offsetWidth / 2, parseFloat(el.style.top) + el.offsetHeight / 2);
      el.style.transitionDelay = `${Math.min(420, 160 + Math.round(d / 4))}ms`; // a metà della crescita del box
      el.classList.add('flip'); el.style.transform = '';
      setTimeout(() => { el.classList.remove('flip'); el.style.transitionDelay = ''; }, 1100);
    }
  }
  boardRects = Object.fromEntries(items.map((it) => [it.key, { ...rects[it.key], gone: it.gone }]));
  boardBounds = bounds;
  applyPan();
  if (live) playLive(live.key); else livePlayed = '';
}

/** Ridispone la lavagna (dopo che hai spostato una carta) senza cambiare il resto della pagina. */
function relayoutBoard() { lastBoardHtml = ''; renderDayView(false); }

/** La parte della lavagna che si vede davvero: tra i pulsanti in alto e la barra in basso. */
function visibleArea(board = $('#board')) {
  const b = board?.getBoundingClientRect() || { top: 0, bottom: innerHeight, width: innerWidth, height: innerHeight };
  const top = Math.max(b.top, $('.topbar')?.getBoundingClientRect().bottom || b.top);
  const bar = (document.querySelector('#app.board-mode:not(.bar-open)') ? $('#tabbar') : $('#composer'))?.getBoundingClientRect();
  const bottom = bar && bar.top > b.top ? Math.min(b.bottom, bar.top) : b.bottom;
  return { w: b.width, h: Math.max(100, bottom - top), top: top - b.top, bottom: b.bottom - bottom };
}
/** Dove sta il box a riposo: al centro della parte visibile, non dello schermo. */
function homeY() { const a = visibleArea(); return (a.top - a.bottom) / 2; }

/** Applica spostamento e zoom; i puntini dello sfondo seguono la lavagna. */
function applyPan(smooth = false) {
  const board = $('#board'), plane = $('#board-plane');
  if (!board || !plane) return;
  const view = { w: board.clientWidth, h: board.clientHeight };
  if (boardBounds) bp = clampPan(bp, boardBounds, view);
  plane.style.transition = smooth && !reduceMotion() ? 'transform .5s cubic-bezier(.22,1,.36,1)' : '';
  plane.style.transform = `translate(${(view.w / 2 + bp.x).toFixed(1)}px, ${(view.h / 2 + bp.y).toFixed(1)}px) scale(${bp.s.toFixed(3)})`;
  const g = 22 * bp.s;
  board.style.backgroundSize = `${g}px ${g}px`;
  board.style.backgroundPosition = `${(view.w / 2 + bp.x) % g}px ${(view.h / 2 + bp.y) % g}px`;
  $('#board-home').hidden = Math.hypot(bp.x, bp.y - homeY()) < 160 && Math.abs(bp.s - 1) < 0.05;
  // da lontano la lavagna diventa una mappa: compaiono le briciole per tornare al giorno o al calendario
  const far = bp.s < 0.8;
  $('#app').classList.toggle('board-far', far);
  $('#crumbs').hidden = !far;
}

// ---- il focus: tocchi una carta, lei viene avanti più grande e tutto il resto si sfoca.
// Dentro: quando, il progetto, con chi (se l'hai proposta a qualcuno), la lista e le note; in fondo le azioni,
// tutte quelle di sempre (quickOp, startFocusFor, il foglio): il focus è solo un modo di guardare.
let bfxFrom = null, bfxId = null;
function boardFocusHtml(c) {
  const it = state.items.find((x) => x.id === (c.itemId || c.id));
  const { hex, ink } = boardColor(c);
  const isTask = c.type === 'task', isEvent = c.type === 'event', done = !!c.done;
  const [, mm, dd] = String(boardFor || today()).split('-').map(Number);
  const mon = ['GEN', 'FEB', 'MAR', 'APR', 'MAG', 'GIU', 'LUG', 'AGO', 'SET', 'OTT', 'NOV', 'DIC'][(mm || 1) - 1];
  const when = done ? `Fatta alle ${c.doneAt}` : isEvent ? `${c.start} – ${c.end}` : `${c.start} · ${durLabel(c.minutes)}`;
  const rows = [];
  if (c.project) rows.push(`<li><i class="bfx-dot" style="background:${safeColor(c.project.color) || hex}" aria-hidden="true"></i><span>${esc(c.project.name)}</span><small>Progetto</small></li>`);
  rows.push(`<li><i class="bfx-dot bfx-ring" aria-hidden="true"></i><span>${isEvent ? (c.recurring ? 'Impegno ricorrente' : 'Impegno fisso') : 'Attività'}</span><small>${esc(isEvent ? `fino alle ${c.end}` : durLabel(c.minutes))}</small></li>`);
  for (const r of invites().filter((x) => x.itemId && x.itemId === it?.id).slice(0, 3)) {
    const who = r.role === 'inviata' ? (r.to || 'Proposta mandata') : (r.from || 'Da un contatto');
    rows.push(`<li><span class="bfx-av" aria-hidden="true">${esc(initials(who))}</span><span>${esc(who)}</span><small>${esc(r.role === 'inviata' ? INV_SAY[r.status] || '' : 'te l\'ha proposta')}</small></li>`);
  }
  const list = (c.checklist || []).slice(0, 6).map((x) => `<li class="${x.done ? 'on' : ''}"><i aria-hidden="true">${x.done ? ICON_CHECK : ''}</i><span>${esc(x.text || x.title || '')}</span></li>`).join('');
  const notes = String(it?.notes || '').trim();
  const primary = isTask ? (done ? ['reopen', 'Riapri'] : ['complete', 'Segna come fatta']) : ['start', 'Inizia adesso'];
  const extra = [['edit', 'Modifica']];
  if (isTask && !done) extra.push(['start', 'Inizia']);
  if (!done) extra.push(['tomorrow', 'Domani']);
  return `<div class="bfx-head">
      <span class="bfx-date ink-${ink}" data-sq="16" style="--bc:${hex}" aria-hidden="true"><small>${mon}</small><b>${dd || ''}</b></span>
      <span class="bfx-tt"><b id="bfx-title">${esc(c.title)}</b><span>${esc(when)}</span></span>
      <button type="button" class="bfx-x" data-bfx="close" aria-label="Chiudi"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    </div>
    <ul class="bfx-rows">${rows.join('')}</ul>
    ${list ? `<ul class="bfx-list" aria-label="La lista">${list}</ul>` : ''}
    ${notes ? `<p class="bfx-notes">${esc(notes)}</p>` : ''}
    <div class="bfx-more">${extra.filter(([k]) => k !== primary[0]).map(([k, l]) => `<button type="button" class="bfx-chip" data-bfx="${k}">${l}</button>`).join('')}</div>
    <button type="button" class="bfx-go" data-bfx="${primary[0]}">${primary[1]}</button>`;
}
function openBoardFocus(id, fromEl) {
  const c = boardCardMap.get(String(id));
  if (!c) { openSheet(id); return; }
  bfxId = String(id);
  bfxFrom = fromEl || null;
  const wrap = $('#bfx'), card = $('#bfx-card');
  card.innerHTML = boardFocusHtml(c);
  wrap.hidden = false;
  $('#app').classList.add('bfx-open');
  fromEl?.closest('.bw')?.classList.add('bfx-src');
  // la carta parte da dove era sulla lavagna e arriva al centro (FLIP)
  if (fromEl && !reduceMotion()) {
    const a = fromEl.getBoundingClientRect(), b = card.getBoundingClientRect();
    const sx = a.width / b.width, sy = a.height / b.height;
    card.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${sx}, ${sy})`, opacity: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 520, easing: 'cubic-bezier(.2, .9, .25, 1.05)', transformOrigin: '0 0' });
  }
  requestAnimationFrame(() => wrap.classList.add('on'));
  setTimeout(() => card.querySelector('.bfx-go')?.focus({ preventScroll: true }), 60);
}
function closeBoardFocus(restore = true) {
  const wrap = $('#bfx');
  if (!wrap || wrap.hidden) return false;
  wrap.classList.remove('on');
  $('#app').classList.remove('bfx-open');
  document.querySelectorAll('.bfx-src').forEach((e) => e.classList.remove('bfx-src'));
  const from = bfxFrom; bfxFrom = null; bfxId = null;
  setTimeout(() => { if (!wrap.classList.contains('on')) wrap.hidden = true; }, reduceMotion() ? 0 : 260);
  if (restore && from?.isConnected) from.focus({ preventScroll: true });
  return true;
}
function bindBoardFocus() {
  const wrap = $('#bfx');
  wrap.addEventListener('click', (e) => {
    const b = e.target.closest('[data-bfx]');
    if (!b && e.target.closest('#bfx-card')) return;
    const id = bfxId, act = b?.dataset.bfx || 'close';
    const it = id && state.items.find((x) => x.id === id);
    if (act === 'close' || !it) { closeBoardFocus(); return; }
    closeBoardFocus(act === 'edit');
    if (act === 'edit') openSheet(id);
    else if (act === 'start') startFocusFor(id);
    else if (act === 'tomorrow') quickOp('move', id, { date: addDays(selDay, 1) });
    else quickOp(act, id); // complete | reopen
  });
  // dentro il focus il tab gira tra i suoi pulsanti
  wrap.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const f = [...$('#bfx-card').querySelectorAll('button')];
    if (!f.length) return;
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f.at(-1).focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
  });
}

/** Porta una voce della lavagna al centro dello schermo. */
function panTo(el) {
  if (!el) return;
  const box = el.classList.contains('day-box'); // il box è posizionato dal suo centro (dal suo contenitore)
  const at = box ? el.parentElement : el;
  const x = parseFloat(at.style.left) + (box ? 0 : el.offsetWidth / 2), y = parseFloat(at.style.top) + (box ? 0 : el.offsetHeight / 2);
  bp = { ...bp, x: -x * bp.s, y: -y * bp.s + homeY() };
  applyPan(true);
}

function bindBoard() {
  const col = $('#collage');
  const pts = new Map();
  let g = null, moved = false, raf = 0;
  const on = () => mode === 'day' && boardMode() && $('#board');
  const zoomAt = (s, mx, my, base = bp) => {
    const r = $('#board').getBoundingClientRect();
    const cx = mx - r.left - r.width / 2, cy = my - r.top - r.height / 2;
    const ns = Math.min(BOARD_S.max, Math.max(BOARD_S.min, s));
    bp = { s: ns, x: cx - ((cx - base.x) * ns) / base.s, y: cy - ((cy - base.y) * ns) / base.s };
    applyPan();
  };
  col.addEventListener('pointerdown', (e) => {
    if (!on() || composing || (e.pointerType === 'mouse' && e.button !== 0)) return;
    cancelAnimationFrame(raf);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) {
      g = { x0: e.clientX, y0: e.clientY, px: bp.x, py: bp.y, pan: false, lx: e.clientX, ly: e.clientY, lt: performance.now(), vx: 0, vy: 0 }; moved = false;
      // tieni premuto una carta: si stacca e la sposti dove vuoi
      const w = e.target.closest('.bw'), pid = e.pointerId;
      if (w && w.dataset.k && !e.target.closest('button, a, input, textarea, select')) {
        g.hold = setTimeout(() => {
          if (!g || g.pan || g.pinch) return;
          g.drag = { el: w, x: parseFloat(w.style.left) || 0, y: parseFloat(w.style.top) || 0 };
          moved = true; w.classList.add('lifted'); col.classList.add('moving');
          try { col.setPointerCapture(pid); } catch { /* il dito si è già alzato */ } // anche passando sopra la barra in basso
          try { navigator.vibrate?.(8); } catch { /* niente vibrazione */ }
        }, 280);
      }
    }
    else if (pts.size === 2) {
      clearTimeout(g?.hold);
      if (g?.drag) dropCard(g.drag, false);
      const [a, b] = [...pts.values()];
      g = { pinch: true, d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, base: { ...bp }, want: bp.s };
      moved = true;
    }
  });
  col.addEventListener('pointermove', (e) => {
    if (!g || !pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (dragging()) return; // una carta sollevata si muove da sola
    if (g.pinch) {
      if (pts.size < 2) return;
      const [a, b] = [...pts.values()];
      g.want = g.base.s * (Math.hypot(a.x - b.x, a.y - b.y) / g.d0);
      zoomAt(g.want, (a.x + b.x) / 2, (a.y + b.y) / 2, g.base);
      return;
    }
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    if (g.drag) { g.drag.el.style.left = `${g.drag.x + dx / bp.s}px`; g.drag.el.style.top = `${g.drag.y + dy / bp.s}px`; return; }
    if (!g.pan && Math.hypot(dx, dy) > 8) { clearTimeout(g.hold); g.pan = true; moved = true; col.classList.add('panning'); }
    if (!g.pan) return;
    const now = performance.now(), dt = Math.max(1, now - g.lt);
    g.vx = g.vx * 0.7 + ((e.clientX - g.lx) / dt) * 0.3; g.vy = g.vy * 0.7 + ((e.clientY - g.ly) / dt) * 0.3;
    g.lx = e.clientX; g.ly = e.clientY; g.lt = now;
    bp = { ...bp, x: g.px + dx, y: g.py + dy };
    applyPan();
  });
  // la carta lasciata resta lì; le altre si scansano se serve
  const dropCard = (d, keep = true) => {
    d.el.classList.remove('lifted'); col.classList.remove('moving');
    const k = d.el.dataset.k, old = boardRects[k];
    const x = parseFloat(d.el.style.left), y = parseFloat(d.el.style.top);
    if (!keep || !old || !Number.isFinite(x) || !Number.isFinite(y)) { if (old) { d.el.style.left = `${old.x}px`; d.el.style.top = `${old.y}px`; } return; }
    if (Math.hypot(x - old.x, y - old.y) < 4) return;
    savePin(boardFor, k, { x, y });
    boardRects[k] = { ...old, x: Math.round(x), y: Math.round(y) };
    relayoutBoard();
  };
  const up = (e) => {
    if (!pts.delete(e.pointerId) || !g) return;
    clearTimeout(g.hold);
    if (g.drag) { const d = g.drag; g = null; pts.clear(); dropCard(d, e.type === 'pointerup'); return; }
    if (g.pinch) {
      if (pts.size === 1) { const [p] = [...pts.values()]; const want = g.want; g = { x0: p.x, y0: p.y, px: bp.x, py: bp.y, pan: true, lx: p.x, ly: p.y, lt: performance.now(), vx: 0, vy: 0, want }; return; }
      if (g.want < BOARD_S.min * 0.8) openOverview(); // stringendo oltre il minimo si passa al calendario
      g = null;
      return;
    }
    if (pts.size) return;
    col.classList.remove('panning');
    if (g.pan && !reduceMotion() && performance.now() - g.lt < 80) { // un po' di inerzia
      let vx = g.vx * 16, vy = g.vy * 16;
      const step = () => { vx *= 0.92; vy *= 0.92; bp = { ...bp, x: bp.x + vx, y: bp.y + vy }; applyPan(); if (Math.hypot(vx, vy) > 0.4) raf = requestAnimationFrame(step); };
      raf = requestAnimationFrame(step);
    }
    g = null;
  };
  col.addEventListener('pointerup', up);
  col.addEventListener('pointercancel', up);
  // dopo uno spostamento il dito che si alza non apre la carta
  col.addEventListener('click', (e) => { if (moved && on()) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
  col.addEventListener('wheel', (e) => {
    if (!on()) return;
    e.preventDefault();
    if (e.ctrlKey) zoomAt(bp.s * Math.exp(-e.deltaY / 200), e.clientX, e.clientY);
    else { bp = { ...bp, x: bp.x - e.deltaX, y: bp.y - e.deltaY }; applyPan(); }
  }, { passive: false });
  // da tastiera: Alt + frecce sposta la carta che ha il focus, come trascinarla
  col.addEventListener('keydown', (e) => {
    if (!on() || !e.altKey || !e.key.startsWith('Arrow')) return;
    const w = e.target.closest('.bw'), old = w && boardRects[w.dataset.k];
    if (!old) return;
    e.preventDefault();
    const st = 24, x = old.x + (e.key === 'ArrowLeft' ? -st : e.key === 'ArrowRight' ? st : 0), y = old.y + (e.key === 'ArrowUp' ? -st : e.key === 'ArrowDown' ? st : 0);
    const k = w.dataset.k;
    savePin(boardFor, k, { x, y });
    boardRects[k] = { ...old, x, y };
    relayoutBoard();
    requestAnimationFrame(() => col.querySelector(`.bw[data-k="${CSS.escape(k)}"] [tabindex="0"], .bw[data-k="${CSS.escape(k)}"] [role="button"]`)?.focus({ preventScroll: true }));
  });
  // da tastiera: la carta che prende il focus viene in vista
  col.addEventListener('focusin', (e) => {
    if (!on() || moved) return;
    const w = e.target.closest('.bw, .day-box');
    if (!w) return;
    const r = w.getBoundingClientRect(), vb = $('#board').getBoundingClientRect();
    if (r.left < vb.left + 8 || r.right > vb.right - 8 || r.top < vb.top + 70 || r.bottom > vb.bottom - 110) panTo(w);
  });
  // il box: la data apre il calendario, una pillola porta alla sua carta
  col.addEventListener('click', (e) => {
    if (!on()) return;
    if (e.target.closest('[data-box]')) { e.stopPropagation(); openOverview(); return; }
    const dk = e.target.closest('[data-deck]');
    if (dk && !e.target.closest('[data-check]')) { e.stopPropagation(); openDecks.add(dk.dataset.deck); renderDayView(false); return; }
    const p = e.target.closest('[data-pill]');
    if (p) {
      e.stopPropagation();
      const w = col.querySelector(`.bw[data-k="${CSS.escape(p.dataset.pill)}"]`);
      panTo(w);
      const card = w?.querySelector('.bc');
      if (card) { card.classList.remove('ping'); void card.offsetWidth; card.classList.add('ping'); }
    }
  });
  col.addEventListener('keydown', (e) => {
    const dk = (e.key === 'Enter' || e.key === ' ') && e.target.dataset?.deck;
    if (dk) { e.preventDefault(); openDecks.add(dk); renderDayView(false); col.querySelector('.bw .bc')?.focus({ preventScroll: true }); }
  });
  // la barra in basso della lavagna: Oggi | Calendario, e «+» che apre la scrittura
  $('#tab-cal').addEventListener('click', () => openOverview());
  $('#tab-today').addEventListener('click', () => { bp = { x: 0, y: homeY(), s: 1 }; applyPan(true); });
  // «Chiedi a Tempo»: apre la barra; un tocco sull'onda parte subito a dettare (dove il telefono sa farlo)
  $('#fab-add').addEventListener('click', (e) => { openBar(); if (SR && e.target.closest('.fab-wave')) { setComposing(true); toggleMic(); } });
  // le briciole in alto quando guardi la lavagna da lontano: Tutto (il calendario) › il giorno (torna vicino)
  $('#crumbs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-crumb]');
    if (!b) return;
    if (b.dataset.crumb === 'all') openOverview(); else { bp = { x: 0, y: homeY(), s: 1 }; applyPan(true); }
  });
  bindBoardFocus();
  watchSquircles($('#app'), SQ_SEL);
  $('#board-home').addEventListener('click', () => { bp = { x: 0, y: homeY(), s: 1 }; applyPan(true); });
  addEventListener('resize', () => { if (on()) applyPan(); });
}

// ---------------------------------------------------------------- UI generativa (genui.js)
// La scena la decidono le regole; un motore decisionale (CLM-8B, embeddings, Nemotron…) può scegliere
// un altro obiettivo tra quelli validi; l'AI può proporre una volta la «pelle» di ogni obiettivo.
let sceneDecision = null, deciding = false, skinning = null, lastSceneKey = '', sceneNow = null;
function currentScene(v) {
  const sc = sceneFor({ state, plan, now: Date.now(), view: v, fits: v.isToday ? goalFits() : {}, goalId: sceneDecision?.rev === dataRev ? sceneDecision.id : null });
  if (!sc) return null;
  if (!v.isToday) sc.widgets = [];
  if (v.isToday) { maybeDecideScene(); maybeSkin(sc); }
  return sc;
}

/** Sfondo, motivo e layout della scena (null = l'aspetto classico). */
function applyScene(sc) {
  const app = $('#app'), bg = document.querySelector('.bg');
  app.dataset.layout = sc?.layout || 'standard';
  app.dataset.mood = sc?.mood || '';
  bg.dataset.motif = sc?.motif || 'none';
  bg.classList.toggle('still', ['before', 'full', 'focus'].includes(sc?.mood)); // gli stati «fermi» non animano lo sfondo
  if (sc?.accent && safeColor(sc.accent)) app.style.setProperty('--scene-accent', sc.accent); else app.style.removeProperty('--scene-accent');
  setScenePalette(sc?.palette || null);
  const line = $('#hero-line');
  if (line) { line.textContent = sc?.line || ''; line.hidden = !sc?.line || !['empty', 'normal', 'evening', 'off'].includes(sc.mood); }
  sceneNow = sc;
  if (sc?.key !== lastSceneKey) { lastSceneKey = sc?.key || ''; native.scene(sc); }
}

const short = (s, n = 26) => (s.length > n ? s.slice(0, n - 1).trim() + '…' : s);
function sceneCardHtml(w, sc, i, r) {
  const st = `--r:${r}deg;--i:${i};--pc:${safeColor(sc.accent) || 'var(--accent)'}`;
  const head = `<div class="sw-head"><i class="sw-ic" style="--m:url(icons/act/${sc.icon}.svg)" aria-hidden="true"></i><span>${esc(short(sc.goalTitle || sc.domainLabel))}</span></div>`;
  const label = esc(widgetLabel(w));
  const next = (state.items || []).find((x) => x.goalId === sc.goalId && x.kind === 'task' && x.status !== 'done');
  // con una sessione da aprire è un pulsante (nome: cosa mostra + cosa fa), altrimenti un gruppo con il suo nome
  const open = next ? ` role="button" tabindex="0" data-item="${esc(next.id)}"` : ' role="group"';
  const name = next ? `${widgetLabel(w)}. Apri ${next.title}` : widgetLabel(w);
  if (w.type === 'pipeline') {
    const cell = (c) => `<i class="cl ${c ? c.state : 'none'}"></i>`;
    const grid = w.matrix ? `<div class="sw-grid" style="--cols:${w.matrix.cols.length}" aria-hidden="true"><span></span>${w.matrix.cols.map((c) => `<span class="sw-col">${esc(c.label.slice(0, 3))}</span>`).join('')}
      ${w.matrix.rows.map((row) => `<span class="sw-row">${esc(row.label)}</span>${row.cells.map(cell).join('')}`).join('')}</div>` : '';
    const tail = w.tail.length ? `<div class="sw-tail" aria-hidden="true">${w.tail.map((t) => `<span class="${t.state}">${esc(short(t.label, 14))}</span>`).join('')}</div>` : '';
    return `<div class="pc scene sw-pipeline" style="${st}" aria-label="${esc(name)}"${open}><div class="pc-body">${head}${grid}${tail}<div class="pc-desc">${w.done} di ${w.total} fatte</div></div><div class="pc-label">Avanzamento</div></div>`;
  }
  if (w.type === 'countdown') {
    return `<div class="pc scene sw-count" style="${st}" aria-label="${esc(name)}"${open}><div class="pc-body">${head}<div class="sw-big" aria-hidden="true">${w.days}</div><div class="pc-desc">${esc(w.days === 0 ? 'È oggi' : w.label.replace(/^Mancano \d+ |^Manca 1 /, ''))} · ${esc(w.dateText)}</div></div><div class="pc-label">${w.days === 1 ? 'Giorno' : 'Giorni'}</div></div>`;
  }
  if (w.type === 'deadline') {
    return `<div class="pc scene sw-deadline ${w.status}" style="${st}" aria-label="${esc(name)}"${open}><div class="pc-body">${head}<div class="pc-progress" aria-hidden="true"><i style="--w:${w.pct}%"></i></div><div class="pc-desc">${esc(w.caption)}</div></div><div class="pc-label">${w.status === 'late' ? 'Da rivedere' : 'Scadenza'}</div></div>`;
  }
  if (w.type === 'checklist') {
    return `<div class="pc scene sw-check" style="${st}" role="group" aria-label="${label}"><div class="pc-body">${head}${w.rows.map((r2) => `<button type="button" class="sw-li" data-item="${esc(r2.id)}"><b>${esc(short(r2.title, 22))}</b><small>${esc(r2.when)}</small></button>`).join('')}</div><div class="pc-label">Prossime</div></div>`;
  }
  if (w.type === 'week') {
    return `<div class="pc scene sw-week" style="${st}" role="group" aria-label="${label}"><div class="pc-body">${head}<div class="sw-days" aria-hidden="true">${w.days.map((d) => `<span class="${d.done ? 'on' : ''}${d.today ? ' today' : ''}"><i></i>${d.label}</span>`).join('')}</div><div class="pc-desc">${esc(w.caption)}</div></div><div class="pc-label">Settimana</div></div>`;
  }
  return '';
}

/** Il motore decisionale scelto; con Gemini senza chiave propria usa la chiave Gemini dell'assistente. */
function deciderCfg() {
  const D = state.settings.decider;
  if (!D?.kind || D.kind === 'rules') return null;
  const S = state.settings;
  const key = D.key || (/generativelanguage/.test(D.url || '') && presetOf(S) === 'gemini' ? S.openKey : '') || (/nvidia\.com/.test(D.url || '') && presetOf(S) === 'nvidia' ? S.openKey : '');
  return { ...D, key };
}

/** Un motore decisionale configurato sceglie l'obiettivo della scena (una volta per versione del piano). */
function maybeDecideScene() {
  const D = deciderCfg();
  if (!D?.kind || D.kind === 'rules' || deciding || sceneDecision?.rev === dataRev || !navigator.onLine) return;
  const now = Date.now();
  const opts = sceneGoalOptions({ state, plan, now, today: today() });
  if (opts.length < 2) { sceneDecision = { rev: dataRev, id: null }; return; }
  deciding = true;
  const rev = dataRev;
  decide({ task: 'Quale obiettivo deve dare il tono alla schermata adesso?', state: stateText({ state, plan, now, today: today() }), options: opts, decider: D })
    .then((r) => { sceneDecision = { rev, id: r?.id || null, source: r?.source, error: r?.error }; if (mode === 'day' && rev === dataRev) renderDayView(false, { flip: false }); })
    .finally(() => { deciding = false; });
}

/** Con un'AI attiva: la pelle dell'obiettivo della scena, chiesta una volta (riprova dopo 7 giorni se non è arrivata). */
function maybeSkin(sc) {
  const g = sc.goalId && state.goals.find((x) => x.id === sc.goalId);
  const mode2 = aiMode();
  if (!g || skinning || mode2 === 'base' || mode2 === 'local' || !navigator.onLine) return;
  const cur = state.skins?.[g.id];
  if (cur && cur.title === g.title && (cur.domain || Date.now() - (cur.at || 0) < 7 * 864e5)) return;
  skinning = g.id;
  const proj = g.projectId ? projectOf(state, g.projectId)?.name || '' : '';
  const msgs = skinPrompt(g, proj);
  const run = (signal) => (mode2 === 'claude' ? claudeAsk(state, msgs[0].content, [msgs[1]], signal) : onlineComplete(state.settings, msgs, signal).then((r) => r.content));
  withTimeout(run, AI_TIMEOUT)
    .then((txt) => { const t = String(txt || ''); return sanitizeSkin(JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1))); })
    .catch(() => null)
    .then((skin) => {
      (state.skins ||= {})[g.id] = { ...(skin || {}), title: g.title, at: Date.now() };
      save(state);
      if (skin && mode === 'day') renderDayView(false, { flip: false });
    })
    .finally(() => { skinning = null; });
}

// ---------------------------------------------------------------- l'attività in corso: icona, orologio a puntini, pomodoro
// In alto, mezzo dietro le carte come il saluto: l'icona dell'attività in corso; quando parte un timer,
// l'orologio a puntini (attività con una durata) o l'arco del pomodoro (studio, lavoro di concentrazione).
const projName = (it) => (it?.project ? projectOf(state, it.project)?.name : '') || '';
const themeFor = (it) => themeOf(it, projName(it));
let heroKey = '', focusOpen = false, tickTimer = 0;
const MIN_CHOICES = { pomodoro: [15, 25, 45, 60], timer: [15, 30, 45, 60, 90] };

function focusTheme(f) {
  const it = state.items.find((x) => x.id === f.itemId);
  return themeOf({ title: f.title, theme: it?.theme || null }, projName(it));
}

function renderHero(v) {
  const f = state.focus;
  const art = $('#hero-art'), ctl = $('#focus-ctl'), hero = $('#hero');
  let mode = 'greet', key = 'greet', th = null, it = null;
  const block = v.isToday ? v.now?.block : null;
  if (f && v.isToday) {
    th = focusTheme(f);
    mode = f.mode === 'pomodoro' ? 'pomo' : 'ring';
    key = `${mode}|${f.itemId}|${f.phase}|${f.round}|${!!f.pausedAt}|${f.minutes}|${focusOpen}`;
    $('#hero-time').textContent = th.label.toLowerCase() === f.title.toLowerCase() ? `${f.title} · ${f.mode === 'pomodoro' ? 'pomodoro' : 'timer'}` : `${th.label} · ${f.title}`;
  } else if (block) {
    const bid = block.itemId || (block.kind === 'event' && !String(block.id).startsWith('rec:') ? block.id : null);
    it = bid ? state.items.find((x) => x.id === bid) : null;
    th = block.kind === 'rest' ? themeOf({ kind: 'rest' }) : themeFor(it || { title: block.title });
    mode = 'icon';
    key = `icon|${th.icon}|${block.title}|${block.itemId}`;
    $('#hero-time').textContent = `${block.title} · fino alle ${block.until}`;
  }
  setActPalette(th?.pal || null);
  hero.dataset.mode = mode;
  $('#app').classList.toggle('focus-open', mode === 'pomo' || mode === 'ring' ? focusOpen : false);
  $('#hero-title').hidden = mode !== 'greet';
  art.hidden = mode === 'greet';
  ctl.hidden = !((mode === 'pomo' || mode === 'ring') && focusOpen);
  if (key !== heroKey) {
    heroKey = key;
    syncNativeFocus(f, th, v.isToday);
    if (mode === 'icon') {
      const startable = !!it && it.status !== 'done';
      art.innerHTML = `<button type="button" class="hero-ic-btn" data-hero="${startable ? 'start' : 'none'}" data-id="${esc(it?.id || '')}" aria-label="${esc(startable ? `Avvia il timer di ${block.title}` : block.title)}"><i class="hero-ic" style="--m:url(icons/act/${th.icon}.svg)"></i></button>`;
    } else if (mode === 'pomo') {
      const run = f.phase === 'work' && !f.pausedAt;
      art.innerHTML = `<button type="button" class="pomo" data-hero="toggle" style="--acc:${f.phase === 'break' ? '#6C5BA8' : th.accent}" aria-label="Pomodoro: ${esc(f.title)}">${gaugeSvg({ pct: 0, running: run || f.phase === 'break', accent: f.phase === 'break' ? '#6C5BA8' : th.accent })}
        <span class="g-num"><b id="f-num"></b><span id="f-lbl"></span></span></button>`;
    } else if (mode === 'ring') {
      const run = f.phase === 'work' && !f.pausedAt;
      art.innerHTML = `<button type="button" class="ring${run ? ' run' : ''}" data-hero="toggle" aria-label="Timer: ${esc(f.title)}"><span class="ring-spin">${dotRingSvg({ colors: [...(th.pal || ['#F4C542', '#C9B6EE', '#F2A7C3']), th.accent] })}</span>
        <span class="r-num"><small id="f-top"></small><b id="f-num"></b><span id="f-lbl"></span><i class="r-ic" style="--m:url(icons/act/${th.icon}.svg)"></i></span></button>`;
    } else art.innerHTML = '';
    if (mode === 'pomo' || mode === 'ring') renderFocusCtl(f);
  }
  updateFocus();
}

/** Il timer in corso diventa una Live Activity nell'app nativa (isola dinamica e schermata di blocco). */
let nativeFocusOn = false;
function syncNativeFocus(f, th, isToday) {
  if (!isToday) return;
  const live = f && (f.phase === 'work' || f.phase === 'break') && f.startedAt;
  if (live) {
    const left = focusView(f, Date.now()).left;
    const data = { title: f.phase === 'break' ? 'Pausa' : f.title, endsAt: Date.now() + left, accent: th?.accent, icon: th?.icon, mode: f.mode, paused: !!f.pausedAt };
    if (nativeFocusOn) native.focusUpdated(data); else native.focusStarted(data);
    nativeFocusOn = true;
  } else if (nativeFocusOn) { native.focusEnded(); nativeFocusOn = false; }
}

/** Snapshot per widget, Siri e CarPlay: cosa fare adesso e le prossime cose di oggi. */
function pushSnapshot(v, sc) {
  if (!v.isToday) return;
  const next = v.cards.filter((c) => (c.type === 'task' && !c.done) || (c.type === 'event' && c.end > fmtMin(nowMin()))).slice(0, 5)
    .map((c) => ({ title: c.title, start: c.start, end: c.end || null, kind: c.type }));
  native.snapshot({ v: 1, at: Date.now(), day: v.day, now: v.now ? { title: v.now.title, why: v.now.why || '', mood: v.now.mood } : null, next, progress: v.summary.caption || '',
    scene: sc ? { mood: sc.mood, domain: sc.domain, goal: sc.goalTitle, accent: sc.accent, palette: sc.palette } : null });
  if (state.settings.reminders) native.reminders(reminderList());
}
/** Al massimo un promemoria al giorno: la prima sessione da fare oggi e domani, 5 minuti prima. */
function reminderList() {
  const out = [];
  for (const d of [today(), addDays(today(), 1)]) {
    const b = (plan[d]?.blocks || []).find((x) => x.type !== 'done' && x.item.kind === 'task' && !String(x.id).startsWith('rec:'));
    if (!b) continue;
    const [y, m, dd] = d.split('-').map(Number);
    const at = new Date(y, m - 1, dd, Math.floor(b.start / 60), b.start % 60).getTime() - 5 * 60000;
    out.push({ id: `start-${d}`, at, title: `Alle ${fmtMin(b.start)} tocca a ${b.item.title}`, body: 'Apri Tempo per partire.' });
  }
  return out;
}

/** I comandi del timer (si vedono con il pannello aperto). */
function renderFocusCtl(f) {
  const b = (act, label, cls = '') => `<button type="button" class="fbtn ${cls}" data-f="${act}">${label}</button>`;
  let html = '';
  if (f.phase === 'setup' || f.phase === 'ready') {
    html = `<div class="f-mins" role="radiogroup" aria-label="Quanto dura">${MIN_CHOICES[f.mode].map((m) => `<button type="button" class="ch${m === f.minutes ? ' on' : ''}" data-fmin="${m}" role="radio" aria-checked="${m === f.minutes}">${m}'</button>`).join('')}</div>
      <div class="f-row">${b('go', f.phase === 'ready' ? `Giro ${f.round}` : 'Avvia', 'primary')}${b('cancel', 'Annulla')}</div>`;
  } else if (f.phase === 'work') {
    html = `<div class="f-row">${f.pausedAt ? b('resume', 'Riprendi', 'primary') : b('pause', 'Pausa', 'primary')}${b('end', 'Termina')}${b('collapse', 'Riduci')}</div>`;
  } else if (f.phase === 'break') {
    html = `<div class="f-row">${b('skipbreak', 'Salta la pausa', 'primary')}${b('end', 'Termina')}</div>`;
  } else if (f.phase === 'done') {
    const w = workedMin(f, Date.now());
    const late = lateEnd && lateEnd.itemId === f.itemId ? `<p class="f-note f-late">Il timer è finito alle ${esc(lateEnd.hm)}, mentre Tempo era chiuso.</p>` : '';
    html = `${late}<p class="f-note">${w ? `Hai lavorato ${durLabel(w)} su «${esc(f.title)}».` : `«${esc(f.title)}»`} Com'è andata?</p>
      <div class="f-row">${b('done', 'Fatta', 'primary')}${f.mode === 'timer' ? b('more', 'Altri 10\'') : b('go2', 'Un altro giro')}${b('later', 'Non ancora')}</div>`;
  }
  $('#focus-ctl').innerHTML = html;
}

/** Numero, etichetta e progresso: ogni secondo, senza ridisegnare (la luce e la rotazione non si fermano). */
function updateFocus() {
  const f = state.focus;
  clearTimeout(tickTimer);
  if (!f || $('#hero').dataset.mode === 'greet' || $('#hero').dataset.mode === 'icon') return;
  const now = Date.now();
  const v = focusView(f, now);
  if ((f.phase === 'work' || f.phase === 'break') && v.over && !f.pausedAt) { advanceFocus(); return; }
  const num = $('#f-num'), lbl = $('#f-lbl');
  if (!num) return;
  const live = f.phase === 'work' || f.phase === 'break';
  if (f.mode === 'pomodoro') {
    num.textContent = live ? clock(v.left) : f.phase === 'done' ? '✓' : `${f.minutes}'`;
    lbl.textContent = f.phase === 'setup' ? 'Trascina sull\'arco o scegli quanto' : f.phase === 'ready' ? `Pronto per il giro ${f.round}` : f.phase === 'break' ? 'Pausa · respira' : f.phase === 'done' ? 'Fatto' : f.pausedAt ? 'In pausa' : `Giro ${f.round} di ${POMO_ROUNDS}`;
    const pct = f.phase === 'setup' || f.phase === 'ready' ? f.minutes / 60 : f.phase === 'done' ? 1 : v.pct;
    const g = document.querySelector('#hero-art .g-prog');
    if (g) g.innerHTML = gaugeParts(pct);
  } else {
    const mins = Math.ceil(v.left / 60000);
    num.textContent = f.phase === 'done' ? '✓' : String(live ? mins : f.minutes);
    lbl.textContent = f.phase === 'done' ? 'fatto' : f.pausedAt ? 'in pausa' : `di ${Math.round(v.total / 60000)} min`;
    const top = $('#f-top');
    if (top) top.textContent = live && f.startedAt ? `${fmtMin(minOfDay(f.startedAt))} – ${fmtMin(minOfDay(f.startedAt + f.paused + v.total))}` : f.title;
    const lit = Math.round((f.phase === 'done' ? 1 : v.pct) * 112);
    document.querySelectorAll('#hero-art .dotring .d').forEach((d, i) => d.classList.toggle('on', i < lit));
  }
  if (live && !f.pausedAt) tickTimer = setTimeout(updateFocus, 1000 - (now % 1000) + 20);
}
const minOfDay = (t) => { const d = new Date(t); return d.getHours() * 60 + d.getMinutes(); };

let lateEnd = null; // { itemId, hm }: il timer è finito mentre Tempo era chiuso
/** Il tempo della fase è finito. */
function advanceFocus() {
  const f = state.focus;
  const now = Date.now();
  const v = focusView(f, now);
  const endedAt = f.startedAt + f.paused + v.total;
  if (now - endedAt > 2 * 60000) { // è finito da un po': Tempo era chiuso o il telefono dormiva
    const worked = f.worked + (f.phase === 'work' ? v.total : 0);
    state.focus = { ...f, worked, phase: 'done', startedAt: null, pausedAt: null, paused: 0 };
    focusOpen = true;
    heroKey = '';
    save(state);
    const hm = new Date(endedAt).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    lateEnd = { itemId: f.itemId, hm }; // la riga sta nel pannello del timer, sopra la sua domanda
    renderDayView(false);
    return;
  }
  const next = focusNext(f, now);
  state.focus = next;
  if (next.phase === 'break') toast(`Giro ${f.round} finito: ${next.round % POMO_ROUNDS === 0 ? 15 : 5} minuti di pausa`);
  else if (next.phase === 'ready') { toast('Pausa finita: quando vuoi, il prossimo giro'); focusOpen = true; }
  else if (next.phase === 'done') { toast(`Tempo finito: «${f.title}»`); focusOpen = true; }
  save(state);
  renderDayView(false);
}

/** «Inizia»: l'attività parte e compare il suo timer (il pomodoro aspetta che scegli quanto). */
function startFocusFor(id) {
  const it = state.items.find((x) => x.id === id);
  if (!it) return;
  if (state.focus && state.focus.itemId !== id) endFocus('later', true);
  const th = themeFor(it);
  // un impegno già iniziato (lo yoga delle 18): il timer dura fino alla sua fine
  const left = it.kind === 'event' && it.start != null && it.date === today() ? it.start + it.duration - nowMin() : null;
  let f = focusSetup(it, { theme: th, now: Date.now(), minutes: left > 0 && th.tool !== 'pomodoro' ? Math.max(1, left) : undefined });
  if (f.mode !== 'pomodoro') f = focusStart(f, Date.now());
  focusOpen = f.mode === 'pomodoro';
  selDay = today();
  commit(`Iniziata: ${it.title}`, () => { applyOps(state, [{ action: 'start', id }]); state.focus = f; });
  closeSheet();
  $('#day-scroll').scrollTo({ top: 0, behavior: 'smooth' });
}

/** Chiude il timer: «done» = fatta (con i minuti veri), «later» = in parte, «cancel» = niente. */
function endFocus(how, quiet = false) {
  const f = state.focus;
  if (!f) return;
  const w = workedMin(f, Date.now());
  state.focus = null;
  focusOpen = false;
  heroKey = '';
  dismissNotice('timer', true);
  lateEnd = null;
  let undoId = null;
  if (how === 'done') undoId = quickOp('complete', f.itemId, w ? { actual_min: w } : {});
  else if (how === 'later' && w) { if (quiet) { applyOps(state, [{ action: 'progress', id: f.itemId, actual_min: w }]); save(state); } else undoId = quickOp('progress', f.itemId, { actual_min: w }); }
  else {
    // timer chiuso senza lavoro: l'attività non resta «in corso» senza un timer
    const it = state.items.find((x) => x.id === f.itemId);
    if (it && it.status === 'doing') { applyOps(state, [{ action: 'reopen', id: f.itemId }]); replan(); }
    save(state); renderAll();
    if (!quiet && it) toast(`${shortTitle(it.title)}: torna da fare.`);
  }
  // «Annulla» riporta anche il timer, così lo stato resta coerente
  if (undoId) focusUndo.set(undoId, f);
}
const focusUndo = new Map();

function focusAction(act, el) {
  const now = Date.now();
  let f = state.focus;
  if (!f) return;
  if (act === 'go' || act === 'go2') f = focusStart({ ...f, phase: act === 'go2' ? 'ready' : f.phase }, now);
  else if (act === 'pause') f = focusPause(f, now);
  else if (act === 'resume') f = focusResume(f, now);
  else if (act === 'skipbreak') f = focusStart(focusNext(f, now), now);
  else if (act === 'more') f = { ...f, phase: 'work', minutes: 10, startedAt: now, pausedAt: null, paused: 0 };
  else if (act === 'end') {
    const v = focusView(f, now);
    f = { ...f, worked: f.worked + (f.phase === 'work' ? Math.min(v.elapsed, v.total) : 0), phase: 'done', startedAt: null, pausedAt: null, paused: 0 };
  } else if (act === 'collapse') { focusOpen = false; renderDayView(false); return; }
  else if (act === 'done' || act === 'later' || act === 'cancel') { endFocus(act); return; }
  else if (act === 'min') f = { ...f, minutes: +el.dataset.fmin };
  if (act === 'go' || act === 'go2' || act === 'skipbreak' || act === 'more') focusOpen = f.mode === 'pomodoro';
  state.focus = f;
  save(state);
  renderDayView(false);
}

function bindFocus() {
  $('#focus-ctl').addEventListener('click', (e) => {
    const m = e.target.closest('[data-fmin]');
    if (m) { focusAction('min', m); return; }
    const b = e.target.closest('[data-f]');
    if (b) focusAction(b.dataset.f, b);
  });
  const art = $('#hero-art');
  art.addEventListener('click', (e) => {
    const h = e.target.closest('[data-hero]');
    if (!h || Date.now() - dragAt < 400) return;
    if (h.dataset.hero === 'start') startFocusFor(h.dataset.id);
    else if (h.dataset.hero === 'toggle') { focusOpen = !focusOpen; renderDayView(false); }
  });
  // pomodoro: la durata si sceglie anche trascinando sull'arco
  let dragAt = 0, dragging2 = false;
  const pick = (e) => {
    const f = state.focus, g = art.querySelector('.gauge');
    if (!f || !g || !(f.phase === 'setup' || f.phase === 'ready')) return false;
    const m = Math.max(5, Math.min(60, Math.round((pctAt(e.clientX, e.clientY, g.getBoundingClientRect()) * 60) / 5) * 5));
    if (m !== f.minutes) { state.focus = { ...f, minutes: m }; updateFocus(); document.querySelectorAll('#focus-ctl [data-fmin]').forEach((c) => { const on = +c.dataset.fmin === m; c.classList.toggle('on', on); c.setAttribute('aria-checked', on); }); }
    return true;
  };
  art.addEventListener('pointerdown', (e) => { if (e.target.closest('.gauge') && focusOpen && pick(e)) { dragging2 = true; art.setPointerCapture(e.pointerId); e.preventDefault(); } });
  art.addEventListener('pointermove', (e) => { if (dragging2) { pick(e); dragAt = Date.now(); } });
  const stop = () => { if (dragging2) { dragging2 = false; dragAt = Date.now(); save(state); renderFocusCtl(state.focus); } };
  art.addEventListener('pointerup', stop);
  art.addEventListener('pointercancel', stop);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state.focus) updateFocus(); });
}

// ---------------------------------------------------------------- tutti i giorni
// ---- vista mese: una carta per ogni giorno con qualcosa in programma
const ovMode = 'month'; // il pizzico porta solo al calendario
const MONTHS = 6;
function renderCalendar(animate) {
  goalFits();
  const months = vm.month({ state, longPlan: { ...(fitCache?.long || {}), ...plan }, planFor, now: Date.now(), months: MONTHS, selected: selDay });
  let html = '', chips = '';
  for (const mo of months) {
    chips += `<button type="button" data-month="${mo.index}"${mo.index === 0 ? ' class="on"' : ''}>${esc(mo.short)}</button>`;
    let cells = '<span class="cd-empty"></span>'.repeat(mo.lead);
    for (const c of mo.cells) {
      const cls = ['cd', c.past ? 'past' : '', c.today ? 'today' : '', c.selected ? 'sel' : ''].join(' ');
      if (c.pick) {
        cells += `<button class="${cls} has${c.pick.image ? ' ph' : ''}${c.allDone ? ' done' : ''}" data-day="${esc(c.day)}" style="--r:${tilt(c.day)}deg" aria-label="${esc(c.label)}">
          <span class="cd-card" data-c="${c.pick.color || ''}"${c.pick.project ? ` data-proj style="--pc:${safeColor(c.pick.project.color) || 'var(--accent)'}"` : ''}>${c.pick.image ? imgTag(c.pick.image) : `<span class="cd-t">${esc(c.pick.title)}</span>`}</span><b>${c.n}</b></button>`;
      } else cells += `<button class="${cls}" data-day="${esc(c.day)}" aria-label="${esc(c.label)}"><b>${c.n}</b></button>`;
    }
    html += `<section class="month" data-mi="${mo.index}" style="--i:${mo.index}">
      <h3>${esc(mo.title)}</h3>
      <div class="wk"><span>L</span><span>M</span><span>M</span><span>G</span><span>V</span><span>S</span><span>D</span></div>
      <div class="grid">${cells}</div>
    </section>`;
  }
  $('#cal-scroll').innerHTML = html;
  $('#months').innerHTML = chips;
  const td = dateOf(today());
  $('#ov-today-wd').textContent = td.toLocaleDateString('it-IT', { weekday: 'short' }).replace('.', '');
  $('#ov-today-n').textContent = td.getDate();
  $('#ov-today').setAttribute('aria-label', `Torna a oggi, ${td.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}`);
  glowSoon();
  fillImages($('#cal-scroll'));
  if (animate) animateIn($('#cal-scroll'), 1200);
}

function setOvMode(m, animate) {
  renderCalendar(animate !== false);
  if (mode === 'overview') requestAnimationFrame(() => scrollOverviewTo(selDay));
}

// posizione di scorrimento che porta un mese appena sotto l'intestazione
const monthTop = (sec) => Math.max(0, sec.offsetTop - parseFloat(getComputedStyle($('#cal-scroll')).paddingTop));

function scrollOverviewTo(k) {
  const cell = document.querySelector(`.cd[data-day="${esc(k)}"]`);
  const sec = cell?.closest('.month');
  $('#cal-scroll').scrollTop = sec ? monthTop(sec) : 0;
}

/** Gesti con un dito: giorno precedente/successivo, chiudere la scheda trascinandola, uscire dal riepilogo dal bordo. */
function bindSwipes() {
  const track = (el, { start, move, end }) => {
    let s0 = null;
    el.addEventListener('touchstart', (e) => { if (e.touches.length !== 1) { s0 = null; return; } const t = e.touches[0]; s0 = start(e, t) ? { x: t.clientX, y: t.clientY, t: Date.now(), dir: null } : null; }, { passive: true });
    el.addEventListener('touchmove', (e) => {
      if (!s0 || e.touches.length !== 1) return;
      const t = e.touches[0], dx = t.clientX - s0.x, dy = t.clientY - s0.y;
      if (!s0.dir && Math.hypot(dx, dy) > 10) s0.dir = Math.abs(dx) > Math.abs(dy) * 1.4 ? 'h' : 'v';
      if (s0.dir) move?.(e, dx, dy, s0.dir);
    }, { passive: false });
    const fin = (e) => { if (!s0) return; const t = e.changedTouches[0]; end(t.clientX - s0.x, t.clientY - s0.y, s0.dir, Date.now() - s0.t); s0 = null; };
    el.addEventListener('touchend', fin);
    el.addEventListener('touchcancel', () => { if (s0) end(0, 0, null, 0); s0 = null; });
  };

  // giorno: scorri a sinistra = giorno dopo, a destra = giorno prima
  const col = $('#collage');
  track($('#day-scroll'), {
    start: (e) => mode === 'day' && !composing && !boardMode() && !e.target.closest('textarea, input, .plus-menu'),
    move: (e, dx, dy, dir) => { if (dragging()) return; if (dir === 'h') { col.style.transition = 'none'; col.style.transform = `translateX(${dx * 0.35}px)`; col.style.opacity = String(1 - Math.min(0.5, Math.abs(dx) / 600)); } },
    end: (dx, dy, dir) => {
      col.style.transition = ''; col.style.transform = ''; col.style.opacity = '';
      if (dragging() || dir !== 'h' || Math.abs(dx) < 70) return;
      selDay = addDays(selDay, dx < 0 ? 1 : -1);
      col.classList.remove('slide-l', 'slide-r'); void col.offsetWidth;
      renderDayView(false, { flip: false });
      col.classList.add(dx < 0 ? 'slide-l' : 'slide-r');
      $('#day-scroll').scrollTop = 0;
    },
  });

  // scheda: trascinala giù per chiuderla (dalla maniglia o dall'anteprima della carta)
  const sh = $('#sheet');
  // tirata giù quando è già in cima: niente rimbalzo di iOS, la scheda segue il dito
  let shY = null;
  sh.addEventListener('touchstart', (e) => { shY = e.touches.length === 1 && sh.scrollTop <= 0 && !e.target.closest('input, .chips-x') ? e.touches[0].clientY : null; }, { passive: true });
  sh.addEventListener('touchmove', (e) => { if (shY != null && e.touches[0].clientY > shY && sh.scrollTop <= 0 && e.cancelable) e.preventDefault(); }, { passive: false });
  track(sh, {
    start: (e) => sh.scrollTop <= 0 && !e.target.closest('input, .chips-x'),
    move: (e, dx, dy, dir) => { if (dir === 'v' && dy > 0) { e.preventDefault(); sh.style.transition = 'none'; sh.style.transform = `translateY(${dy}px)`; } },
    end: (dx, dy, dir, ms) => { sh.style.transition = ''; sh.style.transform = ''; if (dir === 'v' && (dy > 110 || (dy > 40 && dy / ms > 0.6))) closeSheet(); },
  });

  // riepilogo: dal bordo sinistro verso destra si torna al calendario
  const sm = $('#summary');
  track(sm, {
    start: (e, t) => t.clientX < 28,
    move: (e, dx, dy, dir) => { if (dir === 'h' && dx > 0) { e.preventDefault(); sm.style.transition = 'none'; sm.style.transform = `translateX(${dx}px)`; } },
    end: (dx, dy, dir) => { sm.style.transition = ''; sm.style.transform = ''; if (dir === 'h' && dx > 90) closeSummary(); },
  });
}

function openOverview() {
  if (mode === 'overview') return;
  setComposing(false);
  closePlus();
  mode = 'overview';
  setOvMode(ovMode, true);
  const ov = $('#overview');
  ov.hidden = false;
  void ov.offsetWidth;
  scrollOverviewTo(selDay);
  $('#app').classList.add('mode-overview');
  $('#sum-fab').inert = false;
  glowSoon();
}

/** Apre un giorno; se arriva da una carta della panoramica, la carta si espande a tutto schermo. */
function openDay(day, fromEl) {
  selDay = day;
  renderDayView(true);
  $('#day-scroll').scrollTop = 0;
  $('#hero').style.setProperty('--p', 0);
  const dayEl = $('#day');
  if (fromEl && mode === 'overview') {
    const r = fromEl.getBoundingClientRect();
    const W = $('#app').clientWidth, H = $('#app').clientHeight;
    const s = r.width / W;
    dayEl.style.transition = 'none';
    dayEl.style.transformOrigin = '0 0';
    dayEl.style.opacity = '1';
    dayEl.style.transform = `translate(${r.left}px, ${r.top}px) scale(${s})`;
    dayEl.style.clipPath = `inset(0 0 ${Math.max(0, H - r.height / s)}px 0 round ${26 / s}px)`;
    $('#app').classList.remove('mode-overview');
    void dayEl.offsetWidth;
    dayEl.style.transition = 'transform .6s cubic-bezier(.22,1,.36,1), clip-path .6s cubic-bezier(.22,1,.36,1)';
    dayEl.style.transform = 'translate(0,0) scale(1)';
    dayEl.style.clipPath = 'inset(0 0 0 0 round 0px)';
    setTimeout(() => { Object.assign(dayEl.style, { transition: '', transformOrigin: '', opacity: '', transform: '', clipPath: '' }); }, 650);
  } else {
    $('#app').classList.remove('mode-overview');
  }
  mode = 'day';
  $('#sum-fab').inert = true; // il riepilogo sta solo nel calendario
  glowSoon();
  setTimeout(() => { if (mode === 'day') $('#overview').hidden = true; }, 600);
}

// pizzico: verso l'interno dal giorno → panoramica; verso l'esterno su un giorno → lo apre
function bindPinch() {
  const app = $('#app'), dayEl = $('#day');
  let startD = 0, scale = 1, active = false, target = null;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  // il pizzico è dell'app solo nel giorno e nel calendario; altrove (Impostazioni, schede, racconto) lo zoom del sistema resta libero
  const overlay = () => settingsOpen || summaryOpen || recapOpen || !$('#sheet').hidden || !$('#onb').hidden;
  document.addEventListener('gesturestart', (e) => { if (active) e.preventDefault(); });
  document.addEventListener('gesturechange', (e) => { if (active) e.preventDefault(); });
  app.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 2 || overlay() || (mode === 'day' && boardMode())) return;
    startD = dist(e.touches);
    scale = 1;
    active = true;
    if (mode === 'overview') {
      const mx = (e.touches[0].clientX + e.touches[1].clientX) / 2, my = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      target = document.elementFromPoint(mx, my)?.closest('.cd') || null;
    }
  }, { passive: true });
  app.addEventListener('touchmove', (e) => {
    if (!active || e.touches.length !== 2) return;
    e.preventDefault();
    scale = dist(e.touches) / startD;
    if (mode === 'day') {
      const s = Math.max(0.72, Math.min(1, scale));
      dayEl.style.transition = 'none';
      dayEl.style.transform = `scale(${s})`;
      dayEl.style.borderRadius = `${(1 - s) * 140}px`;
    } else if (target) {
      target.style.transition = 'none';
      target.style.transform = `scale(${Math.max(1, Math.min(1.12, scale))})`;
    }
  }, { passive: false });
  const end = () => {
    if (!active) return;
    active = false;
    if (mode === 'day') {
      Object.assign(dayEl.style, { transition: '', transform: '', borderRadius: '' });
      if (scale < 0.86) openOverview();
    } else {
      const tl = target;
      target = null;
      if (tl) { tl.style.transition = ''; tl.style.transform = ''; }
      if (scale > 1.1) { // il pizzico al contrario torna al giorno (quello sotto le dita, o quello di prima)
        const k = tl?.dataset.day || selDay;
        openDay(k, tl || document.querySelector(`.cd[data-day="${esc(k)}"]`));
      }
    }
  };
  app.addEventListener('touchend', end);
  app.addEventListener('touchcancel', end);
}


// ---------------------------------------------------------------- riepilogo (chat)
// Dal calendario: i punti chiave su come sta andando, poi le domande. Da qui non si modifica il piano.
let summaryOpen = false, asking = false;
function summaryModel() {
  goalFits();
  return vm.summary({ state, plan, longPlan: fitCache?.long, planFor, now: Date.now(), fits: goalFits() });
}
function openSummary() {
  summaryOpen = true;
  const el = $('#summary');
  el.hidden = false;
  el.classList.remove('closing');
  setComposing(false);
  closePlus();
  $('#input').blur();
  $('#app').classList.add('sum-open');
  $('#day').inert = $('#overview').inert = $('#composer').inert = $('#sum-fab').inert = true;
  renderSummary(true);
  aiIntro();
}
function closeSummary() {
  summaryOpen = false;
  const el = $('#summary');
  el.classList.add('closing');
  $('#app').classList.remove('sum-open');
  $('#day').inert = $('#overview').inert = $('#composer').inert = false;
  $('#sum-fab').inert = mode !== 'overview';
  $('#ask-input').blur();
  glowSoon();
  setTimeout(() => { if (!summaryOpen) { el.hidden = true; el.classList.remove('closing'); } }, 320);
}
const introKey = (sum) => today() + '|' + sum.points.join('|');
function renderSummary(animate) {
  const sum = summaryModel();
  const intro = state.askIntro?.key === introKey(sum) ? state.askIntro.text : null;
  const para = (t) => `<p>${esc(t)}</p>`;
  const lines = (txt) => String(txt).split(/\n+/).filter(Boolean).map(para).join('');
  let html = `<div class="sm-time">${esc(cap(new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })))}</div>`;
  html += `<div class="sm-ai">${intro ? lines(intro) : para(sum.intro) + sum.points.map((p) => para('• ' + p)).join('')}${introPending ? '<p class="sm-typing"><i></i><i></i><i></i></p>' : ''}</div>`;
  if (sum.list.rows.length) {
    html += `<div class="sm-ai"><p>Ecco i prossimi giorni, in base al</p><p class="sm-ref"><i class="ic ic-file" aria-hidden="true"></i><b>tuo calendario e ai tuoi obiettivi.</b></p></div>
    <div class="sm-list"><div class="sl-head"><span>${esc(sum.list.date)}</span><b>${esc(sum.list.title)}</b></div>
      ${sum.list.rows.map((r) => `<button type="button" class="sl-row${r.done ? ' done' : ''}" data-day="${esc(r.day)}"><i class="ic ${r.done ? 'ic-check' : 'ic-circle'}" aria-hidden="true"></i><span><b>${esc(r.title)}</b><small>${esc(r.sub)}</small></span></button>`).join('')}
    </div>`;
  }
  if (sum.projects.length) {
    html += `<div class="sm-ai"><p>E i tuoi progetti:</p></div><div class="sm-cards">${sum.projects.map((p, i) => `<button type="button" class="sm-card" data-day="${esc(p.day)}" style="--pc:${safeColor(p.color) || 'var(--accent)'};--r:${i % 2 ? 1 : -1}deg">
      <span class="sc-body"><b>${esc(p.name)}</b><span>${esc(p.text)}</span></span>
      <span class="sc-foot">${projMark({ name: p.name, color: p.color })}<span>${esc(p.footer)}</span><i class="ic ic-out" aria-hidden="true"></i></span></button>`).join('')}</div>`;
  }
  if (sum.monthSessions) html += `<button type="button" class="sm-more" id="sm-more"><i class="ic ic-grid" aria-hidden="true"></i>Vedi tutto il mese (${plural(sum.monthSessions, 'sessione', 'sessioni')})</button>`;
  // la conversazione
  for (const m of state.askChat || []) {
    if (m.role === 'user') html += `<div class="sm-user"><p>${esc(m.text)}</p></div>`;
    else html += `<div class="sm-ai${m.error ? ' err' : ''}">${m.pending ? '<p class="sm-typing"><i></i><i></i><i></i></p>' : lines(m.text)}</div>`;
  }
  const sc = $('#sum-scroll');
  const atEnd = sc.scrollTop + sc.clientHeight > sc.scrollHeight - 40;
  sc.innerHTML = html;
  if (animate) { animateIn(sc, 1200); sc.scrollTop = 0; } else if (atEnd) sc.scrollTop = sc.scrollHeight;
  $('#ask-send').disabled = asking;
  glowSoon();
}

/** Con un'AI attiva, i punti chiave li scrive l'AI (una volta, finché il piano non cambia). */
let introPending = false;
async function aiIntro() {
  const mode = aiMode();
  const sum = summaryModel();
  if (mode === 'base' || introPending || state.askIntro?.key === introKey(sum) || !navigator.onLine && mode !== 'local') return;
  introPending = true;
  renderSummary(false);
  try {
    const text = await askAi('Fammi il punto: come sto andando e cosa mi aspetta nei prossimi giorni e nel mese, in punti chiave.', sum, []);
    if (text) { state.askIntro = { key: introKey(sum), text: text.slice(0, 2000) }; save(state); }
  } catch (e) { console.warn('riepilogo AI non disponibile', e); }
  introPending = false;
  if (summaryOpen) renderSummary(false);
}

function askAi(question, sum, history) {
  const mode = aiMode();
  const system = askSystem(state, plan, Date.now(), sum);
  const msgs = [...history, { role: 'user', content: question }];
  const run = (signal) => (mode === 'claude' ? claudeAsk(state, system, msgs, signal) : openAsk(state, system, msgs, signal));
  return mode === 'local' ? run() : withTimeout(run, AI_TIMEOUT);
}

async function ask(text) {
  text = text.trim();
  if (!text || asking) return;
  state.askChat ||= [];
  const history = state.askChat.filter((m) => !m.pending && !m.error).slice(-8).map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text }));
  state.askChat.push({ id: uid(), role: 'user', text: text.slice(0, 1000), ts: Date.now() });
  const ans = { id: uid(), role: 'assistant', pending: true, text: '', ts: Date.now() };
  state.askChat.push(ans);
  if (state.askChat.length > 40) state.askChat = state.askChat.slice(-40);
  asking = true;
  renderSummary(false);
  $('#sum-scroll').scrollTop = $('#sum-scroll').scrollHeight;
  const sum = summaryModel();
  const local = vm.answerLocally(text, sum, state);
  try {
    if (aiMode() === 'base') ans.text = local || 'Senza AI so rispondere a: come sto andando, cosa ho questa settimana, il mese, le scadenze e i progetti per nome. Per tutto il resto scegli un\'AI gratuita in ⋯ → Assistente AI.';
    else ans.text = (await askAi(text, sum, history)) || local || 'Non ho una risposta.';
  } catch (e) {
    ans.text = local ? `${e.code === 'timeout' ? 'L\'AI non risponde' : 'L\'AI ha avuto un problema'}: ecco cosa so.\n${local}` : errorText(e);
    ans.error = !local;
  }
  ans.pending = false;
  asking = false;
  save(state);
  renderSummary(false);
  $('#sum-scroll').scrollTop = $('#sum-scroll').scrollHeight;
}

// ---------------------------------------------------------------- il tuo mese (recap.js) e chiacchiere col tempo
let recapOpen = false, recapKey = null, recapBusy = false, timeAsking = false;
/** Quale mese aprire: quello chiesto, altrimenti il corrente (o il precedente nei primi giorni, se il corrente è vuoto). */
function recapDefaultKey() {
  const cur = monthKeyOf(Date.now());
  return +today().slice(8, 10) <= 5 && monthRecap(state, cur, Date.now()).empty ? prevMonthKey(cur) : cur;
}
function openRecap(key) {
  recapKey = /^\d{4}-\d{2}$/.test(key || '') ? key : recapDefaultKey();
  recapOpen = true;
  ((state.recaps ||= {})[recapKey] ||= {}).seen = true;
  save(state);
  if (summaryOpen) closeSummary();
  if (settingsOpen) closeSettings();
  setComposing(false);
  closePlus();
  const el = $('#recap');
  el.hidden = false;
  el.classList.remove('closing');
  $('#app').classList.add('sum-open', 'recap-open');
  $('#day').inert = $('#overview').inert = $('#composer').inert = $('#sum-fab').inert = true;
  renderRecap(true);
  recapAi();
}
function closeRecap() {
  recapOpen = false;
  const el = $('#recap');
  el.classList.add('closing');
  $('#app').classList.remove('sum-open', 'recap-open');
  $('#day').inert = $('#overview').inert = $('#composer').inert = false;
  $('#sum-fab').inert = mode !== 'overview';
  $('#rc-input').blur();
  glowSoon();
  setTimeout(() => { if (!recapOpen) { el.hidden = true; el.classList.remove('closing'); } }, 320);
}
const recapNow = () => monthRecap(state, recapKey, Date.now());
const recapAiOf = (r) => (state.recaps?.[r.key]?.hash === recapHash(r) ? state.recaps[r.key].ai : null);
function renderRecap(animate) {
  const r = recapNow();
  const ai = recapAiOf(r);
  const cur = monthKeyOf(Date.now());
  $('#rc-title').textContent = ai?.title || r.title;
  const card = (c, i) => `<article class="rc-card k-${c.kind}" style="--i:${i};--r:${i % 2 ? 0.8 : -0.8}deg${c.color && safeColor(c.color) ? `;--pc:${c.color}` : ''}">
    ${c.head ? `<h2>${esc(c.head)}</h2>` : ''}${c.big ? `<b class="rc-big">${esc(c.big)}</b>` : ''}${c.text ? `<p>${esc(c.text)}</p>` : ''}</article>`;
  let cards;
  if (ai) {
    const cover = r.chapters[0];
    cards = [card({ ...cover, text: ai.lines[0] }, 0), ...ai.lines.slice(1).map((l, k) => card({ kind: 'ai', text: l }, k + 1)), ai.next ? card({ kind: 'next', head: r.current ? 'Da qui a fine mese' : 'Il mese prossimo', text: ai.next }, ai.lines.length) : ''];
  } else cards = r.chapters.map(card);
  const bar = r.projects.length > 1 ? `<div class="rc-bar" role="img" aria-label="${esc(r.projects.map((p) => `${p.name} ${p.pct}%`).join(', '))}">${r.projects.map((p) => `<i style="--w:${Math.max(3, p.pct)}%;--pc:${safeColor(p.color) || 'var(--ink-3)'}"></i>`).join('')}</div>
    <div class="rc-legend" aria-hidden="true">${r.projects.slice(0, 4).map((p) => `<span style="--pc:${safeColor(p.color) || 'var(--ink-3)'}"><i></i>${esc(p.name)} ${p.pct}%</span>`).join('')}</div>` : '';
  const mode2 = aiMode();
  const meta = state.recaps?.[r.key];
  const note = ai ? `Raccontato da ${esc(meta?.model || 'l\'AI')} con i numeri calcolati da Tempo.`
    : recapBusy ? 'Sto scrivendo il racconto…'
    : mode2 === 'base' ? 'Con un\'AI (Gemini è gratis) il racconto diventa una storia a parole. ⋯ → Assistente AI.'
    : mode2 === 'local' ? 'Il modello sul telefono è piccolo per i racconti: qui parlano i numeri.' : '';
  let html = `<nav class="rc-months" aria-label="Mese">
      <button type="button" class="chip-btn" data-rc-month="${prevMonthKey(r.key)}" aria-label="Mese precedente: ${esc(monthName(prevMonthKey(r.key)))}">‹ ${esc(monthName(prevMonthKey(r.key)))}</button>
      <span>${esc(r.month)} ${r.year}</span>
      ${r.key < cur ? (() => { const [y, m] = r.key.split('-').map(Number); const nk = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; return `<button type="button" class="chip-btn" data-rc-month="${nk}" aria-label="Mese successivo: ${esc(monthName(nk))}">${esc(monthName(nk))} ›</button>`; })() : '<span class="chip-btn ghost" aria-hidden="true"></span>'}
    </nav>
    <div class="rc-cards${animate ? ' enter' : ''}">${cards.join('')}</div>${bar}
    ${note ? `<p class="rc-note">${note}${recapBusy ? ' <span class="sm-typing"><i></i><i></i><i></i></span>' : ''}</p>` : ''}
    <div class="rc-actions"><button type="button" class="btn" id="rc-share-2">Condividi</button>${ai && mode2 !== 'base' ? '<button type="button" class="btn ghost" id="rc-redo">Riscrivi</button>' : ''}</div>
    <div class="sm-ai rc-hint"><p>Puoi parlare con il tuo tempo: com'è andato il mese, perché qualcosa non funziona, come vorresti le prossime settimane.</p></div>`;
  for (const m of state.timeChat || []) {
    if (m.role === 'user') html += `<div class="sm-user"><p>${esc(m.text)}</p></div>`;
    else html += `<div class="sm-ai${m.error ? ' err' : ''}">${m.pending ? '<p class="sm-typing"><i></i><i></i><i></i></p>' : String(m.text).split(/\n+/).filter(Boolean).map((t) => `<p>${esc(t)}</p>`).join('')}</div>`;
  }
  const sc = $('#rc-scroll');
  const atEnd = sc.scrollTop + sc.clientHeight > sc.scrollHeight - 40;
  sc.innerHTML = html;
  if (animate) sc.scrollTop = 0; else if (atEnd) sc.scrollTop = sc.scrollHeight;
  $('#rc-send').disabled = timeAsking;
}

/** Con un'AI online (di solito la chiave Gemini dell'utente) il racconto lo scrive il modello più capace. */
async function recapAi(force = false) {
  const mode2 = aiMode();
  if (mode2 === 'base' || mode2 === 'local' || recapBusy || !navigator.onLine) return;
  const r = recapNow();
  if (r.empty) return;
  const h = recapHash(r);
  if (!force && state.recaps?.[r.key]?.hash === h && state.recaps[r.key].ai) return;
  recapBusy = true;
  renderRecap(false);
  try {
    const msgs = recapPrompt(r, state);
    let txt, model = null;
    if (mode2 === 'claude') { txt = await withTimeout((sig) => claudeAsk(state, msgs[0].content, [msgs[1]], sig), 60000); model = state.settings.model; }
    else { const out = await withTimeout((sig) => heavyComplete(state.settings, msgs, sig, true), 60000); txt = out.content; model = out.model; }
    const ai = sanitizeRecapAi(txt);
    if (ai) { state.recaps[r.key] = { ...(state.recaps[r.key] || {}), hash: h, ai, model, at: Date.now() }; save(state); }
  } catch (e) { console.warn('racconto del mese non disponibile', e); if (recapOpen) toast(errorText(e)); }
  recapBusy = false;
  if (recapOpen) renderRecap(false);
}

function shareRecap() {
  const r = recapNow();
  const text = recapText(r, recapAiOf(r)) + '\n— Tempo';
  if (navigator.share) navigator.share({ title: r.title, text }).catch(() => {});
  else navigator.clipboard?.writeText(text).then(() => toast('Copiato: incollalo dove vuoi')).catch(() => toast('Non riesco a copiare'));
}

/** Chiacchiere col tempo: il tuo tempo risponde con i numeri veri del mese (AI) o con ciò che sa il codice. */
async function timeAsk(text) {
  text = text.trim();
  if (!text || timeAsking) return;
  state.timeChat ||= [];
  const history = state.timeChat.filter((m) => !m.pending && !m.error).slice(-10).map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text }));
  state.timeChat.push({ id: uid(), role: 'user', text: text.slice(0, 1000), ts: Date.now() });
  const ans = { id: uid(), role: 'assistant', pending: true, text: '', ts: Date.now() };
  state.timeChat.push(ans);
  if (state.timeChat.length > 40) state.timeChat = state.timeChat.slice(-40);
  timeAsking = true;
  renderRecap(false);
  $('#rc-scroll').scrollTop = $('#rc-scroll').scrollHeight;
  const r = recapNow();
  const sum = summaryModel();
  const local = vm.answerLocally(text, sum, state);
  const mode2 = aiMode();
  try {
    if (mode2 === 'base') ans.text = /(mese|mensile|andat)/i.test(text) ? r.chapters.map((c) => c.text).slice(0, 3).join('\n') : (local || 'Senza AI non so rispondere a questo: posso solo raccontarti il mese. Puoi attivarla nelle Impostazioni.');
    else {
      const system = timeChatSystem(r, state, askSystem(state, plan, Date.now(), sum));
      const msgs = [...history, { role: 'user', content: text }];
      const run = (signal) => (mode2 === 'claude' ? claudeAsk(state, system, msgs, signal) : openAsk(state, system, msgs, signal));
      ans.text = (await (mode2 === 'local' ? run() : withTimeout(run, AI_TIMEOUT))) || local || 'Non ho una risposta.';
    }
  } catch (e) {
    ans.text = local ? `${e.code === 'timeout' ? 'L\'AI non risponde' : 'L\'AI ha avuto un problema'}: ecco cosa so.\n${local}` : errorText(e);
    ans.error = !local;
  }
  ans.pending = false;
  timeAsking = false;
  save(state);
  if (recapOpen) { renderRecap(false); $('#rc-scroll').scrollTop = $('#rc-scroll').scrollHeight; }
}

// ---------------------------------------------------------------- menu "+" e foto
function togglePlus(force) {
  const m = $('#plus-menu');
  const open = force ?? m.hidden;
  m.hidden = !open;
  $('#plus').classList.toggle('open', open);
  syncBar();
}
const closePlus = () => togglePlus(false);

let sheetPhoto = null; // { blob, url } nuova foto, oppure { remove: true }
let photoTarget = 'new';
function pickPhoto(target) {
  photoTarget = target;
  const inp = $('#photo-input');
  inp.value = '';
  inp.click();
}
async function onPhotoPicked(file) {
  if (!file) return;
  let blob;
  try { blob = await compressImage(file); } catch { toast('Non riesco a leggere questa foto'); return; }
  if (sheetPhoto?.url) URL.revokeObjectURL(sheetPhoto.url);
  sheetPhoto = { blob, url: URL.createObjectURL(blob) };
  if (photoTarget === 'new') openSheet(null, {}, true);
  else renderEditor();
}
// ---------------------------------------------------------------- scheda modifica
function openSheet(id, preset = {}, keepPhoto = false) {
  if (!keepPhoto) sheetPhoto = null;
  closePlus();
  if (id && String(id).startsWith('rec:')) { openRecSheet(id); return; }
  sheetMode = 'item';
  const it = id ? state.items.find((x) => x.id === id) : null;
  const isNew = !it;
  const v = it || { title: '', kind: 'task', date: selDay, start: null, duration: 45, priority: 2, energy: 2, window: null, deadline: null, status: 'todo', project: null, color: null, ...preset };
  ed = { title: v.title, kind: v.kind, date: v.date || null, start: v.start ?? null, duration: v.duration || 45, priority: v.priority || 2, energy: v.energy || 2,
    window: v.window || null, deadline: v.deadline || null, project: v.project || null, color: v.color || null, image: v.image || null, estimated: !!v.durationEstimated };
  const t = today(), tm = addDays(t, 1);
  const chip = (group, val, label, extra = '') => `<button type="button" class="ch" data-ed="${group}" data-v="${esc(String(val))}" ${extra}>${label}</button>`;
  const colors = [['', 'Carta'], ['rose', 'Rosa'], ['lilac', 'Lilla'], ['sage', 'Salvia'], ['sand', 'Sabbia'], ['sky', 'Cielo']];
  // perché è lì: le regole del motore che l'hanno messa a quell'ora (PAIR, «Explainability + Trust»)
  const why = it && it.status !== 'done' && it.kind === 'task' ? whyHtml(it.id) : '';
  $('#sheet-form').innerHTML = `
    <h2 id="sheet-title" class="sr-only">${isNew ? 'Nuova carta' : 'Modifica la carta'}</h2>
    <div class="ed-card" id="ed-card">
      <div class="ed-photo" id="ed-photo"></div>
      <textarea class="ed-title" name="title" rows="2" placeholder="Cosa devi fare?" aria-label="Titolo" maxlength="80">${esc(v.title)}</textarea>
      <div class="ed-sub" id="ed-sub"></div>
      <div class="ed-foot" id="ed-foot"></div>
    </div>
    <div class="ed-colors" role="radiogroup" aria-label="Colore della carta">
      ${colors.map(([c, l]) => `<button type="button" class="sw" data-ed="color" data-v="${c}" data-c="${c}" role="radio" aria-label="${l}"></button>`).join('')}
      <button type="button" class="sw photo" data-photo="pick" aria-label="Foto"><i class="ic ic-photo" aria-hidden="true"></i></button>
    </div>
    ${why}
    <section class="ed-row"><span class="ed-k">Quando</span><div class="chips-x">
      ${v.kind === 'task' ? chip('date', '', 'Quando vuoi') : ''}${chip('date', t, 'Oggi')}${chip('date', tm, 'Domani')}
      <label class="ch ch-in" data-ed-in="date"><span id="ed-date-l">Altro giorno</span><input type="date" id="ed-date" aria-label="Scegli il giorno"></label>
    </div></section>
    <section class="ed-row"><span class="ed-k">Ora</span><div class="chips-x">
      <span id="ed-free-wrap">${chip('start', '', 'La sceglie Tempo')}</span>
      <label class="ch ch-in" data-ed-in="start"><span id="ed-start-l">Scegli l'ora</span><input type="time" id="ed-start" aria-label="Scegli l'ora"></label>
    </div></section>
    <section class="ed-row"><span class="ed-k">Durata</span><div class="chips-x">
      ${[15, 30, 45, 60, 90, 120].map((m) => chip('duration', m, durLabel(m))).join('')}
      <span class="stepper"><button type="button" data-step="-5" aria-label="Meno 5 minuti">−</button><b id="ed-dur">${durLabel(ed.duration)}</b><button type="button" data-step="5" aria-label="Più 5 minuti">+</button></span>
    </div></section>
    ${(state.projects || []).length ? `<section class="ed-row"><span class="ed-k">Progetto</span><div class="chips-x">${chip('project', '', 'Nessuno')}${state.projects.map((p) => chip('project', p.id, `<i class="dot" style="--pc:${safeColor(p.color) || 'var(--accent)'}"></i>${esc(p.name)}`)).join('')}</div></section>` : ''}
    <details class="ed-more"><summary>Altro</summary>
      <section class="ed-row"><span class="ed-k">Tipo</span><div class="chips-x seg-c">${chip('kind', 'task', 'Flessibile')}${chip('kind', 'event', 'Orario fisso')}</div></section>
      <section class="ed-row"><span class="ed-k">Importante</span><div class="chips-x seg-c">${chip('priority', 3, '★ Sì')}${chip('priority', 2, 'Normale')}${chip('priority', 1, 'Può aspettare')}</div></section>
      <section class="ed-row"><span class="ed-k">Energia</span><div class="chips-x seg-c">${chip('energy', 1, 'Leggera')}${chip('energy', 2, 'Media')}${chip('energy', 3, 'Concentrazione')}</div></section>
      <section class="ed-row"><span class="ed-k">Fascia</span><div class="chips-x">${chip('window', '', 'Qualsiasi')}${Object.keys(WINDOWS).map((w) => chip('window', w, cap(w))).join('')}</div></section>
      <section class="ed-row"><span class="ed-k">Scadenza</span><div class="chips-x">${chip('deadline', '', 'Nessuna')}<label class="ch ch-in" data-ed-in="deadline"><span id="ed-dl-l">Scegli</span><input type="date" id="ed-dl" aria-label="Scadenza"></label></div></section>
    </details>
    <div class="ed-actions">
      ${isNew ? '' : `<div class="ed-quick">
        ${it.status === 'done' ? `<button type="button" data-sheet="reopen"><i class="ic ic-undo" aria-hidden="true"></i>Riapri</button>` : `<button type="button" data-sheet="done">${ICON_CHECK}Fatto</button>`}
        ${it.status !== 'done' && it.kind === 'task' && it.status !== 'doing' ? `<button type="button" data-sheet="start">${ICON_PLAY}Inizia</button>` : ''}
        ${it.status !== 'done' ? `<button type="button" data-sheet="tomorrow"><i class="ic ic-next" aria-hidden="true"></i>Domani</button>` : ''}
        ${it.kind === 'event' && it.date && it.start != null && it.status !== 'done' ? `<button type="button" data-sheet="propose"><i class="ic ic-share" aria-hidden="true"></i>Proponi</button>` : ''}
        <button type="button" data-sheet="delete" class="danger"><i class="ic ic-x" aria-hidden="true"></i>Elimina</button>
      </div>`}
      <button type="submit" class="btn primary ed-save">${isNew ? 'Aggiungi' : 'Salva'}</button>
    </div>`;
  $('#sheet-form').dataset.id = it ? it.id : '';
  renderEditor();
  showSheet();
  if (isNew && !keepPhoto) setTimeout(() => $('#sheet-form .ed-title').focus(), 300);
}

/** «Perché a quest'ora»: il primo blocco dell'attività nel piano e i motivi del motore. Niente se non è nel piano. */
function whyHtml(id) {
  for (const [d, p] of Object.entries(plan)) {
    const b = p.blocks.find((x) => x.id === id);
    if (!b) continue;
    const lines = vm.whyLines(b, today());
    if (!lines.length) return '';
    const hint = b.type === 'flex' ? '<p class="ed-why-n">Non ti va? Scegli tu giorno e ora qui sotto.</p>' : '';
    return `<details class="ed-more ed-why"><summary>Perché ${esc(dayLabel(d, today()))} alle ${fmtMin(b.start)}</summary><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>${hint}</details>`;
  }
  return '';
}

// ---- impegno ricorrente: si modifica come una carta (titolo, orario, giorni, colore)
let sheetMode = 'item', red = null;
const WD_SHORT = ['L', 'M', 'M', 'G', 'V', 'S', 'D'], WD_ORDER = [1, 2, 3, 4, 5, 6, 0];
const WD_FULL = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
function openRecSheet(id) {
  const [, recId, day] = String(id).split(':');
  const r = state.recurring.find((x) => x.id === recId);
  if (!r) return;
  sheetMode = 'rec';
  ed = null;
  red = { id: r.id, day, title: r.title, start: r.start, end: r.end, weekdays: [...r.weekdays], color: r.color || null };
  const ck = r.checklist || [];
  const colors = [['', 'Carta'], ['rose', 'Rosa'], ['lilac', 'Lilla'], ['sage', 'Salvia'], ['sand', 'Sabbia'], ['sky', 'Cielo']];
  $('#sheet-form').innerHTML = `
    <h2 id="sheet-title" class="sr-only">Impegno di ogni settimana</h2>
    <div class="ed-card event" id="ed-card">
      <textarea class="ed-title" name="title" rows="2" aria-label="Titolo" maxlength="80">${esc(r.title)}</textarea>
      <div class="ed-sub" id="ed-sub"></div>
      <div class="ed-foot"><span>Ogni settimana</span></div>
    </div>
    <div class="ed-colors" role="radiogroup" aria-label="Colore della carta">
      ${colors.map(([c, l]) => `<button type="button" class="sw" data-rc="${c}" data-c="${c}" role="radio" aria-label="${l}"></button>`).join('')}
    </div>
    <section class="ed-row"><span class="ed-k">Orario</span><div class="chips-x">
      <label class="ch ch-in on"><span id="rec-start-l"></span><input type="time" id="rec-start" aria-label="Inizio"></label>
      <label class="ch ch-in on"><span id="rec-end-l"></span><input type="time" id="rec-end" aria-label="Fine"></label>
    </div></section>
    <section class="ed-row"><span class="ed-k">Giorni</span><div class="chips-x days">
      ${WD_ORDER.map((d) => `<button type="button" class="ch day" data-rd="${d}" aria-label="${WD_FULL[d]}">${WD_SHORT[WD_ORDER.indexOf(d)]}</button>`).join('')}
    </div></section>
    ${ck.length ? `<section class="ed-row"><span class="ed-k">Da fare qui</span><div class="ed-ck">${ck.map((x) => `<div class="row"><span class="lbl${x.done ? ' done' : ''}">${esc(x.text)}</span><button type="button" class="x" data-rmck="${esc(r.id)}|${esc(x.id)}" aria-label="Togli ${esc(x.text)}">×</button></div>`).join('')}</div></section>` : ''}
    <div class="ed-actions">
      <div class="ed-quick">
        <button type="button" data-sheet="skip" data-rec="${esc(r.id)}" data-day="${esc(day)}"><i class="ic ic-next" aria-hidden="true"></i>Salta ${esc(dayLabel(day, today()))}</button>
        <button type="button" data-sheet="delrec" data-rec="${esc(r.id)}" class="danger"><i class="ic ic-x" aria-hidden="true"></i>Elimina</button>
      </div>
      <button type="submit" class="btn primary ed-save">Salva</button>
    </div>`;
  $('#sheet-form').dataset.id = '';
  renderRec();
  showSheet();
}
function renderRec() {
  if (!red) return;
  const f = $('#sheet-form');
  for (const b of f.querySelectorAll('[data-rc]')) { const on = (red.color || '') === b.dataset.rc; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }
  for (const b of f.querySelectorAll('[data-rd]')) { const on = red.weekdays.includes(+b.dataset.rd); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  $('#rec-start').value = fmtMin(red.start); $('#rec-end').value = fmtMin(red.end);
  $('#rec-start-l').textContent = 'Dalle ' + fmtMin(red.start); $('#rec-end-l').textContent = 'alle ' + fmtMin(red.end);
  $('#ed-card').dataset.c = red.color || '';
  const days = WD_ORDER.filter((d) => red.weekdays.includes(d));
  const dl = days.length === 7 ? 'Tutti i giorni' : days.join() === '1,2,3,4,5' ? 'Dal lunedì al venerdì' : days.map((d) => WD_FULL[d]).join(', ');
  $('#ed-sub').textContent = `${cap(dl || 'nessun giorno')} · ${fmtMin(red.start)}–${fmtMin(red.end)}`;
}
function saveRec() {
  const title = $('#sheet-form').title.value.trim().slice(0, 80);
  if (!title) { toast('Serve un titolo'); return; }
  if (!red.weekdays.length) { toast('Scegli almeno un giorno'); return; }
  if (red.end <= red.start) { toast('La fine deve venire dopo l\'inizio'); return; }
  const r = red;
  commit('Impegno ricorrente', () => { applyOps(state, [{ action: 'update_recurring', id: r.id, title, start_time: fmtMin(r.start), end_time: fmtMin(r.end), weekdays: r.weekdays, color: r.color }]); });
  closeSheet();
  toastUndo('Salvato: vale per tutte le settimane');
}

// ---- la pausa dopo il lavoro: quanto dura (o niente)
function openRestSheet() {
  sheetMode = 'rest';
  ed = null; red = null;
  const cur = state.prefs.decompress ?? 45;
  $('#sheet-form').innerHTML = `
    <h2 id="sheet-title" class="sr-only">Pausa dopo il lavoro</h2>
    <div class="ed-card" id="ed-card"><div class="ed-title" style="padding-bottom:4px">Cena e pausa</div>
      <div class="ed-sub">Dopo il lavoro tengo libero questo tempo prima delle attività.</div><div class="ed-foot"><span>Pausa</span></div></div>
    <section class="ed-row"><span class="ed-k">Quanto dura</span><div class="chips-x">
      ${[0, 15, 30, 45, 60, 90].map((m) => `<button type="button" class="ch${m === cur ? ' on' : ''}" data-dec="${m}" aria-pressed="${m === cur}">${m ? durLabel(m) : 'Niente pausa'}</button>`).join('')}
    </div></section>
    <div class="ed-actions"><button type="button" class="btn ed-save" data-sheet="close">Chiudi</button></div>`;
  $('#sheet-form').dataset.id = '';
  showSheet();
}

/** Una nuova scadenza per un obiettivo: tre scelte rapide o un giorno preciso. */
function openGoalDateSheet(gid) {
  const g = (state.goals || []).find((x) => x.id === gid);
  if (!g) return;
  sheetMode = 'goal-date';
  ed = null; red = null;
  const t = today();
  const [y, m, d] = t.split('-').map(Number);
  const opts = [['Tra 2 settimane', addDays(t, 14)], ['Tra un mese', dateKey(new Date(y, m, d))], ['Tra 3 mesi', dateKey(new Date(y, m + 2, d))]];
  $('#sheet-form').innerHTML = `
    <h2 id="sheet-title" class="sr-only">Nuova data</h2>
    <div class="ed-card" id="ed-card"><div class="ed-title" style="padding-bottom:4px">${esc(g.title)}</div>
      <div class="ed-sub">Scegli la nuova scadenza: ridistribuisco le sessioni fino a lì.</div><div class="ed-foot"><span>Obiettivo</span></div></div>
    <section class="ed-row"><span class="ed-k">Nuova data</span><div class="chips-x">
      ${opts.map(([l, v]) => `<button type="button" class="ch" data-gdate="${v}" data-gid="${esc(g.id)}">${l}</button>`).join('')}
      <label class="ch ch-in"><span>Scegli il giorno</span><input type="date" id="gd-date" data-gid="${esc(g.id)}" min="${addDays(t, 1)}" aria-label="Scegli il giorno"></label>
    </div></section>
    <div class="ed-actions"><button type="button" class="btn ed-save" data-sheet="close">Chiudi</button></div>`;
  $('#sheet-form').dataset.id = '';
  showSheet();
}
function setGoalDate(gid, date) {
  if (!date || date <= today()) return;
  let res = null;
  commit('Scadenza spostata', () => { res = answerObservation(state, 'extend', `${gid}|${date}`, { now: Date.now(), plan }); });
  closeSheet();
  if (res) toastUndo(res.toast);
}

/** Aggiorna anteprima e scelte dell'editor senza ridisegnarlo (il fuoco resta dov'è). */
let ed = null;
function renderEditor() {
  if (!ed) return;
  const f = $('#sheet-form');
  const t = today();
  for (const b of f.querySelectorAll('[data-ed]')) {
    const g = b.dataset.ed, val = b.dataset.v;
    const cur = ed[g] == null ? '' : String(ed[g]);
    const on = cur === val;
    b.classList.toggle('on', on);
    b.setAttribute(b.getAttribute('role') === 'radio' ? 'aria-checked' : 'aria-pressed', on);
  }
  const custom = (key, inId, lblId, fmt) => {
    const inp = $(inId), l = $(lblId);
    if (!inp) return;
    const val = ed[key];
    const isCustom = val != null && (key !== 'date' || (val !== t && val !== addDays(t, 1)));
    inp.value = val == null ? '' : key === 'start' ? fmtMin(val) : val;
    l.textContent = isCustom ? fmt(val) : (key === 'date' ? 'Altro giorno' : key === 'start' ? 'Scegli l\'ora' : 'Scegli');
    inp.closest('.ch').classList.toggle('on', isCustom);
  };
  const dayTxt = (k) => cap(dateOf(k).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' }));
  custom('date', '#ed-date', '#ed-date-l', dayTxt);
  custom('start', '#ed-start', '#ed-start-l', fmtMin);
  custom('deadline', '#ed-dl', '#ed-dl-l', dayTxt);
  $('#ed-free-wrap').hidden = ed.kind === 'event';
  $('#ed-dur').textContent = durLabel(ed.duration);
  // anteprima: la carta com'è
  const card = $('#ed-card');
  card.dataset.c = ed.color || '';
  card.classList.toggle('event', ed.kind === 'event');
  const photo = sheetPhoto?.url || (!sheetPhoto?.remove && ed.image ? cachedImageUrl(ed.image) : null);
  card.classList.toggle('has-photo', !!photo);
  $('#ed-photo').innerHTML = photo ? `<img src="${esc(photo)}" alt=""><button type="button" class="ed-rm" data-photo="remove" aria-label="Togli la foto">×</button>` : '';
  if (!photo && ed.image && !sheetPhoto?.remove) imageUrl(ed.image).then((u) => { if (u && ed?.image) renderEditor(); }).catch(() => {});
  const when = [ed.date ? (ed.date === t ? 'Oggi' : ed.date === addDays(t, 1) ? 'Domani' : dayTxt(ed.date)) : 'Quando vuoi', ed.start != null ? fmtMin(ed.start) : ed.kind === 'task' ? 'ora scelta da Tempo' : 'serve un orario', durLabel(ed.duration)];
  $('#ed-sub').textContent = when.join(' · ');
  const pr = ed.project ? projectOf(state, ed.project) : null;
  $('#ed-foot').innerHTML = `${pr ? projMark(pr) + `<span>${esc(pr.name)}</span>` : `<span>${ed.kind === 'event' ? 'Impegno fisso' : 'Attività'}</span>`}${ed.priority === 3 ? '<b class="ed-star" aria-label="Importante">★</b>' : ''}`;
}

// la scheda: se si apre toccando una carta, la carta si solleva e diventa l'anteprima dell'editor
let sheetFrom = null, sheetOpener = null, sheetTimer = 0;
function showSheet() {
  const sh = $('#sheet'), from = sheetFrom;
  sheetFrom = null;
  clearTimeout(sheetTimer);
  sh.classList.remove('closing');
  sh.classList.toggle('zoom', !!from && !matchMedia('(prefers-reduced-motion: reduce)').matches);
  sh.hidden = false; $('#sheet-backdrop').hidden = false;
  $('#sheet-bar-t').textContent = sh.querySelector('#sheet-title')?.textContent || '';
  sh.scrollTop = 0;
  const app = $('#app');
  if (!app.inert) {
    const ae = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    sheetOpener = ae ? { el: ae, id: ae.closest?.('[data-item]')?.dataset.item || null } : null;
    app.inert = true;
  }
  const card = sh.querySelector('#ed-card');
  if (!from || !card || !sh.classList.contains('zoom')) return;
  const to = card.getBoundingClientRect();
  const s = from.width / to.width;
  card.animate([
    { translate: `${from.left - to.left + (from.width - to.width) / 2}px ${from.top - to.top + (from.height - to.height * s) / 2}px`, scale: `${s}`, rotate: '0deg' },
    { translate: '0 0', scale: '1' },
  ], { duration: 640, easing: SPRING });
}
function closeSheet() {
  const sh = $('#sheet'), bd = $('#sheet-backdrop');
  const app = $('#app'), opener = sheetOpener;
  sheetOpener = null; app.inert = false; // sempre, anche se la scheda è già nascosta
  if (sh.hidden) return;
  // l'elemento che l'aveva aperta può essere stato ridisegnato: si cerca per id, poi si ripiega sul collage
  let target = opener && document.contains(opener.el) ? opener.el : null;
  if (!target && opener?.id) target = [...document.querySelectorAll('[data-item]')].find((e) => e.dataset.item === opener.id && !e.closest('#sheet')) || null;
  if (!target && opener) {
    target = $('.now-anchor') || $('#collage') || null;
    if (target && !target.matches('a, button, input, textarea, select, [tabindex]')) target.setAttribute('tabindex', '-1');
  }
  target?.focus({ preventScroll: true });
  sh.classList.add('closing'); bd.classList.add('closing');
  clearTimeout(sheetTimer);
  sheetTimer = setTimeout(() => { sh.hidden = true; bd.hidden = true; sh.classList.remove('closing'); bd.classList.remove('closing'); }, 260);
}

function readSheet() {
  return { ...ed, title: $('#sheet-form').title.value.trim().slice(0, 80) };
}

async function sheetSave() {
  const id = $('#sheet-form').dataset.id;
  const v = readSheet();
  if (!v.title) { toast('Serve un titolo'); return; }
  if (v.kind === 'event' && v.start == null) { toast('Un impegno fisso ha bisogno di un orario'); return; }
  if (v.kind === 'event' && !v.date) v.date = selDay;
  const old = id ? state.items.find((x) => x.id === id) : null;
  try {
    if (sheetPhoto?.blob) {
      const imgId = 'img_' + uid() + uid();
      await putImage(imgId, sheetPhoto.blob);
      if (old?.image) deleteImage(old.image).catch(() => {});
      v.image = imgId;
    } else if (sheetPhoto?.remove && old?.image) {
      deleteImage(old.image).catch(() => {});
      v.image = null;
    }
  } catch { toast('Non sono riuscito a salvare la foto'); }
  sheetPhoto = null;
  const newId = id || uid();
  changedIds = new Set([newId]);
  setTimeout(() => { changedIds = new Set(); }, 2500);
  const clean = {
    title: v.title, kind: v.kind === 'event' ? 'event' : 'task', date: v.date || null, start: v.start ?? null,
    duration: Math.max(5, Math.min(960, Math.round(v.duration) || 30)), priority: [1, 2, 3].includes(v.priority) ? v.priority : 2,
    energy: [1, 2, 3].includes(v.energy) ? v.energy : 2, window: WINDOWS[v.window] ? v.window : null, deadline: v.deadline || null,
    project: v.project && projectOf(state, v.project) ? v.project : null, color: v.color || null,
  };
  if ('image' in v) clean.image = v.image;
  clean.goalId = clean.project ? (state.goals || []).find((g) => g.projectId === clean.project)?.id || null : null;
  const undoId = commit(id ? 'Modifica manuale' : 'Nuova attività', () => {
    if (old) {
      if (old.duration !== clean.duration) { old.durationEstimated = false; old.baseDuration = null; }
      Object.assign(old, clean, { updatedAt: Date.now() });
      if (state.anchors) delete state.anchors[id];
    } else {
      state.items.push({ id: newId, ...clean, durationEstimated: false, status: 'todo', startedAt: null, doneAt: null, actual: null, dependsOn: [], notes: '', spent: 0, createdAt: Date.now(), updatedAt: Date.now() });
    }
    applyOps(state, []); // abitudini e controlli dopo la modifica
  });
  closeSheet();
  const w = whereIs(newId), t = shortTitle(clean.title), f = clean.kind === 'event' ? 'o' : 'a';
  const at = w ? `, ${w.text}` : clean.date ? `, ${dayWord(clean.date)}` : '';
  toast(id ? `${t}: modifiche salvate${at}.` : `${t}: aggiunt${f}${at}.`, undoAction(undoId));
}

/** Dove cade ora un'attività: il primo blocco ancora da fare nei prossimi giorni, «domani, 11:15». */
function whereIs(id) {
  for (const d of Object.keys(plan).sort()) {
    const b = plan[d].blocks.find((x) => x.id === id && x.type !== 'done');
    if (b) return { day: d, start: b.start, text: `${dayWord(d)}, ${fmtMin(b.start)}` };
  }
  return null;
}
/** «oggi», «domani», «giovedì 15» (dopo «a»: «a domani», «a giovedì 15»). */
function dayWord(d) {
  const t = today();
  if (d === t) return 'oggi';
  if (d === addDays(t, 1)) return 'domani';
  return dateOf(d).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric' });
}
/**
 * La frase del toast dopo un'azione rapida: cosa è successo e quando (una riga, titolo corto).
 * Si basa su quello che `applyOps` ha davvero fatto (res.log), poi guarda dove cade ora nel piano.
 */
function actionToast(action, it, res) {
  const t = shortTitle(it.title), f = it.kind === 'event' ? 'o' : 'a';
  const now = state.items.find((x) => x.id === it.id) || it;
  const w = whereIs(it.id);
  if (action === 'complete') return `${t}: fatt${f}${now.actual ? `, ${now.actual} min reali` : ''}.`;
  if (action === 'delete') return `${t} eliminat${f}.`;
  if (action === 'reopen') return `${t}: riapert${f}.`;
  if (action === 'start') return `${t}: iniziat${f}.`;
  if (action === 'move') {
    const to = w ? w.text : now.date ? dayWord(now.date) : null;
    return to ? `${t}: spostat${f} a ${to}.` : `${t}: spostat${f}.`;
  }
  if (action === 'skip') return w ? `${t}: rimandat${f}, ora ${w.text}.` : `${t}: rimandat${f}, non entra nei prossimi giorni.`;
  if (action === 'progress') {
    if (now.status === 'done') return `${t}: fatt${f}, ${now.spent} min in tutto.`;
    return `${t}: fatti ${now.spent} min, ne mancano ${Math.max(0, now.duration - (now.spent || 0))}.`;
  }
  const line = (res?.log?.[0] || '').replace(/^\S+\s/, '');
  return line ? line.replace(it.title, () => t) + '.' : `${t}: fatto.`;
}

/** Esegue un'azione su un'attività. Restituisce l'id per annullare (o null se non è cambiato niente). */
function quickOp(action, id, extra = {}, opts = {}) {
  const it = state.items.find((x) => x.id === id);
  if (!it) return null;
  const label = { complete: 'Fatto', start: 'Iniziata', reopen: 'Riaperta', delete: 'Eliminata', move: 'Spostata', progress: 'Segnato in parte', skip: 'Rimandata' }[action];
  const snapshot = { ...it };
  let res = null;
  const undoId = commit(`${label}: ${it.title}`, () => { res = applyOps(state, [{ action, id, ...extra }]); }, opts);
  closeSheet();
  if (res && !res.log.length) { // non è cambiato niente: niente da annullare
    popUndo(state, undoId); replan(); renderAll();
    toast(`${shortTitle(it.title)}: non è cambiato niente.`);
    return null;
  }
  // una sessione di un obiettivo: quanto manca e quando è la prossima
  const note = action === 'complete' ? sessionDoneNote(state, id, plan, Date.now()) : null;
  if (note) {
    const text = note.text.replace(it.title, () => shortTitle(it.title));
    toast(text, [undoAction(undoId), ...(note.nextId ? [{ label: 'Sposta', fn: () => openSheet(note.nextId) }] : [])]);
    return undoId;
  }
  toast(actionToast(action, snapshot, res), undoAction(undoId));
  return undoId;
}

/** Le risposte alle osservazioni del companion (la logica sta in companion.js: answerObservation). */
function briefAction(act, arg, obsId) {
  // hai risposto: l'osservazione si chiude (e, se diceva «ho aggiornato le stime», da ora è detto)
  if (obsId && obsId !== 'welcome') closeObservation(state, obsId, Date.now());
  if (act === 'goal-more') { save(state); renderDayView(false); $('#input').focus(); toast('Dimmi il prossimo passo: lo metto al posto giusto.'); return; }
  if (act === 'backup') { exportData(); renderDayView(false); return; }
  if (act === 'goal-date') { openGoalDateSheet(arg); return; }
  if (act === 'recap') { save(state); renderDayView(false); openRecap(arg); return; }
  let res = null;
  const undoId = commit('Risposta al companion', () => { res = answerObservation(state, act, arg, { now: Date.now(), plan }); });
  if (!res) { popUndo(state, undoId); replan(); renderAll(); return; }
  if (res.plain) toast(res.toast); else toastUndo(res.toast);
}

/** Bentornato: le attività senza scadenza di prima dell'assenza vanno in archivio (si possono riavere con Annulla). */
function archiveOld() {
  const items = clone(welcomeArchive(state));
  if (!items.length) return;
  const ids = items.map((x) => x.id);
  const done = () => {
    commit('Archiviate', () => applyArchive(state, ids, Date.now()));
    toastUndo(items.length === 1 ? 'Archiviata' : `${items.length} attività archiviate`);
  };
  if (typeof indexedDB === 'undefined') { done(); return; }
  archivePut(items.map((x) => ({ ...x, archivedAt: Date.now() }))).then(() => { archived = [...archived.filter((x) => !ids.includes(x.id)), ...items]; done(); })
    .catch(() => toast('Non riesco a scrivere l\'archivio: riprova tra poco.'));
}

// ---------------------------------------------------------------- presentazione
// Quattro domande, una alla volta: cosa vuoi ottenere, cosa non si sposta, su cosa lavori, come rendi meglio.
const ONB = vm.onboarding().map((x) => ({ k: x.key, kick: x.kick, q: x.q, sub: x.sub, ph: x.placeholder, ex: x.examples }));
let onbStep = 0;
const onbAns = {};
/** Mentre la presentazione è aperta, il resto dell'app non si raggiunge (né col tocco né con lo screen reader). */
function setBackgroundInert(on) {
  for (const sel of ['#day', '#overview', '#composer', '#sum-fab', '.glow', '#panel']) { const el = $(sel); if (el) el.inert = on; }
}
function openOnboarding() {
  onbStep = 0;
  setBackgroundInert(true);
  for (const k in onbAns) delete onbAns[k];
  const o = $('#onb');
  o.hidden = false; o.classList.remove('closing');
  setComposing(false);
  renderOnb();
}
function renderOnb() {
  const st = ONB[onbStep];
  $('#onb-dots').innerHTML = ONB.map((_, i) => `<i class="${i === onbStep ? 'on' : ''}"></i>`).join('');
  $('#onb-skip').textContent = onbStep === 0 ? 'Salta' : 'Dopo';
  const body = $('#onb-body');
  body.innerHTML = `<div class="onb-k">${esc(st.kick)}</div><h2 class="onb-q">${esc(st.q)}</h2><p class="onb-sub">${esc(st.sub)}</p>
    ${st.k ? `<div><textarea class="onb-in" id="onb-in" rows="4" aria-label="${esc(st.q)}" placeholder="${esc(st.ph)}">${esc(onbAns[st.k] || '')}</textarea><div class="onb-ex">${st.ex.map((x) => `<button type="button" data-ex="${esc(x)}" aria-label="Aggiungi: ${esc(x)}">${esc(x)}</button>`).join('')}</div></div>` : ''}`;
  animateIn(body, 900);
  $('#onb-next').textContent = onbStep === 0 ? 'Iniziamo' : onbStep === ONB.length - 1 ? 'Costruisci le mie giornate' : 'Avanti';
}
function onbSave() {
  const st = ONB[onbStep];
  const inp = $('#onb-in');
  if (st.k && inp) onbAns[st.k] = inp.value.trim();
}
function closeOnboarding() {
  const o = $('#onb');
  o.classList.add('closing');
  setBackgroundInert(false);
  setTimeout(() => { o.hidden = true; o.classList.remove('closing'); }, 360);
  state.onboarded = true;
  save(state);
  releaseInviteHash();
}
// Dopo le domande: cosa ho capito, cosa no (da riscrivere), i primi 7 giorni. Solo allora si applica.
let onbReview = null;
async function reviewOnboarding() {
  onbSave();
  let r = contextReview(onbAns, today(), state, Date.now());
  if (!r.ops.some((o) => o.action !== 'remember') && !r.missed.length) { closeOnboarding(); return; }
  onbReview = { ...r, loading: aiMode() !== 'base' && r.ops.some((o) => o.action === 'plan_goal') };
  renderReview();
  if (onbReview.loading) {
    // con un'AI attiva le sessioni degli obiettivi le propone l'AI: l'anteprima mostra quelle vere
    await aiPlans(r.ops);
    if (!onbReview) return;
    r = contextReview(onbAns, today(), state, Date.now(), r.ops);
    onbReview = { ...r, loading: false };
    renderReview();
  }
}
const reviewDay = (k) => (k === today() ? 'Oggi' : k === addDays(today(), 1) ? 'Domani' : cap(dateOf(k).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric' })));
function renderReview() {
  const r = onbReview;
  $('#onb-dots').innerHTML = ONB.map(() => '<i></i>').join('') + '<i class="on"></i>';
  $('#onb-skip').textContent = 'Indietro';
  const body = $('#onb-body');
  body.classList.add('review');
  body.innerHTML = `<div class="onb-k">Ecco cosa ho capito</div><h2 class="onb-q">Controlla, poi partiamo.</h2>
    <ul class="onb-list">${r.understood.map((l) => `<li>${saidLine(l)}</li>`).join('') || '<li>Niente di concreto, per ora.</li>'}</ul>
    ${r.missed.length ? `<div class="onb-k2">Non ho capito</div>${r.missed.map((m, i) => `<div class="onb-miss"><p>Non ho capito: «${esc(m.text)}». Riscrivila, oppure lasciala: resta tra le note.</p>
      <div class="onb-redo"><textarea rows="2" id="onb-miss-${i}" aria-label="Riscrivi: ${esc(m.text)}">${esc(m.text)}</textarea><button type="button" class="btn" data-redo="${i}">Riprova</button></div></div>`).join('')}` : ''}
    <div class="onb-k2">I prossimi 7 giorni</div>
    ${r.loading ? '<p class="onb-sub">Preparo le sessioni…</p>' : `<div class="onb-week">${r.week.map((d) => `<div class="ow-day"><b>${esc(reviewDay(d.day))}</b><span>${d.items.length ? d.items.slice(0, 4).map((x) => `${fmtMin(x.start)} ${esc(x.title)}`).join(' · ') + (d.items.length > 4 ? ` · +${d.items.length - 4}` : '') : 'Libero'}</span></div>`).join('')}</div>`}`;
  animateIn(body, 900);
  $('#onb-next').textContent = 'Va bene, costruisci le giornate';
  $('#onb-next').disabled = !!r.loading;
}
function leaveReview() {
  onbReview = null;
  $('#onb-body').classList.remove('review');
  $('#onb-next').disabled = false;
}
async function finishOnboarding() {
  const ops = onbReview?.ops || [];
  leaveReview();
  closeOnboarding();
  if (!ops.length) return;
  const goalsBefore = new Set(state.goals.map((g) => g.id));
  let res;
  const undoId = commit('Il tuo contesto', () => { res = applyOps(state, ops); });
  renderDayView(true);
  goalFits();
  const lines = state.goals.filter((g) => !goalsBefore.has(g.id)).map((g) => planSummary(state, g, Date.now(), fitCache?.long)).filter(Boolean);
  addMsg({ role: 'assistant', text: lines.join(' ') || 'Fatto: ho il tuo contesto. Dimmi cosa vuoi ottenere e preparo le sessioni.', changes: res.log.filter((l) => /^[◎⟳]/.test(l)), applied: true, undoId });
}

/**
 * Con un'AI attiva, il piano di ogni nuovo obiettivo lo propone l'AI (JSON validato, tetto alle sessioni).
 * Se l'AI non risponde in tempo o sbaglia formato, resta il modello per categoria.
 */
async function aiPlans(ops) {
  const mode = aiMode();
  if (mode === 'base') return;
  for (const o of ops) {
    if (o.action !== 'plan_goal' || o.sessions) continue;
    const g0 = ops.find((x) => x.action === 'set_goal' && x.title === o.title);
    if (!g0) continue;
    const goal = { title: g0.title, note: g0.note, due: g0.deadline || null, projectId: (state.projects || []).find((p) => p.name.toLowerCase() === String(g0.project || '').toLowerCase())?.id };
    try {
      const raw = await withTimeout((signal) => (mode === 'claude' ? claudeGoalPlan(state, goal, Date.now(), signal) : openGoalPlan(state, goal, Date.now(), signal)), 25000);
      const v = validatePlan(raw);
      if (v) o.sessions = v;
    } catch (e) { console.warn('piano AI non disponibile, uso il modello', e); }
  }
}

// ---------------------------------------------------------------- impostazioni
let settingsOpen = false;
let settingsOpener = null;
function openSettings() {
  if (!settingsOpen) {
    const ae = document.activeElement;
    settingsOpener = ae instanceof HTMLElement && ae !== document.body ? ae : $('#open-settings');
  }
  settingsOpen = true;
  setComposing(false);
  closePlus();
  const p = $('#panel');
  p.hidden = false;
  p.classList.remove('closing');
  // modale: lo sfondo non si raggiunge né col tocco né con lo screen reader
  $('#day').inert = $('#overview').inert = $('#composer').inert = $('#sum-fab').inert = true;
  renderSettings();
  animateIn($('#settings'));
  ensureFreeModels();
  p.focus({ preventScroll: true });
}
function closeSettings() {
  if (!settingsOpen) return;
  settingsOpen = false;
  const p = $('#panel');
  $('#day').inert = $('#overview').inert = $('#composer').inert = false;
  $('#sum-fab').inert = mode !== 'overview';
  const back = settingsOpener; settingsOpener = null;
  if (back && document.contains(back) && !back.closest('[inert]')) back.focus({ preventScroll: true });
  p.classList.add('closing');
  setTimeout(() => { if (!settingsOpen) { p.hidden = true; p.classList.remove('closing'); } }, 300);
}
// ---------------------------------------------------------------- impostazioni / memoria
/** Cosa esce dal telefono con il motore scelto (PAIR, «Data Collection» e «Explainability + Trust»): detto dove scegli. */
function sentText(prov, preset) {
  if (prov === 'base') return 'Niente esce dal telefono: le frasi le capisco qui.';
  if (prov === 'local') return 'Niente esce dal telefono: il modello gira qui. Solo il primo avvio scarica il modello.';
  const where = prov === 'claude' ? 'Anthropic' : (ONLINE_PRESETS[preset]?.label || 'il servizio scelto');
  return `Quando scrivi nella barra o chiedi un riepilogo mando a ${esc(where)}: la frase, gli ultimi messaggi, attività con note e liste, piano dei prossimi giorni, obiettivi, progetti, impegni, preferenze, durate reali e quello che ricordo di te. Le foto restano qui.`;
}
function renderSettings() {
  const P = state.prefs, S = state.settings;
  const ctxv = vm.context({ state, now: Date.now(), fits: goalFits() });
  const st = computeStats(state);
  const prov = S.provider || (S.apiKey ? 'claude' : 'base');
  const preset = presetOf(S);
  const listed = S.freeModelsPreset === preset || (!S.freeModelsPreset && preset === 'openrouter') ? (S.freeModels || []) : [];
  const wd = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
  $('#settings').innerHTML = `
    <p class="ctx-intro">Quello che so di te. Cambialo qui o dimmelo nella barra.</p>

    <div class="group"><h2>Obiettivi</h2>
      ${ctxv.goals.map((g) => `<div class="goal" style="--pc:${safeColor(g.project?.color) || 'var(--accent)'}">
        <div class="goal-t">${esc(g.title)}</div>
        <div class="goal-m">${g.project ? `<span><i class="proj"></i>${esc(g.project.name)}</span>` : ''}<span>${g.dueText}${g.dueDate ? ' · ' + esc(g.dueDate) : ''}</span>${g.sessions.total ? `<span>${g.sessions.done} di ${plural(g.sessions.total, 'sessione', 'sessioni')}</span>` : ''}${g.late ? `<span>${plural(g.late, 'sessione non entra', 'sessioni non entrano')}</span>` : ''}</div>
        <button class="x" data-delgoal="${esc(g.id)}" aria-label="Rimuovi l'obiettivo ${esc(g.title)}">×</button></div>`).join('')}
      ${ctxv.habits.map((h) => `<div class="card"><div class="row"><span class="lbl">${esc(h.text)}</span><button class="x" data-delhabit="${esc(h.id)}" aria-label="Rimuovi l'abitudine ${esc(h.title)}">×</button></div></div>`).join('')}
      <div class="card"><div class="row"><input type="text" class="wide" id="goal-new" placeholder="Es. far uscire l'EP tra 6 settimane" enterkeyhint="done"><button class="btn" id="goal-add">Aggiungi</button></div></div>
    </div>
    ${ctxv.goalsDone.length ? `<div class="group"><h2>Obiettivi raggiunti</h2>
      ${ctxv.goalsDone.map((g) => `<div class="goal done" style="--pc:${safeColor(g.project?.color) || 'var(--accent)'}"><div class="goal-t">${esc(g.title)}</div><div class="goal-m"><span>${esc(g.text)}</span></div></div>`).join('')}
    </div>` : ''}

    <div class="group"><h2>Progetti</h2>
      <div class="chips">${(state.projects || []).map((p) => `<span class="chip" style="--pc:${safeColor(p.color) || 'var(--accent)'}"><i class="proj"></i>${esc(p.name)}<button class="x" data-delproj="${esc(p.id)}" aria-label="Rimuovi">×</button></span>`).join('')}
        <span class="chip add"><input type="text" id="proj-new" placeholder="+ progetto" enterkeyhint="done"></span></div>
    </div>

    <div class="group"><h2>Vincoli</h2>
      <div class="card">
        ${state.recurring.map((r) => `<div class="row"><span class="lbl">${esc(r.title)}<small>${fmtMin(r.start)}–${fmtMin(r.end)} · ${r.weekdays.map((d) => wd[d]).join(' ')}</small></span><button class="x" data-delrec="${esc(r.id)}" aria-label="Elimina">×</button></div>`).join('')}
        <div class="row"><span class="lbl">Giorni in cui stacchi<small>niente lavoro sui progetti</small></span></div>
        <div class="row days">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button class="dchip${(P.offDays || []).includes(d) ? ' on' : ''}" data-offday="${d}" aria-pressed="${(P.offDays || []).includes(d)}" aria-label="${['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'][d]}">${wd[d]}</button>`).join('')}</div>
        ${ctxv.constraints.restDays.map((r) => `<div class="row"><span class="lbl">${esc(r.text)}<small>l'ho proposto io: poi torno a guardare come va</small></span><button class="x" data-restday="${r.wd}" aria-label="Togli: torna un giorno per i progetti">×</button></div>`).join('')}
        ${state.memory.filter((m) => m.category === 'vincolo').map((m) => `<div class="row"><div class="mem-item"><span>${esc(m.text)}</span></div><button class="x" data-forget="${esc(m.id)}" aria-label="Dimentica">×</button></div>`).join('')}
        <div class="row"><input type="text" class="wide" id="vin-new" placeholder="Es. lavoro 9–18:30" enterkeyhint="done"><button class="btn" id="vin-add">Aggiungi</button></div>
      </div>
    </div>

    <div class="group"><h2>Preferenze</h2>
      <div class="card">
        <div class="row"><label for="p-fw">Rendi di più<small>per il lavoro creativo e pesante</small></label><select id="p-fw" data-pref="focusWindow"><option value="">Indifferente</option>${Object.keys(WINDOWS).map((w) => `<option ${P.focusWindow === w ? 'selected' : ''} value="${w}">${windowLabel(w)}</option>`).join('')}</select></div>
        <div class="row"><label for="p-mb">Sessione più lunga<small>poi ti fermo</small></label><select id="p-mb" data-pref="maxBlock">${[45, 60, 90, 120, 150, 180, 240].map((m) => `<option value="${m}" ${P.maxBlock === m ? 'selected' : ''}>${durLabel(m)}</option>`).join('')}</select></div>
        <div class="row"><label for="p-buf">Pausa tra sessioni<small>minuti</small></label><input type="number" id="p-buf" data-pref="buffer" min="0" max="60" step="5" value="${P.buffer}" inputmode="numeric"></div>
        <div class="row"><label for="p-dc">Decompressione<small>dopo una lunga giornata di lavoro</small></label><input type="number" id="p-dc" data-pref="decompress" min="0" max="120" step="5" value="${P.decompress ?? 45}" inputmode="numeric"></div>
        <div class="row"><label for="p-ds">Inizio giornata</label><input type="time" id="p-ds" data-pref="dayStart" value="${fmtMin(P.dayStart)}"></div>
        <div class="row"><label for="p-de">Fine giornata</label><input type="time" id="p-de" data-pref="dayEnd" value="${fmtMin(Math.min(P.dayEnd, 1439))}"></div>
        <div class="row"><label for="p-sl">Margine per imprevisti<small>% di tempo da lasciare libero</small></label><input type="number" id="p-sl" data-pref="slack" min="0" max="50" step="5" value="${Math.round(P.slack * 100)}" inputmode="numeric"></div>
        ${state.memory.filter((m) => m.category !== 'vincolo').map((m) => `<div class="row"><div class="mem-item"><span>${esc(m.text)}</span></div><button class="x" data-forget="${esc(m.id)}" aria-label="Dimentica">×</button></div>`).join('')}
        <div class="row"><input type="text" class="wide" id="mem-new" placeholder="Es. la sera produco meglio" enterkeyhint="done"><button class="btn" id="mem-add">Aggiungi</button></div>
      </div>
      <p class="note">Tutto quello che uso per decidere è qui.</p>
      <button class="btn ghost" id="redo-onb">Raccontami di nuovo di te</button>
    </div>

    ${settingsLookHtml()}

    <div class="group"><h2>Come funziona</h2>
      <div class="card how">
        <p><b>Ti aiuta così:</b> tu dici cosa devi fare, Tempo trova quando. Se cambia qualcosa, ripianifica.</p>
        <p><b>Chi decide:</b> l'assistente capisce le frasi e propone. Orari e durate li calcolano regole fisse, sempre uguali. Tocca un'attività per vedere perché è a quell'ora.</p>
        <p><b>Cosa non sa:</b> cosa succede fuori dall'app, quanto sei stanco, un impegno spostato altrove. Se un orario non va, spostalo o dimmelo.</p>
        <p><b>Come migliora:</b> quando segni le cose come fatte impara le durate reali e le fasce in cui lavori davvero. Lo vedi, e lo togli, in «Cosa ho imparato».</p>
      </div>
    </div>

    <div class="group"><h2>Assistente AI</h2>
      <div class="card">
        <div class="row"><label for="provider">Motore</label><select id="provider">
          ${[['base', 'Base, senza AI'], ['local', 'Sul telefono · gratis'], ['online', 'Online · gratis'], ['claude', 'Claude · a pagamento']].map(([v, l]) => `<option value="${v}" ${prov === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></div>
        ${prov === 'claude' ? `
        <div class="row"><input type="password" id="api-key" placeholder="Chiave API Anthropic (sk-ant-…)" value="${esc(S.apiKey)}" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
        <div class="row"><label for="model">Modello</label><select id="model">${MODELS.map((m) => `<option value="${m.id}" ${S.model === m.id ? 'selected' : ''}>${m.label}</option>`).join('')}</select></div>` : ''}
        ${prov === 'local' ? `
        <div class="row"><label for="local-model">Modello</label><select id="local-model">${LOCAL_MODELS.map((m) => `<option value="${m.id}" ${(S.localModel || LOCAL_MODELS[0].id) === m.id ? 'selected' : ''}>${m.label}</option>`).join('')}</select></div>
        <div class="row"><span class="lbl" id="local-status">${!webgpuAvailable() ? '✗ Questo Safari non supporta WebGPU: serve iOS 26 o successivo' : localModelLoaded(S.localModel || LOCAL_MODELS[0].id) ? '✓ Modello pronto' : 'Il modello si scarica la prima volta che lo usi'}</span><button class="btn" id="local-preload" ${webgpuAvailable() ? '' : 'disabled'}>Prepara ora</button></div>` : ''}
        ${prov === 'online' ? `
        <div class="row"><label for="open-preset">Servizio</label><select id="open-preset">${Object.entries(ONLINE_PRESETS).map(([k, p]) => `<option value="${k}" ${preset === k ? 'selected' : ''}>${p.label}</option>`).join('')}</select></div>
        <div class="row"><input type="password" id="open-key" placeholder="${preset === 'gemini' ? 'Chiave Gemini (AIza…)' : preset === 'openrouter' ? 'Chiave OpenRouter (sk-or-v1-…)' : 'Chiave del servizio'}" value="${esc(S.openKey || '')}" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
        ${preset !== 'custom' ? `
        <div class="row"><label for="open-model-sel">Modello<small>${S.lastWorkingModel && S.lastWorkingPreset === preset ? 'funziona: ' + esc(S.lastWorkingModel) : listed.length ? listed.length + ' modelli disponibili' : S.openKey || preset === 'openrouter' ? 'carico l\'elenco…' : 'inserisci la chiave'}</small></label><select id="open-model-sel">
          <option value="" ${!S.openModel ? 'selected' : ''}>Automatico (consigliato)</option>
          ${listed.map((m) => `<option value="${esc(m.id)}" ${S.openModel === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
          ${S.openModel && !listed.some((m) => m.id === S.openModel) ? `<option value="${esc(S.openModel)}" selected>${esc(S.openModel)}</option>` : ''}
        </select></div>` : `
        <div class="row"><input type="text" class="wide" id="open-model" placeholder="Nome del modello" value="${esc(S.openModel || '')}" autocapitalize="off" spellcheck="false"></div>
        <div class="row"><input type="text" class="wide" id="open-url" placeholder="Indirizzo API (https://…/v1)" value="${esc(S.openBaseUrl || '')}" autocapitalize="off" spellcheck="false" inputmode="url"></div>`}
        <div class="row"><span class="lbl" id="open-status">${S.lastWorkingModel && S.lastWorkingPreset === preset ? '✓ Ultima prova riuscita' : 'Controlla che chiave e modello funzionino'}</span><button class="btn" id="open-test">Prova</button></div>` : ''}
      </div>
      <p class="note">${{
        base: 'Senza AI capisco solo frasi semplici. Il resto funziona uguale.',
        local: 'Gira sul tuo iPhone: gratis, privato, anche offline. Il primo avvio scarica circa 1 GB (meglio con il Wi-Fi). Sbaglia più di un modello grande, ma ogni modifica si annulla.',
        online: ({
          gemini: 'Gratis, senza carta. Crea la chiave su <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> (<b>Create API key</b>), incollala qui e tocca <b>Prova</b>. Con «Automatico» scelgo io il modello. Nel piano gratuito Google può usare i messaggi per migliorare i suoi modelli.',
          openrouter: 'Crea una chiave su <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noopener">openrouter.ai</a> senza limite di credito. I modelli gratuiti cambiano e hanno limiti bassi: con «Automatico» passo al successivo se uno non risponde.',
          groq: 'Crea una chiave gratuita su <a href="https://console.groq.com/keys" target="_blank" rel="noopener">console.groq.com</a>, incollala qui sopra e tocca <b>Prova</b>.',
          nvidia: 'Modelli open di NVIDIA su <a href="https://build.nvidia.com" target="_blank" rel="noopener">build.nvidia.com</a>: crea una chiave (nvapi-…) con l\'account sviluppatore gratuito, incollala qui e tocca <b>Prova</b>. Il piano gratuito è per provare; per un uso continuo NVIDIA chiede un piano a pagamento.',
          custom: 'Qualsiasi servizio compatibile con l\'API OpenAI: indica indirizzo, modello e chiave.',
        })[preset],
        claude: 'La chiave resta su questo iPhone e va solo ad api.anthropic.com. La crei su <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">platform.claude.com</a>. L\'API si paga a parte, non è inclusa negli abbonamenti Claude.',
      }[prov]}</p>
      <p class="note">${sentText(prov, preset)}</p>
    </div>

    ${settingsDeciderHtml()}

    <div class="group"><h2>Cosa ho imparato</h2>
      <div class="card">
        ${(() => { const rows = learnedList(state, Date.now()); return rows.length ? rows.map((r) => `<div class="row"><span class="lbl">${esc(r.text)}</span>${r.toggle ? `<button class="btn" data-learn-toggle="${esc(r.key)}" aria-pressed="${r.active}">${r.disabled ? 'Usa' : 'Non usare'}</button>` : ''}${r.info ? '' : `<button class="x" data-learn-forget="${esc(r.key)}" aria-label="Dimentica">×</button>`}</div>`).join('')
          : '<div class="row"><span class="lbl" style="color:var(--ink-3)">Ancora niente. Imparo quando segni le attività come fatte.</span></div>'; })()}
      </div>
      <p class="note">Le stime cambiano solo con almeno 3 sessioni misurate. Gli orari non li sposto mai senza chiedertelo.</p>
    </div>

    <div class="group"><h2>Come stai andando</h2>
      <div class="card stat-grid">
        <div class="stat"><b>${st.pct}%</b><span>attività completate (${st.done}/${st.total})</span></div>
        <div class="stat"><b>${st.ratio ? (st.ratio > 1 ? '+' : '') + Math.round((st.ratio - 1) * 100) + '%' : '—'}</b><span>durata reale vs stimata${st.samples ? ` (${st.samples})` : ''}</span></div>
        <div class="stat"><b>${st.replansPerDay}</b><span>ripianificazioni automatiche al giorno</span></div>
        <div class="stat"><b>${state.memory.length}</b><span>preferenze ricordate</span></div>
      </div>
      <button class="btn ghost" id="open-recap">Il tuo mese: com'è andata</button>
    </div>

    ${settingsCloudHtml()}

    ${proposalSettingsHtml()}

    <div class="group"><h2>Dati</h2>
      <div class="card">
        ${brokenRowHtml()}
        <div class="row"><span class="lbl">Esporta un backup</span><button class="btn" id="export">Esporta</button></div>
        <div class="row"><span class="lbl">Ripristina da backup</span><label class="btn" for="import-file">Importa</label><input type="file" id="import-file" accept="application/json,.json" hidden></div>
        <div class="row"><span class="lbl">Dimentica le richieste passate<small>l'AI non ne terrà più conto</small></span><button class="btn" id="clear-chat">Dimentica</button></div>
      </div>
      <p class="note">Salvati su questo dispositivo. Esporta un backup ogni tanto.</p>
      <div class="card danger-card"><div class="row"><span class="lbl">Cancella tutto</span><button class="btn danger" id="reset">Cancella</button></div></div>
    </div>`;
}



// ---------------------------------------------------------------- account Tempo Cloud (cloud.js)
let syncTimer = 0, syncing = false, clLink = null, clDeleting = false, clLinks = null;
/** Sincronizza poco dopo l'ultima modifica (e mai due volte insieme). */
function scheduleSync(ms = 4000) {
  if (!state.settings.cloudToken) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(runSync, ms);
}
async function runSync(manual = false) {
  if (!state.settings.cloudToken || syncing || (!navigator.onLine && !manual)) return;
  syncing = true;
  try {
    const how = await syncNow(state, (ns) => {
      Object.assign(state, migrate({ ...ns, settings: state.settings }, Date.now()));
      replan();
    });
    save(state);
    directReceive();
    if (how === 'pulled' || how === 'merged') { renderAll(); if (manual) toast('Aggiornato dagli altri dispositivi'); }
    else if (manual) toast('Tutto sincronizzato');
  } catch (e) {
    state.settings.cloudError = cloudMsg(e);
    if (e.status === 401) state.settings.cloudToken = '';
    save(state);
    if (manual) toast(state.settings.cloudError);
  }
  syncing = false;
  if (settingsOpen) renderSettings();
}

function settingsCloudHtml() {
  const S = state.settings;
  const url = S.cloudUrl || DEFAULT_CLOUD_URL;
  if (!url && !S.cloudToken) return ''; // Tempo Cloud non c'è ancora: niente modulo di accesso a un servizio che non esiste
  const canAi = (S.provider === 'online' && S.openKey) ? true : false;
  if (!S.cloudToken) {
    return `<div class="group"><h2>Account e dispositivi</h2>
      <div class="card">
        <div class="row"><input type="url" class="wide" id="cl-url" placeholder="Indirizzo di Tempo Cloud (https://…)" value="${esc(url)}" autocapitalize="off" spellcheck="false" inputmode="url" aria-label="Indirizzo di Tempo Cloud"></div>
        <div class="row"><input type="email" class="wide" id="cl-email" placeholder="Email" autocomplete="email" autocapitalize="off" spellcheck="false" aria-label="Email" value="${esc(S.cloudEmail || '')}"></div>
        <div class="row"><input type="password" class="wide" id="cl-pass" placeholder="Password (almeno 10 caratteri)" autocomplete="current-password" aria-label="Password"></div>
        <div class="row"><button type="button" class="btn primary" id="cl-login">Accedi</button><button type="button" class="btn" id="cl-signup">Crea account</button></div>
        ${S.cloudError ? `<div class="row"><span class="lbl" role="alert">✗ ${esc(S.cloudError)}</span></div>` : ''}
      </div>
      <p class="note">Facoltativo. Con un account lo stesso tempo è su iPhone, Mac e web, e puoi parlarci da fuori: Siri e Comandi rapidi (anche in auto con CarPlay) e gli assistenti AI. Le chiavi AI restano su questo dispositivo; i dati sul server sono cifrati. Senza account tutto resta qui.</p>
    </div>`;
  }
  const at = validDate(S.cloudAt) ? validDate(S.cloudAt).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'mai';
  const linkBox = clLink ? `<div class="cl-box" role="region" aria-label="Nuovo collegamento">
      <p><b>Collegamento «${esc(clLink.name)}» creato.</b> Il codice si vede solo adesso: copialo dove serve.</p>
      <label>Codice<input type="text" readonly value="${esc(clLink.token)}" data-copy></label>
      <label>Siri e Comandi rapidi: «Ottieni contenuto di URL»<input type="text" readonly value="${esc(url)}/v1/now?format=text" data-copy></label>
      <label>Assistenti AI (MCP)<input type="text" readonly value="${esc(url)}/mcp/t/${esc(clLink.token)}" data-copy></label>
      <p class="note">Nei Comandi rapidi aggiungi l'intestazione «Authorization: Bearer» + codice. Per dire qualcosa a Tempo: POST su ${esc(url)}/v1/tell?format=text con la frase come testo. Istruzioni complete in cloud/README.md.</p>
      <button type="button" class="btn" id="cl-link-close">Fatto</button></div>` : '';
  const links = clLinks ? `<div class="cl-box">${clLinks.length ? clLinks.map((t) => `<div class="row"><span class="lbl">${esc(t.name)}<small>${t.scope === 'full' ? 'dispositivo' : 'collegamento esterno'}${t.current ? ' · questo' : ''} ${validDate(t.created) ? '· ' + validDate(t.created).toLocaleDateString('it-IT') : ''}</small></span>${t.current ? '' : `<button type="button" class="x" data-cl-revoke="${esc(t.id)}" aria-label="Revoca ${esc(t.name)}">×</button>`}</div>`).join('') : '<p>Nessun collegamento.</p>'}<button type="button" class="btn" id="cl-links-close">Chiudi</button></div>` : '';
  return `<div class="group"><h2>Account e dispositivi</h2>
    <div class="card">
      <div class="row"><span class="lbl">${esc(S.cloudEmail || 'Account')}<small>${S.cloudError ? '✗ ' + esc(S.cloudError) : `sincronizzato: ${esc(at)}`}</small></span><button type="button" class="btn" id="cl-sync" ${syncing ? 'disabled' : ''}>${syncing ? 'Sincronizzo…' : 'Sincronizza'}</button></div>
      <div class="row"><span class="lbl">Mac, Siri, CarPlay, assistenti AI<small>un collegamento con il suo codice, revocabile</small></span><button type="button" class="btn" id="cl-link">Collega</button></div>
      ${linkBox}
      <div class="row"><span class="lbl">Collegamenti attivi</span><button type="button" class="btn" id="cl-links">Vedi</button></div>
      ${links}
      ${canAi ? `<div class="row"><span class="lbl">Usa la mia chiave AI anche da fuori<small>per le frasi lunghe dette a Siri o al Mac (salvata cifrata sul server)</small></span><button type="button" class="btn sw-toggle" id="cl-ai" role="switch" aria-checked="${!!S.cloudAi}" aria-label="Usa la mia chiave AI anche da fuori">${S.cloudAi ? 'Sì' : 'No'}</button></div>` : ''}
      <div class="row"><button type="button" class="btn" id="cl-logout">Esci da questo dispositivo</button></div>
      ${clDeleting ? `<div class="row"><input type="password" class="wide" id="cl-del-pass" placeholder="Password per confermare" autocomplete="current-password" aria-label="Password per eliminare l'account"><button type="button" class="btn danger" id="cl-del-go">Elimina</button></div>` : `<div class="row"><span class="lbl">Elimina l'account<small>cancella subito tutti i dati dal server; su questo dispositivo restano</small></span><button type="button" class="btn danger" id="cl-delete">Elimina</button></div>`}
    </div>
  </div>${settingsDirectHtml()}`;
}

async function cloudClick(id, el) {
  const S = state.settings;
  try {
    if (id === 'cl-login' || id === 'cl-signup') {
      S.cloudUrl = ($('#cl-url')?.value || '').trim().replace(/\/+$/, '');
      const email = $('#cl-email').value.trim(), password = $('#cl-pass').value;
      el.disabled = true;
      await signIn(S, { email, password, create: id === 'cl-signup' });
      save(state);
      native.cloud({ url: S.cloudUrl || DEFAULT_CLOUD_URL, token: S.cloudToken });
      toast(id === 'cl-signup' ? 'Account creato' : 'Accesso fatto');
      await runSync(true);
    } else if (id === 'cl-sync') { await runSync(true); return; }
    else if (id === 'cl-link') {
      const name = native.isNative() ? 'Siri e CarPlay' : /Mac/.test(navigator.platform) ? 'Mac' : 'Collegamento';
      const r = await cloudCall(S, 'POST', '/v1/tokens', { name });
      clLink = { name, token: r.token };
    } else if (id === 'cl-link-close') clLink = null;
    else if (id === 'cl-links') clLinks = (await cloudCall(S, 'GET', '/v1/tokens')).tokens;
    else if (id === 'cl-links-close') clLinks = null;
    else if (id === 'cl-ai') {
      const on = !S.cloudAi;
      await cloudCall(S, 'PATCH', '/v1/settings', { ai: on ? { key: S.openKey, preset: presetOf(S), model: S.openModel || '' } : null });
      S.cloudAi = on; save(state);
      toast(on ? 'Da fuori uso la tua chiave AI' : 'Da fuori uso la modalità base');
    } else if (id === 'cl-logout') { directReset(); await signOut(S); S.cloudAi = false; save(state); native.cloud(null); toast('Sei uscito: i dati restano qui'); }
    else if (id === 'cl-delete') clDeleting = true;
    else if (id === 'cl-del-go') {
      if (!confirm('Eliminare l\'account e tutti i dati dal server? Non si può annullare. Su questo dispositivo i dati restano.')) return;
      await cloudCall(S, 'DELETE', '/v1/account', { password: $('#cl-del-pass').value });
      directReset();
      Object.assign(S, { cloudToken: '', cloudEmail: '', cloudRev: 0, cloudAt: 0, cloudEdits: null, cloudAi: false });
      clDeleting = false; save(state);
      native.cloud(null);
      toast('Account eliminato');
    } else if (el?.dataset.clRevoke) {
      await cloudCall(S, 'DELETE', `/v1/tokens/${el.dataset.clRevoke}`);
      clLinks = (await cloudCall(S, 'GET', '/v1/tokens')).tokens;
      toast('Collegamento revocato');
    } else return;
  } catch (e) {
    S.cloudError = cloudMsg(e); save(state); toast(S.cloudError);
  }
  if (el) el.disabled = false;
  if (settingsOpen) renderSettings();
}

const LAYOUT_NAMES = { standard: 'Normale', calm: 'Ariosa', dense: 'Compatta', focus: 'Concentrata' };
/** Impostazioni dell'aspetto: quanto la schermata si adatta, e cosa resta fermo. */
function settingsLookHtml() {
  const U = state.prefs.ui || {};
  const sc = sceneNow;
  const pal = U.lockPalette || sc?.palette || null;
  const sw = (on, id, label) => `<button type="button" class="btn sw-toggle" id="${id}" role="switch" aria-checked="${on}" aria-label="${esc(label)}">${on ? 'Sì' : 'No'}</button>`;
  const ai = aiMode() !== 'base' && aiMode() !== 'local';
  const goal = sc?.goalId ? state.goals.find((g) => g.id === sc.goalId) : null;
  return `<div class="group"><h2>Aspetto</h2>
    <div class="card">
      <div class="row"><span class="lbl">Giorno a lavagna<small>il box del giorno al centro e le carte intorno; spenta, le carte in colonna</small></span>${sw(U.board !== false, 'ui-board', 'Giorno a lavagna')}</div>
      <div class="row"><span class="lbl">Si adatta a cosa fai<small>sfondo, motivo e carte cambiano con l'obiettivo e il momento</small></span>${sw(U.adaptive !== false, 'ui-adaptive', 'Si adatta a cosa fai')}</div>
      ${native.isNative() ? `<div class="row"><span class="lbl">Promemoria<small>al massimo uno al giorno: la prima sessione, 5 minuti prima</small></span>${sw(!!state.settings.reminders, 'ui-reminders', 'Promemoria')}</div>` : ''}
      ${U.adaptive !== false ? `
      <div class="row"><span class="lbl">Motivo sullo sfondo<small>onde per la musica, griglia per lo studio…</small></span>${sw(U.motif !== false, 'ui-motif', 'Motivo sullo sfondo')}</div>
      <div class="row"><label for="ui-layout">Disposizione<small>${U.lockLayout ? 'bloccata' : 'cambia con il momento della giornata'}</small></label><select id="ui-layout"><option value="">Automatica</option>${LAYOUTS.map((l) => `<option value="${l}" ${U.lockLayout === l ? 'selected' : ''}>${LAYOUT_NAMES[l]}</option>`).join('')}</select></div>
      <div class="row"><span class="lbl">Colori<small>${U.lockPalette ? 'bloccati' : 'seguono l\'obiettivo'}</small></span>${pal ? `<span class="sw-pal" aria-hidden="true">${pal.map((c) => `<i style="background:${safeColor(c) || 'transparent'}"></i>`).join('')}</span>` : ''}<button type="button" class="btn" id="ui-lock-pal" ${!pal ? 'disabled' : ''}>${U.lockPalette ? 'Sblocca' : 'Tieni questi'}</button></div>
      ${ai && goal ? `<div class="row"><span class="lbl">Aspetto di «${esc(short(goal.title, 30))}»<small>${state.skins?.[goal.id]?.domain ? 'proposto dall\'AI' : 'dalle regole'}</small></span><button type="button" class="btn" id="ui-reskin">Rigenera</button></div>` : ''}` : ''}
    </div>
    <p class="note">${sc ? `Adesso: ${esc(MOODS[sc.mood]?.label || sc.mood)}${goal ? ` · ${esc(sc.domainLabel.toLowerCase())}` : ''}. ` : ''}L'AI sceglie solo tra stili già disegnati. «Adesso» resta sempre al primo posto.</p>
  </div>`;
}

/** Il motore che sceglie tra le opzioni calcolate dall'app (quale obiettivo dà il tono alla schermata). */
function settingsDeciderHtml() {
  const D = state.settings.decider || { kind: 'rules' };
  const def = DECIDERS[D.kind] || DECIDERS.rules;
  const res = sceneDecision && sceneDecision.rev === dataRev && sceneDecision.source ? (sceneDecision.error ? `✗ ${sceneDecision.error}: decidono le regole` : `✓ ultima scelta: ${sceneDecision.source}`) : '';
  return `<div class="group"><h2>Decisioni</h2>
    <div class="card">
      <div class="row"><label for="dec-kind">Chi sceglie<small>tra le opzioni che calcola l'app</small></label><select id="dec-kind">${Object.entries(DECIDERS).map(([k, d]) => `<option value="${k}" ${D.kind === k ? 'selected' : ''}>${esc(d.label)}</option>`).join('')}</select></div>
      ${D.kind !== 'rules' ? `
      ${def.presets ? `<div class="row"><span class="lbl">Servizio</span>${Object.keys(def.presets).map((k) => `<button type="button" class="btn" data-dec-preset="${k}">${k === 'nvidia' ? 'NVIDIA NIM' : 'Gemini'}</button>`).join('')}</div>` : ''}
      <div class="row"><input type="text" class="wide" id="dec-url" aria-label="Indirizzo del motore decisionale" placeholder="${D.kind === 'clm' ? 'https://… (il tuo clm-serve)' : 'https://…/v1'}" value="${esc(D.url || '')}" autocapitalize="off" spellcheck="false" inputmode="url"></div>
      ${def.needs.includes('model') ? `<div class="row"><input type="text" class="wide" id="dec-model" aria-label="Modello" placeholder="Modello" value="${esc(D.model || '')}" autocapitalize="off" spellcheck="false"></div>` : ''}
      <div class="row"><input type="password" id="dec-key" aria-label="Chiave del motore decisionale" placeholder="Chiave (facoltativa${/generativelanguage|nvidia/.test(D.url || '') ? ': uso quella dell\'assistente' : ''})" value="${esc(D.key || '')}" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
      <div class="row"><span class="lbl" id="dec-status">${esc(res || 'Se non risponde in 2,5 secondi decidono le regole')}</span><button type="button" class="btn" id="dec-test">Prova</button></div>` : ''}
    </div>
    <p class="note">${D.kind === 'rules' ? 'Le regole dell\'app funzionano offline e sono sempre il ripiego.' : esc(def.hint || 'Il modello dà un punteggio alle opzioni valide; il risultato si mescola con le regole e vale solo se è abbastanza sicuro.')} Orari e vincoli li decide sempre lo scheduler.</p>
  </div>`;
}

let fetchingModels = false;
function ensureFreeModels(force) {
  const S = state.settings;
  const prov = S.provider || (S.apiKey ? 'claude' : 'base');
  const preset = presetOf(S);
  if (prov !== 'online' || preset === 'custom' || fetchingModels) return;
  if (preset !== 'openrouter' && !S.openKey) return;
  if (!force && S.freeModelsPreset === preset && S.freeModels?.length && Date.now() - (S.freeModelsAt || 0) < 6 * 36e5) return;
  fetchingModels = true;
  listModels(preset, S.openBaseUrl, S.openKey)
    .then((list) => { S.freeModels = list.slice(0, 40); S.freeModelsAt = Date.now(); S.freeModelsPreset = preset; save(state); if (settingsOpen) renderSettings(); })
    .catch(() => {})
    .finally(() => { fetchingModels = false; });
}

function onSettingsChange(e) {
  const t = e.target;
  if (t.dataset.pref) {
    const k = t.dataset.pref;
    let v = t.value;
    if (k === 'dayStart' || k === 'dayEnd') { v = parseHM(v); if (v == null) return; if (k === 'dayEnd' && v === 1439) v = 1440; }
    else if (k === 'buffer') v = Math.max(0, Math.min(60, +v || 0));
    else if (k === 'slack') v = Math.max(0, Math.min(50, +v || 0)) / 100;
    else if (k === 'focusWindow') v = v || null;
    else if (k === 'maxBlock') v = +v || 120;
    else if (k === 'decompress') v = Math.max(0, Math.min(120, +v || 0));
    commit('Preferenze', () => { state.prefs[k] = v; });
  } else if (t.id === 'api-key') {
    state.settings.apiKey = t.value.trim();
    save(state); renderComposer(); renderChat();
    toast(state.settings.apiKey ? 'Chiave salvata' : 'Chiave rimossa');
  } else if (t.id === 'model') {
    state.settings.model = t.value; save(state);
  } else if (t.id === 'provider') {
    const S = state.settings;
    S.provider = t.value;
    if (t.value === 'online' && !S.openBaseUrl) {
      const k = S.openPreset || DEFAULT_PRESET;
      Object.assign(S, { openPreset: k, openBaseUrl: ONLINE_PRESETS[k].baseUrl, openModel: '' });
    }
    save(state); renderSettings(); renderComposer(); ensureFreeModels();
  } else if (t.id === 'open-preset') {
    const pr = ONLINE_PRESETS[t.value];
    // cambiando servizio la chiave precedente non vale più
    Object.assign(state.settings, { openPreset: t.value, openBaseUrl: pr.baseUrl, openModel: '', openKey: '', lastWorkingModel: null, freeModels: [], freeModelsPreset: null, badModels: {} });
    save(state); renderSettings(); renderComposer(); ensureFreeModels();
  } else if (t.id === 'open-key' || t.id === 'open-model' || t.id === 'open-url') {
    const k = { 'open-key': 'openKey', 'open-model': 'openModel', 'open-url': 'openBaseUrl' }[t.id];
    // le chiavi copiate a volte si portano dietro spazi o a capo
    state.settings[k] = t.id === 'open-key' ? t.value.replace(/\s+/g, '') : t.value.trim();
    if (t.id === 'open-key') Object.assign(state.settings, { lastWorkingModel: null, badModels: {} });
    save(state); renderComposer();
    toast('Salvato');
    if (t.id === 'open-key') ensureFreeModels(true);
  } else if (t.id === 'open-model-sel') {
    state.settings.openModel = t.value; state.settings.lastWorkingModel = null; save(state); renderSettings();
  } else if (t.id === 'ui-layout') {
    commit('Aspetto', () => { state.prefs.ui = { ...(state.prefs.ui || {}), lockLayout: t.value || null }; });
  } else if (t.id === 'dec-kind') {
    const prev = state.settings.decider || {};
    state.settings.decider = { ...prev, kind: t.value };
    if (t.value === 'clm' && /\/v1\/?$/.test(prev.url || '')) state.settings.decider.url = '';
    sceneDecision = null; save(state); renderSettings();
  } else if (t.id === 'dec-url' || t.id === 'dec-model' || t.id === 'dec-key') {
    const k = { 'dec-url': 'url', 'dec-model': 'model', 'dec-key': 'key' }[t.id];
    state.settings.decider = { kind: 'rules', ...(state.settings.decider || {}), [k]: t.id === 'dec-key' ? t.value.replace(/\s+/g, '') : t.value.trim() };
    sceneDecision = null; save(state); toast('Salvato');
  } else if (t.id === 'local-model') {
    state.settings.localModel = t.value; save(state); renderSettings();
  } else if (t.id === 'inv-name') {
    setMyName(t.value); t.value = myName();
    toast(myName() ? 'Firma salvata' : 'Firma tolta');
  } else if (t.id === 'import-file' && t.files[0]) {
    const f = t.files[0];
    t.value = ''; // lo stesso file si può scegliere di nuovo
    readBackup(f);
  }
}

// ---------------------------------------------------------------- ripristino da backup
const countsOf = (st) => ({ tasks: (st.items || []).filter((x) => x.kind !== 'event').length, events: (st.items || []).filter((x) => x.kind === 'event').length, goals: (st.goals || []).length });
const countsLabel = (c) => `${plural(c.tasks, 'attività', 'attività')}, ${plural(c.events, 'impegno', 'impegni')}, ${plural(c.goals, 'obiettivo', 'obiettivi')}`;
let backupPending = null; // { m, archive, counts, date } in attesa della conferma
let backupPrev = null;   // lo stato di prima, per «Annulla» (solo in questa sessione)

function backupNotice(what, why, next) {
  notice({ key: 'backup', what, why, next, host: 'top', sticky: true });
}
/** Legge e controlla il file; non cambia niente finché non confermi. */
async function readBackup(file) {
  const keep = 'Non è cambiato niente:';
  let d;
  try { d = JSON.parse(await file.text()); }
  catch { return backupNotice('Non ho ripristinato il backup.', 'Il file non si legge: non è un backup di Tempo, o è stato tagliato.', `${keep} scegli un altro file.`); }
  if (!d || typeof d !== 'object' || Array.isArray(d) || !Array.isArray(d.items)) {
    return backupNotice('Non ho ripristinato il backup.', 'Il file non è un backup di Tempo.', `${keep} scegli un altro file.`);
  }
  if (Number.isFinite(d.schema) && d.schema > SCHEMA) {
    return backupNotice('Questo backup viene da una versione più nuova di Tempo.', `Ha il formato ${d.schema}, questa versione arriva al ${SCHEMA}.`, 'Aggiorna l\'app e riprova.');
  }
  let m;
  const { archive, ...rest } = d;
  try { m = migrate({ ...rest, settings: state.settings }, Date.now()); }
  catch { return backupNotice('Non ho ripristinato il backup.', 'Il contenuto non è in un formato che conosco.', `${keep} scegli un altro file.`); }
  const date = d.exportedAt && !Number.isNaN(Date.parse(d.exportedAt)) ? itDate(d.exportedAt, 'del', true) : null;
  backupPending = { m, archive: Array.isArray(archive) ? archive : [], counts: countsOf(m), date };
  openBackupSheet();
}
function openBackupSheet() {
  const { counts, date } = backupPending;
  sheetMode = 'backup';
  ed = null; red = null;
  $('#sheet-form').innerHTML = `
    <h2 id="sheet-title" class="sr-only">Ripristinare il backup</h2>
    <div class="ed-card" id="ed-card"><div class="ed-title" style="padding-bottom:4px">Ripristinare questo backup?</div>
      <div class="ed-sub">Ora hai ${esc(countsLabel(countsOf(state)))}.</div>
      <div class="ed-sub">Nel backup${date ? ` (${esc(date)})` : ''} ci sono ${esc(countsLabel(counts))}.</div>
      <div class="ed-sub">Sostituisce quello che hai adesso. Potrai annullare finché non chiudi l'app.</div>${state.settings.cloudToken ? `
      <div class="ed-sub">Con l'account Tempo Cloud, il ripristino arriva presto anche agli altri dispositivi: annullare è sicuro solo su questo telefono e solo se gli altri non hanno già cambiato niente.</div>` : ''}<div class="ed-foot"><span>Backup</span></div></div>
    <div class="ed-actions"><button type="button" class="btn primary ed-save" data-sheet="backup-go">Ripristina</button><button type="button" class="btn ed-save" data-sheet="close">Lascia com'è</button></div>`;
  $('#sheet-form').dataset.id = '';
  showSheet();
}
function applyBackup() {
  const p = backupPending;
  backupPending = null;
  closeSheet();
  if (!p) return;
  const before = countsOf(state);
  const { settings, ...prev } = clone(state);
  Object.assign(state, { ...p.m, settings: state.settings, anchors: {} });
  state.stats.edits = (state.stats.edits || 0) + 1;
  replan();
  const ok = save(state) === true;
  if (!ok) {
    restoreState(prev);
    renderAll();
    return backupNotice('Non ho ripristinato il backup.', 'Non c\'è abbastanza spazio sul telefono per salvarlo.', `Le tue ${plural(before.tasks, 'attività', 'attività')} sono come prima: libera spazio e riprova.`);
  }
  // le voci archiviate del backup tornano nell'archivio (ripulite come tutto il resto)
  const arch = p.archive.length ? sanitizeState({ items: p.archive }).items : [];
  if (arch.length && typeof indexedDB !== 'undefined') archivePut(arch).then(() => { const ids = new Set(arch.map((x) => x.id)); archived = [...archived.filter((x) => !ids.has(x.id)), ...arch]; }).catch(() => {});
  backupPrev = { prev, edits: state.stats.edits };
  renderAll();
  scheduleSync();
  notice({
    key: 'backup', host: 'top',
    what: `Ripristinato: ${plural(p.counts.tasks, 'attività', 'attività')}, ${plural(p.counts.goals, 'obiettivo', 'obiettivi')}.`,
    next: 'Se non era il file giusto, puoi tornare a com\'era prima, finché non chiudi l\'app.' + (state.settings.cloudToken ? ' Con l\'account, l\'annulla è sicuro solo su questo dispositivo e prima che gli altri si sincronizzino.' : ''),
    action: { label: 'Annulla', fn: undoBackup },
  });
}
function restoreState(prev) {
  for (const k of Object.keys(state)) if (k !== 'settings') delete state[k];
  Object.assign(state, clone(prev));
  replan();
  save(state);
}
function undoBackup() {
  const b = backupPrev;
  if (!b) return;
  if ((state.stats.edits || 0) !== b.edits) {
    return backupNotice('Non posso annullare il ripristino.', 'Dopo il ripristino hai già cambiato altro.', 'Annullare cancellerebbe quelle modifiche.');
  }
  backupPrev = null;
  restoreState(b.prev);
  // da mandare di sicuro: se il ripristino era già arrivato sul server, la prossima sincronizzazione lo sostituisce con lo stato di prima
  state.stats.edits = b.edits + 1;
  save(state);
  renderAll();
  scheduleSync(300);
  toast(state.settings.cloudToken ? 'Ripristino annullato su questo dispositivo' : 'Ripristino annullato');
}

function addMemory() {
  const v = $('#mem-new').value.trim();
  if (!v) return;
  commit('Preferenza', () => applyOps(state, contextOps({ prefs: v }, today())));
  toastUndo(`Me lo ricordo: ${shortTitle(v)}.`);
}
/** Aggiunte rapide dal pannello del contesto (stessa logica della presentazione). */
function addContext(kind) {
  const inp = $({ goal: '#goal-new', vin: '#vin-new', proj: '#proj-new' }[kind]);
  const v = inp?.value.trim();
  if (!v) return;
  const ans = kind === 'goal' ? { goals: v } : kind === 'vin' ? { constraints: v } : { projects: v };
  if (kind === 'goal') for (const p of state.projects || []) if (v.toLowerCase().includes(p.name.toLowerCase())) ans.projects = p.name;
  commit('Contesto', () => applyOps(state, contextOps(ans, today())));
  toastUndo(`Aggiunto: ${shortTitle(v)}.`);
}

// ---------------------------------------------------------------- utilità UI
let toastTimer;
function toast(text, action) {
  const el = $('#toast');
  const acts = (!action ? [] : Array.isArray(action) ? action : [action]).filter((a) => !('undoId' in a) || undoable(a.undoId));
  el.innerHTML = `<span>${esc(text)}</span>${acts.map((a) => `<button type="button">${esc(a.label)}</button>`).join('')}`;
  el.classList.toggle('two', acts.length > 1);
  el.hidden = false;
  el.querySelectorAll('button').forEach((b, k) => { b.onclick = () => { el.hidden = true; acts[k].fn(); }; });
  clearTimeout(toastTimer);
  el.classList.remove('out');
  toastTimer = setTimeout(() => { el.classList.add('out'); setTimeout(() => { el.hidden = true; el.classList.remove('out'); }, 220); }, acts.length > 1 ? 8000 : acts.length ? 5000 : 2200);
}
const toastUndo = (text) => toast(text, undoAction(lastUndo()?.id)); // da chiamare subito dopo la modifica
/** «Annulla» di un avviso: vale solo per la sua modifica, e solo finché è l'ultima (annullare una più vecchia toglierebbe anche le seguenti). */
const undoable = (id) => !!id && lastUndo()?.id === id;
function undoAction(id) {
  return { label: 'Annulla', undoId: id, fn: () => { if (undoable(id)) doUndo(id); else toast('Non si può più annullare questa modifica'); } };
}

function renderAll() {
  if (state.focus && !state.items.some((x) => x.id === state.focus.itemId && x.status !== 'done')) { state.focus = null; focusOpen = false; heroKey = ''; }
  if (mode === 'day') renderDayView(false); else renderCalendar(false);
  $('#undo-btn').hidden = !canUndo();
  renderComposer();
  if (composing) renderMiniSummary();
  renderReply();
  if (settingsOpen) renderSettings();
}

// ---------------------------------------------------------------- eventi
function bind() {
  $('#to-overview').addEventListener('click', openOverview);
  $('#sum-fab').addEventListener('click', openSummary);
  $('#ov-today').addEventListener('click', () => openDay(today(), document.querySelector(`.cd[data-day="${today()}"]`)));
  $('#sum-close').addEventListener('click', closeSummary);
  $('#sum-month').addEventListener('click', () => openRecap());
  $('#rc-close').addEventListener('click', closeRecap);
  $('#rc-share').addEventListener('click', shareRecap);
  $('#rc-scroll').addEventListener('click', (e) => {
    const m = e.target.closest('[data-rc-month]');
    if (m) { recapKey = m.dataset.rcMonth; renderRecap(true); recapAi(); return; }
    if (e.target.closest('#rc-share-2')) shareRecap();
    if (e.target.closest('#rc-redo')) recapAi(true);
  });
  const rcIn = $('#rc-input');
  rcIn.addEventListener('input', () => { rcIn.style.height = 'auto'; rcIn.style.height = Math.min(rcIn.scrollHeight, 120) + 'px'; });
  rcIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#rc-ask').requestSubmit(); } });
  $('#rc-ask').addEventListener('submit', (e) => { e.preventDefault(); const v = rcIn.value; rcIn.value = ''; rcIn.style.height = 'auto'; timeAsk(v); });
  $('#sum-scroll').addEventListener('click', (e) => {
    const d = e.target.closest('[data-day]');
    if (d) { closeSummary(); openDay(d.dataset.day); return; }
    if (e.target.closest('#sm-more')) { closeSummary(); openOverview(); }
  });
  const askIn = $('#ask-input');
  const askGrow = () => { askIn.style.height = 'auto'; askIn.style.height = Math.min(askIn.scrollHeight, 120) + 'px'; };
  askIn.addEventListener('input', askGrow);
  askIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#ask').requestSubmit(); } });
  $('#ask').addEventListener('submit', (e) => { e.preventDefault(); const v = askIn.value; askIn.value = ''; askGrow(); ask(v); });
  $('#cal-scroll').addEventListener('click', (e) => { const c = e.target.closest('.cd'); if (c) openDay(c.dataset.day, c); });
  $('#months').addEventListener('click', (e) => {
    const b = e.target.closest('[data-month]');
    const sec = b && document.querySelector(`.month[data-mi="${b.dataset.month}"]`);
    if (sec) $('#cal-scroll').scrollTo({ top: monthTop(sec), behavior: 'smooth' });
  });
  // il mese in alto segue lo scorrimento
  $('#cal-scroll').addEventListener('scroll', () => {
    const top = $('#cal-scroll').scrollTop + 40;
    let cur = 0;
    document.querySelectorAll('.month').forEach((m) => { if (monthTop(m) <= top) cur = +m.dataset.mi; });
    document.querySelectorAll('#months [data-month]').forEach((b) => {
      const on = +b.dataset.month === cur;
      if (on && !b.classList.contains('on')) b.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
      b.classList.toggle('on', on);
    });
  }, { passive: true });
  $('#open-settings').addEventListener('click', openSettings);
  $('#close-settings').addEventListener('click', closeSettings);
  $('#undo-btn').addEventListener('click', () => doUndo());

  // collegamenti (riepilogo → panoramica, "scegli un assistente" → impostazioni)
  document.addEventListener('click', (e) => {
    const g = e.target.closest('[data-goto]');
    if (!g) return;
    e.preventDefault();
    if (g.dataset.goto === 'settings') openSettings();
    if (g.dataset.goto === 'overview') openOverview();
  });

  // carte del giorno
  const col = $('#collage');
  col.addEventListener('click', (e) => {
    const ck = e.target.closest('[data-ck]');
    if (ck) {
      e.stopPropagation();
      const [owner, item] = ck.dataset.ck.split('|');
      // la casella dice cosa vuole l'utente: l'inverso di com'è adesso (l'AI invece, senza `done`, vuol dire «fatto»)
      const now = checklistOwner(state, owner, today())?.checklist?.find((x) => x.id === item);
      commit('Lista', () => { applyOps(state, [{ action: 'check_item', id: owner, item_id: item, done: !now?.done }]); });
      return;
    }
    const ca = e.target.closest('[data-cact]');
    if (ca) {
      e.stopPropagation();
      if (ca.dataset.cact === 'start') startFocusFor(ca.dataset.id); else quickOp('complete', ca.dataset.id);
      return;
    }
    const chk = e.target.closest('[data-check]');
    if (chk) {
      e.stopPropagation();
      const it = state.items.find((x) => x.id === chk.dataset.check);
      if (it) quickOp(it.status === 'done' ? 'reopen' : 'complete', it.id);
      return;
    }
    const ds = e.target.closest('[data-ds]');
    if (ds) { e.stopPropagation(); doneOpen = ds.dataset.ds === 'open'; renderDayView(false); return; }
    const nw = e.target.closest('[data-now]');
    if (nw) { e.stopPropagation(); quickOp(nw.dataset.now, nw.dataset.id); return; }
    const a2 = e.target.closest('[data-act2]');
    if (a2) {
      e.stopPropagation();
      const id = a2.dataset.id;
      if (a2.dataset.act2 === 'done') quickOp('complete', id);
      if (a2.dataset.act2 === 'part') quickOp('progress', id, { actual_min: Math.max(10, Math.round(+a2.dataset.min / 2 / 5) * 5) });
      if (a2.dataset.act2 === 'notyet') { delete state.anchors[id]; quickOp('skip', id, { start_time: a2.dataset.start }, { auto: true }); }
      if (a2.dataset.act2 === 'move') quickOp('move', id, { date: addDays(selDay, 1) });
      return;
    }
    const mh = e.target.closest('[data-more]');
    if (mh) { e.stopPropagation(); expandedDay = mh.dataset.more === 'open' ? selDay : null; renderDayView(false); col.querySelector('.more-handle')?.focus({ preventScroll: true }); return; }
    const ad = e.target.closest('[data-adv]');
    if (ad) { e.stopPropagation(); if (ad.dataset.adv === 'add') openBar(); else if (ad.dataset.adv === 'start') startFocusFor(ad.dataset.id); else quickOp(ad.dataset.adv, ad.dataset.id); return; }
    const ox = e.target.closest('[data-obs-close]');
    if (ox) { e.stopPropagation(); closeObservation(state, ox.dataset.obsClose, Date.now()); save(state); renderDayView(false); return; }
    const wl = e.target.closest('[data-welcome]');
    if (wl) { e.stopPropagation(); archiveOld(); return; }
    const br = e.target.closest('[data-brief]');
    if (br) { e.stopPropagation(); briefAction(br.dataset.brief, br.dataset.arg, br.closest('[data-bid]')?.dataset.bid); return; }
    if (e.target.closest('[data-rest]')) { openRestSheet(); return; }
    const c = e.target.closest('[data-item]');
    if (c && !/^rest:/.test(c.dataset.item)) {
      if ((c.classList.contains('bc') || c.classList.contains('now-anchor')) && c.closest('#board')) { openBoardFocus(c.dataset.item, c); return; }
      sheetFrom = c.getBoundingClientRect(); openSheet(c.dataset.item);
    }
  });
  col.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.rest) { e.preventDefault(); openRestSheet(); return; }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.item && !/^rest:/.test(e.target.dataset.item)) {
      e.preventDefault();
      if ((e.target.classList.contains('bc') || e.target.classList.contains('now-anchor')) && e.target.closest('#board')) openBoardFocus(e.target.dataset.item, e.target); else openSheet(e.target.dataset.item);
    }
  });

  // Esc chiude quello che è aperto, dal più in alto
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('#onb').hidden) { $('#onb-skip').click(); return; }
    if (summaryOpen) { closeSummary(); return; }
    if (recapOpen) { closeRecap(); return; }
    if (!$('#sheet').hidden) { closeSheet(); return; }
    if (closeBoardFocus()) return;
    if (settingsOpen) { closeSettings(); return; }
    if (!$('#plus-menu').hidden) { closePlus(); return; }
    if (mode === 'overview') { openDay(selDay); return; }
    if (composing) { $('#input').blur(); setComposing(false); return; }
    if (!$('#reply').hidden && !pending) hideReply();
  });

  // il saluto sfuma mentre le carte ci scorrono sopra
  const ds = $('#day-scroll');
  let raf = 0;
  ds.addEventListener('scroll', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => $('#hero').style.setProperty('--p', Math.min(1, ds.scrollTop / 220).toFixed(3)));
  }, { passive: true });

  // barra in basso
  const input = $('#input');
  const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(132, input.scrollHeight) + 'px'; };
  input.addEventListener('input', () => { grow(); renderComposer(); });
  input.addEventListener('focus', () => setComposing(true));
  input.addEventListener('blur', () => setTimeout(() => {
    if (Date.now() - plusAt < 500) return; // toccando il + a barra aperta si apre il menu, non si chiude la barra
    if (document.activeElement !== input && !input.value.trim() && !rec) setComposing(false);
  }, 120));
  // toccando la giornata mentre scrivi, si torna alle carte
  $('#day-scroll').addEventListener('pointerdown', () => { if (composing) { input.blur(); if (!input.value.trim()) setComposing(false); } });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#composer').requestSubmit(); }
  });
  $('#composer').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = input.value;
    if (!v.trim()) return;
    input.value = ''; grow();
    if (rec) rec.stop();
    send(v);
    renderComposer();
  });
  // una proposta incollata nella barra: la carta compare subito, il campo resta pulito
  input.addEventListener('paste', (e) => {
    const t = e.clipboardData?.getData('text') || '';
    if (!t) return;
    if (CT_MARK.test(t) && findContactCode(t, null)) { e.preventDefault(); input.value = ''; grow(); renderComposer(); handleContactText(t); input.blur(); setComposing(false); return; }
    if (!INV_MARK.test(t)) return;
    if (!findInvite(t, Date.now()) && !/tempo:inv1:/i.test(t)) return; // un link qualsiasi: si incolla come testo
    e.preventDefault();
    input.value = ''; grow(); renderComposer();
    handleInviteText(t);
    input.blur(); setComposing(false);
  });
  $('#mic').addEventListener('click', () => { setComposing(true); toggleMic(); });
  $('#plus').addEventListener('pointerdown', () => { plusAt = Date.now(); });
  $('#plus').addEventListener('click', () => togglePlus());
  $('#plus-menu').addEventListener('click', (e) => {
    const b = e.target.closest('[data-plus]');
    if (!b) return;
    closePlus();
    if (b.dataset.plus === 'task') openSheet(null);
    else pickPhoto('new');
  });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#plus-menu, #plus')) closePlus(); });
  $('#photo-input').addEventListener('change', (e) => onPhotoPicked(e.target.files[0]));

  // nota con l'esito
  $('#reply').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'apply') applyPending();
    if (b.dataset.act === 'discard') discardPending();
    if (b.dataset.act === 'undo') doUndo(b.dataset.id);
    if (b.dataset.act === 'dismiss') hideReply();
  });

  // scheda
  $('#sheet-backdrop').addEventListener('click', closeSheet);
  $('#sheet-x').addEventListener('click', closeSheet);
  $('#sheet-form').addEventListener('submit', (e) => { e.preventDefault(); if (sheetMode === 'rec') saveRec(); else if (sheetMode === 'item') sheetSave(); });
  $('#sheet-form').addEventListener('change', (e) => {
    if (e.target.id === 'gd-date' && e.target.value) { setGoalDate(e.target.dataset.gid, e.target.value); return; }
    if (!ed) return;
    const id = e.target.id;
    if (id === 'ed-date' && e.target.value) ed.date = e.target.value;
    if (id === 'ed-start') { const m = parseHM(e.target.value); if (m != null) ed.start = m; }
    if (id === 'ed-dl') ed.deadline = e.target.value || null;
    renderEditor();
  });
  $('#sheet-form').addEventListener('change', (e) => {
    if (sheetMode !== 'rec' || !red) return;
    const m = parseHM(e.target.value);
    if (e.target.id === 'rec-start' && m != null) { const len = red.end - red.start; red.start = m; if (red.end <= m) red.end = Math.min(24 * 60 - 1, m + Math.max(30, len)); }
    if (e.target.id === 'rec-end' && m != null) red.end = m;
    renderRec();
  });
  $('#sheet-form').addEventListener('click', (e) => {
    const ph = e.target.closest('[data-photo]');
    if (ph) {
      e.preventDefault();
      if (ph.dataset.photo === 'remove') { e.stopPropagation(); sheetPhoto = { remove: true }; renderEditor(); }
      else pickPhoto('sheet');
      return;
    }
    // impegno ricorrente: colore e giorni
    const rc = e.target.closest('[data-rc]');
    if (rc && red) { red.color = rc.dataset.rc || null; renderRec(); return; }
    const rd = e.target.closest('[data-rd]');
    if (rd && red) { const d = +rd.dataset.rd; red.weekdays = red.weekdays.includes(d) ? red.weekdays.filter((x) => x !== d) : [...red.weekdays, d]; renderRec(); return; }
    // nuova scadenza di un obiettivo
    const gd = e.target.closest('[data-gdate]');
    if (gd) { setGoalDate(gd.dataset.gid, gd.dataset.gdate); return; }
    // pausa dopo il lavoro
    const dec = e.target.closest('[data-dec]');
    if (dec) {
      const v = +dec.dataset.dec;
      commit('Pausa dopo il lavoro', () => { applyOps(state, [{ action: 'set_pref', pref_key: 'decompress_min', pref_value: String(v) }]); });
      closeSheet();
      toastUndo(v ? `Pausa di ${durLabel(v)} dopo il lavoro` : 'Niente pausa dopo il lavoro');
      return;
    }
    // editor: una scelta = un tocco
    const ch = e.target.closest('[data-ed]');
    if (ch && ed) {
      const g = ch.dataset.ed, raw = ch.dataset.v;
      const val = raw === '' ? null : ['duration', 'priority', 'energy'].includes(g) ? +raw : raw;
      ed[g] = g === 'priority' || g === 'energy' ? val || 2 : val;
      if (g === 'kind' && val === 'event') { if (ed.start == null) ed.start = Math.min(23 * 60, Math.ceil(nowMin() / 30) * 30 + 30); if (!ed.date) ed.date = selDay; }
      if (g === 'date' && val == null && ed.kind === 'event') ed.date = selDay;
      if (g === 'duration') ed.estimated = false;
      renderEditor();
      return;
    }
    const st = e.target.closest('[data-step]');
    if (st && ed) { ed.duration = Math.max(5, Math.min(600, ed.duration + +st.dataset.step)); ed.estimated = false; renderEditor(); return; }
    const rm = e.target.closest('[data-rmck]');
    if (rm) {
      const [owner, item] = rm.dataset.rmck.split('|');
      commit('Lista', () => { applyOps(state, [{ action: 'remove_check', id: owner, item_id: item }]); });
      rm.closest('.row')?.remove();
      return;
    }
    const b = e.target.closest('[data-sheet]');
    if (!b) return;
    const id = $('#sheet-form').dataset.id;
    const a = b.dataset.sheet;
    if (a === 'close') { backupPending = null; invDraft = null; closeSheet(); }
    else if (a === 'backup-go') applyBackup();
    else if (a === 'propose') proposeItem(id);
    else if (a === 'done') quickOp('complete', id);
    else if (a === 'start') { closeSheet(); startFocusFor(id); }
    else if (a === 'reopen') quickOp('reopen', id);
    else if (a === 'tomorrow') quickOp('move', id, { date: addDays(today(), 1) });
    else if (a === 'delete') {
      if (!confirm('Eliminare questa attività?')) return;
      const img = state.items.find((x) => x.id === id)?.image;
      quickOp('delete', id);
      if (img) deleteImage(img).catch(() => {});
    } else if (a === 'skip') {
      commit('Salta ricorrenza', () => { applyOps(state, [{ action: 'remove_recurring', id: b.dataset.rec, date: b.dataset.day }]); });
      closeSheet(); toastUndo('Saltato');
    } else if (a === 'delrec') {
      if (!confirm('Eliminare l\'impegno ricorrente?')) return;
      commit('Elimina ricorrenza', () => { state.recurring = state.recurring.filter((x) => x.id !== b.dataset.rec); });
      closeSheet(); toastUndo('Ricorrenza eliminata');
    }
  });

  // impostazioni
  const st = $('#settings');
  st.addEventListener('change', onSettingsChange);
  st.addEventListener('click', (e) => {
    const t = e.target;
    if (t.dataset.forget) commit('Memoria', () => { state.memory = state.memory.filter((m) => m.id !== t.dataset.forget); });
    if (t.dataset.delrec && confirm('Eliminare l\'impegno ricorrente?')) commit('Elimina ricorrenza', () => { state.recurring = state.recurring.filter((x) => x.id !== t.dataset.delrec); });
    if (t.id === 'mem-add') addMemory();
    const tt = t.closest('button');
    if (tt?.dataset.learnToggle) {
      const d = state.learned.durations[tt.dataset.learnToggle];
      commit('Cosa ho imparato', () => { if (d) d.disabled = !d.disabled; updateDurations(state); });
      // dire cosa fa il tocco, subito (PAIR, «Feedback + Control»)
      toast(d?.disabled ? 'Non la uso più: pianifico con la durata che scrivi tu.' : 'La uso di nuovo per stimare le durate.');
    }
    if (tt?.dataset.learnForget) { commit('Dimentica', () => forgetLearned(state, tt.dataset.learnForget, Date.now())); toast('Dimenticato: non conta più nel piano.'); }
    if (tt?.dataset.delhabit) commit('Abitudine rimossa', () => applyOps(state, [{ action: 'remove_habit', id: tt.dataset.delhabit }]));
    if (tt?.dataset.delgoal) {
      const gid = tt.dataset.delgoal;
      const open = state.items.filter((x) => x.goalId === gid && x.status === 'todo' && !(x.spent > 0));
      const drop = open.length && confirm(`Togliere anche ${plural(open.length, 'sessione non ancora iniziata', 'sessioni non ancora iniziate')}?`);
      commit('Obiettivo rimosso', () => {
        state.goals = state.goals.filter((g) => g.id !== gid);
        if (drop) state.items = state.items.filter((x) => !open.includes(x));
        state.items.forEach((x) => { if (x.goalId === gid) x.goalId = null; });
        state.habits = (state.habits || []).filter((h) => h.goalId !== gid);
      });
      toastUndo('Obiettivo rimosso');
    }
    if (tt?.dataset.delproj) commit('Progetto rimosso', () => {
      state.projects = state.projects.filter((p) => p.id !== tt.dataset.delproj);
      state.items.forEach((x) => { if (x.project === tt.dataset.delproj) x.project = null; });
      state.goals.forEach((g) => { if (g.projectId === tt.dataset.delproj) g.projectId = null; });
    });
    if (tt?.dataset.restday) {
      commit('Giorno di nuovo per i progetti', () => dropRestDay(state, +tt.dataset.restday));
      toastUndo('Quel giorno torna ai progetti');
    }
    if (tt?.dataset.offday) {
      const d = +tt.dataset.offday;
      const o = new Set(state.prefs.offDays || []);
      o.has(d) ? o.delete(d) : o.add(d);
      commit('Giorni di riposo', () => applyOps(state, [{ action: 'set_pref', pref_key: 'off_days', pref_value: [...o].join(',') }]));
    }
    if (t.id === 'goal-add') addContext('goal');
    if (t.id === 'vin-add') addContext('vin');
    if (t.id === 'redo-onb') { closeSettings(); openOnboarding(); }
    if (t.id === 'open-test') {
      const status = $('#open-status');
      t.disabled = true;
      if (status) status.textContent = 'Provo…';
      testOnline(state.settings)
        .then(({ model }) => { save(state); renderSettings(); toast('Funziona: ' + model); })
        .catch((err) => { save(state); renderSettings(); const st2 = $('#open-status'); if (st2) st2.textContent = '✗ ' + errorText(err); });
    }
    if (t.id === 'local-preload') {
      t.disabled = true;
      const status = $('#local-status');
      preloadLocal(state.settings.localModel || LOCAL_MODELS[0].id, (f) => { if (status) status.textContent = `Scarico il modello… ${Math.round(f * 100)}%`; })
        .then(() => { if (status) status.textContent = '✓ Modello pronto'; toast('Modello pronto'); })
        .catch((err) => { if (status) status.textContent = errorText(err); t.disabled = false; });
    }
    if (t.id === 'export') exportData();
    if (t.id === 'inv-forget') { invForgetAsk = true; renderSettings(); $('#inv-forget-no')?.focus(); }
    if (t.id === 'inv-forget-no') { invForgetAsk = false; renderSettings(); }
    if (t.id === 'inv-forget-yes') { invForgetAsk = false; forgetInvites(); renderAll(); toast('Proposte dimenticate'); }
    if (t.id === 'broken-dl') { const b = brokenCopies().find((c) => String(c.slot) === t.dataset.slot); if (b) deliverBroken(b.raw); }
    if (t.id === 'broken-del') { brokenAsk = +t.dataset.slot; renderSettings(); $('#broken-no')?.focus(); }
    if (t.id === 'broken-no') { brokenAsk = false; renderSettings(); }
    if (t.id === 'broken-yes') {
      brokenAsk = false;
      const slot = +t.dataset.slot;
      const key = slot === 2 ? BROKEN_KEY2 : BROKEN_KEY;
      try {
        localStorage.removeItem(key); localStorage.removeItem(key + '.at');
        if (slot === 1 && localStorage.getItem(BROKEN_KEY2)) { // la più vecchia diventa la copia principale
          localStorage.setItem(BROKEN_KEY, localStorage.getItem(BROKEN_KEY2)); localStorage.setItem(BROKEN_KEY + '.at', localStorage.getItem(BROKEN_KEY2 + '.at') || '0');
          localStorage.removeItem(BROKEN_KEY2); localStorage.removeItem(BROKEN_KEY2 + '.at');
        }
      } catch {}
      if (slot === 0) brokenData.raw = '';
      if (!brokenCopies().length) dismissNotice('rotto', true);
      renderSettings();
      toast('Copia eliminata');
    }
    if (t.id === 'open-recap') openRecap();
    if (tt && (/^cl-/.test(tt.id) || tt.dataset.clRevoke)) cloudClick(tt.id, tt);
    if (tt && (/^dm-/.test(tt.id) || tt.dataset.dm)) directClick(tt.dataset.dm || tt.id, tt);
    if (t.matches?.('input[data-copy]')) { t.select(); navigator.clipboard?.writeText(t.value).then(() => toast('Copiato')).catch(() => {}); }
    if (tt?.id === 'ui-adaptive' || tt?.id === 'ui-motif' || tt?.id === 'ui-board') {
      const k = tt.id === 'ui-adaptive' ? 'adaptive' : tt.id === 'ui-board' ? 'board' : 'motif';
      commit('Aspetto', () => { const U = state.prefs.ui || {}; state.prefs.ui = { ...U, [k]: U[k] === false }; });
    }
    if (tt?.id === 'ui-reminders') {
      state.settings.reminders = !state.settings.reminders;
      save(state);
      if (state.settings.reminders) native.reminders(reminderList()); else native.reminders([]);
      renderSettings();
    }
    if (tt?.id === 'ui-lock-pal') {
      const U = state.prefs.ui || {};
      commit('Aspetto', () => { state.prefs.ui = { ...U, lockPalette: U.lockPalette ? null : sceneNow?.palette || null }; });
      toast(U.lockPalette ? 'I colori seguono di nuovo l\'obiettivo' : 'Colori bloccati');
    }
    if (tt?.id === 'ui-reskin' && sceneNow?.goalId) { delete state.skins[sceneNow.goalId]; save(state); renderDayView(false, { flip: false }); toast('Chiedo all\'AI un nuovo aspetto'); }
    if (tt?.dataset.decPreset) {
      const kind = state.settings.decider?.kind;
      const pr = DECIDERS[kind]?.presets?.[tt.dataset.decPreset];
      if (pr) { state.settings.decider = { ...state.settings.decider, url: pr.url, model: pr.model }; sceneDecision = null; save(state); renderSettings(); }
    }
    if (tt?.id === 'dec-test') {
      const status = $('#dec-status');
      if (status) status.textContent = 'Provo…';
      const now = Date.now();
      const opts = sceneGoalOptions({ state, plan, now, today: today() });
      const options = opts.length >= 2 ? opts : [{ id: 'studio', text: 'ripassare per l\'esame di domani', prior: 1 }, { id: 'spesa', text: 'fare la spesa', prior: 1 }];
      decide({ task: 'Cosa conviene fare adesso?', state: opts.length >= 2 ? stateText({ state, plan, now, today: today() }) : 'Domani ho l\'esame e non ho ancora ripassato.', options, decider: deciderCfg() })
        .then((r) => { const st2 = $('#dec-status'); if (st2) st2.textContent = r.error ? `✗ ${r.error}: decidono le regole` : `✓ ${r.source}: «${options.find((o) => o.id === r.id)?.text.slice(0, 40)}» (${Math.round(r.confidence * 100)}%)`; });
    }
    if (t.id === 'clear-chat' && confirm('Dimenticare le richieste passate? Attività e memoria restano.')) { state.chat = []; pending = null; replyId = null; save(state); renderReply(); toast('Fatto'); }
    if (t.id === 'reset' && confirm('Cancellare tutte le attività, la memoria e la chat, il nome con cui ti firmi, le proposte e la bozza? Le copie illeggibili di sicurezza restano. La chiave API resta.')) {
      commit('Cancella tutto', () => Object.assign(state, { items: [], recurring: [], memory: [], anchors: {}, chat: [] }));
      forgetInvites(); setMyName('');
      try { sessionStorage.removeItem('tempo.bozza'); } catch {}
      toastUndo('Tutto cancellato');
    }
  });
  st.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const id = e.target.id;
    if (id === 'mem-new') { e.preventDefault(); addMemory(); }
    if (id === 'goal-new') { e.preventDefault(); addContext('goal'); }
    if (id === 'vin-new') { e.preventDefault(); addContext('vin'); }
    if (id === 'proj-new') { e.preventDefault(); addContext('proj'); }
  });

  // presentazione
  $('#onb-next').addEventListener('click', () => {
    if (onbReview) { if (!onbReview.loading) finishOnboarding(); return; }
    onbSave();
    if (onbStep < ONB.length - 1) { onbStep++; renderOnb(); setTimeout(() => $('#onb-in')?.focus({ preventScroll: true }), 350); }
    else reviewOnboarding();
  });
  $('#onb-skip').addEventListener('click', () => {
    if (onbReview) { leaveReview(); onbStep = ONB.length - 1; renderOnb(); return; }
    if (onbStep === 0) closeOnboarding(); else reviewOnboarding();
  });
  $('#onb-body').addEventListener('click', (e) => {
    // una frase non capita, riscritta: si rifà il riepilogo
    const redo = e.target.closest('[data-redo]');
    if (redo && onbReview) {
      const m = onbReview.missed[+redo.dataset.redo];
      const v = $('#onb-miss-' + redo.dataset.redo).value.trim();
      if (m && v && v !== m.text) { onbAns[m.key] = String(onbAns[m.key] || '').replace(m.text, v); reviewOnboarding(); }
      return;
    }
    const b = e.target.closest('[data-ex]');
    if (!b) return;
    const inp = $('#onb-in');
    const sep = ONB[onbStep].k === 'projects' ? ', ' : '. ';
    inp.value = inp.value.trim() ? inp.value.trim().replace(/[.,]$/, '') + sep + b.dataset.ex : b.dataset.ex;
    b.remove();
  });

  $('#sum-fab').inert = true;
  bindFocus();
  bindPinch();
  bindSwipes();
  bindBoard();
  bindCards($('#collage'), { canStart: () => mode === 'day' && !composing && !boardMode(), scroller: $('#day-scroll') });
  for (const sc of ['#day-scroll', '#cal-scroll', '#sum-scroll', '#rc-scroll']) $(sc).addEventListener('scroll', glowSoon, { passive: true });
  addEventListener('resize', glowSoon);

  // tastiera iOS: adatta l'altezza all'area visibile
  const vv = window.visualViewport;
  // solo con la tastiera aperta: altrimenti l'app occupa tutto lo schermo (niente fascia vuota in basso
  // se iOS lascia un'altezza vecchia dopo aver chiuso la tastiera)
  const fit = () => {
    if (!vv) return;
    const root = document.documentElement.style;
    const editing = document.activeElement?.matches('textarea, input:not([type=date]):not([type=time]):not([type=file])');
    if (editing && vv.height < window.innerHeight - 80) {
      root.setProperty('--vvh', Math.round(vv.height) + 'px');
      root.setProperty('--vvt', Math.round(vv.offsetTop) + 'px');
      // le schede stanno fuori da #app: salgono sopra la tastiera e restano dentro l'area visibile
      root.setProperty('--kb-b', Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) + 'px');
      const f = document.activeElement;
      if (f?.closest?.('#sheet')) requestAnimationFrame(() => f.scrollIntoView({ block: 'center', behavior: 'instant' }));
    } else {
      root.removeProperty('--vvh');
      root.removeProperty('--vvt');
      root.removeProperty('--kb-b');
    }
    if (vv.offsetTop === 0) window.scrollTo(0, 0);
  };
  document.addEventListener('focusin', () => setTimeout(fit, 60));
  document.addEventListener('focusout', () => setTimeout(fit, 350));
  vv?.addEventListener('resize', fit);
  vv?.addEventListener('scroll', fit);
  window.addEventListener('orientationchange', () => setTimeout(fit, 300));
  fit();
  document.addEventListener('focusin', (e) => { if (e.target.matches('textarea, input[type=text], input[type=password], input[type=number]')) document.body.classList.add('kb'); });
  document.addEventListener('focusout', () => setTimeout(() => { if (!document.activeElement?.matches('textarea, input')) document.body.classList.remove('kb'); }, 50));

  // il tempo passa: aggiorna piano e carte
  const tick = () => {
    // mezzanotte con l'app aperta: se guardavi «oggi» passi al nuovo oggi; se guardavi un altro giorno resti lì
    const nowDay = today();
    if (nowDay !== lastToday) {
      if (selDay === lastToday) selDay = nowDay;
      lastToday = nowDay; expandedDay = null; planCache = {};
      replan(); renderDayView(true);
    }
    // solo ciò che il tick può cambiare: ancore, conteggio delle ripianificazioni di oggi, giorno d'archivio
    const sigOf = () => `${JSON.stringify(state.anchors)}|${state.stats.replans[today()] || 0}|${state.stats.archivedOn}`;
    const snap = sigOf();
    maybeArchive();
    const now = Date.now();
    const before = positions(plan);
    // di solito cambia solo oggi (il tempo passa): il resto del piano e il piano lungo restano quelli
    const next = refreshToday(state, plan, now);
    if (next) { plan = next; planCache = {}; updateAnchors(state, plan, now); }
    else { const keep = dataRev; replan(); dataRev = keep; }
    const after = positions(plan);
    if ([...after].some(([id, p]) => before.has(id) && (before.get(id).day !== p.day || before.get(id).start !== p.start))) countAutoReplan();
    // «ultima apertura» si aggiorna al massimo ogni 10 minuti; si salva solo se è cambiato qualcosa
    let changed = sigOf() !== snap;
    if (!document.hidden && now - (state.stats.lastOpenAt || 0) > 600000) { state.stats.lastOpenAt = now; changed = true; }
    if (changed) { save(state); lastSavedOpenAt = state.stats.lastOpenAt || 0; }
    if (mode === 'day') renderDayView(false, { skipSame: true }); else renderCalendar(false);
    renderComposer();
  };
  setInterval(tick, 30000);
  document.documentElement.classList.toggle('page-hidden', document.hidden); // se la pagina parte nascosta
  document.addEventListener('visibilitychange', () => {
    document.documentElement.classList.toggle('page-hidden', document.hidden); // gli sfondi animati si fermano
    if (document.hidden) return;
    // tornato dopo 7 giorni o più (l'app era rimasta aperta in background): bentornato
    const welcome = noteOpen(state, Date.now());
    if (welcome) { replan(); renderDayView(true); }
    // noteOpen aggiorna solo la memoria: se è passato tempo dall'ultimo valore salvato, si salva ora
    if (welcome || Date.now() - lastSavedOpenAt > 600000) { save(state); lastSavedOpenAt = state.stats.lastOpenAt || 0; }
    tick();
  });
}

// ---------------------------------------------------------------- archivio e spazio
// Una volta al giorno le attività fatte e gli impegni passati da più di 60 giorni vanno nell'archivio (IndexedDB).
// Si tolgono dallo stato solo dopo che l'archivio li ha scritti davvero.
let archived = [], archiving = false;
function loadArchive() {
  if (typeof indexedDB === 'undefined') return;
  archiveAll().then((list) => { archived = Array.isArray(list) ? list : []; }).catch(() => {});
}
function maybeArchive() {
  const t = today();
  if (archiving || state.stats.archivedOn === t || typeof indexedDB === 'undefined') return;
  const cands = archiveCandidates(state, Date.now());
  if (!cands.length) { state.stats.archivedOn = t; return; }
  archiving = true;
  const copy = clone(cands);
  archivePut(copy).then(() => {
    const ids = new Set(copy.map((x) => x.id));
    archived = [...archived.filter((x) => !ids.has(x.id)), ...copy];
    applyArchive(state, [...ids], Date.now());
    replan();
    save(state);
    renderAll();
  }).catch((e) => console.warn('archivio non disponibile', e)).finally(() => { archiving = false; });
}

/** Spazio finito: un avviso fisso (una volta sola) finché il salvataggio non torna a funzionare. */
function syncSaveAlert() {
  if (!saveStatus()) { dismissNotice('spazio', true); return; }
  if (hasNotice('spazio')) return;
  notice({
    key: 'spazio', sticky: true, alert: true, host: 'top',
    what: 'Le ultime modifiche non sono salvate sul telefono.',
    why: 'Lo spazio di Tempo sul telefono è pieno.',
    next: 'Se chiudi l\'app si perdono: esporta un backup adesso.',
    action: { label: 'Esporta un backup ora', fn: exportData, keep: true },
  });
}

/** Dati illeggibili all'avvio: restano da parte, e si possono scaricare. */
function showBrokenNotice({ raw, at, saved }) {
  const d = validDate(at);
  const when = d ? `${itDate(d)}, alle ${d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}` : 'data non nota';
  const kb = Math.max(1, Math.round(raw.length / 1024));
  notice({
    key: 'rotto', sticky: true, alert: true, host: 'top',
    what: 'Non sono riuscito a leggere i tuoi dati.',
    why: saved ? 'Il file sul telefono era danneggiato.' : 'Il file sul telefono era danneggiato e non c\'è spazio per tenerne una copia.',
    next: saved ? 'L\'ho messo da parte: scaricalo, o ripristina un backup dalle Impostazioni.' : 'La copia resta solo finché non chiudi l\'app: scaricala subito.',
    detail: `${kb} KB, aperto ${when}`,
    action: { label: 'Scarica la copia', fn: () => deliverBroken(raw), keep: true },
  });
}

/** Le righe delle Impostazioni per le copie dei dati illeggibili (ci sono finché le copie esistono). */
function brokenRowHtml() {
  return brokenCopies().map((b, n) => {
    const when = validDate(b.at) ? ` ${itDate(b.at, 'del')}` : '';
    if (brokenAsk === b.slot) {
      return `<div class="row broken-row"><span class="lbl">Eliminare la copia${esc(when ? ' ' + when.trim() : '')}?<small>Non si può recuperare.</small></span><button type="button" class="btn danger" id="broken-yes" data-slot="${b.slot}">Elimina</button><button type="button" class="btn" id="broken-no">Tengo</button></div>`;
    }
    return `<div class="row broken-row"><span class="lbl">Copia dei dati illeggibili${esc(when)}<small>${n ? 'più vecchia, ' : ''}messa da parte quando non riuscivo a leggerli</small></span><button type="button" class="btn" id="broken-dl" data-slot="${b.slot}">Scarica</button><button type="button" class="btn danger" id="broken-del" data-slot="${b.slot}">Elimina</button></div>`;
  }).join('');
}
const deliverBroken = (raw) => deliverFile(new File([raw], `tempo-dati-illeggibili-${today()}.txt`, { type: 'text/plain' }), 'Dati illeggibili di Tempo');
/** Le copie dei dati illeggibili che restano nel telefono (più recente per prima): [{ slot, raw, at }]. */
function brokenCopies() {
  const out = [];
  try {
    for (const [slot, key] of [[1, BROKEN_KEY], [2, BROKEN_KEY2]]) {
      const raw = localStorage.getItem(key);
      if (raw) out.push({ slot, raw, at: +localStorage.getItem(key + '.at') || 0 });
    }
  } catch {}
  if (brokenData?.raw && !out.some((b) => b.raw === brokenData.raw)) out.unshift({ slot: 0, raw: brokenData.raw, at: brokenData.at });
  return out;
}
let brokenAsk = false; // «Elimina» chiede conferma dentro la pagina: false, oppure il numero della copia (0 memoria, 1, 2)

/** Promemoria di backup: niente export da 14 giorni (e l'app si usa da almeno 14). */
const backupDue = () => backupDueOf(state, Date.now());

function exportData() {
  // tutto tranne le chiavi API
  const { settings, ...rest } = state;
  // anche l'archivio: un backup deve contenere tutto
  const data = JSON.stringify({ app: 'tempo', version: 3, exportedAt: new Date().toISOString(), ...rest, archive: archived }, null, 2);
  state.settings.lastExportAt = Date.now();
  state.stats.exportedEdits = state.stats.edits || 0;
  save(state);
  deliverFile(new File([data], `tempo-backup-${today()}.json`, { type: 'application/json' }), 'Backup Tempo');
}
/** Condivide il file (foglio di iOS) o lo scarica. */
function deliverFile(file, title) {
  if (navigator.canShare?.({ files: [file] })) {
    navigator.share({ files: [file], title }).catch(() => {});
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
}

// ---------------------------------------------------------------- proposte (inviti senza server)
// Una persona scrive un impegno per l'agenda di un'altra: è solo una PROPOSTA, un testo da incollare.
// Niente entra nel piano di nessuno senza il tocco di chi lo riceve. La logica sta in invite.js (pura);
// qui ci sono solo l'archivio (chiavi a parte, fuori dallo stato salvato), le schede e le carte.
// Ogni stringa che arriva da fuori passa da findInvite/sanitizeInvite e finisce nella pagina come testo.
const NAME_KEY = 'tempo.nome', INV_KEY = 'tempo.inviti';
const INV_MAX = 50, INV_DAYS = 60, INV_STATUS = ['attesa', 'si', 'no', 'altro', 'spostata'];
const okInvId = (v) => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,64}$/.test(v);
const cleanTxt = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const newId = () => (typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : `${uid()}${uid()}${Date.now().toString(36)}`);
const myTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };
const baseUrl = () => (location.protocol === 'http:' || location.protocol === 'https:' ? location.origin + location.pathname : '');
/** «20:00»; la fine a mezzanotte si legge «24:00». */
const hhmm = (m) => (m >= 1440 ? '24:00' : fmtMin(m));
/** «oggi», «domani», «giovedì 12 novembre». */
function dayFull(d) {
  if (d === today()) return 'oggi';
  if (d === addDays(today(), 1)) return 'domani';
  return dateOf(d).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
}

function myName() { try { return cleanTxt(localStorage.getItem(NAME_KEY) || '', 40); } catch { return ''; } }
function setMyName(v) { try { const n = cleanTxt(v, 40); if (n) localStorage.setItem(NAME_KEY, n); else localStorage.removeItem(NAME_KEY); } catch {} }

/** Le proposte mandate e ricevute: { id, role:'inviata'|'ricevuta', itemId, title, to, from, at, status }. Si legge sempre ripulito. */
function readInvites(now = Date.now()) {
  let raw = [];
  try { const j = JSON.parse(localStorage.getItem(INV_KEY) || '[]'); if (Array.isArray(j)) raw = j; } catch {}
  const seen = new Set(), out = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object' || !okInvId(r.id) || seen.has(r.id)) continue;
    const at = Number.isFinite(r.at) ? r.at : 0;
    if (!at || now - at > INV_DAYS * 864e5 || at > now + 864e5) continue;
    seen.add(r.id);
    out.push({
      id: r.id, role: r.role === 'ricevuta' ? 'ricevuta' : 'inviata', itemId: okInvId(r.itemId) ? r.itemId : null,
      title: cleanTxt(r.title, 80), to: cleanTxt(r.to, 40), from: cleanTxt(r.from, 40), at,
      status: INV_STATUS.includes(r.status) ? r.status : 'attesa',
      ...(/^\d{4}-\d{2}-\d{2}$/.test(r.d) && Number.isFinite(r.s) ? { d: r.d, s: r.s } : {}),
    });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, INV_MAX);
}
let invMem = null, invWait = null;
const invites = () => (invMem ||= readInvites());
/** Rilegge dall'archivio: un'altra scheda può averlo cambiato. */
const freshInvites = () => { invMem = null; invWait = null; return invites(); };
function writeInvites(list) {
  invMem = list.slice(0, INV_MAX); invWait = null;
  try { localStorage.setItem(INV_KEY, JSON.stringify(invMem)); } catch {}
}
function upsertInvite(rec) {
  directDone(rec.id);
  writeInvites([rec, ...freshInvites().filter((r) => r.id !== rec.id)]);
}
function forgetInvites() {
  invMem = []; invWait = null;
  try { localStorage.removeItem(INV_KEY); } catch {}
}
const inviteRec = (id) => freshInvites().find((r) => r.id === id) || null;
/** L'impegno ha una proposta mandata e ancora senza risposta? */
function inviteWaiting(itemId) {
  if (!itemId) return false;
  invWait ||= new Set(invites().filter((r) => r.role === 'inviata' && r.status === 'attesa' && r.itemId).map((r) => r.itemId));
  return invWait.has(itemId);
}

/** Comandi dalla pipeline di sempre: sanitizeOps → applyOps dentro commit (quindi con Annulla). */
function pipeline(label, ops) {
  const clean = sanitizeOps(ops).ops;
  let res = null;
  const undoId = commit(label, () => { res = applyOps(state, clean); });
  if (!res || !res.log.length) { popUndo(state, undoId); replan(); renderAll(); return { undoId: null, res }; }
  return { undoId, res };
}
/** «Annulla» di una proposta accettata: se l'annullamento riesce, la proposta torna a essere nuova. */
function undoInvite(undoId, id) {
  const u = undoAction(undoId);
  return { ...u, fn: () => { const ok = undoable(undoId); u.fn(); if (ok) { writeInvites(freshInvites().filter((r) => r.id !== id)); dismissNotice('invito'); } } };
}

// ---- mandare un testo: «Condividi» (foglio del telefono) o «Copia»
async function copyOut(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  try {
    const ta = mk('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.append(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove();
    if (ok) return true;
  } catch {}
  toast('Non riesco a copiare. Tieni premuto sul testo e copialo.');
  return false;
}
/** 'shared' | 'copied' | null (annullato o non riuscito). Non dice mai che il messaggio è partito. */
async function shareOut(text) {
  if (typeof navigator.share === 'function') {
    try { await navigator.share({ text }); return 'shared'; }
    catch (e) { if (e?.name === 'AbortError') return null; }
  }
  return (await copyOut(text)) ? 'copied' : null;
}
/** I due pulsanti. `getText()` dà il testo di adesso; `guard()` può fermare (manca la firma); `onSent(how)` dopo l'invio. */
function shareRow(getText, { guard, onSent }) {
  const row = mk('div', 'r-actions inv-share');
  const go = async (copy) => {
    if (guard && !guard()) return;
    const text = await getText();
    if (!text) return;
    const how = copy ? ((await copyOut(text)) ? 'copied' : null) : await shareOut(text);
    if (how) onSent(how);
  };
  const a = mk('button', 'btn primary', 'Condividi'); a.type = 'button'; a.dataset.inv = 'share';
  const b = mk('button', 'btn', 'Copia'); b.type = 'button'; b.dataset.inv = 'copy';
  a.addEventListener('click', () => go(false));
  b.addEventListener('click', () => go(true));
  row.append(a, b);
  return row;
}
/** Il messaggio com'è: righe di testo; le ultime due (indirizzo e codice) sono per Tempo e stanno su una riga. */
function msgPreview(text) {
  const box = mk('div', 'inv-msg');
  box.dataset.inv = 'msg';
  fillMsg(box, text);
  return box;
}
function fillMsg(box, text) {
  box.replaceChildren();
  for (const line of String(text).split('\n')) box.append(mk('div', /^(https?:\/\/|\[tempo:inv1:)/.test(line) ? 'tech' : '', line));
}
/** Il campo «Come ti firmi»: salva mentre scrivi. */
function nameField(onChange) {
  const w = mk('div', 'inv-name-wrap');
  const l = mk('label', 'ed-k', 'Come ti firmi'); l.htmlFor = 'inv-name-in';
  const i = mk('input', 'inv-name'); i.id = 'inv-name-in'; i.type = 'text'; i.maxLength = 40; i.autocomplete = 'off'; i.setAttribute('autocapitalize', 'words');
  i.placeholder = 'Il tuo nome'; i.value = myName();
  i.addEventListener('input', () => { setMyName(i.value); onChange?.(); });
  i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); i.blur(); } });
  w.append(l, i);
  return w;
}
const needName = (focusEl) => () => { if (myName()) return true; toast('Scrivi prima come ti firmi.'); focusEl?.()?.focus(); return false; };

// ---- 1. proporre
/** Dal pulsante «Proponi» della scheda: un impegno fisso con giorno e ora. */
function proposeItem(id) {
  const it = state.items.find((x) => x.id === id);
  if (!it || it.kind !== 'event' || !it.date || it.start == null) { toast('Mi servono il giorno e l\'ora.'); return; }
  openProposal({ id: newId(), itemId: it.id, ops: null, title: it.title, date: it.date, start: it.start, end: Math.min(1440, it.start + (it.duration || 60)), to: '' });
}
const STOP_NAMES = new Set(['i', 'il', 'lo', 'la', 'le', 'gli', 'un', 'uno', 'una', 'mio', 'mia', 'miei', 'tuoi', 'tutti', 'tutte', 'a', 'ad', 'per', 'di', 'da', 'con', 'che', 'se', 'e']);
/** «proponi a Marco cena giovedì alle 20» / «invita Marco a cena giovedì alle 20»: la frase è letta dal parser senza AI. */
function handleProposeText(text) {
  const m = text.match(/^(?:proponi|invita)\s+(?:a\s+)?([\p{L}][\p{L}\p{M}'’.-]*)(?:\s+(.+))?$/isu);
  if (!m || STOP_NAMES.has(m[1].toLowerCase())) return false;
  const to = cleanTxt(m[1].charAt(0).toUpperCase() + m[1].slice(1), 40);
  const lack = () => notice({ key: 'invito', what: 'Mi serve il giorno e l\'ora.', why: 'Per proporre un impegno servono tutti e due.', next: `Scrivi, per esempio: proponi a ${to} cena giovedì alle 20.` });
  const rest = (m[2] || '').replace(/^(?:a|ad|per)\s+/i, '').trim();
  if (!rest) { lack(); return true; }
  let ops = [];
  try { ops = sanitizeOps(localParse(rest, state, Date.now()).ops || []).ops; } catch {}
  const o = ops[0];
  if (ops.length !== 1 || o.action !== 'add' || o.kind !== 'event' || !o.date || !o.start_time) { lack(); return true; }
  const draft = draftOf(), before = new Set(draft.items.map((x) => x.id));
  applyOps(draft, ops);
  const it = draft.items.find((x) => !before.has(x.id));
  if (!it || it.kind !== 'event' || !it.date || it.start == null) { lack(); return true; }
  openProposal({ id: newId(), itemId: null, ops, title: it.title, date: it.date, start: it.start, end: Math.min(1440, it.start + (it.duration || 60)), to });
  return true;
}

let invDraft = null;
const proposalOf = (p) => makeInvite({ title: p.title, date: p.date, start: p.start, end: p.end, tz: myTz(), from: myName() }, { id: p.id, now: Date.now() });
/** La scheda della proposta: il messaggio com'è, e due modi per mandarlo. */
function openProposal(p) {
  if (!proposalOf(p)) { toast('Non riesco a preparare la proposta: controlla il giorno e l\'ora.'); return; }
  closePlus();
  sheetMode = 'invite'; ed = null; red = null; invDraft = p;
  const form = $('#sheet-form');
  form.dataset.id = '';
  form.replaceChildren();
  const h = mk('h2', 'sr-only', 'Proponi un impegno'); h.id = 'sheet-title';
  const card = mk('div', 'ed-card event'); card.id = 'ed-card';
  card.append(mk('div', 'ed-title', p.title), mk('div', 'ed-sub', `${cap(dayFull(p.date))}, ${hhmm(p.start)}–${hhmm(p.end)}`), (() => { const f = mk('div', 'ed-foot'); f.append(mk('span', '', p.to ? `Proposta per ${p.to}` : 'Proposta')); return f; })());
  const msg = msgPreview('');
  // con l'account: nel link c'è anche il codice per diventare contatti, così la prossima volta la proposta arriva diretta
  const pc = { code: null };
  const linkText = () => { const inv = proposalOf(p); if (!inv) return ''; const t = inviteText(inv, { baseUrl: baseUrl() }); return pc.code ? withContactCode(t, pc.code) : t; };
  const refresh = () => fillMsg(msg, linkText());
  refresh();
  const sec = mk('section', 'ed-row');
  const k = mk('span', 'ed-k', 'Il messaggio');
  sec.append(k, msg, mk('p', 'inv-hint', 'Le ultime righe sono il codice che Tempo legge.'));
  const askName = !myName();
  const nm = askName ? nameField(refresh) : null;
  const line = mk('p', 'inv-line', p.itemId ? 'Intanto l\'impegno resta nel tuo piano.' : 'Intanto lo metto nel tuo piano, finché non risponde.');
  const actions = mk('div', 'ed-actions');
  actions.append(shareRow(linkText, {
    guard: needName(() => nm?.querySelector('input')),
    onSent: proposalSent,
  }));
  directRow(actions, () => { const inv = proposalOf(p); return inv ? encodeInvite(inv) : ''; }, {
    guard: needName(() => nm?.querySelector('input')), prefer: p.to,
    onSent: (name) => { p.directName = name; proposalSent('direct'); },
    // è nei tuoi contatti: la strada principale è mandarla diretta; il link resta come alternativa
    onMatch: (row, name) => {
      actions.prepend(row);
      actions.querySelector('[data-inv="share"]')?.classList.remove('primary');
      sec.hidden = true; // il messaggio da copiare serve solo per la strada del link
      line.textContent = `${name} è nei tuoi contatti: la proposta arriva direttamente nella sua app.`;
    },
    onNoMatch: () => {
      if (pc.code || !state.settings.cloudToken) return;
      dm().createCode(myName()).then((c) => { pc.code = c; if (sheetMode === 'invite' && invDraft === p) refresh(); }).catch(() => {});
    },
  });
  form.append(h, card);
  if (nm) form.append(nm);
  form.append(sec, line, actions);
  showSheet();
  if (nm) setTimeout(() => nm.querySelector('input')?.focus({ preventScroll: true }), 320);
}
/** Condiviso o copiato: solo ora l'impegno nuovo entra nel piano, e la proposta resta segnata «in attesa». */
function proposalSent(how) {
  const p = invDraft;
  if (!p) return;
  invDraft = null;
  let undoId = null, itemId = p.itemId;
  if (p.ops) {
    const before = new Set(state.items.map((x) => x.id));
    undoId = pipeline('Impegno proposto', p.ops).undoId;
    itemId = state.items.find((x) => !before.has(x.id))?.id || null;
  }
  upsertInvite({ id: p.id, role: 'inviata', itemId, title: cleanTxt(p.title, 80), to: p.to, from: myName(), at: Date.now(), status: 'attesa', d: p.date, s: p.start });
  closeSheet();
  renderAll();
  const undo = undoId ? undoAction(undoId) : null;
  if (how === 'copied') toast('Copiato. Incollalo nella chat.', undo);
  else if (how === 'direct') toast(`Mandata a ${p.directName}.`, undo);
  else if (undo) { const w = itemId && whereIs(itemId); toast(`${shortTitle(p.title)}: aggiunto${w ? ', ' + w.text : ''}.`, undo); }
}

// ---- inviti diretti (direct.js): da Tempo a Tempo, cifrati da telefono a telefono
// Solo con l'account Tempo Cloud. Contatti e chiavi stanno su questo dispositivo (mai nello stato sincronizzato).
// Quello che arriva da un contatto è una proposta di Tempo come le altre: passa da handleInviteText e da tutti i suoi controlli.
let directApi = null, dmContacts = null, dmState = null, dmLoading = false, dmCode = null, dmSafety = null, dmBusy = false, dmShowing = false;
let dmCurrent = null; // la proposta arrivata che è sullo schermo: { q, inv } — esce dalla coda solo quando rispondi o chiudi
const directFrom = new Map(); // id della proposta → contatto che l'ha mandata (per rispondere in Tempo)
let pendingContact = null; // { text, inv, name }: una proposta arrivata con il codice per diventare contatti
let guestMode = false;     // aperta da un link senza aver mai usato Tempo: si vede solo la proposta
/** Rispondere in Tempo a chi ti ha mandato il link: diventate contatti e la risposta arriva diretta. */
function pendingReply(host, inv, build, answer) {
  const pc = pendingContact;
  const who = pc.name || inv.from || 'chi te l\'ha mandata';
  if (!state.settings.cloudToken) {
    host.append(mk('p', 'n-why', `Con un account Tempo Cloud tu e ${who} vi mandate le proposte direttamente in Tempo.`));
    return;
  }
  const b = invBtn(`Rispondi in Tempo a ${who}`, async () => {
    if (!myName()) { toast('Scrivi prima come ti firmi.'); host.querySelector('.inv-name input')?.focus(); return; }
    const r = build();
    if (!r) return;
    b.disabled = true;
    try {
      const c = await dm().useCode(pc.text, myName(), inv.from || '');
      dmContacts = dm().contacts();
      await dm().send(c.uid, 'invito', { t: encodeInvite(r) });
      pendingContact = null;
      if (answer !== 'si') upsertInvite({ id: inv.id, role: 'ricevuta', itemId: null, title: cleanTxt(inv.t, 80), to: '', from: inv.from, at: Date.now(), status: answer });
      toast(`Risposta mandata a ${c.name}. Ora siete contatti.`);
      dismissNotice('invito');
    } catch (e) { b.disabled = false; toast(directMsg(e)); }
  }, true);
  const row = invActions(b);
  row.classList.add('inv-direct');
  host.append(row);
}
const CT_MARK = /tempo:ct1:|contatto=/i;
const dm = () => (directApi ||= createDirect({ S: () => state.settings, storage: localJson(), keystore: idbKeystore() }));
function directReset() { directApi?.forget(); directApi = null; dmContacts = null; dmState = null; dmCode = null; dmSafety = null; }
async function directLoad() {
  if (dmLoading || !state.settings.cloudToken) return;
  dmLoading = true;
  try { dmState = await dm().status(); dmContacts = dmState === 'qui' ? await dm().refresh() : dm().contacts(); }
  catch (e) { dmContacts = dmContacts || []; console.warn('inviti diretti', e); }
  dmLoading = false;
  if (settingsOpen) renderSettings();
}
function settingsDirectHtml() {
  if (!state.settings.cloudToken) return '';
  if (dmContacts === null) { directLoad(); return ''; }
  const rows = dmContacts.map((c) => `<div class="row"><span class="lbl">${esc(c.name)}<small>${c.changed ? '✗ il codice di sicurezza è cambiato: controllalo' : c.off ? 'non riceve inviti diretti' : c.verified ? 'codice di sicurezza controllato' : 'codice di sicurezza da controllare'}</small></span><button type="button" class="btn" data-dm="dm-safety" data-uid="${esc(c.uid)}">Codice</button><button type="button" class="x" data-dm="dm-remove" data-uid="${esc(c.uid)}" aria-label="Togli ${esc(c.name)}">×</button></div>`).join('');
  const sc = dmSafety && dmContacts.find((c) => c.uid === dmSafety.uid);
  const safety = sc ? `<div class="cl-box" role="region" aria-label="Codice di sicurezza">
      <p><b>${esc(sc.name)}</b>: ${esc(dmSafety.code)}</p>
      <p class="note">Sul suo telefono, in Inviti diretti, deve esserci lo stesso codice. Confrontalo di persona o a voce: se coincide, nessuno si è messo in mezzo.</p>
      <div class="row">${sc.changed ? '<button type="button" class="btn primary" id="dm-trust">Coincide: fidati del nuovo</button>' : '<button type="button" class="btn primary" id="dm-verify">Coincide</button>'}<button type="button" class="btn" id="dm-safety-close">Chiudi</button></div></div>` : '';
  const code = dmCode ? `<div class="cl-box" role="region" aria-label="Link per un amico">
      <p><b>Il link è pronto.</b> Vale una volta sola, per 7 giorni.</p>
      <div class="row"><button type="button" class="btn primary" id="dm-share">Condividi</button><button type="button" class="btn" id="dm-copy">Copia</button><button type="button" class="btn" id="dm-code-close">Fatto</button></div></div>` : '';
  const where = dmState === 'altrove' ? `<div class="row"><span class="lbl">Arrivano su un altro dispositivo<small>se li ricevi qui, lì smettono e i tuoi contatti vedranno un codice nuovo</small></span><button type="button" class="btn" id="dm-activate">Ricevili qui</button></div>` : '';
  return `<div class="group"><h2>Inviti diretti</h2>
    <div class="card">
      ${where}
      <div class="row"><span class="lbl">Aggiungi un amico<small>un link da mandargli una volta</small></span><button type="button" class="btn" id="dm-code" ${dmBusy ? 'disabled' : ''}>Crea link</button></div>
      ${code}${rows}${safety}
    </div>
    <p class="note">Le proposte arrivano direttamente nella sua app, cifrate da telefono a telefono. Tempo Cloud vede chi scrive a chi e quando, non cosa.</p>
  </div>`;
}
const contactLinkText = (code) => `Aggiungimi su Tempo: le proposte arriveranno direttamente nell'app. Il link vale una volta sola.\n${baseUrl()}#contatto=${code.replace(/^tempo:ct1:/, '')}`;
async function directClick(id, el) {
  const uid = el?.dataset.uid;
  try {
    if (id === 'dm-code') { dmBusy = true; if (settingsOpen) renderSettings(); dmCode = await dm().createCode(myName()); }
    else if (id === 'dm-share' || id === 'dm-copy') {
      if (!dmCode) return;
      const text = contactLinkText(dmCode);
      const how = id === 'dm-copy' ? ((await copyOut(text)) ? 'copied' : null) : await shareOut(text);
      if (how === 'copied') toast('Copiato. Mandalo solo alla persona che vuoi aggiungere.');
      return;
    }
    else if (id === 'dm-code-close') dmCode = null;
    else if (id === 'dm-activate') { dmState = await dm().activate(); dmContacts = await dm().refresh(); toast('Gli inviti diretti arrivano qui'); }
    else if (id === 'dm-safety' && uid) dmSafety = { uid, ...(await dm().safetyInfo(uid)) }; // l'impronta mostrata è l'unica che si può confermare
    else if (id === 'dm-safety-close') dmSafety = null;
    else if (id === 'dm-verify' && dmSafety) { const ok = dm().setVerified(dmSafety.uid, dmSafety.fp); dmSafety = null; dmContacts = dm().contacts(); toast(ok ? 'Codice controllato' : 'Il codice è cambiato mentre lo guardavi: aprilo di nuovo.'); }
    else if (id === 'dm-trust' && dmSafety) {
      const ok = dm().trustChange(dmSafety.uid, dmSafety.fp);
      if (ok) dm().setVerified(dmSafety.uid, dmSafety.fp);
      dmSafety = null; dmContacts = dm().contacts();
      toast(ok ? 'Da ora uso il codice nuovo' : 'Il codice è cambiato mentre lo guardavi: aprilo di nuovo.');
      if (ok) directReceive();
    }
    else if (id === 'dm-remove' && uid) {
      const c = dmContacts?.find((x) => x.uid === uid);
      if (!confirm(`Togliere ${c?.name || 'questo contatto'}? Non potrete più mandarvi proposte in Tempo finché non vi aggiungete di nuovo.`)) return;
      await dm().removeContact(uid); dmContacts = dm().contacts(); if (dmSafety?.uid === uid) dmSafety = null; toast('Contatto tolto');
    } else return;
  } catch (e) { toast(directMsg(e)); }
  finally { dmBusy = false; }
  if (settingsOpen) renderSettings();
}
/** Un link contatto (incollato o aperto): chiede se aggiungere. */
function handleContactText(text) {
  const t = String(text || '');
  if (!CT_MARK.test(t)) return false;
  const c = findContactCode(t, Date.now());
  if (!c) { if (!/tempo:ct1:|[#&]contatto=/i.test(t)) return false; notice({ key: 'invito', what: 'Questo link per aggiungere un contatto non vale più.', why: 'Forse è scaduto o si è rovinato nella copia.', next: 'Chiedine uno nuovo.' }); return true; }
  if (!state.settings.cloudToken) { notice({ key: 'invito', what: 'Per aggiungere un contatto serve l\'account Tempo Cloud.', why: 'Le proposte dirette passano dalla casella cifrata del tuo account.', next: 'Apri le impostazioni, Account e dispositivi.' }); return true; }
  const sh = inviteShell();
  if (!sh) return true;
  const who = c.name || 'questa persona';
  sh.stage((card) => {
    card.append(mk('p', 'n-what', `Aggiungere ${who} ai contatti?`), mk('p', 'n-why', 'Le vostre proposte arriveranno direttamente in Tempo, cifrate da telefono a telefono.'));
    const nm = myName() ? null : nameField(() => {});
    if (nm) card.append(nm);
    const go = invBtn('Aggiungi', async () => {
      if (!needName(() => nm?.querySelector('input'))()) return;
      go.disabled = true;
      try {
        await dm().useCode(t, myName());
        dmContacts = dm().contacts();
        dismissNotice('invito');
        toast(`${who} è nei tuoi contatti. Controllate il codice di sicurezza nelle impostazioni.`);
      } catch (e) { go.disabled = false; toast(directMsg(e)); }
    }, true);
    card.append(invActions(go, invBtn('Non ora', () => dismissNotice('invito'))));
  });
  return true;
}
/**
 * I bottoni «Manda a …» per i contatti (sotto Condividi e Copia). getToken() → 'tempo:inv1:…'.
 * only: un solo contatto (la risposta torna a chi ha scritto) · prefer: il nome scritto nella frase, che va per primo.
 */
function directRow(host, getToken, { guard, onSent, only = null, prefer = '', onMatch = null, onNoMatch = null }) {
  if (!state.settings.cloudToken) return;
  let decided = false;
  const row = mk('div', 'r-actions inv-direct');
  const paint = () => {
    row.replaceChildren();
    let list = (dmContacts || []).filter((c) => !c.off && (!only || c.uid === only));
    const pref = String(prefer || '').toLowerCase();
    if (pref) list = [...list.filter((c) => c.name.toLowerCase() === pref), ...list.filter((c) => c.name.toLowerCase() !== pref)];
    const match = pref && list[0]?.name.toLowerCase() === pref ? list[0] : null;
    for (const c of list.slice(0, 6)) {
      const b = mk('button', c === match ? 'btn primary' : 'btn', only ? `Rispondi in Tempo a ${c.name}` : `Manda a ${c.name}`); b.type = 'button'; b.dataset.inv = 'direct';
      b.addEventListener('click', async () => {
        if (guard && !guard()) return;
        const t = getToken();
        if (!t) return;
        for (const x of row.querySelectorAll('button')) x.disabled = true;
        try { await dm().send(c.uid, 'invito', { t }); onSent(c.name); }
        catch (e) { toast(directMsg(e)); for (const x of row.querySelectorAll('button')) x.disabled = false; }
      });
      row.append(b);
    }
    if (!decided && dmContacts !== null) { decided = true; if (match) onMatch?.(row, match.name); else onNoMatch?.(); }
  };
  host.append(row);
  paint();
  if (dmContacts === null) directLoad().then(() => { if (row.isConnected) paint(); });
}
/** Ritira la casella (dopo ogni sincronizzazione) e mostra la prima proposta arrivata. */
async function directReceive() {
  if (!state.settings.cloudToken || !navigator.onLine) return;
  try {
    const ev = await dm().receive();
    for (const e of ev) if (e.type === 'contatto') toast(`${e.name} ha usato il tuo link: ora siete contatti.`);
    if (ev.some((e) => e.type === 'contatto')) { dmContacts = dm().contacts(); if (settingsOpen) renderSettings(); }
    showNextDirect();
  } catch (e) { console.warn('inviti diretti', e); }
}
function showNextDirect() {
  if (!directApi || dmShowing || dmCurrent || hasNotice('invito') || !state.onboarded) return;
  const q = directApi.queue()[0];
  if (!q) return;
  const inv = findInvite(q.t, Date.now());
  if (!inv) { directApi.dropQueued(q.id); return; }
  directFrom.set(inv.kind === 'risposta' ? inv.re : inv.id, q.from);
  dmCurrent = { q: q.id, inv: inv.kind === 'risposta' ? inv.re : inv.id };
  dmShowing = true;
  try { handleInviteText(q.t, true); } finally { dmShowing = false; }
  if (!hasNotice('invito')) directDone(); // non c'era niente da chiedere (già risposto, data passata…)
}
/** La proposta sullo schermo ha avuto una risposta, o l'hai chiusa: esce dalla coda. */
function directDone(invId) {
  if (!dmCurrent || (invId && invId !== dmCurrent.inv)) return;
  directApi?.dropQueued(dmCurrent.q);
  dmCurrent = null;
}

// ---- 2. ricevere
const INV_MARK = /tempo:inv1:|invito=/i;
/** Il testo contiene una proposta o una risposta? Allora si mostra la carta e il testo non va altrove. */
function handleInviteText(text, strict = false) {
  const t = String(text || '');
  if (!INV_MARK.test(t)) return false;
  const inv = findInvite(t, Date.now());
  // un semplice link con «?invito=…» che non è una proposta di Tempo segue la strada di ogni altro testo
  if (!inv) { if (!strict && !/tempo:inv1:/i.test(t)) return false; invalidNotice('Il testo si è rovinato nella copia.'); return true; }
  if (inv.kind === 'risposta') { showAnswerCard(inv); return true; }
  if (inv.ts < Date.now()) { invalidNotice('La sua data è già passata.'); return true; }
  showProposalCard(inv);
  return true;
}
const invalidNotice = (why) => notice({ key: 'invito', what: 'Non riesco a leggere questa proposta.', why, next: 'Chiedi di rimandartela.' });

let inviteHash = '';
function readInviteHash() {
  if (!/(?:^|[#&])(?:invito|contatto)=/.test(location.hash)) return;
  inviteHash = location.hash;
  history.replaceState(null, '', location.pathname + location.search);
  // chi non usa ancora Tempo vede solo la proposta (come una pagina web); le domande iniziali vengono dopo
  if (!state.onboarded && $('#onb').hidden && /(?:^|[#&])invito=/.test(inviteHash)) { guestMode = true; releaseInviteHash(); return; }
  if (state.onboarded && $('#onb').hidden) releaseInviteHash();
}
function releaseInviteHash() {
  if (!inviteHash) return;
  const h = inviteHash; inviteHash = '';
  // proposta + codice contatto nello stesso link: prima la proposta; il contatto si aggiunge quando rispondi in Tempo
  const inv = /(?:^|[#&])invito=/.test(h) ? findInvite(h, Date.now()) : null;
  const ct = inv ? findContactCode(h, Date.now()) : null;
  pendingContact = inv && ct && inv.kind === 'proposta' ? { text: h, inv: inv.id, name: ct.name || inv.from || '' } : null;
  setTimeout(() => {
    if (inv) handleInviteText(h, true); else handleContactText(h) || handleInviteText(h, true);
    if (guestMode && hasNotice('invito')) toast('Questa è Tempo. Puoi rispondere da qui, senza installare niente.');
  }, 500);
}

/** La carta nell'area delle risposte; `stage(fn)` la ridisegna a ogni passo. */
function inviteShell() {
  const box = $('#notices-reply');
  if (!box) return null;
  dismissNotice('invito', true);
  const card = mk('div', 'reply-card notice inv-card anim');
  card.setAttribute('role', 'status');
  card.dataset.notice = 'invito';
  const x = mk('button', 'r-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Chiudi');
  x.addEventListener('click', () => dismissNotice('invito'));
  const stage = (fn) => { card.replaceChildren(x); fn(card); };
  box.append(card);
  return { card, stage };
}
const invBtn = (label, fn, primary) => { const b = mk('button', 'btn' + (primary ? ' primary' : ''), label); b.type = 'button'; b.addEventListener('click', fn); return b; };
const invActions = (...btns) => { const d = mk('div', 'r-actions'); d.append(...btns); return d; };

function showProposalCard(inv) {
  let prev = inviteRec(inv.id);
  // accettata ma tolta dal piano (anche con l'Annulla generale): la proposta torna nuova
  if (prev?.role === 'ricevuta' && prev.status === 'si' && !(prev.itemId && state.items.some((x) => x.id === prev.itemId))) { writeInvites(freshInvites().filter((r) => r.id !== inv.id)); prev = null; }
  if (prev?.role === 'inviata') { notice({ key: 'invito', what: 'Questa proposta l\'hai scritta tu.', why: 'La riconosco dal codice.', next: 'Mandala a chi vuoi invitare e aspetta la risposta.' }); return; }
  if (prev?.role === 'ricevuta') {
    const inPlan = prev.status === 'si' && prev.itemId && state.items.some((x) => x.id === prev.itemId);
    if (inPlan) notice({ key: 'invito', what: 'L\'hai già nel piano.', why: 'Avevi accettato questa proposta: non la aggiungo due volte.', next: 'Non serve fare altro.' });
    else notice({ key: 'invito', what: 'Hai già risposto.', why: prev.status === 'si' ? 'Avevi accettato questa proposta, ma ora non è più nel piano.' : 'Ho già una tua risposta a questa proposta.', next: 'Se vuoi, chiedi di rimandartela con un altro codice.' });
    return;
  }
  const tz = myTz(), now = Date.now();
  const slot = localSlot(inv, tz), fit = fitInvite(state, inv, { tz, now });
  if (!slot || !fit) { invalidNotice('Il testo si è rovinato nella copia.'); return; }
  const cut = slot.e - slot.s < inv.e - inv.s;
  const when = `${dayFull(slot.d)}, ${cut ? `dalle ${hhmm(slot.s)} fino a mezzanotte` : `${hhmm(slot.s)}–${hhmm(slot.e)}`}`;
  const who = inv.from || 'Qualcuno';
  const sh = inviteShell();
  if (!sh) return;
  const home = () => sh.stage((c) => {
    c.append(mk('p', 'n-what', `${who} ti propone: ${inv.t} · ${when}.`));
    if (inv.note) c.append(mk('p', 'inv-note', `Nota: ${inv.note}`));
    const c0 = fit.conflicts[0];
    const verdict = fit.fits ? 'Ci sta.' : c0
      ? `Si sovrappone a ${c0.title || 'un tuo impegno'} (${hhmm(c0.start)}–${hhmm(c0.end)})${fit.conflicts.length > 1 ? ` e a ${fit.conflicts.length - 1 === 1 ? 'un altro impegno' : (fit.conflicts.length - 1) + ' altri impegni'}` : ''}. Se accetti, i due impegni si sovrappongono.`
      : 'Non ci sta.';
    c.append(mk('p', 'inv-verdict ' + (fit.fits ? 'ok' : 'bad'), verdict));
    c.append(invActions(invBtn('Accetta', () => accept(), true), invBtn('Proponi altro', () => alternatives()), invBtn('Non riesco', () => replyStage(sh, inv, 'no', [], home))));
  });
  const accept = () => {
    const was = inviteRec(inv.id);
    if (was?.role === 'ricevuta' && was.status === 'si' && was.itemId && state.items.some((x) => x.id === was.itemId)) { toast('L\'hai già nel piano.'); dismissNotice('invito'); return; }
    const op = inviteOp(inv, tz);
    const before = new Set(state.items.map((x) => x.id));
    const { undoId } = op ? pipeline('Proposta accettata', [op]) : { undoId: null };
    if (!undoId) { toast('Non sono riuscito ad aggiungerla. Il piano è com\'era.'); return; }
    const item = state.items.find((x) => !before.has(x.id));
    upsertInvite({ id: inv.id, role: 'ricevuta', itemId: item?.id || null, title: cleanTxt(inv.t, 80), to: '', from: inv.from, at: Date.now(), status: 'si' });
    const w = item && whereIs(item.id);
    toast(`${shortTitle(inv.t)}: aggiunto${w ? ', ' + w.text : ''}.`, undoInvite(undoId, inv.id));
    replyStage(sh, inv, 'si', [], null);
  };
  const alternatives = () => sh.stage((c) => {
    const alts = fit.alternatives;
    if (!alts.length) {
      c.append(mk('p', 'n-what', 'Non trovo un\'altra fascia libera nei prossimi giorni.'), mk('p', 'n-why', 'Puoi dire che non riesci.'));
      c.append(invActions(invBtn('Non riesco', () => replyStage(sh, inv, 'no', [], home), true), invBtn('Indietro', home)));
      return;
    }
    c.append(mk('p', 'n-what', 'Quando ti va bene?'), mk('p', 'n-why', `Scegli una o più fasce libere: le propongo a ${inv.from || 'chi te l\'ha mandata'}.`));
    const chosen = new Set();
    const go = invBtn('Prepara la risposta', () => replyStage(sh, inv, 'altro', alts.filter((_, i) => chosen.has(i)), alternatives), true);
    go.disabled = true;
    const list = mk('div', 'inv-alts');
    alts.forEach((a, i) => {
      const b = mk('button', 'ch'); b.type = 'button'; b.dataset.alt = String(i); b.setAttribute('aria-pressed', 'false');
      const paint = () => { const on = chosen.has(i); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.textContent = `${on ? '✓ ' : ''}${cap(dayFull(a.d))}, ${hhmm(a.s)}–${hhmm(a.e)}`; };
      b.addEventListener('click', () => { chosen.has(i) ? chosen.delete(i) : chosen.add(i); paint(); go.disabled = !chosen.size; });
      paint(); list.append(b);
    });
    c.append(list, invActions(go, invBtn('Indietro', home)));
  });
  home();
}

/** La risposta da mandare indietro: stesso componente della proposta. `back` riporta alla scelta (nessuno dopo «Accetta»). */
function replyStage(sh, inv, answer, alts, back) {
  const build = () => makeReply(inv, { answer, alternatives: alts, from: myName() }, { id: build.id ||= newId(), now: Date.now() });
  const textNow = () => { const r = build(); return r ? inviteText(r, { baseUrl: baseUrl() }) : ''; };
  sh.stage((c) => {
    const who = inv.from || 'chi te l\'ha mandata';
    const lead = answer === 'si' ? 'Fatto: è nel tuo piano.' : answer === 'no' ? 'Rispondi che non riesci.' : 'Rispondi con queste fasce.';
    c.append(mk('p', 'n-what', lead), mk('p', 'n-why', `Per dirlo a ${who} manda questo messaggio: scegli Condividi o Copia.`));
    const msg = msgPreview(textNow());
    const refresh = () => fillMsg(msg, textNow());
    if (!myName()) c.append(nameField(refresh));
    c.append(msg);
    const row = shareRow(textNow, {
      guard: needName(() => c.querySelector('.inv-name')),
      onSent: (how) => {
        if (answer !== 'si') upsertInvite({ id: inv.id, role: 'ricevuta', itemId: null, title: cleanTxt(inv.t, 80), to: '', from: inv.from, at: Date.now(), status: answer });
        if (how === 'copied') toast('Copiato. Incollalo nella chat.');
        dismissNotice('invito');
      },
    });
    row.append(invBtn(answer === 'si' ? 'Non ora' : 'Indietro', () => (answer === 'si' || !back ? dismissNotice('invito') : back())));
    c.append(row);
    const from = directFrom.get(inv.id);
    if (!from && pendingContact?.inv === inv.id) pendingReply(c, inv, build, answer);
    if (from) directRow(c, () => { const r = build(); return r ? encodeInvite(r) : ''; }, {
      guard: needName(() => c.querySelector('.inv-name')), only: from,
      onSent: (name) => {
        if (answer !== 'si') upsertInvite({ id: inv.id, role: 'ricevuta', itemId: null, title: cleanTxt(inv.t, 80), to: '', from: inv.from, at: Date.now(), status: answer });
        toast(`Risposta mandata a ${name}.`);
        dismissNotice('invito');
      },
    });
    // si può rispondere in Tempo: quella è la strada principale, il messaggio da copiare resta come alternativa
    const dr = c.querySelector('.inv-direct');
    if (dr) { c.querySelector('.n-why').textContent = 'Rispondi in Tempo, oppure manda questo messaggio.'; c.insertBefore(dr, msg); row.querySelector('[data-inv="share"]')?.classList.remove('primary'); new MutationObserver(() => dr.querySelector('button')?.classList.add('primary')).observe(dr, { childList: true }); dr.querySelector('button')?.classList.add('primary'); }
  });
}

// ---- 3. arriva la risposta
function showAnswerCard(rep) {
  const rec = inviteRec(rep.re);
  if (!rec || rec.role !== 'inviata') {
    notice({ key: 'invito', what: 'Questa risposta non è per una proposta di questo Tempo.', why: 'Non trovo la proposta a cui risponde: forse l\'hai mandata da un altro telefono, o l\'hai dimenticata.', next: 'Non ho cambiato niente.' });
    return;
  }
  if (rec.status === 'spostata' && rep.ans !== 'si') { notice({ key: 'invito', what: 'Hai già risposto a questa.', why: 'Hai spostato l\'impegno in un\'altra fascia.', next: 'Non ho cambiato niente.' }); return; }
  const tz = myTz();
  const item = rec.itemId ? state.items.find((x) => x.id === rec.itemId) : null;
  const who = rep.from || 'Chi ha risposto';
  const slot = localSlot(rep, tz) || { d: rep.d, s: rep.s, e: rep.e };
  const label = `${rec.title || rep.t} · ${dayFull(slot.d)}, ${hhmm(slot.s)}–${hhmm(slot.e)}`;
  const sh = inviteShell();
  if (!sh) return;
  // mostrare la carta non cambia niente: lo stato si segna solo quando tocchi un'azione
  const mark = (status) => { const r = inviteRec(rec.id) || rec; if (r.status === 'attesa') upsertInvite({ ...r, status, at: r.at }); renderAll(); };
  const seen = (status) => { mark(status); dismissNotice('invito'); };
  if (rep.ans === 'si') {
    sh.stage((c) => {
      c.append(mk('p', 'n-what', `${who} ha accettato: ${label}.`), mk('p', 'n-why', 'Non ho cambiato niente nel tuo piano.'));
      c.append(invActions(invBtn('Va bene', () => seen('si'), true)));
    });
    return;
  }
  const alts = rep.ans === 'altro' ? rep.alt.map((a) => ({ ...(localSlot({ ...a, e: a.s + (rep.e - rep.s) }, tz) || a), ts: a.ts })) : [];
  const status = alts.length ? 'altro' : 'no';
  const drop = (sure) => {
    const cur = state.items.find((x) => x.id === item?.id);
    if (!cur) { seen(status); return; }
    const changed = Number.isFinite(rec.s) && rec.d && (cur.date !== rec.d || cur.start !== rec.s || cleanTxt(cur.title, 80) !== rec.title);
    if (changed && !sure) {
      sh.stage((c) => {
        c.append(mk('p', 'n-what', `Da allora hai cambiato questo impegno: ora è «${cur.title}», ${cur.date ? dayFull(cur.date) : 'senza giorno'}${cur.start != null ? ', ' + hhmm(cur.start) : ''}.`), mk('p', 'n-why', 'Vuoi toglierlo lo stesso?'));
        c.append(invActions(invBtn('Sì, toglilo', () => drop(true), true), invBtn('Tienilo', () => seen(status))));
      });
      return;
    }
    mark(status);
    const { undoId } = pipeline('Impegno tolto', [{ action: 'delete', id: cur.id }]);
    dismissNotice('invito');
    if (undoId) toast(`${shortTitle(cur.title)}: tolto dal piano.`, undoAction(undoId));
  };
  if (!alts.length) {
    sh.stage((c) => {
      c.append(mk('p', 'n-what', `${who} non riesce.`), mk('p', 'n-why', item ? `${item.title} è ancora nel tuo piano.` : 'L\'impegno non è più nel tuo piano.'));
      c.append(item ? invActions(invBtn('Togli dal piano', () => drop(false), true), invBtn('Tieni', () => seen(status))) : invActions(invBtn('Ho visto', () => seen(status), true)));
    });
    return;
  }
  sh.stage((c) => {
    c.append(mk('p', 'n-what', `${who} propone invece:`), mk('p', 'n-why', item ? 'Scegli una fascia: sposto il tuo impegno lì. Puoi annullare.' : 'L\'impegno non è più nel tuo piano.'));
    if (!item) { c.append(invActions(invBtn('Ho visto', () => seen(status), true))); return; }
    const list = mk('div', 'inv-alts');
    alts.forEach((a, i) => {
      const b = mk('button', 'ch', `${cap(dayFull(a.d))}, ${hhmm(a.s)}–${hhmm(a.e)}`); b.type = 'button'; b.dataset.alt = String(i);
      b.addEventListener('click', () => moveToAlt(sh, inviteRec(rec.id) || rec, item, a));
      list.append(b);
    });
    c.append(list, invActions(invBtn('Lascia com\'è', () => seen(status))));
  });
}
/** Sposta il tuo impegno nella fascia scelta (pipeline, con Annulla) e offre la conferma da mandare. */
function moveToAlt(sh, rec, item, a) {
  const { undoId } = pipeline('Impegno spostato', [{ action: 'move', id: item.id, date: a.d, start_time: hhmm(a.s) }]);
  if (!undoId) { toast('Non sono riuscito a spostarlo. Il piano è com\'era.'); return; }
  upsertInvite({ ...rec, status: 'spostata' });
  renderAll();
  const w = whereIs(item.id);
  toast(`${shortTitle(item.title)}: spostato${w ? ' a ' + w.text : ''}.`, undoAction(undoId));
  const id = newId();
  const conf = () => makeInvite({ title: item.title, date: a.d, start: a.s, end: Math.min(1440, a.s + (item.duration || 60)), tz: myTz(), from: myName() }, { id, now: Date.now() });
  const textNow = () => { const x = conf(); return x ? inviteText(x, { baseUrl: baseUrl() }) : ''; };
  sh.stage((c) => {
    c.append(mk('p', 'n-what', 'Spostato. Vuoi mandare la conferma?'), mk('p', 'n-why', `${rec.to || 'Chi ha risposto'} la vede come nuova proposta e tocca «Accetta».`));
    const msg = msgPreview(textNow());
    if (!myName()) c.append(nameField(() => fillMsg(msg, textNow())));
    c.append(msg);
    const row = shareRow(textNow, {
      guard: needName(() => c.querySelector('.inv-name')),
      onSent: (how) => {
        upsertInvite({ id, role: 'inviata', itemId: item.id, title: cleanTxt(item.title, 80), to: rec.to, from: myName(), at: Date.now(), status: 'attesa', d: a.d, s: a.s });
        renderAll();
        if (how === 'copied') toast('Copiato. Incollalo nella chat.');
        dismissNotice('invito');
      },
    });
    row.append(invBtn('Non ora', () => dismissNotice('invito')));
    c.append(row);
  });
}

// ---- 4. impostazioni
let invForgetAsk = false;
function proposalSettingsHtml() {
  const row = invForgetAsk
    ? `<div class="row"><span class="lbl">Dimenticare le proposte?<small>Le risposte che arrivano non saranno più riconosciute.</small></span><button type="button" class="btn danger" id="inv-forget-yes">Dimentica</button><button type="button" class="btn" id="inv-forget-no">Tengo</button></div>`
    : `<div class="row"><span class="lbl">Dimentica le proposte<small>quelle mandate e quelle ricevute</small></span><button type="button" class="btn" id="inv-forget">Dimentica</button></div>`;
  return `<div class="group"><h2>Proposte</h2>
      <div class="card">
        <div class="row"><label for="inv-name">Come ti firmi<small>compare nelle proposte che mandi</small></label><input type="text" id="inv-name" class="wide" value="${esc(myName())}" maxlength="40" autocomplete="off" autocapitalize="words" placeholder="Il tuo nome"></div>
        ${row}
      </div>
      <p class="note">Una proposta entra nel piano di chi la riceve solo se tocca «Accetta».</p>
    </div>`;
}

// ---------------------------------------------------------------- avvio
lastSavedOpenAt = state.stats.lastOpenAt || 0;
noteOpen(state, Date.now()); // 7 giorni o più dall'ultima apertura: «Bentornato» (e allarmi in pausa finché non rispondi)
replan();
save(state);
loadArchive();
maybeArchive();
addEventListener('tempo:save-failed', syncSaveAlert);
addEventListener('tempo:save-ok', syncSaveAlert);
bind();
syncSaveAlert();
renderAll();
renderDayView(true);
if (!state.onboarded && !/(?:^|[#&])invito=/.test(location.hash)) openOnboarding(); // con una proposta nel link: prima la proposta
if (brokenData) showBrokenNotice(brokenData);
try { // una bozza messa da parte prima di aggiornare l'app
  const draftText = sessionStorage.getItem('tempo.bozza');
  if (draftText) { sessionStorage.removeItem('tempo.bozza'); $('#input').value = draftText; $('#input').dispatchEvent(new Event('input')); }
} catch {}
// account: sincronizza all'avvio, quando torni sull'app e ogni 5 minuti mentre è aperta
if (state.settings.cloudToken) { setTimeout(() => runSync(), 1200); native.cloud({ url: state.settings.cloudUrl || DEFAULT_CLOUD_URL, token: state.settings.cloudToken }); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleSync(300); });
setInterval(() => { if (document.visibilityState === 'visible') scheduleSync(0); }, 5 * 60e3);
// Siri, Comandi rapidi, widget e CarPlay: «Dì a Tempo…» arriva qui (app nativa) o come ?tell= nell'indirizzo
native.onIntent((e) => { if (e.kind === 'tell' && e.text) send(String(e.text).slice(0, 500)); else if (e.kind === 'recap') openRecap(); });
{
  const q = new URLSearchParams(location.search);
  const said = q.get('tell');
  if (said) { history.replaceState(null, '', location.pathname); setTimeout(() => send(said.slice(0, 500)), 300); }
  if (q.get('open') === 'recap') { history.replaceState(null, '', location.pathname); openRecap(); }
}
readInviteHash(); // #invito=… (un link ricevuto): si legge una volta, poi l'indirizzo torna pulito
addEventListener('hashchange', readInviteHash);
// i dati non devono essere cancellati dal browser quando lo spazio scarseggia: lo si chiede una volta
if (!state.settings.persistAsked) {
  state.settings.persistAsked = true;
  save(state);
  navigator.storage?.persist?.().catch(() => {});
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  // quando arriva una versione nuova dell'app, ricarica una volta per usarla subito
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    const typed = $('#input').value.trim();
    const sheetOpen = !$('#sheet').hidden || settingsOpen;
    if (!busy && !typed && !sheetOpen) { reloaded = true; location.reload(); return; }
    // c'è qualcosa in corso: non si ricarica da soli, si chiede
    notice({
      key: 'versione', sticky: true, host: 'top',
      what: 'C\'è una versione nuova di Tempo.',
      next: 'Aggiornare richiede un secondo: il testo che stai scrivendo resta qui.',
      action: { label: 'Aggiorna ora', fn: () => {
        try { const v = $('#input').value; if (v.trim()) sessionStorage.setItem('tempo.bozza', v); } catch {}
        reloaded = true; location.reload();
      }, keep: true },
    });
  });
  navigator.serviceWorker.register('sw.js').then((r) => r.update()).catch(() => {});
}
// per i test
watchSurfaces();
/** Le file di chip che scorrono di lato sfumano sul bordo dove continuano (solo se c'è altro da vedere). */
function fadeChips(root = document) {
  root.querySelectorAll('.chips-x').forEach((el) => {
    el.style.setProperty('--fr', el.scrollLeft + el.clientWidth < el.scrollWidth - 4 ? '28px' : '0px');
    el.style.setProperty('--fl', el.scrollLeft > 4 ? '28px' : '0px');
  });
}
let fadeRaf = 0;
const fadeSoon = () => { cancelAnimationFrame(fadeRaf); fadeRaf = requestAnimationFrame(() => fadeChips()); };
document.addEventListener('scroll', (e) => { if (e.target.classList?.contains('chips-x')) fadeChips(e.target.parentNode); }, true);
window.addEventListener('resize', fadeSoon);
for (const sel of ['#sheet-form', '#focus-ctl', '#settings']) { const el = $(sel); if (el) new MutationObserver(fadeSoon).observe(el, { childList: true, subtree: true }); }
window.__tempo = { state, get plan() { return plan; }, send, replan, renderAll, openOverview, openDay };
