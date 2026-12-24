# Agenda appuntamenti – PWA e app Android (v1.1.3)

Web app in italiano per appuntamenti medici e personali. Si installa dalla schermata Home, funziona offline e salva i dati **solo sul dispositivo** (IndexedDB). Niente account, niente server, niente servizi a pagamento.

## File

| File | A cosa serve |
|---|---|
| `index.html` | Interfaccia e stili |
| `app.js` | Logica: IndexedDB, viste, scheda, backup, promemoria, file .ics |
| `parser.js` | Interpretazione delle frasi in italiano (data, ora, luogo, promemoria, tipo) |
| `sw.js` | Service worker: copia l'app in cache per l'uso offline |
| `manifest.webmanifest`, `icons/` | Installazione sulla schermata Home |
| `android/` | App Android: contiene questa stessa pagina e programma i promemoria nel telefono |
| `scarica/` | File `.apk` da installare, scaricato dal pulsante «Scarica per Android» |
| `tests/` | Test automatici (non servono per la pubblicazione) |

## Pubblicazione (serve HTTPS)

Il service worker e l'installazione funzionano solo su HTTPS (o su `localhost`). Va bene qualsiasi hosting statico:

- **Netlify Drop**: trascina la cartella su https://app.netlify.com/drop e ottieni subito un link.
- **GitHub Pages**: carica i file in un repository e attiva Pages (Settings → Pages).
- **Cloudflare Pages**, **Vercel** o un tuo server: carica i file così come sono.

Il link che ottieni è quello da mandare ai colleghi: ognuno apre l'app e ha la propria agenda sul proprio telefono.

Quando pubblichi una nuova versione, cambia `VERSION` in `sw.js` così i telefoni scaricano i file aggiornati.

## Prova in locale

```
cd agenda
python3 -m http.server 8000
# apri http://localhost:8000
```

## Note di funzionamento

- **Dettatura**: si usa il microfono della tastiera del telefono, nella casella «Scrivi o detta». Dipende dal dispositivo e può richiedere Internet; il resto dell'app funziona offline.
- **Frase → scheda**: la frase viene divisa in parti (appuntamento, indirizzo, promemoria, note/istruzioni) e precompila titolo, tipo, data, ora, luogo, promemoria e note. Data e ora vengono cercate solo nella parte dell'appuntamento. I campi compilati dalla frase sono evidenziati; se la data o l'ora sono ambigue l'app propone le alternative e non salva finché l'utente non sceglie. Prima del salvataggio compare un riepilogo con la data per esteso: si salva solo ciò che l'utente conferma.
- **Promemoria**: notifiche locali mostrate solo con l'app aperta o usata di recente. Ogni promemoria ha uno stato salvato sul dispositivo (in attesa, da leggere, visualizzato, scaduto): quelli persi compaiono alla riapertura, anche ore dopo, e restano finché non si preme «Ho visto». **Nella versione web, con l'app chiusa non arrivano** (servirebbe un server Web Push); nell'app Android sì. Per un avviso più affidabile, ogni appuntamento si può esportare in `.ics` con allarme e aggiungere al calendario del telefono.
- **Backup**: «Esporta backup» crea `agenda-backup-AAAA-MM-GG.json`; «Ripristina backup» mostra un'anteprima e permette di aggiungere o sostituire. C'è anche la versione copia/incolla come testo.
- **Primo avvio**: carica appuntamenti di esempio (rimovibili con un tocco).

## Test automatici

Dalla cartella `agenda`, con Node 18 o successivo:

```
node --test
```

- `tests/parser.test.js`: 240 controlli sulle frasi (date, orari, promemoria, indirizzi, note), compresi test parametrici e tre test combinatori: 4860 frasi con espressioni note, 19.440 frasi con informazioni inattese (indirizzi minuscoli o con articoli, importi, codici, stanze, attività) e 576 combinazioni di promemoria multipli o contraddittori. Il test «frasi reali» controlla su 45 frasi naturali che nessuna parola o numero venga perso in silenzio, 92 frasi «semantiche» verificano il significato di ogni campo (titolo, data, ora, luogo, promemoria, note). Il test di invarianza prova 24 frasi in 8 varianti di scrittura (192 casi): senza virgole, virgole senza spazio, spazi doppi, minuscolo, maiuscolo, apostrofi tipografici, «;» o «e» al posto della virgola. Il significato deve restare lo stesso, oppure l'app deve chiedere una conferma che riguarda proprio il campo cambiato. Il «dizionario medico» combina 16 esami (anche con aggettivi come vascolare, oculare, nucleare), 5 medici, 8 luoghi e 4 orari in tre ordini: 7680 frasi con titolo, data, ora e luogo verificati esattamente. Il test «parole sconosciute» usa quantità, verbi, esami e reparti che non compaiono in nessun elenco interno: non devono mai finire in silenzio in un campo sbagliato. Non richiede nulla da installare. Usa il fuso orario Europe/Rome per verificare anche il cambio dell'ora.
- `tests/app.e2e.test.js`: 46 scenari dell'app in un browser vero (promemoria, conflitti, esempi, backup, calendario, due finestre). Richiede Playwright: `npm install --no-save playwright && npx playwright install chromium`. Senza Playwright viene saltato.

