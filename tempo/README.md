# Tempo — AI Time Manager

Una web app installabile (PWA) che si usa come un'app vera su iPhone: parli con l'assistente,
lui pianifica la giornata e la ripianifica quando qualcosa cambia.

## Installarla su iPhone

1. Apri in **Safari** l'indirizzo dell'app, ad esempio `https://<utente>.github.io/midi/tempo/`.
2. Tocca **Condividi** → **Aggiungi alla schermata Home** → **Aggiungi**.
3. Apri «Tempo» dalla Home: parte a schermo intero, senza barre del browser.
4. In **⋯ → Il tuo contesto → Assistente AI** scegli il motore:
   - **Sul telefono · gratis**: un modello open (Qwen 2.5 / Llama 3.2) gira sull'iPhone con WebGPU (iOS 26+). Il primo avvio scarica ~1 GB, poi funziona anche offline.
   - **Online · gratis** (consigliato): Google Gemini con una chiave gratuita da aistudio.google.com/apikey, senza carta di credito. In alternativa OpenRouter o Groq. Il pulsante «Prova» verifica chiave e modello; con «Automatico» l'app sceglie il modello e passa al successivo se uno non risponde.
   - **Claude · a pagamento**: chiave API da platform.claude.com (non inclusa negli abbonamenti Claude).
   - **Base**: nessuna AI, capisce solo frasi semplici.

## Il companion

Tempo non è un'agenda: costruisce la giornata in base a ciò che stai cercando di ottenere.

- **Presentazione** (al primo avvio, o da ⋯ → «Raccontami di nuovo di te»): obiettivi, vincoli, progetti, preferenze. Funziona anche senza AI; con un'AI attiva gli obiettivi diventano subito sessioni concrete.
- **Carta «Adesso»**: una sola cosa da fare, il perché e cosa *non* iniziare. Scrivi «che faccio?» per chiederlo in qualsiasi momento.
- **«Ci sta?»**: «ci sta un mix di 3 ore entro giovedì?» risponde sì o no guardando quello che hai già, senza cambiare niente. Funziona senza AI e anche da Siri.
- **Memoria**: le sessioni lasciate a metà ripartono da dove eri rimasto; le sessioni saltate vengono notate («recuperi sabato o alleggerisco l'obiettivo?»).
- **Sessioni vere**: decompressione dopo il lavoro, pause tra le sessioni, durata massima di fila, giorni in cui stacchi, e uno stop esplicito a fine serata.
- **Il tuo contesto** (⋯): tutto quello che l'app usa per decidere, modificabile.
- **Riepilogo**: nel calendario (pizzico sul giorno) l'icona in alto a sinistra mostra i punti chiave su come sta andando, i prossimi 7 giorni e i progetti; puoi fare domande come in una chat.
- **La barra** sta nel «+» in basso a destra: toccalo per parlare con Tempo.

## Novità: si adatta, ti segue fuori dall'app, racconta il mese

- **Il giorno è una lavagna** (`js/board.js`): sfondo a puntini, al centro il box del giorno con la data e una pillola colorata per ogni carta, le carte intorno (vicino al box quello che resta da fare, ognuna accanto a quella che la precede; più dura, più è grande; restano ferme quando cambia qualcosa, chi si sposta ci scivola). Vetro e movimento come iOS 27, con Riduci trasparenza e Aumenta contrasto. Si sposta con un dito, si ingrandisce con due; il box apre il calendario, una pillola porta alla sua carta. Con un'attività in corso il box cresce dal centro, le carte intorno si spostano per fargli spazio, la pillola scende, il box prende il colore dell'attività e mostra l'arco delle carte di oggi. Le carte hanno raggio 48 con angoli continui e il colore che scegli (o quello del progetto); tieni premuta una carta e trascinala per spostarla (da tastiera Alt + frecce): resta lì per quel giorno, le altre si scansano. I posti stanno sul telefono in `tempo.board.v1`, fuori dai dati e dalla sincronizzazione, e si dimenticano dopo due settimane. ⋯ → Aspetto → «Giorno a lavagna» per tornare alle colonne.
- **Si adatta a cosa fai** (`js/genui.js`): sfondo, motivo e carte cambiano con il momento della giornata e con il tipo di obiettivo. Per un EP compare la griglia brani × fasi e il conto alla rovescia all'uscita; per un esame il conto alla rovescia e le prossime sessioni; durante un'attività resta solo quella. L'AI può proporre l'aspetto di un obiettivo, ma solo scegliendo tra stili già disegnati. ⋯ → Aspetto per bloccare colori e disposizione o spegnere tutto.
- **Il tuo mese** (`js/recap.js`): il racconto di come hai usato il tempo, scritto da Gemini con la tua chiave (o dal codice senza AI), da condividere. Sotto, puoi chiacchierare con il tuo tempo.
- **Decisioni** (`js/decide.js`): un modello decisionale (CLM-8B di Stanford e NVIDIA, embeddings NVIDIA NIM o Gemini, Nemotron) può scegliere tra opzioni già valide; se non risponde in tempo decidono le regole.
- **NVIDIA NIM** tra i servizi online (modelli Nemotron); le richieste corpose vanno al modello più capace del servizio scelto.
- **Account e dispositivi** (facoltativo, `js/cloud.js` + `../cloud`): lo stesso tempo su iPhone, Mac e web; Siri e Comandi rapidi (anche in CarPlay), widget aggiornati e assistenti AI (MCP). Dati cifrati sul server, chiavi AI solo sul dispositivo, cancellazione dell'account dall'app.
- **App nativa** (`../native`): la stessa app dentro Capacitor, con widget, Live Activity nell'isola dinamica, Siri, promemoria e CarPlay.

- **Liste dentro le carte:** «metti dentro la card di lavoro le task che ho da fare: relazione, mail, chiamare Marco» non crea attività a orari sparsi: le mette in una lista dentro «Lavoro», con le caselle da spuntare (DESIGN-API §8).

## Come si usa

- **La giornata** è un collage di carte: riepilogo, attività in corso, impegni e attività in ordine di orario. Tocca il cerchio per segnare una cosa come fatta, tocca la carta per modificarla.
- **La barra in basso** modifica il giorno che stai guardando: toccandola le carte salgono e resta un piccolo riassunto; scrivi (o detta) cosa cambiare e l'esito compare in una breve nota con «Annulla». Con **+** aggiungi attività, anche con una foto.
- **Pizzica verso l'interno** (o tocca l'icona in alto a sinistra) per vedere tutti i giorni uno sotto l'altro; pizzica ancora per la vista **Mese**, con una carta per ogni giorno che ha qualcosa. Tocca un giorno o allarga le dita per aprirlo.
- **⋯** in alto a destra apre memoria e impostazioni.

