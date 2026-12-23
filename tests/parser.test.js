/* Test automatici del riconoscimento delle frasi.
   Esecuzione (Node 18 o successivo, nessuna dipendenza):  node --test   (dalla cartella dell'app)
   La data "di oggi" è fissata a sabato 19 dicembre 2026, ore 20:00, così i risultati non cambiano nel tempo. */
process.env.TZ = 'Europe/Rome'; // fuso orario fisso: anche il cambio dell'ora è verificabile
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../parser.js');
const NOW = new Date(2026, 11, 19, 20, 0);
const parse = (t, now = NOW) => P.parse(t, now);

// [frase, campi attesi]
const CASI = [
  // feedback 1.0.3
  ['Visita domani sera alle 8', { date: '2026-12-20', time: '20:00' }],
  ['Visita il 31 febbraio', { date: null, dateInvalid: true }],
  ['Visita domani alle 6', { date: '2026-12-20', time: null, timeCandidates: ['06:00', '18:00'] }],
  ['Visita il 2027-01-05', { date: '2027-01-05' }],
  ['Visita stanotte alle 2', { date: '2026-12-20', time: '02:00' }],
  ['Visita stanotte alle 11', { date: '2026-12-19', time: '23:00' }],
  ['Visita alle 2 di notte domani', { date: '2026-12-20', time: '02:00' }],
  ['Visita domani alle 8:5', { date: '2026-12-20', time: '08:05' }],
  ['Visita alle dieci e mezza', { time: '10:30' }],
  ['Visita il venti gennaio alle nove', { date: '2027-01-20', time: '09:00' }],
  ['Visita alle nove meno un quarto martedì', { date: '2026-12-22', time: '08:45' }],
  ['Visita il ventitré dicembre alle ventidue', { date: '2026-12-23', time: '22:00' }],
  ['Visita presso lo studio del dott. Rossi', { location: 'Studio del dott. Rossi' }],
  ['Ricordami la visita domani alle 10', { reminderAsked: true, reminder: null, time: '10:00' }],
  ['Visita domani alle 10, ricordamelo 45 giorni prima', { reminder: 'm64800' }],
  ['Visita cardiologica martedì prossimo alle 15:30 al San Luca, ricordamelo il giorno prima', { title: 'Visita cardiologica', date: '2026-12-22', time: '15:30', location: 'San Luca', reminder: 'm1440' }],
  ['Visita il 5/1 alle 15:30', { date: '2027-01-05', time: '15:30' }],
  ['Cena con Marta il 15/13', { date: null, dateInvalid: true, kind: 'personale' }],
  ['Visita il primo marzo alle 14', { date: '2027-03-01', time: '14:00' }],
  ['Visita alle 8.30 domani mattina', { date: '2026-12-20', time: '08:30' }],
  ['Visita il 2027-02-30', { date: null, dateInvalid: true }],
  // feedback 1.0.4: orari impossibili
  ['Visita domani alle 24:30', { time: null, timeInvalid: true }],
  ['Visita domani alle 25 meno un quarto', { time: null, timeInvalid: true }],
  ['Visita domani alle 8:123', { time: null, timeInvalid: true }],
  ['Visita domani alle 25:90', { time: null, timeInvalid: true }],
  ['Visita domani 25:90', { time: null, timeInvalid: true }],
  ['Visita domani alle 24:00', { date: '2026-12-21', time: '00:00' }],
  ['Visita domani alle 24 meno un quarto', { date: '2026-12-20', time: '23:45' }],
  // date inesistenti
  ['Visita il 32 gennaio alle 10', { date: null, dateInvalid: true }],
  ['Visita il 32 alle 10', { date: null, dateInvalid: true }],
  ['Visita il 32/01/2027', { date: null, dateInvalid: true }],
  // giorno della settimana in conflitto con la data
  ['Visita lunedì 12/01/2027 alle 10', { date: null, dateCandidates: ['2027-01-12', '2027-01-11'] }],
  ['Visita martedì 12/01/2027 alle 10', { date: '2027-01-12' }],
  ['Visita lunedì 2027-01-12', { date: null, dateCandidates: ['2027-01-12', '2027-01-11'] }],
  ['Visita lunedì 12 gennaio 2027', { date: null, dateCandidates: ['2027-01-12', '2027-01-11'] }],
  // senza promemoria
  ['Visita domani alle 10 senza promemoria', { reminder: 'none', reminderAsked: false, time: '10:00' }],
  // feedback 1.0.5: mezzanotte senza doppio spostamento
  ['Visita stanotte alle 24:00', { date: '2026-12-20', time: '00:00' }],
  ['Visita sabato alle 24:00', { date: null, time: '00:00', dateCandidates: ['2026-12-20', '2026-12-27'] }],
  // orari con spazi e separatori diversi
  ['Visita alle 8 : 123', { time: null, timeInvalid: true }],
  ['Visita alle 8:30:90', { time: null, timeInvalid: true }],
  ['Visita alle 8 e 100', { time: null, timeInvalid: true }],
  ['Visita alle 8 : 5', { time: '08:05' }],
  ['Visita alle 20 di mattina', { time: null, timeInvalid: true }],
  ['Visita domani alle 8,30', { time: '08:30' }],
  ['Visita alle 10 di sera domani', { time: '22:00' }],
  // date in altri formati
  ['Visita lunedì, 12 gennaio 2027', { date: null, dateCandidates: ['2027-01-12', '2027-01-11'] }],
  ['Visita il 31-13-2027', { date: null, dateInvalid: true }],
  ['Visita il 123 gennaio', { date: null, dateInvalid: true }],
  // promemoria
  ['Visita domani, non ricordarmi', { reminder: 'none', reminderAsked: false }],
  ['Visita domani, ricordami alle 7', { reminderAsked: true, reminder: null, time: null, location: null }],
  ['Visita domani alle 10, 367 giorni prima', { reminderAsked: true, reminder: null }],
  ['Visita domani alle 10, ricordami ventitré giorni prima', { reminder: 'm33120' }],
  ['Visita domani alle 10, ricordami un\'ora prima e 30 minuti prima', { reminder: 'm60' }],
  // cambio dell'ora e più appuntamenti nella stessa frase
  ['Visita il 28 marzo 2027 alle 02:30', { time: null, timeInvalid: true }],
  ['Visita il 28 marzo 2027 alle 03:30', { time: '03:30' }],
  ['Visita domani alle 10 e dentista dopodomani alle 15', { multiple: true, location: null }],
  // feedback 1.0.6: frase divisa in segmenti (appuntamento, indirizzo, promemoria, note)
  ['Visita domani alle 08:00, via Roma 14/2', { date: '2026-12-20', time: '08:00', location: 'Via Roma 14/2' }],
  ['Visita domani alle 8 in via Roma 14/2', { date: '2026-12-20', time: '08:00', location: 'Via Roma 14/2' }],
  ['Visita domani alle 10, ricordami alle 7 di sera', { time: '10:00', reminderAsked: true, reminder: null, reminderAt: '19:00' }],
  ['Prelievo domani alle 10, digiuno da mezzanotte', { time: '10:00', extraNotes: 'Digiuno da mezzanotte' }],
  ['Prelievo domani alle 10 digiuno da mezzanotte', { time: '10:00', extraNotes: 'Digiuno da mezzanotte' }],
  ['Visita domani alle 10, portare impegnativa entro mezzogiorno', { time: '10:00', extraNotes: 'Portare impegnativa entro mezzogiorno' }],
  ['Visita dalla dott.ssa Bianchi presso Studio dott.ssa Bianchi, via Roma 12 domani alle 9', { date: '2026-12-20', time: '09:00', location: 'Studio dott.ssa Bianchi, Via Roma 12' }],
  ['Visita domani alle 10 al San Luca, via Roma 5, portare ECG precedente, ricordamelo la sera prima', { time: '10:00', location: 'San Luca, Via Roma 5', reminder: 'eve', extraNotes: 'Portare ECG precedente' }],
  ['Analisi a digiuno domani alle 8', { title: 'Analisi a digiuno', time: '08:00' }],
  ['Visita alle 24:00', { date: null, time: '00:00', dayShift: 1 }],
  // anomalie minori
  ['Visita domani mattina alle 8 di sera', { time: null, timeInvalid: true }],
  ['Visita domani la mattina alle 6', { time: '06:00', reminder: null, reminderAsked: false }],
  ['Visita domani e venerdì alle 10', { multiple: true }],
  ['Visita domani alle 8,5', { time: '08:05' }],
  ['Visita domani alle 8:', { time: null, timeInvalid: true }],
  ['Visita il 2027-01-123', { date: null, dateInvalid: true }],
  // feedback 1.0.7 (versione 1.0.8)
  ["Visita domani alle 10, portare impegnativa e ricordami un'ora prima", { time: '10:00', reminder: 'm60', extraNotes: 'Portare impegnativa' }],
  ["Visita domani alle 10, ricordami un'ora prima e portare impegnativa", { time: '10:00', reminder: 'm60', extraNotes: 'Portare impegnativa' }],
  ["Visita domani alle 10, portare impegnativa ricordami un'ora prima", { time: '10:00', reminder: 'm60', extraNotes: 'Portare impegnativa' }],
  ['Visita domani alle 10 in via 4 Novembre 14/2', { date: '2026-12-20', time: '10:00', location: 'Via 4 Novembre 14/2' }],
  ['Visita domani alle 10, via 4 Novembre 14/2', { date: '2026-12-20', time: '10:00', location: 'Via 4 Novembre 14/2' }],
  ['Visita domani alle 10 in via Roma 14 bis', { date: '2026-12-20', location: 'Via Roma 14 bis' }],
  ['Visita domani alle 10, via Roma 14, interno 2', { date: '2026-12-20', location: 'Via Roma 14, interno 2' }],
  ['Visita domani alle 10 in via XX Settembre 3', { date: '2026-12-20', location: 'Via XX Settembre 3' }],
  ['Visita domani alle 10 in via Roma 3 e poi in piazza Duomo 5', { title: 'Visita', location: 'Via Roma 3 / Piazza Duomo 5', multipleAddress: true }],
  ["Visita domani alle 10 ricordami un'ora prima, 30 minuti prima", { reminder: 'm60' }],
  ["Visita domani alle 10 ricordami un'ora prima, senza promemoria", { reminder: null, reminderMustChoose: true }],
  ['Visita domani sera alle 08:00', { time: null, timeCandidates: ['08:00', '20:00'] }],
  ['Visita domani mattina alle 20:00', { time: null, timeInvalid: true }],
  ['Visita domani alle 10, non dimenticare impegnativa entro mezzogiorno', { time: '10:00', extraNotes: 'Non dimenticare impegnativa entro mezzogiorno' }],
  ['Visita domani alle 10, portare impegnativa, tessera sanitaria', { title: 'Visita', extraNotes: 'Portare impegnativa. Tessera sanitaria' }],
  ['Visita domani alle 10, con Marco', { title: 'Visita', extraNotes: 'Con Marco', unparsed: 'con Marco' }],
  ['Mandami il referto via email domani alle 10', { location: null }],
  ['Corso di yoga domani alle 10', { title: 'Corso di yoga', location: null }],
  // feedback 1.0.8 (versione 1.0.9)
  ['Visita domani alle 10 in via Roma 14/2 30 minuti prima', { time: '10:00', location: 'Via Roma 14/2', reminder: 'm30' }],
  ["Visita domani alle 10 in via Roma 14/2 mezz'ora prima", { location: 'Via Roma 14/2', reminder: 'm30' }],
  ['Visita domani alle 10 in via Roma 14/2 promemoria 30 minuti prima', { location: 'Via Roma 14/2', reminder: 'm30' }],
  ["Visita domani alle 10, via Roma 14/2, interno 2 ricordami un'ora prima", { location: 'Via Roma 14/2, interno 2', reminder: 'm60' }],
  ['Visita domani alle 10, senza promemoria, ricordami alle 7 di sera', { reminder: null, reminderMustChoose: true }],
  ['Visita domani alle 10, ricordami alle 7 di sera, senza promemoria', { reminder: null, reminderMustChoose: true }],
  ['Visita domani alle 10, portare impegnativa, 20 euro', { time: '10:00', title: 'Visita', extraNotes: 'Portare impegnativa. 20 euro' }],
  ['Visita domani alle 10 via roma 14/2', { date: '2026-12-20', location: 'Via roma 14/2', multiple: undefined }],
  ['Visita domani alle 10 in Via la Spezia 14/2', { date: '2026-12-20', location: 'Via la Spezia 14/2' }],
  ['Visita in via Roma 14/2 20 dicembre alle 10', { date: '2026-12-20', time: '10:00', location: 'Via Roma 14/2' }],
  ["Visita domani alle 10, ricordami un'ora prima e chiamare la segreteria", { reminder: 'm60', extraNotes: 'Chiamare la segreteria' }],
  ['Visita domani alle 10, ricordami di chiamare il medico alle 9', { time: '10:00', reminderAsked: true, extraNotes: 'Chiamare il medico alle 9' }],
  ["Visita domani alle 10, 30 minuti prima, ricordami un'ora prima", { reminder: 'm30' }],
  ['Visita domani alle 08:00 di sera', { time: null, timeCandidates: ['08:00', '20:00'] }],
  ['Visita domani alle 10 e tra due settimane', { date: '2026-12-20', multiple: true }],
  ['Visita domani alle 10, stanza 12', { title: 'Visita', location: 'Stanza 12' }],
  ['Visita domani alle 10, codice prenotazione 12345', { time: '10:00', extraNotes: 'Codice prenotazione 12345' }],
  ['Visita domani alle 10, ticket 36,15 euro', { time: '10:00', extraNotes: 'Ticket 36,15 euro' }],
  ['Visita domani alle 10 telefono studio 0612345678', { time: '10:00', extraNotes: 'Telefono studio 0612345678' }],
  ['visita domani alle 10 anzi alle 11', { time: '11:00' }],
  ['visita domani no dopodomani alle 10', { date: '2026-12-21', time: '10:00' }],
  ['domani alle 10 andare dal dentista', { title: 'Andare dal dentista', time: '10:00' }],
  ['Visita domani alle 14,30', { time: '14:30' }],
];