Conviene eseguirli prima di ogni pubblicazione. Ogni bug corretto ha il suo test, così non può tornare senza che il test lo segnali.

## App Android

L'app contiene `index.html`, `app.js` e `parser.js` di questa cartella (copiati a ogni compilazione) in una WebView. La parte Android è in `android/app/src/main/java`:

- `Reminders.java`: riceve dalla pagina l'elenco completo dei promemoria e imposta le sveglie di sistema (`setAlarmClock`). Suonano offline, ad app chiusa e dopo un riavvio, anche prima dello sblocco. Se cambia il fuso orario si mantiene l'ora locale. A telefono spento l'avviso compare alla riaccensione.
- `MainActivity.java`: la pagina, i file di backup, la condivisione, il calendario del telefono.
- `AlarmReceiver.java`: sveglia scattata, riavvio, cambio d'ora, «Ho visto» sulla notifica.
- `FileCondiviso.java`: passa il file di backup all'app scelta per l'invio.

L'app **non ha il permesso di usare Internet**: gli appuntamenti non possono uscire dal telefono se non con il backup o la condivisione scelti dall'utente. Per questo non si aggiorna da sola: «Cerca aggiornamenti» apre il sito, che confronta le versioni.

Compilazione (JDK 17+, Android SDK 35, Gradle 8.14): `cd android && PROMEMO_FIRMA=/percorso/keystore.properties gradle assembleRelease`. **La chiave di firma non è nel repository**: senza la stessa chiave gli aggiornamenti non si installano sopra la versione precedente.

A ogni nuova versione: cambiare `versionCode` e `versionName` in `android/app/build.gradle`, `ANDROID_VERSION` in `app.js`, `VERSION` in `sw.js`, il numero in `index.html`, e mettere il file in `scarica/Promemo-X.Y.Z.apk`.

Prove: `gradle testDebugUnitTest` (19 prove sulle sveglie) e `tests/android.e2e.test.js` (la pagina con un telefono simulato). Se cambia `reminderTime()` in `parser.js`, va aggiornata anche `Reminders.reminderTime()` e rigenerato `momenti.txt` con `node tests/android-times.js`.

## Novità della 1.1.3 (casi residui dell'app Android)
- **Promemoria scaduti a notifiche disattivate**: se l'appuntamento passa mentre le notifiche sono spente, l'avviso non si perde più aprendo l'app. Compare quando le notifiche tornano attive, come «Promemoria non arrivato in tempo», finché non viene letto. I vecchi appuntamenti mai programmati sul telefono (es. da un backup) non suonano.
- **Esito della prova**: il ritardo si valuta sempre, qualunque sia l'evento che fa comparire l'avviso. Se le notifiche vengono disattivate durante la prova, l'esito resta visibile in «Non arrivano gli avvisi?» e nella diagnosi.
- **Sveglie non più impostate**: è presentata come possibile causa, non come certezza. Riavvii e aggiornamenti dell'app non vengono più scambiati per una cancellazione.
- **Notifiche della 1.1.0**: «Ho visto» premuto su una notifica rimasta dalla 1.1.0 viene registrato.

## Novità della 1.1.2 (diagnosi degli avvisi)

- «Non arrivano gli avvisi?»: elenca autorizzazioni mancanti e blocchi del telefono, riconosce se le sveglie sono state cancellate mentre l'app era chiusa, apre le impostazioni della marca e prepara una diagnosi da inviare (senza dati degli appuntamenti).
- La prova trovata in ritardo all'apertura dell'app non dice più «riuscita»; senza notifiche attive il pulsante le chiede.

## Novità della 1.1.1 (integrazione Android, parser invariato)

- L'elenco dei promemoria va al telefono solo dopo una lettura riuscita dell'archivio: un errore all'apertura non cancella più le sveglie.
- «Ho visto» sulla notifica resta in coda finché non è scritto nell'archivio; se la scrittura non riesce si riprova.
- Il telefono conserva data, ora e anticipo originali e ricalcola il momento a ogni cambio di fuso o d'ora (5760 combinazioni confrontate con `parser.js`).
- Anche nella versione web: cambiando fuso orario i promemoria già visti non tornano più «scaduti, non confermati» (campo `remKey`, nel backup `promemoriaChiave`).
- «Aggiungi al calendario del telefono» passa il file `.ics` con l'allarme, come nella versione web.
- Attivando «Nascondi titolo e luogo» si riscrivono in silenzio anche le notifiche già visibili.
- Con le notifiche disattivate un promemoria resta in attesa e compare quando si riattivano.

## Novità della 1.1.0

- App Android: promemoria anche ad app chiusa e senza Internet, «Ho visto» direttamente sulla notifica, prova dell'avviso tra 1 minuto.
- Sul sito: scheda «App per Android» con il pulsante per scaricarla. La versione web resta disponibile, anche per iPhone.
- Gli appuntamenti già salvati si portano nell'app una volta sola con «Esporta backup» e «Ripristina backup».