I dati restano sul telefono, dentro l'app installata (le foto in un archivio a parte). Dalle impostazioni puoi esportare un backup delle attività.

## Com'è fatta

| File | Ruolo |
|---|---|
| `js/scheduler.js` | Motore di pianificazione deterministico: impegni fissi, priorità, scadenze, margine per imprevisti, niente attività pesanti una dopo l'altra, dipendenze, attività che slittano al giorno dopo. |
| `js/store.js` | Stato (schema v2 con migrazione), salvataggio locale, annullamento, operazioni, abitudini, validazione di tutto ciò che arriva dall'AI (`sanitizeOps`). |
| `js/parse.js` | Modalità base: capisce le frasi senza AI (attività, durate, scadenze, vincoli, preferenze, abitudini, obiettivi). |
| `js/templates.js` | Da obiettivo a sessioni: modelli per categoria (uscita musicale, progetto creativo, allenamento, studio, generico) e validazione dei piani dell'AI. |
| `js/goals.js` | Le sessioni di un obiettivo entrano prima della scadenza? Riepilogo del piano. |
| `js/fits.js` | «Ci sta?»: dice se un lavoro regge entro una data, senza aggiungerlo, e avvisa quando una modifica fa superare una scadenza. |
| `js/learn.js` | Cosa impara dal comportamento: durate reali e fasce orarie in cui fai davvero le cose. |
| `js/companion.js` | «Adesso»: cosa fare, il perché, cosa non iniziare; osservazioni (massimo 2 al giorno). |
| `js/viewmodel.js` | Dati delle schermate come funzioni pure (vedi `DESIGN-API.md`). |
| `js/format.js` | Plurali, durate e fasce scritti bene. |
| `js/ai.js` | Conversazione con Claude tramite uno strumento con output strutturato (`update_plan`); piano degli obiettivi con l'AI; tempo massimo e ripiego sulla modalità base. |
| `js/ai-open.js` | Modelli gratuiti: in locale con WebLLM oppure su servizi compatibili OpenAI (Gemini, OpenRouter, Groq), con scelta automatica del modello; rispondono in JSON validato dal codice. |
| `js/app.js` | Disegno e interazione: collage di carte del giorno, panoramica con gesto di pizzico, mese, barra, scheda di modifica, contesto, presentazione. |
| `js/genui.js` | UI generativa controllata: umore × dominio dell'obiettivo → palette, motivo, disposizione, widget (DESIGN-API §6). |
| `js/decide.js` | Livello decisionale: regole, CLM-8B, embeddings o LLM scelgono tra opzioni valide; instradamento delle richieste AI. |
| `js/recap.js` | Il tuo mese: numeri, racconto (con o senza AI), chiacchiere col tempo, osservazione del nuovo mese. |
| `js/cloud.js` | Account Tempo Cloud: accesso, sincronizzazione con revisioni e unione voce per voce. |
| `js/native.js` | Ponte con l'app nativa: snapshot per widget e Siri, scena, Live Activity, promemoria, richieste da Siri e CarPlay. |
| `js/images.js` | Foto delle carte: compresse e salvate in IndexedDB. |
| `sw.js`, `manifest.webmanifest` | Installazione e funzionamento offline. |
| `vendor/anthropic-sdk.mjs` | SDK ufficiale `@anthropic-ai/sdk` (0.131.0) impacchettato per il browser. |
| `vendor/web-llm.mjs` | `@mlc-ai/web-llm` (0.2.85) impacchettato, caricato solo se scegli il modello sul telefono. |

L'AI non è la fonte di verità: propone operazioni strutturate, il codice le valida e il motore decide gli orari.
Le modifiche importanti (cancellare impegni fissi, giornate più leggere…) chiedono conferma; tutte si possono annullare.

Dopo ogni modifica ai file, aumenta `VERSION` in `sw.js` così l'app installata si aggiorna (e aggiungi a `SHELL` i file nuovi).

## Test

```
cd tempo
node --test tests/*.test.js
```

Nessuna dipendenza: `node:test` di Node 20 o successivo. I test coprono il parser senza AI, il piano degli obiettivi, l'apprendimento, le osservazioni, il viewmodel e il percorso AI con risposte simulate.