for (const [frase, atteso] of CASI) {
  test(frase, () => {
    const r = parse(frase);
    for (const [k, v] of Object.entries(atteso)) assert.deepEqual(r[k], v, `${k} per «${frase}»`);
  });
}

test('un orario inesistente non produce l\'avviso «orario non trovato»', () => {
  const r = parse('Visita domani alle 24:30');
  assert.ok(r.notes.some(n => /non esiste/.test(n)));
  assert.ok(!r.notes.some(n => /Non ho trovato l'orario/.test(n)));
});

test('stanotte alle 2 dopo mezzanotte resta oggi', () => {
  const r = parse('Visita stanotte alle 2', new Date(2026, 11, 19, 0, 30));
  assert.equal(r.date, '2026-12-19'); assert.equal(r.time, '02:00');
});

test('reminderTime: il giorno prima alla stessa ora anche col cambio d\'ora', () => {
  const t = P.reminderTime({ date: '2027-03-29', time: '10:00', reminder: 'm1440' });
  const d = new Date(t);
  assert.equal(d.getDate(), 28); assert.equal(d.getHours(), 10);
});

test('reminderTime: la sera prima alle 20 e la mattina stessa alle 8', () => {
  assert.equal(new Date(P.reminderTime({ date: '2027-01-10', time: '10:00', reminder: 'eve' })).getHours(), 20);
  assert.equal(new Date(P.reminderTime({ date: '2027-01-10', time: '10:00', reminder: 'morning' })).getHours(), 8);
  assert.equal(P.reminderTime({ date: '2027-01-10', time: '10:00', reminder: 'none' }), null);
});

test('promemoria oltre un anno rifiutato', () => {
  const r = parse('Visita domani alle 10, ricordamelo 400 giorni prima');
  assert.equal(r.reminder, null);
});

test('due promemoria nella stessa frase: avviso invece di ignorare il secondo', () => {
  const r = parse("Visita domani alle 10, ricordami un'ora prima e 30 minuti prima");
  assert.ok(r.notes.some(n => /un solo promemoria/.test(n)));
});

test('«tra un mese» dal 31 gennaio resta in febbraio', () => {
  assert.equal(parse('Visita tra un mese', new Date(2027, 0, 31, 10)).date, '2027-02-28');
});

/* ---------- Test parametrici: tutte le combinazioni di formato ---------- */
const pad = n => String(n).padStart(2, '0');

test('orari validi in ogni formato (ore 0-23, minuti 0/5/30/59, separatori : . , e spazi)', () => {
  for (let h = 0; h <= 23; h++) for (const mi of [0, 5, 30, 59]) {
    for (const f of [`${h}:${pad(mi)}`, `${h} : ${pad(mi)}`, `${h}.${pad(mi)}`, `${h},${pad(mi)}`, `${pad(h)}:${pad(mi)}`]) {
      const r = parse(`Visita domani alle ${f}`);
      const exact = pad(h) + ':' + pad(mi);
      const lead0 = f.startsWith('0') && h < 10;
      if (h >= 1 && h <= 7 && !lead0) assert.deepEqual(r.timeCandidates, [exact, pad(h + 12) + ':' + pad(mi)], f);
      else assert.equal(r.time, exact, f);
      assert.equal(r.timeInvalid, false, f);
    }
  }
});

test('orari impossibili rifiutati in ogni formato', () => {
  const bad = [];
  for (const h of [8, 23]) for (const mm of ['60', '99', '123', '7:30']) for (const sep of [':', ' : ', '.']) bad.push(`${h}${sep}${mm}`);
  for (const h of [24, 25, 30, 99]) bad.push(`${h}:30`, `${h} e mezza`);
  bad.push('25 meno un quarto', '8 e 75', '8 e 100', '24 e un quarto', '13 di mattina');
  for (const f of bad) {
    const r = parse(`Visita domani alle ${f}`);
    assert.equal(r.time, null, f); assert.equal(r.timeInvalid, true, f);
  }
});

test('orari in lettere', () => {
  const W = ['una', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove', 'dieci', 'undici', 'dodici'];
  W.forEach((w, i) => {
    const h = i + 1;
    for (const [m, mi] of [['', 0], [' e mezza', 30], [' e un quarto', 15], [' e tre quarti', 45]]) {
      const r = parse(`Visita domani ${h === 1 ? "all'una" : 'alle ' + w}${m}`);
      if (h <= 7) assert.deepEqual(r.timeCandidates, [pad(h) + ':' + pad(mi), pad(h + 12) + ':' + pad(mi)], w + m);
      else assert.equal(r.time, pad(h) + ':' + pad(mi), w + m);
    }
  });
});

test('date valide in ogni formato, con e senza giorno della settimana', () => {
  const G = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
  for (const iso of ['2027-01-05', '2027-02-28', '2027-06-15', '2027-10-31', '2028-02-29']) {
    const [y, m, d] = iso.split('-').map(Number);
    const wd = G[new Date(y, m - 1, d).getDay()], wrong = G[(new Date(y, m - 1, d).getDay() + 1) % 7];
    const forms = [`${d}/${m}/${y}`, `${pad(d)}/${pad(m)}/${y}`, `${d}-${m}-${y}`, `${d}.${m}.${y}`, iso, `${d} ${P.MESI[m - 1]} ${y}`];
    for (const f of forms) {
      assert.equal(parse(`Visita il ${f} alle 10`).date, iso, f);
      assert.equal(parse(`Visita ${wd} ${f} alle 10`).date, iso, wd + ' ' + f);
      assert.equal(parse(`Visita ${wd}, ${f} alle 10`).date, iso, wd + ', ' + f);
      const r = parse(`Visita ${wrong} ${f} alle 10`);
      assert.equal(r.date, null, wrong + ' ' + f); assert.equal(r.dateCandidates[0], iso, wrong + ' ' + f);
    }
  }
});

test('date inesistenti segnalate in ogni formato', () => {
  for (const f of ['32/1/2027', '31/4/2027', '29/2/2027', '0/1/2027', '15/13/2027', '31-13-2027', '30.2.2027', '2027-02-30', '2027-13-01',
    '32 gennaio', '31 aprile 2027', '29 febbraio 2027', '123 gennaio', '32']) {
    const r = parse(`Visita il ${f} alle 10`);
    assert.equal(r.date, null, f); assert.equal(r.dateInvalid, true, f);
  }
});

test('ora che si ripete al ritorno all\'ora solare: avviso', () => {
  const r = parse('Visita il 31 ottobre 2027 alle 02:30');
  assert.equal(r.time, '02:30');
  assert.ok(r.notes.some(n => /ripetono/.test(n)));
});

test('nessun numero civico diventa una data (parametrico)', () => {
  for (const via of ['via Roma 14/2', 'viale Monza 3/1', 'corso Italia 12/12', 'piazza Duomo 5/3', 'via Garibaldi 1/10']) {
    for (const f of [`Visita domani alle 10, ${via}`, `Visita domani alle 10 in ${via}`]) {
      const r = parse(f);
      assert.equal(r.date, '2026-12-20', f); assert.equal(r.time, '10:00', f);
      assert.ok(r.location && r.location.toLowerCase().includes(via.toLowerCase()), f);
    }
  }
});

test('orari dentro note e promemoria non cambiano l\'orario della visita (parametrico)', () => {
  const extra = ['digiuno da mezzanotte', 'portare impegnativa entro mezzogiorno', 'ricordami alle 7 di sera', 'ricordamelo alle 18', 'presentarsi alle 9:30 allo sportello', 'non mangiare dopo le 22'];
  for (const x of extra) {
    const r = parse(`Visita domani alle 10, ${x}`);
    assert.equal(r.time, '10:00', x); assert.equal(r.date, '2026-12-20', x);
  }
});

/* ---------- Test combinatori: appuntamento + indirizzo + promemoria + note, in ogni ordine,
   con virgola, con «e», o senza punteggiatura. Nessuna parte deve cambiare data/ora o sparire. ---------- */
test('frasi combinate in ogni ordine e con ogni separatore', () => {
  const ADDR = ['via Roma 14/2', 'via 4 Novembre 14/2', 'via XX Settembre 3', 'via Roma 14 bis', 'piazza Duomo 5'];
  const REM = [["ricordami un'ora prima", 'm60'], ['ricordamelo il giorno prima', 'm1440'], ['avvisami 30 minuti prima', 'm30']];
  const NOTE = ['portare impegnativa', 'digiuno da mezzanotte', 'non dimenticare la tessera sanitaria'];
  const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  const JOIN = { a: [', ', ' in '], r: [', ', ' e ', ' '], n: [', ', ' e ', ' '] };
  let n = 0;
  for (const addr of ADDR) for (const [rem, code] of REM) for (const note of NOTE) for (const p of perms)
    for (const ja of JOIN.a) for (const jr of JOIN.r) for (const jn of JOIN.n) {
      const pieces = [[ja, addr, 'a'], [jr, rem, 'r'], [jn, note, 'n']];
      const f = 'Visita domani alle 10' + p.map(i => pieces[i][0] + pieces[i][1]).join('');
      const r = parse(f);
      assert.equal(r.date, '2026-12-20', f); assert.equal(r.time, '10:00', f);
      assert.equal(r.reminder, code, f);
      const inNote = (r.extraNotes || '').toLowerCase().includes(addr.toLowerCase());
      assert.ok((r.location || '').toLowerCase().includes(addr.toLowerCase()) || (inNote && !r.location && (r.noteAddress || '').toLowerCase() === addr.toLowerCase()), f + ' → luogo: ' + r.location);
      assert.ok(r.extraNotes && r.extraNotes.toLowerCase().includes(note.toLowerCase()), f + ' → note: ' + r.extraNotes);
      assert.equal(r.title, 'Visita', f);
      n++;
    }
  assert.ok(n > 4000);
});

/* ---------- 1.0.9: test con informazioni INATTESE (non solo espressioni già note al parser) ---------- */
// indirizzi minuscoli e con articoli, promemoria senza punteggiatura, importi/codici/stanze/attività
test('combinatorio: indirizzi minuscoli o con articoli, importi, codici, stanze e attività', () => {
  const ADDR = ['via roma 14/2', 'via la spezia 14/2', 'via dei mille 5', 'piazza del popolo 1', 'via 4 novembre 14/2', 'Via XX Settembre 3 interno 2'];
  const REM = [['30 minuti prima', 'm30'], ["mezz'ora prima", 'm30'], ["promemoria un'ora prima", 'm60'], ['ricordamelo il giorno prima', 'm1440']];
  const EXTRA = ['20 euro', 'codice prenotazione 12345', 'stanza 12', 'portare impegnativa', 'chiamare la segreteria'];
  const JA = [' in ', ' ', ', '], JR = [', ', ' ', ' e '], JX = [', ', ' ', ' e '];
  const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  let n = 0;
  for (const a of ADDR) for (const [rm, code] of REM) for (const x of EXTRA) for (const p of perms) for (const ja of JA) for (const jr of JR) for (const jx of JX) {
    if (ja === ' ' && !/\d/.test(a)) continue;
    const pieces = [[ja, a], [jr, rm], [jx, x]];
    const f = 'visita domani alle 10' + p.map(i => pieces[i][0] + pieces[i][1]).join('');
    const r = parse(f);
    const out = [r.title, r.location, r.extraNotes].filter(Boolean).join(' | ').toLowerCase();
    assert.equal(r.date, '2026-12-20', f); assert.equal(r.time, '10:00', f); assert.equal(r.reminder, code, f);
    const ad = a.toLowerCase().replace(/ interno 2$/, '');
    const inNote = (r.extraNotes || '').toLowerCase().includes(ad);
    assert.ok((r.location || '').toLowerCase().includes(ad) || (inNote && !(r.location || '').toLowerCase().includes('via') && (r.noteAddress || '').toLowerCase().startsWith(ad)), f + ' → luogo: ' + r.location);
    assert.ok(out.includes(x.toLowerCase()), f + ' → perso «' + x + '»: ' + out);
    assert.match(r.title || '', /^visita$/i, f);
    n++;
  }
  assert.ok(n > 15000);
});

test('combinatorio: promemoria multipli, contraddittori e non validi in ogni ordine', () => {
  const R = [['c', "ricordami un'ora prima", 'm60'], ['c', '30 minuti prima', 'm30'], ['c', 'avvisami il giorno prima', 'm1440'], ['c', 'promemoria la sera prima', 'eve'],
    ['a', 'ricordami alle 7 di sera'], ['a', 'avvisami alle 8'], ['n', 'senza promemoria'], ['n', 'non avvisarmi'], ['i', 'ricordami 400 giorni prima']];
  for (const x of R) for (const y of R) for (const j of [', ', ' ', ' e ', '; ']) for (const j0 of [', ', ' ']) {
    if (x === y) continue;
    const f = 'visita domani alle 10' + j0 + x[1] + j + y[1];
    const r = parse(f), k = [x[0], y[0]];
    assert.equal(r.time, '10:00', f); assert.equal(r.date, '2026-12-20', f);
    if (k.includes('n')) {
      if (k.every(z => z === 'n')) assert.equal(r.reminder, 'none', f);
      else { assert.equal(r.reminder, null, f); assert.equal(r.reminderMustChoose, true, f); }
    } else if (k.includes('c')) {
      assert.equal(r.reminder, x[0] === 'c' ? x[2] : y[2], f + ' → vince il primo');
      assert.ok(r.notes.some(n => /solo promemoria/.test(n)), f + ' → l\'altro è segnalato');
    } else { assert.equal(r.reminder, null, f); assert.equal(r.reminderMustChoose, true, f); }
  }
});

// Frasi realistiche, anche minuscole, con punteggiatura irregolare e autocorrezioni:
// ogni parola e ogni numero devono finire in un campo (titolo, luogo, note, avvisi) o essere stati interpretati.
const FRASI_REALI = [
  "visita domani alle 10 in via roma 14/2 30 minuti prima",
  "Visita domani alle 10, ricordami un'ora prima e chiamare la segreteria",
  "Visita domani alle 10, ricordami di chiamare il medico alle 9",
  "Visita domani alle 10, portare impegnativa, 20 euro",
  "dentista martedì alle 15 via garibaldi 3 portare radiografie",
  "prelievo dopodomani alle 7:30 a digiuno da mezzanotte ricordamelo la sera prima",
  "Ecografia il 12 gennaio alle 9.15 ospedale San Luca piano 2 stanza 14",
  "cardiologo venerdì ore 11 codice prenotazione 4455667 ticket 36,15 euro",
  "visita oculistica domani alle 16 presso studio dott. Neri, via XX Settembre 3, interno 4",
  "Fisioterapia lunedì alle 18 ricordami mezz'ora prima portare asciugamano",
  "visita domani alle 10 anzi alle 11",
  "Dottor Bianchi giovedì alle 17 e 30 chiedere ricetta per la pressione",
  "controllo dermatologico il 3 febbraio alle 10 portare referti precedenti e tessera sanitaria",
  "visita domani alle 10 senza promemoria portare occhiali",
  "Analisi del sangue domani alle 8 in via la Spezia 14/2 non mangiare dalle 22",
  "vaccino antinfluenzale sabato alle 9 ambulatorio 3 asl",
  "visita pediatrica domani alle 10 per Giulia avvisami il giorno prima",
  "visita domani alle 10 telefono studio 0612345678",
  "risonanza magnetica il 20 gennaio alle 14 portare cd esami precedenti, pagamento 50 euro",
  "Visita domani alle 10 e tra due settimane",
  "visita in via roma 14/2 20 dicembre alle 10",
  "Visita domani alle 10, via Roma 14/2, interno 2 ricordami un'ora prima",
  "colloquio con la logopedista mercoledì alle 16:45 portare quaderno",
  "ritirare referto lunedì alle 12 sportello 5",
  "visita domani alle 10 ricordami alle 7 di sera e portare impegnativa",
  "visita domani alle 10 anzi alle 11",
  "visita domani no dopodomani alle 10",
  "Visita domani alle 10 , portare impegnativa ,ricordami un'ora prima",
  "visita domani alle 10.. portare impegnativa",
  "visita   domani    alle 10 via   roma 14/2",
  "VISITA DOMANI ALLE 10 IN VIA ROMA 14/2",
  "Visita domani alle 10; ricordami un'ora prima; portare impegnativa",
  "visita domani alle 10 ricordami un ora prima",
  "visita domani alle 10 promemoria 30 minuti prima con il dottor Verdi",
  "ortopedico 14 gennaio ore 9:40 corso Vittorio Emanuele 112 scala B",
  "visita domani alle 10, chiedere a Marco di accompagnarmi",
  "visita domani alle 10 senza promemoria, ricordami alle 7 di sera",
  "visita domani alle 10, 30 minuti prima, ricordami un'ora prima",
  "Visita domani alle 08:00 di sera",
  "esami domani alle 8 portare urine del mattino e 2 documenti",
  "visita domani alle 10 stanza 12 secondo piano",
  "visita domani alle 10 al poliambulatorio di via dei Mille 5",
  "visita domani alle 10 in piazza del Popolo 1, ricordamelo il giorno prima, pagare 25 euro alla cassa",
  "visita mercoledì prossimo alle 11 portare la lista dei farmaci",
  "dentista domani alle 17 ricordami alle 16 e prendere la tessera"
];
test('frasi reali: nessuna informazione persa in silenzio', () => {
  const VOC = new Set(('domani dopodomani oggi stasera stamattina stanotte alle ore dalle verso per ricordami ricordamelo ricordamela ricordarmi avvisami avvisarmi ' +
    'promemoria notificami prima minuti minuto ora mezz mezzora quarto sera mattina mattino pomeriggio notte giorno giorni settimana settimane tra fra ' +
    'senza nessun niente non mezzogiorno mezzanotte una uno due tre quattro cinque sei sette otto nove dieci undici dodici venti trenta quindici quaranta ' +
    'mezza lunedì martedì mercoledì giovedì venerdì sabato domenica lunedi martedi mercoledi giovedi venerdi ' +
    'gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre prossimo prossima vigilia stessa ' +
    'devo ho segna aggiungi metti appuntamento poi anche presso anzi cioè del della dello dei degli delle con').split(/\s+/));
  for (const f of FRASI_REALI) {
    const r = parse(f);
    const out = [r.title, r.location, r.extraNotes, ...r.notes].filter(Boolean).join(' ').toLowerCase();
    const nums = new Set();
    const add = x => x != null && String(x).split(/\D+/).filter(Boolean).forEach(v => nums.add(String(+v)));
    add(r.time); (r.timeCandidates || []).forEach(add); add(r.date); (r.dateCandidates || []).forEach(add);
    (r.remReq || []).forEach(q => { if (q.code) { const m = +q.code.slice(1); add(m); add(m / 60); add(m / 1440); } if (q.time) { add(q.time); add(+q.time.slice(0, 2) % 12); } });
    const lost = [];
    for (const w of f.toLowerCase().match(/[a-zà-ÿ]{3,}/g) || []) if (!VOC.has(w) && !out.includes(w)) lost.push(w);
    for (const d of f.match(/\d+/g) || []) if (!out.includes(d) && !nums.has(String(+d))) lost.push(d);
    assert.deepEqual(lost, [], '«' + f + '» → perso: ' + lost.join(', '));
  }
});

/* ---------- 1.0.10: correttezza SEMANTICA campo per campo ----------
   Non basta che parole e numeri siano ancora presenti: ogni campo deve avere il significato atteso
   (es. «20 minuti di ritardo» NON è l'orario 10:20, è una nota). Ogni frase è verificata su tutti i campi. */
const SEMANTICA = [
  ["Visita domani alle 10, 20 minuti di ritardo", {"title": "Visita", "date": "2026-12-20", "time": "10:00", "location": null, "reminder": null, "extraNotes": "20 minuti di ritardo"}],
  ["Visita domani alle 10, 30 referti", {"title": "Visita", "date": "2026-12-20", "time": "10:00", "location": null, "reminder": null, "extraNotes": "30 referti"}],
  ["Visita domani alle 10,20 euro", {"title": "Visita", "date": "2026-12-20", "time": "10:00", "location": null, "reminder": null, "extraNotes": "20 euro"}],
  ["Visita domani alle 10, 20 euro", {"title": "Visita", "date": "2026-12-20", "time": "10:00", "location": null, "reminder": null, "extraNotes": "20 euro"}],
  ["Visita domani alle 10, stanza 12, piano 2", {"title": "Visita", "date": "2026-12-20", "time": "10:00", "location": "Stanza 12, Piano 2", "reminder": null, "extraNotes": null}],
  ["Visita domani alle 10, ambulatorio 3, scala B", {"title": "Visita", "date": "2026-12-20", "time": "10:00", "location": "Ambulatorio 3, Scala B", "reminder": null, "extraNotes": null}],
  ["Visita domani alle 10 senza promemoria avvisami", {"title": "Visita", "date": "2026-12-20", "time": "10:00", "location": null, "reminder": null, "extraNotes": null}],
  ["Visita domani alle 10, anzi 11", {"title": "Visita", "date": "2026-12-20", "time": "11:00", "location": null, "reminder": null, "extraNotes": null}],
  ["Visita il 20 dicembre, anzi il 21 dicembre alle 10", {"title": "Visita", "date": "2026-12-21", "time": "10:00", "location": null, "reminder": null, "extraNotes": null}],
  ["Visita domani, anzi venerdì alle 10", {"title": "Visita", "date": "2026-12-25", "time": "10:00", "location": null, "reminder": null, "extraNotes": null}],
  ["Visita domani alle 10 in via Roma 14/2, portare referto ritirato in via Verdi 18/3", {"title": "Visita", "date": "2026-12-20", "time": "10:00", "location": "Via Roma 14/2", "reminder": null, "extraNotes": "Portare referto ritirato in via Verdi 18/3"}],
  ["Visita domani alle 10, CUP 12/4", {"title": "Visita", "date": "2026-12-20", "time": "10:00", "location": null, "reminder": null, "extraNotes": "CUP 12/4"}],
  ["Visita domani alle 10, ricordami alle 7:123", {"title": "Visita", "date": "2026-12-20", "time": "10:00", "location": null, "reminder": null, "extraNotes": null}],
  ["Visita domani alle 10 e il 21", {"date": "2026-12-20", "time": "10:00", "location": null, "reminder": null, "extraNotes": null}],
  ["dentista martedì alle 15 via garibaldi 3 portare radiografie", {"title": "Dentista", "date": "2026-12-22", "time": "15:00", "location": "Via garibaldi 3", "reminder": null, "extraNotes": "Portare radiografie"}],
  ["prelievo dopodomani alle 8 a digiuno da mezzanotte ricordamelo la sera prima", {"title": "Prelievo", "date": "2026-12-21", "time": "08:00", "location": null, "reminder": "eve", "extraNotes": "A digiuno da mezzanotte"}],
  ["cardiologo venerdì ore 11 codice prenotazione 4455667 ticket 36,15 euro", {"title": "Cardiologo", "date": "2026-12-25", "time": "11:00", "location": null, "reminder": null, "extraNotes": "Codice prenotazione 4455667. Ticket 36,15 euro"}],
  ["Ecografia il 12 gennaio alle 9.15 ospedale San Luca piano 2 stanza 14", {"title": "Ecografia", "date": "2027-01-12", "time": "09:15", "location": "Ospedale San Luca, Piano 2, Stanza 14", "reminder": null, "extraNotes": null}],
  ["visita pediatrica domani alle 10 per Giulia avvisami il giorno prima", {"title": "Visita pediatrica per Giulia", "date": "2026-12-20", "time": "10:00", "location": null, "reminder": "m1440", "extraNotes": null}],
  ["Fisioterapia lunedì alle 18 ricordami mezz'ora prima portare asciugamano", {"title": "Fisioterapia", "date": "2026-12-21", "time": "18:00", "location": null, "reminder": "m30", "extraNotes": "Portare asciugamano"}],
  ["visita oculistica domani alle 16 presso studio dott. Neri, via XX Settembre 3, interno 4", {"title": "Visita oculistica", "date": "2026-12-20", "time": "16:00", "location": "Studio dott. Neri, Via XX Settembre 3, interno 4", "reminder": null, "extraNotes": null}],
  ["risonanza il 20 gennaio alle 14, durata 40 minuti, 2 documenti", {"title": "Risonanza", "date": "2027-01-20", "time": "14:00", "location": null, "reminder": null, "extraNotes": "Durata 40 minuti. 2 documenti"}],
  ["Visita domani alle 10 in via Roma 14/2 30 minuti prima", {"title": "Visita", "date": "2026-12-20", "time": "10:00", "location": "Via Roma 14/2", "reminder": "m30", "extraNotes": null}],
  ["visita domani alle 10 anzi alle 11 in piazza del Popolo 1", {"title": "Visita", "date": "2026-12-20", "time": "11:00", "location": "Piazza del Popolo 1", "reminder": null, "extraNotes": null}],
  // feedback 1.0.10 (versione 1.0.11)
  ["Visita il 20 gennaio 2027, anzi il 21 alle 10", {"title": "Visita", "date": "2027-01-21", "time": "10:00"}],
  ["Visita 20 gennaio 2028, anzi il 21 gennaio alle 10", {"date": "2028-01-21", "time": "10:00"}],
  ["Visita domani alle 8 di sera, anzi 9", {"date": "2026-12-20", "time": "21:00"}],
  ["Visita domani alle 10, 20 minuti a piedi", {"title": "Visita", "time": "10:00", "extraNotes": "20 minuti a piedi"}],
  ["Visita domani alle 10, 30 minuti di preparazione", {"title": "Visita", "time": "10:00", "extraNotes": "30 minuti di preparazione"}],
  ["Visita domani alle 10, 20 minuti dopo", {"time": "10:00", "extraNotes": "20 minuti dopo"}],
  ["Visita domani alle 10, 30 documenti", {"time": "10:00", "extraNotes": "30 documenti"}],
  ["Visita domani alle 10 20 minuti a piedi", {"title": "Visita", "time": "10:00", "extraNotes": "20 minuti a piedi"}],
  ["Visita domani alle 10.30 2 ore di attesa", {"title": "Visita", "time": "10:30", "extraNotes": "2 ore di attesa"}],
  ["Visita domani alle 10 presso Ospedale San Camillo, portare referto ritirato in via Verdi 18/3", {"title": "Visita", "location": "Ospedale San Camillo", "extraNotes": "Portare referto ritirato in via Verdi 18/3"}],
  ["Visita domani alle 10, portare impegnativa in via Roma 14/2", {"location": null, "extraNotes": "Portare impegnativa in via Roma 14/2"}],
  ["Visita domani alle 10 all'ospedale Sant'Andrea", {"title": "Visita", "location": "Ospedale Sant'Andrea"}],
  ["visita domani alle 10 al poliambulatorio di via dei Mille 5", {"title": "Visita", "location": "Poliambulatorio, Via dei Mille 5"}],
  // feedback 1.0.11 (versione 1.0.12)
  ["Visita domani, dalle 10", {"date": "2026-12-20", "time": "10:00", "extraNotes": null}],
  ["Visita domani, per le 10", {"time": "10:00", "extraNotes": null}],
  ["Visita domani, verso le 10", {"time": "10:00", "extraNotes": null}],
  ["Visita domani, h 10", {"time": "10:00", "extraNotes": null}],
  ["Visita domani, 8:5", {"time": "08:05", "extraNotes": null}],
  ["Visita domani alle 10, 30", {"time": "10:30"}],
  ["Visita domani alle 10, 30 di sera", {"time": "22:30"}],
  ["Visita domani alle 10,30 minuti a piedi", {"time": "10:00", "extraNotes": "30 minuti a piedi"}],
  ["Visita domani alle 10,30 documenti", {"time": "10:00", "extraNotes": "30 documenti"}],
  ["Visita domani alle 10,30", {"time": "10:30"}],
  ["Visita 20 gennaio 2028, anzi 21 febbraio alle 10", {"date": "2028-02-21", "time": "10:00"}],
  ["Visita domani alle 8 di sera, anzi alle 9 am", {"time": "09:00"}],
  ["Visita 20 gennaio 2027, anzi il 21, anzi il 22 alle 10", {"date": "2027-01-22", "time": "10:00"}],
  ["Visita domani alle 10 presso Ospedale San Camillo, ritirare referto in via Verdi 18/3", {"title": "Visita", "location": "Ospedale San Camillo", "extraNotes": "Ritirare referto in via Verdi 18/3"}],
  ["Visita domani alle 10, ospedale San Luca", {"title": "Visita", "location": "Ospedale San Luca", "extraNotes": null}],
  ["Visita domani alle 10 presso Ospedale San Luca, presso Ospedale San Marco", {"location": "Ospedale San Luca / Ospedale San Marco"}],
  ["Devo ritirare referto domani alle 10", {"title": "Ritirare referto", "date": "2026-12-20", "time": "10:00"}],
  // feedback 1.0.12 (versione 1.0.13)
  ["Visita vascolare domani alle 10", {"title": "Visita vascolare", "date": "2026-12-20", "time": "10:00", "extraNotes": null}],
  ["Visita oculare domani alle 10", {"title": "Visita oculare", "date": "2026-12-20", "time": "10:00", "extraNotes": null}],
  ["Visita cardiovascolare domani alle 10", {"title": "Visita cardiovascolare", "date": "2026-12-20", "time": "10:00", "extraNotes": null}],
  ["Ecografia muscolare domani alle 10", {"title": "Ecografia muscolare", "date": "2026-12-20", "time": "10:00", "extraNotes": null}],
  ["Ecografia articolare domani alle 10", {"title": "Ecografia articolare", "date": "2026-12-20", "time": "10:00", "extraNotes": null}],
  ["Risonanza magnetica nucleare domani alle 10", {"title": "Risonanza magnetica nucleare", "date": "2026-12-20", "time": "10:00", "extraNotes": null}],
  ["Visita dal dottor Cesare domani alle 10", {"title": "Visita dal dottor Cesare", "date": "2026-12-20", "time": "10:00", "extraNotes": null}],
  ["Visita domani alle 10 in via Cesare Battisti 12", {"title": "Visita", "time": "10:00", "location": "Via Cesare Battisti 12", "extraNotes": null}],
  ["Visita domani alle 10 in via Cesare Pavese 12", {"title": "Visita", "location": "Via Cesare Pavese 12", "extraNotes": null}],
  ["Visita domani alle 10 in piazza Cesare Beccaria 5", {"title": "Visita", "location": "Piazza Cesare Beccaria 5", "extraNotes": null}],
  ["Visita domani alle 10 in via Cesare Pavese dal dottor Rossi", {"title": "Visita dal dottor Rossi", "location": "Via Cesare Pavese"}],
  ["Ecografia domani alle 10 presso ospedale San Luca dal dottor Cesare", {"title": "Ecografia dal dottor Cesare", "location": "Ospedale San Luca"}],
  ["Visita domani alle 10,30 in via Roma 5", {"time": "10:30", "location": "Via Roma 5", "extraNotes": null}],
  ["Visita domani alle 10,30 presso ospedale San Luca", {"time": "10:30", "location": "Ospedale San Luca", "extraNotes": null}],
  ["Visita domani alle 10,30 con il dottor Rossi", {"title": "Visita con il dottor Rossi", "time": "10:30", "extraNotes": null}],
  ["Visita domani alle 10,30 ricordami un'ora prima", {"time": "10:30", "reminder": "m60", "extraNotes": null}],
  ["Visita domani alle 10,30 portare referti", {"time": "10:30", "extraNotes": "Portare referti"}],
  ["Visita domani alle 10,30 senza promemoria", {"time": "10:30", "reminder": "none", "extraNotes": null}],
  ["Visita domani, dalle dieci", {"date": "2026-12-20", "time": "10:00", "extraNotes": null}],
  ["Visita domani, verso le dieci", {"time": "10:00", "extraNotes": null}],
  ["Visita domani, per le dieci", {"time": "10:00", "extraNotes": null}],
  ["Visita domani alle 8 pm, anzi 9", {"time": "21:00"}],
  ["Visita domani alle 8 am, anzi 9", {"time": "09:00"}],
  ["Visita domani alle 10 presso Ospedale San Luca, ospedale san luca", {"location": "Ospedale San Luca"}],
  // feedback 1.0.13 (versione 1.0.14)
  ["Visita domani alle 10 in via Carlo Alberto Dalla Chiesa 12", {"title": "Visita", "location": "Via Carlo Alberto Dalla Chiesa 12", "extraNotes": null}],
  ["Visita domani alle 10 in via Francesco Dal Pozzo 12", {"title": "Visita", "location": "Via Francesco Dal Pozzo 12", "extraNotes": null}],
  ["Visita domani alle 10 in via Fratelli Dalla Costa 12", {"title": "Visita", "location": "Via Fratelli Dalla Costa 12", "extraNotes": null}],
  ["Visita domani alle 10 presso ospedale San Luca dal dentista", {"title": "Visita dal dentista", "location": "Ospedale San Luca"}],
  ["Visita domani alle 10,20 min di attesa", {"time": "10:00", "extraNotes": "20 min di attesa"}],
  ["Visita domani alle 10,20 secondi di attesa", {"time": "10:00", "extraNotes": "20 secondi di attesa"}],
  ["Visita domani alle 10,20 certificati", {"time": "10:00", "extraNotes": "20 certificati"}],
  ["Visita domani alle 10, 30 presso ospedale San Luca", {"time": "10:30", "location": "Ospedale San Luca", "extraNotes": null}],
  ["Visita domani alle 10, 30 con il dottor Rossi", {"title": "Visita con il dottor Rossi", "time": "10:30", "extraNotes": null}],
  ["Visita domani alle 10 presso Ospedale San Camillo recuperare il referto in via Verdi 18/3", {"title": "Visita", "location": "Ospedale San Camillo", "extraNotes": "Recuperare il referto in via Verdi 18/3"}],
  ["Visita domani alle 10, depositare il referto in via Verdi 18/3", {"title": "Visita", "location": null, "extraNotes": "Depositare il referto in via Verdi 18/3"}],
  ["Visita domani alle 8 pm, anzi 9am", {"time": "09:00"}],
  ["Visita domani alle 8 am, anzi 21:30", {"time": "21:30"}],
  ["Visita domani, alle xx", {"date": "2026-12-20", "time": null}]
];
for (const [frase, atteso] of SEMANTICA) {
  test('semantica: ' + frase, () => {
    const r = parse(frase);
    const got = { title: r.title, date: r.date, time: r.time, location: r.location, reminder: r.reminder, extraNotes: r.extraNotes || null };
    for (const k of Object.keys(atteso)) assert.deepEqual(got[k], atteso[k], `${k} per «${frase}»`);
  });
}

test('decisioni che richiedono conferma (1.0.10)', () => {
  assert.equal(parse('Visita domani alle 10 senza promemoria avvisami').reminderMustChoose, true);
  assert.equal(parse('Visita domani alle 10, ricordami alle 7:123').reminderMustChoose, true);
  assert.equal(parse('Visita domani alle 10, ricordami alle 7 pm').reminderAt, '19:00');
  assert.equal(parse('Visita domani alle 10 e il 21').multiple, true);
  assert.equal(parse('Visita domani alle 10, anzi in via Roma 3').multiple, true, 'autocorrezione non chiara → conferma');
  assert.ok(!parse('Visita domani alle 10 in via Roma 14/2, portare referto ritirato in via Verdi 18/3').multipleAddress, 'indirizzo della nota resta nella nota');
  assert.ok(parse('Visita domani alle 10, anzi 11').notes.some(n => /corretto/.test(n)));
});

test('conferme richieste (1.0.11)', () => {
  for (const f of ['Visita il 20 gennaio 2027, anzi il 21 alle 10', 'Visita domani alle 8 di sera, anzi 9', 'Visita domani alle 10, anzi 11'])
    assert.equal(parse(f).multiple, true, f + ': un\'autocorrezione si conferma sempre');
  assert.equal(parse('Visita domani alle 10, avvisami alle 8:30:90').reminderMustChoose, true);
  assert.equal(parse('Visita domani alle 10, avvisami alle 8:30:90').reminderAt, null);
  assert.match(parse('Visita domani alle 10, 20 minuti dopo').notes.join(' '), /Non ho interpretato/);
  const r = parse('Visita domani alle 10, portare impegnativa in via Roma 14/2');
  assert.equal(r.noteAddress, 'Via Roma 14/2', 'indirizzo della nota solo proposto');
  assert.equal(parse('Visita domani alle 10 presso Ospedale San Camillo, portare referto ritirato in via Verdi 18/3').noteAddress, undefined, 'luogo già indicato: nessuna proposta');
});

test('conferme richieste (1.0.12)', () => {
  const ed = parse('Visita domani, dalle 10');
  assert.equal(ed.time, '10:00');
  for (const f of ['Visita domani alle 10, 30', 'Visita domani alle 10, 30 di sera']) assert.equal(parse(f).multiple, true, f + ': virgola ambigua → conferma');
  assert.equal(parse('Visita domani alle 10 presso Ospedale San Luca, presso Ospedale San Marco').multipleAddress, true, 'più strutture → conferma');
  const r = parse('Visita domani, alle 10 e mezzo e tre quarti');
  assert.equal(r.multiple, true, 'orario contraddittorio: conferma obbligatoria (non basta un orario qualsiasi)');
});

/* ---------- 1.0.12: INVARIANZA rispetto alla punteggiatura ----------
   La stessa frase deve avere lo stesso significato con o senza virgole, con o senza spazi dopo la virgola, in
   maiuscolo o minuscolo, con apostrofi tipografici, con «;» o «e» al posto della virgola. Se una variante diventa
   davvero ambigua, l'app deve chiedere conferma (più date/indirizzi, orari da scegliere, promemoria da scegliere). */
const INV_BASE = [
 "Visita domani alle 10, via Roma 14/2, ricordami un'ora prima, portare impegnativa",
 "Visita domani alle 10, portare impegnativa, 20 euro",
 "Visita domani alle 10, 20 minuti a piedi",
 "Visita domani alle 10, stanza 12, piano 2",
 "Visita domani alle 10, ospedale San Luca, mezz'ora prima",
 "Prelievo dopodomani alle 8, digiuno da mezzanotte, ricordamelo la sera prima",
 "Dentista martedì alle 15, via Garibaldi 3, portare radiografie",
 "Visita domani alle 10, codice prenotazione 12345, ticket 36,15 euro",
 "Visita domani, dalle 10, ambulatorio 3",
 "Visita domani alle 10, senza promemoria, chiamare la segreteria",
 "Visita domani alle 10 presso Ospedale San Camillo, ritirare referto in via Verdi 18/3",
 "Ecografia il 12 gennaio alle 9.15, ospedale San Luca, piano 2, stanza 14",
 "Visita domani alle 10, 30 documenti",
 "Fisioterapia lunedì alle 18, ricordami mezz'ora prima, portare asciugamano",
 "Visita domani, dalle 10, portare referti",
 "Visita domani, h 10, stanza 4",
 "Visita domani, verso le 10, avvisami il giorno prima",
 "Visita domani alle 10, 30 minuti di preparazione, ricordami un'ora prima",
 "Visita domani alle 10, portare impegnativa in via Roma 14/2",
 "Visita domani alle 10, ricordami un'ora prima, chiamare la segreteria",
 "Visita domani alle 10, presso Ospedale San Luca, presso Ospedale San Marco",
 "Analisi del sangue domani alle 8, via la Spezia 14/2, non mangiare dalle 22",
 "Cardiologo venerdì alle 11, CUP 12/4, 2 ore di attesa",
 "Visita il 20 gennaio 2027, anzi il 21, alle 10",
];
const INV_T = {
  'senza virgole': f => f.replace(/,(?!\d)/g, ''),
  'virgole senza spazio': f => f.replace(/, /g, ','),
  'spazi doppi': f => f.replace(/ /g, '  '),
  'minuscolo': f => f.toLowerCase(),
  'maiuscolo': f => f.toUpperCase(),
  'apostrofo tipografico': f => f.replace(/'/g, '’'),
  'punto e virgola': f => f.replace(/, /g, '; '),
  '«e» invece della virgola': f => f.replace(/, (?=[a-zà-ÿ])/gi, ' e '),
};
const INV_REL = {
  time: r => r.timeCandidates.length || r.timeInvalid || r.multiple,
  date: r => (r.dateCandidates || []).length || r.dateInvalid || r.multiple,
  reminder: r => r.reminderMustChoose,
  location: r => r.multipleAddress || r.multiple || r.noteAddress,
  title: r => (r.unparsed || []).length || r.multiple,
  notes: r => (r.unparsed || []).length || r.multiple || r.noteAddress,
};
test('invarianza: punteggiatura, spazi, maiuscole, apostrofi e congiunzioni', () => {
  const norm = x => (x || '').toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9à-ÿ']+/g, ' ').trim();
  const key = r => ({ date: r.date, time: r.time, reminder: r.reminder, title: norm(r.title), location: norm(r.location), notes: norm(r.extraNotes) });
  let n = 0;
  for (const b of INV_BASE) {
    const k0 = key(parse(b));
    for (const [name, fn] of Object.entries(INV_T)) {
      const v = fn(b), r = parse(v), k = key(r);
      const diff = Object.keys(k0).filter(x => JSON.stringify(k[x]) !== JSON.stringify(k0[x]));
      // 1.0.13: la conferma deve riguardare il campo cambiato (non basta una conferma qualsiasi)
      const bad = diff.filter(d => !INV_REL[d](r));
      assert.ok(!bad.length, `[${name}] «${v}»: ` + bad.map(d => d + ' ' + JSON.stringify(k0[d]) + ' → ' + JSON.stringify(k[d])).join(', '));
      n++;
    }
  }
  assert.ok(n >= 190);
});

/* ---------- 1.0.13: DIZIONARIO DI FRASI MEDICHE ----------
   Esami e aggettivi specialistici (vascolare, oculare, nucleare… finiscono in -are/-ere come i verbi), medici con nomi
   propri (Cesare), vie con nomi propri, orari con la virgola seguiti da un luogo: ogni combinazione, in tre ordini,
   deve dare esattamente titolo, data, ora e luogo, senza conferme inutili. */
const MED_ESAMI = ['Visita vascolare', 'Visita oculare', 'Visita cardiovascolare', 'Ecografia muscolare', 'Ecografia articolare', 'Risonanza magnetica nucleare', 'Visita endocrinologica', 'Ecografia tiroidea', 'Visita cardiologica', 'Elettromiografia', 'Visita oculistica', 'Ecocolordoppler vascolare', 'Visita fisiatrica', 'Scintigrafia ossea', 'Visita dermatologica', 'Esame audiometrico'];
const MED_DOTT = ['', ' dal dottor Cesare', ' con il dottor Rossi', ' dalla dottoressa Bianchi', ' dal dott. Amedeo'];
const MED_LUOGHI = [['', null], [' in via Cesare Battisti 12', 'Via Cesare Battisti 12'], [' in via Cesare Pavese 12', 'Via Cesare Pavese 12'], [' in piazza Cesare Beccaria 5', 'Piazza Cesare Beccaria 5'], [' in via Dante Alighieri 10', 'Via Dante Alighieri 10'], [' in corso Vittorio Emanuele 112', 'Corso Vittorio Emanuele 112'], [' in viale delle Milizie 22', 'Viale delle Milizie 22'], [' presso ospedale San Luca', 'Ospedale San Luca']];
const MED_ORE = [[' domani alle 10', '2026-12-20', '10:00'], [' domani alle 10,30', '2026-12-20', '10:30'], [' il 12 gennaio alle 9.15', '2027-01-12', '09:15'], [' lunedì alle 15', '2026-12-21', '15:00']];
test('dizionario medico: esami × medici × vie × orari (7680 frasi)', () => {
  const errs = []; let n = 0;
  for (const e of MED_ESAMI) for (const d of MED_DOTT) for (const [l, loc] of MED_LUOGHI) for (const [o, date, time] of MED_ORE) {
    for (const f of [e + d + o + l, e + o + l + d, e + o + (l ? ',' + l : '') + (d ? ',' + d : '')]) {
      n++; const r = parse(f);
      const who = d.trim().split(' ').pop().toLowerCase();
      const ok = r.date === date && r.time === time && (loc === null ? !r.location : (r.location || '').toLowerCase() === loc.toLowerCase())
        && r.title.toLowerCase().startsWith(e.toLowerCase()) && (!d || r.title.toLowerCase().includes(who))
        && !r.extraNotes && !r.multiple && !r.multipleAddress;
      if (!ok) errs.push(f + ' → ' + JSON.stringify({ title: r.title, date: r.date, time: r.time, location: r.location, notes: r.extraNotes, multiple: r.multiple }));
    }
  }
  assert.equal(n, 7680);
  assert.deepEqual(errs.slice(0, 10), []);
});

test('conferme richieste (1.0.13)', () => {
  // orari e date in lettere non capiti: mai il valore precedente in silenzio
  assert.equal(parse('Visita domani, verso le ventisei').timeInvalid, true);
  assert.equal(parse('Visita domani alle quaranta').timeInvalid, true);
  assert.equal(parse('Visita il trentadue dicembre alle 10').dateInvalid, true);
  // AM/PM ereditato, ma l'autocorrezione si conferma sempre
  assert.equal(parse('Visita domani alle 8 pm, anzi 9').multiple, true);
  // strutture identiche scritte in modo diverso: nessun falso conflitto
  assert.ok(!parse('Visita domani alle 10 presso Ospedale San Luca, ospedale san luca').multipleAddress);
  assert.equal(parse('Visita domani alle 10 presso Ospedale San Luca, presso Ospedale San Marco').multipleAddress, true);
  // la virgola diventa quantità solo davanti a un'unità o a un oggetto contabile
  const q = parse('Visita domani alle 10,30 documenti');
  assert.equal(q.time, '10:00'); assert.equal(q.extraNotes, '30 documenti');
  // estratto dell'autocorrezione non tagliato a metà parola
  assert.match(parse('Visita il 12 gennaio, anzi dopodomenica alle 10').notes.join(' '), /alle 10»/);
});

test('conferme richieste (1.0.14)', () => {
  // quantità sconosciuta dopo la virgola: niente orario cambiato in silenzio, numero conservato, conferma
  for (const w of ['certificati', 'fotografie', 'confezioni']) {
    const r = parse('Visita domani alle 10,20 ' + w);
    assert.equal(r.multiple, true, w); assert.equal(r.extraNotes, '20 ' + w);
  }
  // con lo spazio dopo la virgola: stesso significato, ma con conferma
  for (const f of ['Visita domani alle 10, 30 presso ospedale San Luca', 'Visita domani alle 10, 30 con il dottor Rossi']) assert.equal(parse(f).multiple, true, f);
  assert.ok(!parse('Visita domani alle 10,30 presso ospedale San Luca').multiple, 'senza spazio: nessuna conferma inutile');
  // istruzione non riconosciuta: resta da verificare, l'indirizzo è solo proposto
  const u = parse('Visita domani alle 10, depositare il referto in via Verdi 18/3');
  assert.ok(u.unparsed); assert.equal(u.noteAddress, 'Via Verdi 18/3');
  // orario citato ma non interpretabile: l'orario precedente viene tolto
  assert.equal(parse('Visita domani, alle xx').timeInvalid, true);
  assert.equal(parse('Visita domani alle xx').timeInvalid, true);
  assert.equal(parse('Visita domani, verso le boh').timeInvalid, true);
  assert.ok(!parse('Visita domani alle Molinette alle 10').timeInvalid, '«alle Molinette» è un luogo');
  // autocorrezioni: ogni orario esplicito vale da solo, la conferma resta
  assert.equal(parse('Visita domani alle 8 am, anzi 21:30').timeInvalid, false);
  assert.equal(parse('Visita domani alle 8 pm, anzi 9am').multiple, true);
});

/* ---------- 1.0.14: PAROLE ESTRANEE AGLI ELENCHI DEL PARSER ----------
   Non solo «riconosce bene ciò che conosce», ma «è prudente con ciò che non conosce»: quantità, verbi, esami,
   reparti e persone che non compaiono in nessun elenco interno non devono finire in un campo sbagliato in silenzio. */
test('parole sconosciute: nessuna assegnazione sicura a un campo sbagliato', () => {
  const errs = [];
  for (const w of ['certificati', 'fotografie', 'confezioni', 'bollini', 'moduli', 'tesserini', 'scatole', 'etichette', 'buste', 'cartelle'])
    for (const sp of [',', ', ']) {
      const f = 'Visita domani alle 10' + sp + '20 ' + w, r = parse(f);
      if (!(r.time === '10:00' && r.multiple && (r.extraNotes || '').includes('20 ' + w))) errs.push(f + ' → ' + JSON.stringify({ time: r.time, notes: r.extraNotes, multiple: r.multiple }));
    }
  for (const v of ['recuperare', 'depositare', 'riconsegnare', 'sbrigare', 'sistemare', 'vidimare', 'timbrare', 'ricopiare', 'smaltire', 'rinnovare'])
    for (const pre of ['Visita domani alle 10 presso Ospedale San Camillo ', 'Visita domani alle 10 ', 'Visita domani alle 10, ', 'Visita domani alle 10 presso Ospedale San Camillo, ']) {
      const f = pre + v + ' il referto in via Verdi 18/3', r = parse(f);
      if (!(r.time === '10:00' && r.title === 'Visita' && !/verdi/i.test(r.location || '') && /verdi 18\/3/i.test(r.extraNotes || '') && r.unparsed)) errs.push(f + ' → ' + JSON.stringify({ title: r.title, location: r.location, notes: r.extraNotes }));
    }
  for (const t of ['Agopuntura', 'Capillaroscopia', 'Baropodometria', 'Mesoterapia', 'Ossigenoterapia'])
    for (const x of ["con l'ostetrica Bianchi", 'zona B', 'cartellina blu', 'padiglione Fermi', 'sportello giallo'])
      for (const f of [t + ' domani alle 10 ' + x, t + ' domani alle 10, ' + x, t + ' ' + x + ' domani alle 10']) {
        const r = parse(f), all = [r.title, r.location, r.extraNotes].join(' ').toLowerCase();
        const lost = (t + ' ' + x).toLowerCase().replace(/'/g, ' ').split(/\s+/).filter(w => w.length > 2 && !all.includes(w));
        if (r.date !== '2026-12-20' || r.time !== '10:00' || lost.length) errs.push(f + ' → ' + JSON.stringify({ title: r.title, date: r.date, time: r.time, lost }));
      }
  assert.deepEqual(errs.slice(0, 10), []);
});

/* ---------- 1.0.17: ARRIVO ANTICIPATO, NOMI DI LUOGHI, DURATE COMPOSTE ---------- */
test('1.0.17: arrivare in anticipo è un\'istruzione (nota intera), non un promemoria', () => {
  for (const v of ['Presentarsi', 'presentarsi', 'arrivare', 'essere lì', 'recarsi in accettazione', 'devo presentarmi', 'si prega di presentarsi'])
    for (const d of ['30 minuti prima', "un'ora prima", 'mezz\'ora prima', 'trenta minuti prima', '2 ore e 30 minuti prima', 'con 15 minuti di anticipo'])
      for (const sep of [', ', ' ']) {
        const f = 'Visita domani alle 10' + sep + v + ' ' + d, r = parse(f);
        assert.deepEqual([r.reminder, r.reminderAsked, r.time, r.date, r.title, r.extraNotes], [null, false, '10:00', '2026-12-20', 'Visita', v[0].toUpperCase() + v.slice(1) + ' ' + d], f);
      }
  let r = parse('Visita domani alle 10, presentarsi 30 minuti prima e ricordami 2 ore prima');
  assert.deepEqual([r.reminder, r.extraNotes], ['m120', 'Presentarsi 30 minuti prima']);
  r = parse('Presentarsi 30 minuti prima della visita domani alle 10');
  assert.deepEqual([r.title, r.time, r.reminder, r.extraNotes], ['Visita', '10:00', null, 'Presentarsi 30 minuti prima']);
  r = parse('Visita domani alle 10, presentarsi 30 minuti prima con impegnativa e tessera sanitaria');
  assert.equal(r.extraNotes, 'Presentarsi 30 minuti prima con impegnativa e tessera sanitaria');
  r = parse('Visita domani alle 10 presentarsi 30 minuti prima in via Roma 14/2');
  assert.deepEqual([r.location, r.extraNotes], ['Via Roma 14/2', 'Presentarsi 30 minuti prima']);
  // il promemoria vero resta un promemoria
  assert.equal(parse('Visita domani alle 10, 30 minuti prima').reminder, 'm30');
  // «ricordami di presentarmi 30 minuti prima»: il promemoria è chiesto, ma quando va scelto
  r = parse('Visita domani alle 10, ricordami di presentarmi 30 minuti prima');
  assert.deepEqual([r.reminder, r.reminderAsked, r.extraNotes], [null, true, 'Presentarmi 30 minuti prima']);
});
test('1.0.17: una parola di tempo nel nome del luogo non cambia data e ora', () => {
  assert.deepEqual((r => [r.time, r.date, r.location])(parse('Visita alle 8 presso il Centro Sera')), ['08:00', null, 'Centro Sera']);
  for (const l of ['Centro Sera', 'Clinica Mattina', 'Ospedale Notte', 'Studio Lunedì', 'Centro Domani', 'Centro Medico Sera', 'Centro Mezzogiorno', 'Ristorante La Sera', 'Centro Venerdì Santo', 'Centro 25 Aprile', 'Centro Sera Bianchi'])
    for (const f of ['Visita domani alle 8 presso il ' + l, 'Visita domani alle 8 presso ' + l, 'Visita presso ' + l + ' domani alle 8', 'Visita domani alle 8 presso ' + l + ', ricordami un\'ora prima']) {
      const r = parse(f);
      assert.deepEqual([r.time, r.date, r.location, r.title, !!r.multiple], ['08:00', '2026-12-20', l, 'Visita', false], f);
    }
  assert.equal(parse('Visita domani alle 8 in via della Notte 3').location, 'Via della Notte 3');
  // le vere indicazioni di tempo dopo un luogo valgono ancora
  for (const [f, date, time] of [
    ['Visita alle 8 presso il Centro Rossi domani sera', '2026-12-20', '20:00'],
    ['Visita domani alle 8 presso il Centro Sera di sera', '2026-12-20', '20:00'],
    ['Visita presso il Centro medico lunedì alle 8', '2026-12-21', '08:00'],
    ['Visita presso il Centro Medico Lunedì alle 8', '2026-12-21', '08:00'],
    ['Visita alla clinica domani alle 8', '2026-12-20', '08:00'],
    ['Cena a casa domani sera alle 8', '2026-12-20', '20:00']]) {
    const r = parse(f); assert.deepEqual([r.date, r.time], [date, time], f);
  }
  // dettato tutto in minuscolo: il nome resta, ma serve la conferma
  const r = parse('visita domani alle 8 presso il centro sera');
  assert.deepEqual([r.time, r.location, r.multiple], ['08:00', 'Centro sera', true]);
  assert.ok(!JSON.stringify(parse('Visita domani alle 8 presso il Centro Sera')).includes('ÿ'));
});
test('1.0.17: promemoria con durate composte', () => {
  for (const [d, min] of [['2 ore e 30 minuti', 150], ['due ore e trenta minuti', 150], ['2 ore 30 minuti', 150], ['2h e 30 min', 150], ['2 ore e mezza', 150], ['2,5 ore', 150],
    ["un'ora e mezza", 90], ["un'ora e un quarto", 75], ['1 ora e 15', 75], ['1 giorno e 2 ore', 1560], ['1 giorno, 2 ore e 30 minuti', 1590], ['una settimana e 2 giorni', 12960]])
    for (const f of ['Visita domani alle 10, ricordami ' + d + ' prima', 'Visita domani alle 10 ricordami ' + d + ' prima', 'Ricordami ' + d + ' prima la visita domani alle 10']) {
      const r = parse(f); assert.deepEqual([r.reminder, r.time, r.title, r.extraNotes], ['m' + min, '10:00', 'Visita', undefined], f);
    }
  assert.equal(P.reminderLabel('m150'), '2 ore e 30 minuti prima');
  assert.equal(P.reminderLabel('m1590'), '1 giorno, 2 ore e 30 minuti prima');
  assert.equal(P.reminderTime({ date: '2026-12-20', time: '10:00', reminder: 'm150' }), new Date(2026, 11, 20, 7, 30).getTime());
  // due richieste distinte restano due; una durata della visita non è un promemoria
  assert.match(parse('Visita domani alle 10, ricordami 2 ore prima e 30 minuti prima').notes.join(), /un solo promemoria/);
  assert.equal(parse('Visita domani alle 10 durata 2 ore, 30 minuti prima').reminder, 'm30');
  assert.match(parse('Visita domani alle 10, ricordami 400 giorni e 2 ore prima').notes.join(), /«400 giorni e 2 ore prima» può essere al massimo/);
});

/* ---------- 1.0.18: ISTRUZIONI DI PREPARAZIONE CON UNA DURATA ---------- */
test('1.0.18: «non mangiare 2 ore prima» è un\'istruzione (nota intera), non un promemoria', () => {
  for (const v of ['non mangiare 2 ore prima', 'non mangiare e non bere 2 ore e 30 minuti prima', 'non mangiare né bere nelle 6 ore prima', "non mangiare per almeno 8 ore prima dell'esame", 'non mangiare dalla sera prima',
    'non devi mangiare 3 ore prima', 'non bere alcolici 2 giorni prima', 'digiuno 2 ore prima', 'a digiuno da 8 ore prima', "bere un litro d'acqua un'ora prima", 'prendere la compressa 2 ore prima', "sospendere l'anticoagulante 5 giorni prima"])
    for (const sep of [', ', ' ']) {
      const nota = v[0].toUpperCase() + v.slice(1);
      let r = parse('Prelievo domani alle 10' + sep + v);
      assert.deepEqual([r.reminder, r.reminderAsked, r.time, r.title, r.extraNotes], [null, false, '10:00', 'Prelievo', nota], v);
      r = parse('Prelievo domani alle 10' + sep + v + ' e ricordami il giorno prima');
      assert.deepEqual([r.reminder, r.time, r.title, r.extraNotes], ['m1440', '10:00', 'Prelievo', nota], v);
    }
  // «digiuno 2 ore prima» può essere frainteso: si dice che non è un promemoria
  assert.match(parse('Prelievo domani alle 10, digiuno 2 ore prima').notes.join(), /non come promemoria/);
  // separato da una virgola o chiesto apposta, il promemoria resta un promemoria
  assert.equal(parse("Prelievo domani alle 10, a digiuno, un'ora prima").reminder, 'm60');
  assert.equal(parse('Prelievo domani alle 10, non mangiare, ricordami 2 ore prima').reminder, 'm120');
});

/* ---------- 1.0.19: ORE CON LA VIRGOLA E CAMBIO DELL'ORA ---------- */
test('1.0.19: «1,25 ore prima» = 75 minuti, non 25 ore', () => {
  for (const [d, code] of [['1,25 ore', 'm75'], ['1.25 ore', 'm75'], ['0,5 ore', 'm30'], ['1,5 ore', 'm90'], ['2,75 ore', 'm165'], ['due virgola cinque ore', 'm150'], ['1 virgola 25 ore', 'm75'], ['1,25 ore e 10 minuti', 'm85'], ['1,5 giorni', 'm2160']])
    for (const f of ['Visita domani alle 10, ricordami ' + d + ' prima', 'Visita domani alle 10 ricordami ' + d + ' prima', 'Visita domani alle 10, ' + d + ' prima', 'Ricordami ' + d + ' prima la visita domani alle 10']) {
      const r = parse(f); assert.deepEqual([r.reminder, r.time, r.title, r.extraNotes], [code, '10:00', 'Visita', undefined], f);
    }
  for (const i of ['presentarsi', 'non mangiare']) {
    const r = parse('Visita domani alle 10, ' + i + ' 1,5 ore prima');
    assert.deepEqual([r.reminder, r.extraNotes], [null, i[0].toUpperCase() + i.slice(1) + ' 1,5 ore prima']);
  }
  assert.equal(parse('Visita domani alle 10, durata 1,25 ore').extraNotes, 'Durata 1,25 ore');
  // dopo «alle» la virgola separa l'orario dal promemoria
  assert.deepEqual((r => [r.time, r.reminder])(parse('Visita domani alle 8,2 ore prima')), ['08:00', 'm120']);
  assert.deepEqual((r => [r.time, r.reminder])(parse('Visita domani alle 10,30 minuti prima')), ['10:00', 'm30']);
});
test('1.0.19: al cambio dell\'ora le ore sono effettive, i giorni di calendario', () => {
  const rem = q => { const r = parse('Visita alle 10, ricordami ' + q + ' prima'); return r.reminder; };
  const at = (date, q) => P.reminderTime({ date, time: '10:00', reminder: rem(q) });
  for (const [date, prev] of [['2027-03-28', 27], ['2027-10-31', 30]]) {
    const [, m, d] = date.split('-').map(Number), start = new Date(2027, m - 1, d, 10).getTime();
    for (const h of [2, 12, 23, 24, 25, 36, 48]) assert.equal((start - at(date, h + ' ore')) / 3600e3, h, date + ' ' + h + ' ore');
    assert.equal((start - at(date, '1440 minuti')) / 3600e3, 24);
    assert.equal(at(date, '1 giorno'), new Date(2027, m - 1, prev, 10).getTime(), 'stessa ora del giorno prima');
    assert.equal(at(date, '1 giorno e 2 ore'), new Date(2027, m - 1, prev, 8).getTime());
  }
  assert.deepEqual(['h1440', 'h2190', 'm1440', 'm2880'].map(P.reminderLabel), ['24 ore prima', '36 ore e 30 minuti prima', 'Il giorno prima, stessa ora', '2 giorni prima']);
  assert.match(parse('Visita alle 10, ricordami 9000 ore prima').notes.join(), /al massimo un anno/);
});

/* ---------- 1.0.20: GIORNI CON LA VIRGOLA PIÙ ORE, GIORNI PIÙ 24 ORE O PIÙ ---------- */
test('1.0.20: giorni (anche con la virgola) sommati alle ore', () => {
  for (const [d, code, label] of [['1,5 giorni e 2 ore', 'm2280', '1 giorno e 14 ore prima'], ['1 giorno e 1,5 ore', 'm1530', '1 giorno, 1 ora e 30 minuti prima'], ['un giorno e mezzo', 'm2160', '1 giorno e 12 ore prima'],
    ['1 giorno e 24 ore', 'm1440h1440', '1 giorno e 24 ore prima'], ['2 giorni e 30 ore e 15 minuti', 'm2880h1815', '2 giorni, 30 ore e 15 minuti prima']])
    for (const f of ['Visita domani alle 10, ricordami ' + d + ' prima', 'Visita domani alle 10 ricordami ' + d + ' prima', 'Ricordami ' + d + ' prima la visita domani alle 10']) {
      const r = parse(f); assert.deepEqual([r.reminder, P.reminderLabel(r.reminder), r.time, r.title, r.extraNotes], [code, label, '10:00', 'Visita', undefined], f);
    }
  assert.match(parse('Visita domani alle 10, ricordami 365 giorni e 30 ore prima').notes.join(), /al massimo un anno/);
  for (const bad of ['m', 'h', 'h60m60', 'm1440h', 'm12345678', 'x']) assert.equal(P.reminderParts(bad), null, bad);
});
test('1.0.20: «1 giorno e 24 ore prima» al cambio dell\'ora: un giorno di calendario, poi 24 ore effettive', () => {
  const at = (date, reminder) => P.reminderTime({ date, time: '10:00', reminder });
  // il cambio dell'ora cade nelle 24 ore effettive: un'ora di differenza rispetto a «2 giorni prima»
  assert.equal(at('2027-03-29', 'm1440h1440'), new Date(2027, 2, 27, 9).getTime());
  assert.equal(at('2027-11-01', 'm1440h1440'), new Date(2027, 9, 30, 11).getTime());
  assert.equal(at('2027-03-29', 'm2880'), new Date(2027, 2, 27, 10).getTime());
  // il cambio cade nel giorno di calendario: stessa ora
  assert.equal(at('2027-03-28', 'm1440h1440'), new Date(2027, 2, 26, 10).getTime());
  assert.equal(at('2027-06-15', 'm1440h1440'), at('2027-06-15', 'm2880'));
});