## Novità della 1.0.20

- «1,5 giorni e 2 ore prima» = 1 giorno e 14 ore; anche «1 giorno e 1,5 ore» e «un giorno e mezzo».
- «1 giorno e 24 ore prima» = un giorno di calendario più 24 ore effettive (codice `m1440h1440`), anche nel backup e nel file .ics.

## Novità della 1.0.19

- **Archivio occupato all'apertura (evento `blocked`)**: non è più trattato come archivio mancante. L'app aspetta e poi avvisa; niente finisce nella memoria temporanea.
- **Ore con la virgola**: «1,25 ore prima» = 75 minuti; anche «1.5 ore», «due virgola cinque ore», «1,5 giorni».
- **Cambio dell'ora**: «24 ore prima» (e oltre) sono ore effettive, codice `h<minuti>`; «1 giorno prima» resta la stessa ora del giorno prima. Vale anche nel file .ics. I backup con questi promemoria richiedono la 1.0.19 per essere ripristinati per intero.
- **Testo di backup vuoto**: «Ripristina» con il riquadro vuoto toglie l'anteprima precedente.

## Novità della 1.0.18

- **Istruzioni di preparazione**: «non mangiare 2 ore prima», «digiuno da 8 ore prima», «bere un litro d'acqua un'ora prima», «sospendere il farmaco 5 giorni prima» restano intere nelle note e non impostano un promemoria. Per avere un avviso basta aggiungere «ricordami…».

## Novità della 1.0.17

- **Avvio lento dell'archivio**: un appuntamento salvato mentre l'archivio si sta ancora aprendo aspetta che sia pronto. Prima finiva in una memoria temporanea e andava perso. La memoria temporanea si usa solo se il browser non permette di salvare, con l'avviso già previsto.
- **Arrivo anticipato**: «presentarsi 30 minuti prima» (anche arrivare, recarsi, essere lì…) resta intero nelle note e non imposta un promemoria.
- **Nomi di luoghi**: «presso il Centro Sera», «Clinica Mattina», «Studio Lunedì» restano interi e non cambiano data e ora. Se il nome è tutto minuscolo («centro sera») si chiede conferma.
- **Due backup scelti di seguito**: l'anteprima è sempre quella dell'ultimo, anche se il primo finisce di caricarsi dopo.
- **Durate composte**: «2 ore e 30 minuti prima» = 150 minuti; anche «2 ore e mezza», «un'ora e un quarto», «1 giorno e 2 ore».
- **Conferma del ripristino**: compare appena il ripristino è riuscito e non dipende più dalla rilettura dell'archivio.

## Novità della 1.0.16 (solo grafica)

- Scheda del prossimo appuntamento: il conto alla rovescia ha una riga propria e non copre più data e ora.
- Frase con più date, orari o luoghi: la conferma è un pulsante pieno dentro un riquadro colorato.

## Novità della 1.0.15

- **Salvataggio senza fine**: se l'archivio del telefono non risponde (di solito perché l'app è aperta anche in un'altra finestra), l'operazione viene annullata e riprovata; se non basta compare un avviso dentro la scheda, i dati scritti restano e si può premere di nuovo «Conferma e salva». Prima si aspettava all'infinito.
- **«Rimuovi esempi»**: stessa causa e stessa correzione; il pulsante mostra «Rimozione…» e l'eventuale errore è visibile.
- **Connessione all'archivio chiusa dal browser**: si riapre da sola.
- **Avvio con archivio occupato**: avviso, e gli appuntamenti compaiono appena l'archivio risponde.
- **Calendario mensile**: con «+ Appuntamento» il giorno toccato è già inserito come data.
- **Aggiornamenti**: quando arriva una nuova versione la pagina si ricarica da sola (mai con una scheda aperta).
- Etichetta in alto: «Promemo».
- Nuove prove in `tests/archivio.e2e.test.js`.

## Novità della 1.0.14

Solo correttezza. Principio: meglio conservare intera un'informazione incerta e chiedere conferma che metterla nel campo sbagliato.

