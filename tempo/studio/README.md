# tempo studio

PWA per producer e artisti: per ogni brano mostra **versione approvata, chi deve fare cosa e il prossimo passo**. La chat resta su WhatsApp.

Stesso impianto di Tempo (cartella sopra): JS ES modules puri, nessun build, nessuna dipendenza, dati solo sul dispositivo. Il pattern è lo stesso: chi propone (regole sulla chat, AI) manda operazioni, `store.js` le valida (`sanitizeOps`) e decide.

## Com'è fatta

- **Una sola superficie, la board (`#/`)**: la giornata in carte, da scorrere in ogni direzione. Al centro ciò che stai facendo o la prossima cosa, sopra ciò che è già andato, sotto il resto della giornata, poi i giorni dopo. **Ogni carta è alta quanto dura** (fino a un'ora è una striscia, oltre le 4 ore non cresce più) e porta l'ora, la persona, il brano se c'è. Cambia da sola col passare del giorno. Un altro giorno (`#/g/AAAA-MM-GG`) si apre dal calendario.
- **Dillo (+)**: a voce o scrivendo, più cose in una frase («domani mix 3 ore, poi palestra, alle 18 chiamo marco»). `intake.js` usa il parser di Tempo (`../js/parse.js`), senza rete. Prima di toccare la board mostra cosa ha capito, a che ora lo mette, perché, e cosa si sposta. Anche: spostare, segnare fatto, togliere, impegni di ogni settimana, orari della giornata.
- **Gli orari** (`orari.js`): calcolo puro, senza AI. Prima ciò che scade prima, nelle ore libere; fra i buchi vince l'ora in cui di solito la fai. Un'ora detta non si sposta; un giorno detto resta quello, anche se è troppo, e si vede. Ciò che era già al suo posto ci resta (`slots`).
- **Le abitudini** (`habits.js`): da quando lavori col cronometro, o da quando segni fatto (vale metà), l'app impara a che ora fai cosa e quanto ci metti. Servono almeno tre volte, contano gli ultimi quattro mesi. Ciò che dici tu («la mattina rendo di più») vale più di ciò che l'app ha visto. Tutto si vede in «le tue abitudini» e si dimentica, una voce o tutto.
- **Persone (`#/persone`, `#/persone/nome`)**: in alto a sinistra le facce di chi ti ha chiesto qualcosa, con un punto se il messaggio è nuovo. Toccandone una la board si raccoglie intorno a quella persona: cosa le devi, cosa aspetti, cosa ti ha scritto.
- **Messaggi**: li incolli tu (+ → «incolla un messaggio», anche più righe copiate da WhatsApp). L'app legge cosa ti chiedono e per quando, fa il conto e prepara la risposta. Dici sì e la carta diventa un impegno. Niente arriva da solo e niente parte da solo: la risposta si apre in WhatsApp e la mandi tu.
- **Il conto** (`plan.js`): somma le ore libere da adesso fino al giorno promesso e toglie il lavoro che scade prima o insieme. Oggi conta solo le ore fino a mezzanotte, meno il tempo già lavorato. Le ore partono da 8 al giorno, 4 nel fine settimana: è un'ipotesi, l'app lo dice e la correggi toccando le ore. Ciò che non ha una durata non entra nel conto, e anche questo è scritto.
- **Fatte**: in una carta della board e nella pagina del brano, da riaprire quando vuoi.
- **Brani (`#/brani`)**: un carosello di brani. Quello al centro è in primo piano: dietro c'è la sua copertina sfocata, sotto trovi fase, stato, prossimo passo, definitiva e data di uscita. In alto a sinistra ci sei tu, con il collaboratore del brano in piccolo, come nei Messaggi. I nomi sono quelli che scrivi in «con chi»: niente account.
- **Calendario (`#/cal`)**: il mese intero. Una barra dice quanto è pieno ogni giorno, un puntino le scadenze, una copertina le uscite. Toccando un giorno si apre la sua board.
- **Comandi**: solo due vetri in basso, a sinistra board e calendario, a destra +. Brani, persone e abitudini stanno nel profilo.
- **Senza brano va bene**: un impegno può non avere un brano. La musica è un'aggiunta, non un obbligo.
- **Brano (`#/t/…`)**: varianti ascoltabili. A sinistra di ognuna c'è una bandiera che la fissa come **definitiva**. La definitiva la scegli tu e la puoi togliere. L'ok è un'altra cosa: lo dà l'artista ed è legato all'impronta.

## Il giro

1. **+ bounce**: trascini un WAV/AIFF/MP3. Tempo calcola l'impronta SHA-256, la durata e la forma d'onda. Il file resta in IndexedDB. Un file uguale (stessa impronta) viene riconosciuto come duplicato.
2. **chiedi ok**: genera un link con titolo, versione e impronta dentro il frammento `#` (non arriva a nessun server). Lo mandi su WhatsApp.
3. **L'artista** apre il link dal telefono: niente account, niente app. Tocca «approvo» o «servono modifiche» e parte un messaggio WhatsApp con un codice: `tempo ✓ v3 #a1b2c3d4e5f6`.
4. **importa chat**: esporti la chat da WhatsApp (.txt o .zip di iOS) e la dai a Tempo. Il codice diventa un ok legato a *quella* impronta. Il resto della chat diventa proposte (ok a parole, richieste, impegni, scadenze, decisioni) da confermare.
5. **verifica file**: prima della consegna trascini il master: «✓ è lui», «conosciuto, non approvato» o «mai visto».

## AI (facoltativa)

Impostazioni → servizio compatibile OpenAI: Gemini (chiave gratis), Ollama in locale, OpenRouter, Groq. Legge solo il testo della chat, mai l'audio. Senza AI funzionano le regole di `chat.js`. La prima volta per ogni servizio l'app chiede conferma, perché la chat contiene messaggi di altre persone.

## Privacy

- Tutto resta sul dispositivo. Non ci sono server, account o statistiche. L'app chiede al browser di non sfrattare i dati (`navigator.storage.persist`).
- Il font IBM Plex Mono è dentro l'app (`fonts/`, licenza SIL OFL). Non parte nessuna richiesta a Google Fonts.
- I link portano nome e numero WhatsApp di chi li manda. Stanno dopo il `#`, quindi non arrivano a nessun server. L'app lo dice quando li crei.
- «Cancella tutto» elimina anche l'audio. Il backup non contiene la chiave AI.

## File

| File | Ruolo |
|---|---|
| `js/store.js` | stato (SCHEMA 4, `migrate`), validazione, operazioni, definitiva, uscite, collaboratori, annulla, demo |
| `js/plan.js` | il conto delle ore: ci sta o no, primo giorno buono, spostamento migliore. Funzioni pure |
| `js/people.js` | persone, lettura di un messaggio, testo incollato. Funzioni pure |
| `js/orari.js` | a che ora va ogni cosa. Funzione pura |
| `js/habits.js` | abitudini: ora e durata imparate, preferenze dette |
| `js/intake.js` | dalle parole alle cose precise, con il parser di Tempo |
| `js/layout.js` | dove sta ogni carta sulla board, senza sovrapposizioni. Funzione pura |
| `js/cards.js` | aspetto delle carte: sfumature, facce, icone, cifre a punti |
| `js/board.js` | interfaccia della board: viste, carte, trascinamento, fogli |
| `js/chat.js` | parser export WhatsApp iOS/Android, unzip, regole di estrazione, scadenze |
| `js/share.js` | link «chiedi ok», codice di risposta, link wa.me |
| `js/hash.js` | impronta SHA-256 e confronto per prefisso |
| `js/audio.js` | IndexedDB per l'audio, durata e picchi |
| `js/ai.js` | estrazione con AI (JSON validato) |
| `js/covers.js` | copertine generative stabili per brano |
| `js/copy.js` | testi |
| `js/app.js` | interfaccia: carosello, calendario, brano con varianti, pagina artista, fogli, player |

## Sviluppo

```
npx http-server . -p 5288 -c-1
node --test tests/*.test.js
```

`?demo` carica dati finti al primo avvio. Dopo ogni rilascio alza `VERSION` in `sw.js` e aggiungi a `SHELL` i file nuovi.

## Limiti noti

- La voce usa il riconoscimento del browser: dove manca si scrive, o si usa il microfono della tastiera. Un impegno di ogni settimana non passa la mezzanotte.
- I messaggi non arrivano da soli: vanno incollati. Le regole che li leggono sono semplici e in italiano, per questo ogni proposta si conferma o si cambia.
- Nessun backend: l'ok torna solo quando importi la chat. L'artista non vede lo stato. Per ora non ci sono account per i collaboratori.
- L'audio non viaggia nei backup e non si sincronizza tra dispositivi.
- Le regole senza AI sono prudenti: le proposte incerte arrivano non spuntate.