- **Cognomi composti**: «via Carlo Alberto Dalla Chiesa 12», «via Francesco Dal Pozzo 12», «via Fratelli Dalla Costa 12» restano interi. «dal/dalla» chiude il nome di una via o struttura solo se segue davvero una persona («dal dottor…», «dalla dottoressa…», «dal dentista»).
- **Virgola negli orari, una sola regola con o senza spazio**, a tre esiti: unità o oggetto contabile → quantità (10:00 più la nota); luogo, medico, promemoria, istruzione o fine frase → minuti (10:30; con lo spazio dopo la virgola si chiede conferma); parola sconosciuta («20 certificati») → 10:00, numero conservato nelle note e conferma obbligatoria.
- **Istruzioni con un verbo non in elenco** («recuperare il referto in via Verdi 18/3»): restano intere nelle note come «da controllare», e l'indirizzo è solo proposto, mai spostato nel luogo.
- **Autocorrezioni AM/PM**: entrambi gli orari sono normalizzati prima. «alle 8 pm, anzi 9am» dà 09:00, «alle 8 am, anzi 21:30» dà 21:30 (sempre con conferma).
- **Orario citato ma non capito** («alle xx», «verso le boh»): l'orario precedente viene tolto e va inserito di nuovo.
- **Ancora da fare**: prova su Android e iPhone reali (notifiche con l'app chiusa) e beta con persone vere.

## Novità della 1.0.13

Solo correttezza, nessuna nuova funzione.

- **Istruzioni con il verbo**: riconosciute solo da un elenco chiuso di verbi (ritirare, chiamare, prenotare, portarlo…), non più da qualsiasi parola in -are/-ere/-ire. «Visita vascolare/oculare/cardiovascolare», «Ecografia muscolare/articolare», «Risonanza magnetica nucleare», «dal dottor Cesare», «via Cesare Battisti 12» restano interi.
- **Virgola negli orari**: diventa una quantità solo davanti a un'unità o a un oggetto contabile (minuti, ore, euro, documenti, referti, copie…). «alle 10,30 in via Roma 5 / presso ospedale San Luca / con il dottor Rossi / ricordami un'ora prima / portare referti / senza promemoria» danno 10:30.
- **Orari in lettere dopo la virgola**: «dalle dieci», «verso le dieci», «per le dieci» funzionano. Un orario o una data in lettere non capiti tolgono il valore precedente e chiedono di inserirlo; un orario lasciato a metà («e mezzo e tre quarti») chiede conferma.
- **AM/PM nelle autocorrezioni**: «alle 8 pm, anzi 9» dà le 21:00 (con conferma).
- **Strutture identiche**: «presso Ospedale San Luca, ospedale san luca» non crea un falso conflitto.
- **Persone**: il nome di una via o di una struttura finisce dove comincia un medico («ospedale San Luca dal dottor Cesare», «via Cesare Pavese dal dottor Rossi»); «, con il dottor Rossi» dopo una virgola va nel titolo, non nelle Note.
- **Ancora da fare**: prova su Android e iPhone reali (notifiche con l'app chiusa) e beta con persone vere.

## Novità della 1.0.12

Solo correttezza.

- **Una sola fonte di regole per data e ora**: una parte della frase viene trattata come data/ora solo se il riconoscimento delle date e degli orari, lo stesso usato per l'appuntamento, ci trova qualcosa. Non esiste più un secondo elenco che può divergere. Tornano a funzionare «dalle 10», «per le 10», «verso le 10», «h 10» e «8:5».
- **Orario dettato ma non capito**: la scheda toglie l'orario precedente e chiede di inserirlo. Il vecchio orario non resta mai in silenzio.
- **Virgola negli orari**: decidono le parole che seguono, prima di dividere la frase. «alle 10,30 minuti a piedi» e «alle 10,30 documenti» danno le 10:00 più la nota. «alle 10, 30» e «alle 10, 30 di sera» danno 10:30 e 22:30, ma con la conferma obbligatoria. «alle 10,30» resta 10:30.
- **Autocorrezioni**: funzionano anche concatenate («il 20, anzi il 21, anzi il 22») e cambiando mese (l'anno detto resta). Un «am» o «pm» nella correzione vince sulla fascia della prima indicazione. La conferma resta obbligatoria.
- **Istruzioni**: tutte le istruzioni, anche quelle che iniziano con un verbo («ritirare referto in via Verdi 18/3»), tengono l'indirizzo nella nota.
- **Strutture sanitarie**: riconosciute anche dopo una virgola. Con più strutture nella frase il luogo le mostra tutte e il salvataggio chiede conferma.
- **Avviso del luogo**: sparisce dopo «Usa … come luogo» e non compare se il luogo è già scritto.
- **Ancora da fare**: prova su Android e iPhone reali (notifiche con l'app chiusa) e beta con persone vere.

## Novità della 1.0.11

Solo correttezza. Principio: meglio una conferma in più che una data o un orario sbagliati dati per certi.

- **Autocorrezioni**: si cambia solo la parte corretta e il resto si eredita dalla prima indicazione. «il 20 gennaio 2027, anzi il 21» dà il 21 gennaio 2027. «alle 8 di sera, anzi 9» dà le 21:00. Ogni autocorrezione richiede ora la conferma «Ho controllato» prima di salvare.
- **Regola generale sui numeri**: nelle parti successive della frase un numero cambia data o ora solo se c'è un vero indizio temporale («alle», «ore», 10:30, 21/1, «il 21», giorni e mesi). Durate («20 minuti a piedi», «2 ore di attesa») e quantità («30 documenti») vanno nelle Note. Quello che resta incerto («20 minuti dopo») va nelle Note con un avviso, e l'orario non cambia. La virgola seguita da uno spazio («alle 10, 20…») non separa più i minuti, salvo a fine frase.
- **Indirizzi nelle note**: non diventano mai il luogo in automatico. Se il luogo manca, un pulsante sotto «Luogo» propone «Usa … come luogo».
- **Strutture sanitarie**: «ospedale San Luca», «clinica…», «policlinico…», «laboratorio analisi…» anche senza preposizione vanno nel luogo, non nel titolo. Il test che dava per buono il luogo incompleto è stato corretto.
- **Promemoria a orario preciso**: un orario malformato come «alle 8:30:90» viene rifiutato per intero.
- **Ancora da fare**: prova su Android e iPhone reali (notifiche con l'app chiusa comprese) e beta con persone vere.

## Novità della 1.0.10

Solo correttezza dei dati.

- **Conferme vecchie**: ogni pulsante di scelta appartiene all'analisi che l'ha creato. Appena modifichi la frase i pulsanti della frase precedente si disattivano. Se uno viene comunque toccato prima della nuova analisi, non viene applicato: la frase viene rianalizzata subito e compaiono le scelte nuove. Vale per data, ora, note e promemoria.
- **Numeri che non sono l'orario**: durate («20 minuti di ritardo», «durata 40 minuti»), quantità («30 referti», «2 documenti») e codici («CUP 12/4») vanno nelle Note. In «alle 10,20 euro» la virgola non separa i minuti, perché segue un importo: l'orario è 10:00 e «20 euro» va nelle Note.
- **Stanza, piano, scala**: restano tutti nel luogo («Stanza 12, Piano 2», «Ambulatorio 3, Scala B»).
- **«Senza promemoria» con «avvisami»**: conflitto esplicito, bisogna scegliere. Anche gli orari malformati («alle 7:123») e «alle 7 pm» nei promemoria sono gestiti.
- **Autocorrezioni**: l'app riconosce prima l'intenzione («anzi», «scusa», «cioè», «no»), poi controlla quale campo viene corretto: «alle 10, anzi 11» o «il 20 dicembre, anzi il 21». Se il campo non è chiaro chiede conferma.
- **Indirizzo dentro una nota**: «portare referto ritirato in via Verdi 18/3» resta nella nota. Diventa il luogo solo se la frase non ne indica un altro.
- **Casi minori**: «domani alle 10 e il 21» viene segnalato come doppio riferimento. Gli avvisi già risolti non ricompaiono ripetendo l'analisi.
- **Ancora da fare**: prova su Android e iPhone reali, e una beta con frasi dettate da persone vere.

## Novità della 1.0.9

Solo correttezza dei dati. Tre regole guidano le correzioni: nessun testo perso in silenzio, nessun numero interpretato fuori contesto, nessuna ambiguità confermata implicitamente.

- **Fine dell'indirizzo**: un indirizzo è fatto di parola (via, piazza…), nome, civico ed eventuale interno, e finisce dopo il civico. «via Roma 14/2 30 minuti prima» dà il luogo «Via Roma 14/2» e il promemoria di 30 minuti. «via Roma 14/2 20 dicembre» dà il luogo e la data. Il riconoscimento non dipende più dalle maiuscole: «via roma 14/2» e «Via la Spezia 14/2» funzionano.
- **Confini anche senza punteggiatura**: la frase si divide dove inizia un promemoria, una tempistica, un'istruzione, un importo o codice, un indirizzo o un'attività («… e chiamare la segreteria»).
- **Promemoria**: tutte le richieste vengono raccolte (anche «senza promemoria» insieme a «ricordami alle 7 di sera») e decise insieme. Vince la prima nell'ordine della frase. Più orari precisi vengono segnalati tutti.
- **Numeri non temporali**: importi («20 euro», «ticket 36,15 euro»), codici, telefoni, stanze, ambulatori e piani vengono riconosciuti prima di cercare l'orario. Stanze e piani vanno nel luogo, il resto nelle Note.
- **Testo residuo**: anche nella parte «promemoria» il testo non interpretato («chiamare il medico alle 9») finisce nelle Note con un avviso.
- **Altre frasi**: «alle 08:00 di sera» chiede di scegliere. «domani alle 10 e tra due settimane» è segnalato come doppio riferimento. Le autocorrezioni («alle 10, anzi alle 11», «domani no dopodomani») usano la seconda indicazione con un avviso.
- **Scheda**: la scelta sulle 24:00 non vale più se cambi la data. La scelta del promemoria dalla lista viene ricordata. All'apertura di una nuova scheda pulsanti e avvisi della precedente spariscono. Gli avvisi di un conflitto spariscono quando lo risolvi.
- **Backup con duplicati**: i dati sono quelli della copia più recente. Lo stato del promemoria viene unito come nel ripristino, quindi un «Visualizzato» di una copia più vecchia non va perso.
- **Ancora da fare**: prova su telefoni reali (Android/Chrome, iPhone/Safari) di dettatura, salvataggio e notifiche, e una beta con frasi dettate da persone vere.

## Novità della 1.0.8

Solo stabilità del riconoscimento delle frasi e delle scelte nella scheda. Principio: nessuna informazione va persa e nessuna ambiguità importante viene risolta in silenzio.

- **Nota e promemoria nella stessa parte della frase** («portare impegnativa e ricordami un'ora prima», anche in ordine inverso o senza virgola): vengono separati e tenuti entrambi. Il testo non interpretato finisce nelle Note con un avviso, mai scartato.
- **Indirizzi con nomi numerici e civici complessi**: «via 4 Novembre 14/2», «via XX Settembre 3», «via Roma 14 bis», «via Roma 14, interno 2» non diventano più date. Con più indirizzi nella frase il luogo li contiene tutti e il salvataggio richiede la conferma «Ho controllato». Lo stesso vale per più date.
- **Promemoria multipli**: tutte le richieste della frase vengono raccolte e decise insieme alla fine. Con due tempi si tiene il primo e un avviso dice quale è stato escluso. Con «un'ora prima» e «senza promemoria» insieme bisogna scegliere.
- **Promemoria a orario preciso** («ricordami alle 7 di sera»), anche modificando un appuntamento che ha già un promemoria: non si salva finché non scegli dalla lista o confermi quello attuale.
- **24:00 con data scelta a mano**: la proposta del giorno dopo compare una volta sola. Ripetere l'analisi non sposta più la data (12→13→14). Questo vale anche se detti prima e scegli la data dopo.
- **Note dettate con note già scritte a mano**: pulsanti Aggiungi / Sostituisci / Mantieni. Non si salva senza scegliere.
- **Orari 24 ore contraddittori**: «domani sera alle 08:00» chiede di scegliere tra 08:00 e 20:00. «domani mattina alle 20:00» toglie l'orario e chiede di inserirlo.
- **Note**: «non dimenticare impegnativa entro mezzogiorno» non cambia più l'orario. «portare impegnativa, tessera sanitaria» resta nelle Note e non finisce nel titolo.
- **Backup con id duplicati**: si tiene il record con `updatedAt` più recente e l'anteprima indica quanti duplicati sono stati scartati.
- **Test**: 18 nuovi casi sulle frasi, il test combinatorio da 4860 frasi e 7 nuovi scenari nel browser (Chromium). Tutti falliscono sulla 1.0.7 e passano sulla 1.0.8.
- **Non ancora fatto**: prova su telefoni reali (Android/Chrome, iPhone/Safari), in particolare dettatura e notifiche.

## Novità della 1.0.7

**Frase divisa in segmenti.** Prima di cercare data e ora, la frase viene divisa nelle sue parti (separate da virgola o punto e virgola) e ogni parte viene classificata come appuntamento, indirizzo, promemoria o note/istruzioni. Data e ora vengono cercate solo nella parte dell'appuntamento. Risolve insieme:
- «Visita domani alle 08:00, via Roma 14/2»: il numero civico non diventa più il 14 febbraio, l'indirizzo va nel luogo (anche senza virgola: «… in via Roma 14/2»).
- «Visita domani alle 10, ricordami alle 7 di sera»: la visita resta alle 10:00. Il promemoria «alle 19:00» viene riconosciuto e l'app chiede di scegliere un'opzione, perché il promemoria a orario preciso non c'è ancora.
- «Prelievo domani alle 10, digiuno da mezzanotte» / «portare impegnativa entro mezzogiorno»: l'orario resta 10:00 e l'istruzione finisce nel campo **Note**.

**Altre correzioni**
- «Alle 24:00» con la data presa dal calendario o da un appuntamento esistente porta al giorno dopo, e ripetere l'analisi non la sposta di nuovo. Se la data era stata inserita a mano compaiono «Usa…» / «Tieni…».
- «Ho visto» vale solo per il promemoria che si stava guardando: se nel frattempo l'appuntamento è stato spostato in un'altra finestra, il nuovo promemoria resta da leggere.
- Ripristino: dati dell'appuntamento e stato del promemoria vengono fusi separatamente. Lo stato di lettura del backup si applica anche se i dati locali sono più recenti. Gli stati dedotti dai vecchi backup senza stato non sostituiscono mai quelli reali, e un appuntamento finito da meno di 7 giorni risulta «scaduto, non confermato» invece che visto. L'anteprima segnala i promemoria non validi e le altre correzioni.
- «Carica esempi» è atomico: il controllo e l'inserimento avvengono nella stessa transazione e il pulsante si blocca durante il caricamento, quindi con il doppio tocco non ci sono doppioni.
- Contraddizioni e casi limite: «domani mattina alle 8 di sera» viene segnalato. «Domani la mattina alle 6» non dà più l'avviso sui promemoria. «Domani e venerdì» segnala le due date. «8,5» diventa 08:05, «8:» viene segnalato come incompleto, «2027-01-123» come inesistente.
- «Senza promemoria» con un promemoria scelto a mano: conflitto esplicito con «Usa…» / «Tieni…».
- Le 02:30 del giorno del ritorno all'ora solare (si ripetono due volte): avviso nella frase e nel riepilogo.

**Ancora aperto**: notifiche con app chiusa (serve un server Web Push), più promemoria per appuntamento, backup cifrati, prove su Android e iPhone reali.

## Novità della 1.0.6 (solo stabilità)

- **Esempi che non toccano mai i dati reali**: gli esempi hanno identificativi univoci e vengono solo aggiunti, mai sovrascritti. «Carica esempi» non crea doppioni e non sovrascrive un esempio che è diventato un appuntamento reale. «Rimuovi esempi» ricontrolla ogni appuntamento nell'archivio prima di cancellarlo, così anche da una finestra con dati non aggiornati non elimina un esempio appena modificato altrove.
- **Mezzanotte**: il passaggio al giorno dopo è gestito in un solo punto. «Stanotte alle 24:00» dà il 20 dicembre e non più il 21. Con le date da scegliere («sabato alle 24:00») anche le proposte vengono spostate.
- **Orari**: spazi e separatori vengono normalizzati prima dell'interpretazione. «8 : 123», «8:30:90», «8 e 100» vengono rifiutati, «8 : 5» diventa 08:05, «alle 20 di mattina» viene segnalato come contraddittorio. «02:30» con lo zero davanti è già un orario a 24 ore.
- **Date**: «lunedì, 12 gennaio 2027» (con la virgola) segnala il conflitto. «31-13-2027» e «123 gennaio» vengono segnalati come inesistenti, così in modifica la vecchia data viene tolta.
- **Cambio dell'ora**: un orario che non esiste per il passaggio all'ora legale (es. 02:30 del 28 marzo 2027) viene segnalato e non si può salvare.
- **Backup**: con lo stesso appuntamento sia nell'agenda sia nel file, vince lo stato del promemoria più avanzato (in attesa < da leggere < scaduto < visualizzato), sia con «Aggiungi» sia con «Sostituisci tutto». La validazione è più rigorosa: un orario mancante non diventa più «tutto il giorno», e stati del promemoria, tipi e orari non validi vengono scartati e conteggiati nell'anteprima.
- **Promemoria nelle frasi**: «non ricordarmi» viene riconosciuto. «Ricordami alle 7» non mette più 7 nel luogo né nell'ora: avvisa che il promemoria a orario preciso non è ancora disponibile. Una tempistica oltre un anno rende obbligatoria la scelta. «Ventitré giorni prima» viene riconosciuto. Con due tempistiche compare un avviso (per ora c'è un solo promemoria per appuntamento).
- **Fine mese**: «tra un mese» dal 31 gennaio dà il 28 febbraio, non il 3 marzo.
- **Più appuntamenti nella stessa frase**: compare un avviso invece di mescolare le informazioni in silenzio.
- **Offline**: il service worker salva in cache solo la vera pagina dell'app, riconosciuta da un contrassegno, quindi nemmeno una pagina di manutenzione con stato 200 la sostituisce.
- **Test**: test parametrici e 4 nuovi scenari nel browser. Se Chromium manca, il test end-to-end termina subito senza restare bloccato.

**Ancora aperto**: backup cifrati, promemoria multipli, notifiche con app chiusa, prove su Android e iPhone reali.

## Novità della 1.0.5 (solo stabilità)

- **Orari impossibili rifiutati prima di qualsiasi calcolo**: «24:30», «25 meno un quarto», «8:123», «25:90» vengono segnalati come inesistenti e l'ora resta vuota. «Alle 24:00» diventa le 00:00 del giorno dopo, con avviso.
- **Date e orari non validi in modifica**: dettando un orario inesistente o una data come «32 gennaio» su un appuntamento esistente, il vecchio valore viene tolto e non si può salvare finché non si inserisce quello giusto.
- **Giorno della settimana controllato anche con le date numeriche e ISO**: «lunedì 12/01/2027» avvisa che il 12 è martedì e propone il 12 o lunedì 11.
- **Backup versione 2**: il file include lo stato dei promemoria (visualizzato, da leggere, scaduto). I backup delle versioni precedenti restano leggibili.
- **Esempi modificati protetti**: un appuntamento di esempio modificato e salvato diventa reale e «Rimuovi esempi» non lo cancella (protetti anche quelli modificati con la 1.0.4).
- **«Tutto il giorno» in conflitto con un orario dettato**: restano i pulsanti «Usa …» / «Tieni Tutto il giorno».
- **Calendario**: un'unica data di riferimento per settimana, mese e anno; cambiando vista si resta sullo stesso giorno.
- **Dettaglio**: «Ho visto» aggiorna subito lo stato mostrato.
- Riservatezza delle notifiche **attiva per impostazione predefinita** e sincronizzata tra finestre aperte.
- «Senza promemoria» / «nessun promemoria» nella frase viene riconosciuto.
- Testi: l'export nel calendario del telefono è descritto come «più affidabile», non «garantito».

## Novità della 1.0.4

**Frasi e dettatura**
- Date ISO («il 2027-01-05») lette come anno-mese-giorno (prima diventava 1 maggio).
- «Stanotte alle 2» = 02:00 della notte tra oggi e domani (prima 14:00); «stanotte alle 11» = 23:00; «alle 2 di notte» = 02:00.
- «Alle 8:5» = 08:05 con avviso di controllo (prima 08:00).
- Numeri in lettere per ore e giorni: «alle dieci e mezza», «il venti gennaio alle nove», «all'una e un quarto», «alle nove meno un quarto», «il ventitré dicembre alle ventidue».
- Luoghi con abbreviazioni puntate: «presso lo studio del dott. Rossi» viene letto per intero.

**Promemoria**
- Stato persistente per ogni promemoria: *in attesa*, *da leggere*, *visualizzato*, *scaduto*. Un promemoria scattato resta nell'avviso in «Oggi» (anche dopo aver chiuso e riaperto l'app) finché non si preme «Ho visto»; lo stato è visibile anche nel dettaglio dell'appuntamento.
- Nessun limite di 30 minuti: riaprendo l'app tardi, i promemoria persi compaiono come «scaduto, non confermato».
- Con «Ricordami…» nella frase non si può salvare con «Nessun promemoria» senza sceglierlo esplicitamente.
- Promemoria fino a un anno prima accettati ovunque: «45 giorni prima» non diventa più «Nessun promemoria» nel ripristino.
- Nuova opzione «Nascondi titolo e luogo nelle notifiche» (sezione Backup → Promemoria).
- File .ics con righe a norma (spezzate a 75 byte), per un'importazione più affidabile degli allarmi nel calendario del telefono.

**Scheda e calendario**
- Il giorno scelto nel calendario è solo un punto di partenza: se si detta un'altra data, viene usata quella dettata e la scheda lo segnala («Data cambiata: prima…, ora…»).
- Se una data inserita a mano è in conflitto con quella dettata, compaiono «Usa…» / «Tieni…» e non si salva finché non si sceglie (lo stesso per l'ora).
- Modificando un appuntamento, una data dettata inesistente o ambigua svuota il campo: non si può più salvare con la vecchia data per errore.
- Cancellando la frase, i dati suggeriti vengono tolti e la scheda torna ai valori di partenza.
- Passando da settimana a mese (o viceversa) il calendario resta sul periodo che si sta guardando.

**Più finestre, archivio e offline**
- Due schede aperte: le modifiche vengono condivise subito tra le schede; il controllo dei promemoria aggiorna solo lo stato del promemoria sulla versione più recente; salvare una scheda superata mostra un avviso con «Salva comunque la mia versione» invece di sovrascrivere in silenzio.
- Ripristino «Aggiungi» e «Sostituisci» confrontano i dati attuali dell'archivio nella stessa transazione e conservano i promemoria già letti; gli appuntamenti passati ripristinati non generano avvisi arretrati.
- Il service worker salva in cache solo pagine valide: una pagina di errore del server non sostituisce più quella funzionante.

**Non incluso in questa versione** (vedi roadmap): backup cifrati, promemoria con app chiusa (serve un server Web Push), promemoria multipli, appuntamenti ricorrenti, stato della visita, ricerca.

## Novità della 1.0.3

- «Domani sera alle 8», «venerdì sera alle 8:30», «stasera alle 9» → 20:00, 20:30, 21:00. La parte del giorno vale anche quando è scritta lontano dall'orario.
- Le date numeriche impossibili con la barra («15/13», «32/1») vengono segnalate e non reinterpretate come un altro giorno.
- Il promemoria «La mattina stessa» viene conservato nel ripristino (prima diventava «Nessun promemoria»).
- Durante un ripristino i pulsanti del backup sono bloccati e un nuovo file viene rifiutato con un messaggio; il ripristino in corso termina sempre con la sua conferma.

## Novità della 1.0.2

- Un doppio tocco su «Conferma e salva» (o sui pulsanti di ripristino) non crea più appuntamenti doppi: il pulsante si blocca durante il salvataggio e l'appuntamento ha un identificativo fissato al riepilogo.
- Scegliere un nuovo file di backup (o incollare un nuovo testo) annulla subito l'anteprima precedente; se il nuovo file non è valido, non resta disponibile il ripristino del file prima.
- Il ripristino conserva per intero titolo, luogo e note, senza tagli. Si rifiutano solo file oltre i 20 MB.

## Novità della 1.0.1

- Il ripristino «Sostituisci tutto» avviene in un'unica transazione: se qualcosa fallisce, gli appuntamenti precedenti restano intatti.
- Si salvano esattamente i valori mostrati nel riepilogo, anche se l'analisi della frase arriva in ritardo.
- Se il browser non può salvare i dati, l'avviso resta sempre visibile (in Oggi e in Backup).
- Le date inesistenti («31 febbraio», «31/2») vengono segnalate invece di essere trasformate in un altro giorno.
- «Ricordami la visita domani alle 10» viene interpretata correttamente; la tempistica del promemoria è riconosciuta anche senza parola chiave («…, un'ora prima»).
- I promemoria in giorni («il giorno prima») restano alla stessa ora anche col cambio d'ora; il file .ics usa durate di calendario.
- Il ripristino scarta date e ore impossibili (31 febbraio, 25:90) e lo dice nell'anteprima.
- Il service worker cancella solo le proprie cache (prefisso `agenda-appuntamenti-`).

## Per le versioni successive

Sincronizzazione tra dispositivi, calendario condiviso e promemoria con app chiusa richiedono un backend (es. Web Push + database).
