/* Agenda – interpretazione di frasi in italiano (scritte o dettate).
   Nessun servizio esterno: tutto gira nel browser. */
(function (root) {
  'use strict';

  const MESI = ['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'];
  const MESI_BREVI = ['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'];
  const GIORNI = ['domenica','lunedì','martedì','mercoledì','giovedì','venerdì','sabato'];
  const NUM = { un:1, uno:1, una:1, due:2, tre:3, quattro:4, cinque:5, sei:6, sette:7, otto:8, nove:9, dieci:10, undici:11, dodici:12, quindici:15, venti:20, trenta:30, quaranta:40, quarantacinque:45 };

  /* Numeri in lettere da 1 a 59 ("venti", "ventitré", "trentuno"...) per date e orari dettati */
  const UNITA = ['', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove', 'dieci', 'undici', 'dodici', 'tredici', 'quattordici', 'quindici', 'sedici', 'diciassette', 'diciotto', 'diciannove'];
  const DECINE = { venti: 20, trenta: 30, quaranta: 40, cinquanta: 50 };
  const WORDNUM = {};
  UNITA.forEach((w, i) => { if (i) WORDNUM[w] = i; });
  WORDNUM.una = 1; WORDNUM.un = 1;
  for (const [t, v] of Object.entries(DECINE)) {
    WORDNUM[t] = v;
    for (let u = 1; u <= 9; u++) {
      const uw = UNITA[u];
      const base = (u === 1 || u === 8) ? t.slice(0, -1) : t; // ventuno, ventotto
      WORDNUM[base + uw] = v + u;
      if (u === 3) WORDNUM[base + 'tré'] = v + u;
    }
  }
  const WORDS_RE = Object.keys(WORDNUM).sort((a, b) => b.length - a.length).join('|');
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const addDays = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; };
  const fromYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const toNum = w => { if (w == null) return NaN; w = String(w).toLowerCase().replace(/[’']/g, ''); return /^\d+$/.test(w) ? +w : (NUM[w] ?? WORDNUM[w] ?? NaN); };
  const isoDow = d => (d.getDay() + 6) % 7; // lunedì = 0

  function isValidYmd(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    const x = new Date(y, m - 1, d);
    return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === d;
  }
  /* l'orario esiste davvero in quel giorno? (no alle 02:30 del giorno del passaggio all'ora legale) */
  function timeExists(date, time) {
    const [y, m, d] = date.split('-').map(Number), [h, mi] = time.split(':').map(Number);
    const x = new Date(y, m - 1, d, h, mi);
    return x.getHours() === h && x.getMinutes() === mi;
  }
  /* l'orario capita due volte (ritorno all'ora solare, es. 02:30 dell'ultima domenica di ottobre)? */
  function timeAmbiguous(date, time) {
    const [y, m, d] = date.split('-').map(Number), [h, mi] = time.split(':').map(Number);
    const x = new Date(y, m - 1, d, h, mi), later = new Date(x.getTime() + 3600e3);
    return later.getHours() === h && later.getMinutes() === mi && later.getDate() === d;
  }
  const isValidTime = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  function fmtLong(s) {
    if (!s) return '';
    const d = fromYmd(s);
    return GIORNI[d.getDay()] + ' ' + d.getDate() + ' ' + MESI[d.getMonth()] + ' ' + d.getFullYear();
  }
  function fmtShort(s) {
    const d = fromYmd(s);
    return GIORNI[d.getDay()].slice(0, 3) + ' ' + d.getDate() + ' ' + MESI_BREVI[d.getMonth()];
  }

  const WD = '(lunedì|lunedi|martedì|martedi|mercoledì|mercoledi|giovedì|giovedi|venerdì|venerdi|sabato|domenica)';
  const E = '(?![\\wÀ-ÿ])'; // fine parola che funziona anche dopo lettere accentate
  const wdIndex = w => GIORNI.findIndex(g => g.replace('ì', 'i') === w.toLowerCase().replace('ì', 'i'));
  const MESE_RE = '(' + MESI.join('|') + '|' + MESI_BREVI.join('|') + ')\\.?';
  const meseIndex = w => { w = w.toLowerCase().replace('.', ''); const i = MESI.indexOf(w); return i >= 0 ? i : MESI_BREVI.indexOf(w); };
  const NUMW = '(\\d+|' + WORDS_RE + ')'; // anche «ventitré giorni prima»

  const REMINDER_OPTIONS = [
    { code: 'none', label: 'Nessun promemoria' },
    { code: 'm0', label: "All'ora dell'appuntamento" },
    { code: 'm15', label: '15 minuti prima' },
    { code: 'm30', label: '30 minuti prima' },
    { code: 'm60', label: "1 ora prima" },
    { code: 'm120', label: '2 ore prima' },
    { code: 'morning', label: 'La mattina stessa (8:00)' },
    { code: 'eve', label: 'La sera prima (20:00)' },
    { code: 'm1440', label: 'Il giorno prima, stessa ora' },
    { code: 'm2880', label: '2 giorni prima' },
    { code: 'm10080', label: 'Una settimana prima' }
  ];
  const MAX_REMINDER_MIN = 366 * 1440; // un anno: limite comune a frase, scheda e ripristino
  function reminderLabel(code) {
    const o = REMINDER_OPTIONS.find(o => o.code === code);
    if (o) return o.label;
    const c = reminderParts(code);
    if (!c) return '';
    const part = (v, one, many) => v ? [v + ' ' + (v === 1 ? one : many)] : [];
    const parts = [...part(c.days, 'giorno', 'giorni'), ...part(Math.floor(c.exact / 60), 'ora', 'ore'), ...part(c.exact % 60, 'minuto', 'minuti')];
    return (parts.length > 1 ? parts.slice(0, -1).join(', ') + ' e ' : '') + parts[parts.length - 1] + ' prima';
  }
  /* Codici del promemoria. Un anticipo ha due parti: giorni di CALENDARIO (stessa ora) e minuti EFFETTIVI; la
     differenza conta solo quando cambia l'ora. reminderParts è l'unico punto che li interpreta:
       m150        2 ore e 30 minuti            (sotto le 24 ore: minuti effettivi)
       m1440       1 giorno, stessa ora         m1560 = 1 giorno e 2 ore
       h1440       24 ore effettive
       m1440h1440  1 giorno di calendario più 24 ore effettive */
  function reminderParts(code) {
    const m = /^(?:m(\d{1,6})(?:h(\d{1,6}))?|h(\d{1,6}))$/.exec(code || '');
    if (!m) return null;
    const cal = +(m[1] || 0), exact = +(m[2] || m[3] || 0);
    return { days: Math.floor(cal / 1440), exact: cal % 1440 + exact, total: cal + exact };
  }
  function reminderCode(days, exact) {
    if (!days) return (exact >= 1440 ? 'h' : 'm') + exact;
    return exact < 1440 ? 'm' + (days * 1440 + exact) : 'm' + days * 1440 + 'h' + exact;
  }
  /* Momento in cui scatta il promemoria (ms) – null se nessuno */
  function reminderTime(appt) {
    const code = appt.reminder;
    if (!code || code === 'none' || !appt.date) return null;
    const base = fromYmd(appt.date);
    const [h, mi] = (appt.time || '09:00').split(':').map(Number);
    const start = new Date(base.getFullYear(), base.getMonth(), base.getDate(), h, mi);
    if (code === 'eve') { const d = addDays(base, -1); d.setHours(20, 0, 0, 0); return d.getTime(); }
    if (code === 'morning') { const d = new Date(base); d.setHours(8, 0, 0, 0); return Math.min(d.getTime(), start.getTime()); }
    const c = reminderParts(code);
    if (!c) return null;
    // prima i giorni di calendario ("il giorno prima, stessa ora", anche a cavallo del cambio d'ora), poi il tempo effettivo
    return new Date(base.getFullYear(), base.getMonth(), base.getDate() - c.days, h, mi).getTime() - c.exact * 60000;
  }

  function parseCore(text, now, opts) {
    opts = opts || {};
    now = now || new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const r = {
      title: null, date: null, dateCandidates: [], time: null, timeCandidates: [],
      location: null, reminder: null, reminderAsked: false, kind: null, dateInvalid: false, timeInvalid: false, remReq: [],
      found: [], notes: []
    };
    if (!text || !text.trim()) return r;
    let s = ' ' + text.replace(/\s+/g, ' ').trim() + ' ';
    let dayPart = null; // 'am' | 'pm'
    let dateInvalid = false;
    let timePart = null; // parte del giorno scritta insieme all'orario
    let time24 = false;  // orario scritto chiaramente nel formato 24 ore ("08:00", "20:00")
    let midnight24 = false; // "alle 24:00": mezzanotte alla FINE del giorno indicato
    let nightWord = false; // "stanotte": le ore piccole cadono nella notte tra oggi e domani

    const take = (re, fn) => {
      const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
      for (const m of s.matchAll(g)) {
        if (fn(m) === false) continue;
        s = s.slice(0, m.index) + ' | ' + s.slice(m.index + m[0].length);
        return true;
      }
      return false;
    };

    /* 1. Promemoria: parola chiave e tempistica ("il giorno prima", "un'ora prima"...) */
    const KEY = "(?:ricord\\w*|avvis\\w*|promemoria|notific\\w*|fammelo sapere)";
    const TIMING = "(la sera prima|la vigilia|(?:la |alla )?mattina stessa|la stessa mattina|(?:la |alla )mattina|una settimana prima|(?:il |un |1 )?giorno (?:prima|avanti)|" + NUMW + "\\s+giorn[oi] prima|mezz[’']?\\s?ora prima|(?:un )?quarto d[’']\\s?ora prima|un[’']?\\s?ora prima|" + NUMW + "\\s+or[ae] prima|" + NUMW + "\\s+minut\\w* prima)";
    const timingCode = t => {
      t = t.toLowerCase(); let n;
      if (/sera prima|vigilia/.test(t)) return 'eve';
      if (/mattin/.test(t)) return 'morning';
      if (/settimana prima/.test(t)) return 'm10080';
      if ((n = new RegExp(NUMW + "\\s+giorn[oi] prima").exec(t))) return 'm' + toNum(n[1]) * 1440;
      if (/giorno (prima|avanti)/.test(t)) return 'm1440';
      if (/mezz[’']?\s?ora/.test(t)) return 'm30';
      if (/quarto d/.test(t)) return 'm15';
      if ((n = new RegExp(NUMW + "\\s+or[ae] prima").exec(t))) return reminderCode(0, toNum(n[1]) * 60);
      if (/ora prima/.test(t)) return 'm60';
      if ((n = new RegExp(NUMW + "\\s+minut\\w* prima").exec(t))) { // «1440 minuticalendario120»: durata già calcolata da joinDurations (giorni di calendario + minuti effettivi)
        const c = /minuticalendario(\d+)/.exec(t);
        return c ? reminderCode(toNum(n[1]) / 1440, +c[1]) : reminderCode(0, toNum(n[1]));
      }
      return null;
    };
    // ogni richiesta di promemoria viene solo REGISTRATA in r.remReq; la decisione finale (decideReminder)
    // avviene dopo aver raccolto tutte le richieste della frase, anche quelle di altri segmenti
    const setRem = (t, key) => {
      let code = timingCode(t);
      if (code && /NaN|^m0$/.test(code)) code = null;
      if (/^[mh]\d/.test(code || '') && !(reminderParts(code)?.total <= MAX_REMINDER_MIN)) return r.remReq.push({ k: 'invalid', text: t.trim(), why: 'può essere al massimo un anno prima' });
      if (!code) return r.remReq.push({ k: 'invalid', text: t.trim(), why: 'non riconosciuto' });
      r.remReq.push({ k: 'code', code, text: t.trim(), key: !!key });
    };
    // 0) "senza promemoria", "nessun promemoria": scelta esplicita di non riceverlo
    for (let k = 0; k < 3; k++) if (!take(/[,;]?\s*\b(senza promemoria|nessun promemoria|niente promemoria|non (?:mi )?serve (?:il |un )?promemoria|non (?:mi )?serve ricordarmelo|non ricordarmel[oa]|non ricordarmi|non avvisarmi|non mi avvisare|non notificarmi)(?![\wÀ-ÿ])/i, m => {
      r.remReq.push({ k: 'none', text: m[1] });
    })) break;
    // promemoria a un orario preciso ("ricordami alle 7"): non ancora disponibile; NON è l'orario dell'appuntamento
    // ogni richiesta viene raccolta (anche più di una e anche insieme a «senza promemoria»): decide decideReminder
    for (let k = 0; k < 3; k++) if (!take(new RegExp("[,;]?\\s*(?:e\\s+)?\\b" + KEY + "\\s+(?:me(?:lo)?\\s+)?((?:alle|per le|verso le)\\s+(?:ore\\s+)?(?:\\d{1,2}(?:\\s*[:.]\\s*\\d+)*|" + WORDS_RE + ")(?:\\s+e\\s+(?:mezza|un quarto|tre quarti|\\d{1,2}))?(?:\\s+(?:di|del|della)\\s+(?:mattina|mattino|pomeriggio|sera|notte)|\\s*(?:a\\.\\s?m\\.?|p\\.\\s?m\\.?|am|pm)(?![\\wÀ-ÿ]))?)" + E, 'i'), m => {
      // l'intera espressione (qualificatori compresi: "di sera") appartiene al promemoria, non all'appuntamento
      // "7 pm" / "7 am" → "7 di sera" / "7 di mattina"
      const rt = parseCore(m[1].replace(/\s*(?:p\.\s?m\.?|pm)$/i, ' di sera').replace(/\s*(?:a\.\s?m\.?|am)$/i, ' di mattina'), now);
      if (rt.timeInvalid || (!rt.time && !rt.timeCandidates.length) || /\d\s*[:.]\s*\d+\s*[:.]\s*\d/.test(m[1])) { r.remReq.push({ k: 'invalid', text: m[0].replace(/^[,;\s]+/, ''), why: 'non è un orario valido' }); return; }
      const at = rt.time ? 'alle ' + rt.time : rt.timeCandidates.length ? 'alle ' + rt.timeCandidates.join(' o alle ') : '«' + m[1] + '»';
      r.remReq.push({ k: 'abs', at, time: rt.time || null, text: m[0].replace(/^[,;\s]+/, '') });
    })) break;
    // a) parola chiave seguita subito dalla tempistica: "ricordamelo il giorno prima"
    take(new RegExp("[,;]?\\s*(?:e\\s+)?\\b" + KEY + "\\s+(?:me(?:lo)?\\s+)?" + TIMING + E, 'i'), m => { setRem(m[1], true); }) ||
    // b) tempistica con "prima" anche senza parola chiave: "..., un'ora prima"
    take(new RegExp("[,;]?\\s*(?:e\\s+)?\\b(la sera prima|la vigilia|(?:la |alla )?mattina stessa|la stessa mattina|una settimana prima|(?:il |un |1 )?giorno prima|" + NUMW + "\\s+giorn[oi] prima|mezz[’']?\\s?ora prima|(?:un )?quarto d[’']\\s?ora prima|un[’']?\\s?ora prima|" + NUMW + "\\s+or[ae] prima|" + NUMW + "\\s+minut\\w* prima)" + E, 'i'), m => { setRem(m[1]); });
    // più tempistiche ("un'ora prima e 30 minuti prima"): per ora un solo promemoria, l'utente viene avvisato
    const TIMING_B = "(la sera prima|la vigilia|(?:la |alla )?mattina stessa|la stessa mattina|una settimana prima|(?:il |un |1 )?giorno prima|" + NUMW + "\\s+giorn[oi] prima|mezz[’']?\\s?ora prima|(?:un )?quarto d[’']\\s?ora prima|un[’']?\\s?ora prima|" + NUMW + "\\s+or[ae] prima|" + NUMW + "\\s+minut\\w* prima)";
    for (let k = 0; k < 4 && r.remReq.length; k++) {
      const more = take(new RegExp("[,;]?\\s*(?:e\\s+)?\\b(?:" + KEY + "\\s+(?:me(?:lo)?\\s+)?" + TIMING + "|" + TIMING_B + ")" + E, 'i'), m => {
        setRem(m[0].replace(/^[,;\s]+(?:e\s+)?/, '').replace(new RegExp('^' + KEY + '\\s+(?:me(?:lo)?\\s+)?', 'i'), ''), true);
      });
      if (!more) break;
    }
    // c) parola chiave da sola ("Ricordami la visita domani..."): tolgo solo la parola
    take(new RegExp("[,;]?\\s*(?:e\\s+)?\\b" + KEY + "(?:\\s+di)?" + E, 'i'), () => { r.remReq.push({ k: 'ask' }); });
    byPos(r.remReq, text);
    if (opts.reminderOnly) {
      // testo della parte «promemoria» che non è una richiesta di promemoria ("… e chiamare la segreteria"): restituito, non perso
      r.rest = s.split('|').map(p => p.replace(/^[\s,.;:–-]+|[\s,.;:–-]+$/g, '')).filter(Boolean).join(' ');
      decideReminder(r, r.remReq); return r;
    } // parte della frase che riguarda solo il promemoria

    /* 2. Data esplicita con nome del mese: "martedì 22 dicembre 2026", "il primo marzo" */
    take(new RegExp('\\b(?:' + WD + ',?\\s+)?(?:il\\s+|l[’\']\\s*)?(\\d{1,3}|primo|1°|' + WORDS_RE + ')\\s+' + MESE_RE + '(?:\\s+(\\d{4}))?\\b', 'i'), m => {
      const day = /primo|1°/i.test(m[2]) ? 1 : toNum(m[2]);
      const mon = meseIndex(m[3]);
      if (isNaN(day)) return false;
      if (day < 1 || day > 31) return invalidDate(day + ' ' + MESI[mon] + (m[4] ? ' ' + m[4] : ''), m[0].trim());
      let year = m[4] ? +m[4] : today.getFullYear();
      let d = new Date(year, mon, day);
      if (d.getMonth() !== mon) {
        // es. 29 febbraio in un anno non bisestile senza anno indicato: provo l'anno dopo
        const d2 = new Date(year + 1, mon, day);
        if (!m[4] && d2.getMonth() === mon) return setDate(d2, m[0].trim(), m[1]);
        return invalidDate(day + ' ' + MESI[mon] + (m[4] ? ' ' + m[4] : day === 29 && mon === 1 ? ' ' + (d2 < today ? year : year + 1) : ''), m[0].trim());
      }
      if (!m[4] && d < today) {
        d = new Date(year + 1, mon, day);
        if (d.getMonth() !== mon) return invalidDate(day + ' ' + MESI[mon] + ' ' + (year + 1), m[0].trim());
      }
      setDate(d, m[0].trim(), m[1]);
    });

    /* 2b. Data in formato ISO: 2027-01-05 (anno-mese-giorno) */
    if (!r.date && !r.dateCandidates.length && !dateInvalid) take(new RegExp('\\b(?:' + WD + ',?\\s+)?(?:il\\s+)?(\\d{4})[-\\/](\\d{1,3})[-\\/](\\d{1,3})\\b', 'i'), m => {
      const year = +m[2], mon = +m[3] - 1, day = +m[4];
      const d = new Date(year, mon, day);
      const core = m[2] + '-' + m[3] + '-' + m[4];
      if (m[3].length > 2 || m[4].length > 2 || mon < 0 || mon > 11 || d.getMonth() !== mon || d.getDate() !== day) return invalidDate(core, m[0].trim());
      setDate(d, m[0].trim(), m[1]);
    });

    /* 3. Data numerica: 5/1, 05-01-2027, 5.1.2027, anche con il giorno della settimana ("lunedì 12/01/2027") */
    if (!r.date && !r.dateCandidates.length && !dateInvalid) take(new RegExp('\\b(?:' + WD + ',?\\s+)?(?:il\\s+)?(?:(\\d{1,2})[\\/-](\\d{1,2})(?:[\\/-](\\d{2,4}))?|(\\d{1,2})\\.(\\d{1,2})\\.(\\d{2,4}))\\b', 'i'), m => {
      const wdw = m[1];
      const day = +(m[2] || m[5]), mon = +(m[3] || m[6]) - 1;
      const yRaw = m[4] || m[7];
      const core = m[2] ? m[2] + '/' + m[3] + (m[4] ? '/' + m[4] : '') : m[5] + '.' + m[6] + '.' + m[7];
      let year = yRaw ? (+yRaw < 100 ? 2000 + +yRaw : +yRaw) : today.getFullYear();
      if (mon > 11 || mon < 0 || day < 1 || day > 31) {
        // "15/13" è chiaramente una data sbagliata: la segnalo invece di cercare altre date nella frase
        if (/\//.test(m[0]) || m[5] || m[4]) return invalidDate(core, m[0].trim());
        return false;
      }
      let d = new Date(year, mon, day);
      if (!yRaw && d < today) d = new Date(year + 1, mon, day);
      if (d.getMonth() !== mon) return invalidDate(core, m[0].trim());
      setDate(d, m[0].trim(), wdw);
    });

    /* 4. Orario: "alle 10", "alle 8:05", "alle dieci e mezza", "all'una", "alle nove meno un quarto" */
    const HOUR_W = '(\\d{1,2}|' + WORDS_RE + ')';
    const MIN_W = '(mezza|mezzo|un quarto|quarto|tre quarti|\\d{1,2}|' + WORDS_RE + ')';
    const QUAL = '(di mattina|del mattino|della mattina|di mattino|di pomeriggio|del pomeriggio|di sera|della sera|di notte|della notte|pm|am)';
    const minWord = x => { x = x.toLowerCase(); return /mezz/.test(x) ? 30 : x === 'tre quarti' ? 45 : /quarto/.test(x) ? 15 : toNum(x); };
    const qualPart = q => { q = (q || '').toLowerCase(); return /notte/.test(q) ? 'night' : /mattin|am/.test(q) ? 'am' : /pomeriggio|sera|pm/.test(q) ? 'pm' : null; };
    const MINS = '(?:mezza|mezzo|un quarto|quarto|tre quarti|\\d+|' + WORDS_RE + ')';
    take(/\b(mezzogiorno|mezzanotte)\b/i, m => {
      setTime(/giorno/i.test(m[1]) ? 12 : 0, 0, m[0], 'exact');
    }) ||
    // Orario normalizzato prima dell'interpretazione: spazi attorno a ":" e "." ("8 : 5"), parti in più ("8:30:90"),
    // minuti oltre 59 ("8 e 100") e ore oltre 24 vengono rifiutati PRIMA di qualsiasi conversione.
    take(new RegExp('\\b(?:alle ore|alle|ore|per le|verso le|dalle|h|all[’\']\\s*)\\s*(?<h>\\d{1,3}|' + WORDS_RE + ')' +
      '(?:\\s*[:.]\\s*(?<mm>\\d+)(?<extra>(?:\\s*[:.]\\s*\\d+)+)?|,(?<mmc>\\d+)|,\\s+(?<mmc2>\\d{2})(?!\\d)(?=\\s*(?:$|[,;.|]|di (?:mattina|sera|pomeriggio)))|\\s*:(?<incomplete>)(?!\\s*\\d)|\\s+e\\s+(?<emin>' + MINS + ')|\\s+meno\\s+(?<meno>' + MINS + '))?' +
      '(?:\\s+' + QUAL.replace('(', '(?<q>') + ')?' + E, 'i'), m => {
      const g = m.groups;
      const h = toNum(g.h);
      if (isNaN(h)) return false;
      if (g.extra) return badTime(m[0]);
      let mi = 0, hh = h;
      if (g.mm != null) {
        if (g.mm.length > 2) return badTime(m[0]);
        mi = +g.mm;
        if (g.mm.length === 1 && mi <= 9) r.notes.push('Ho letto «' + m[0].trim() + '» come ' + pad(h) + ':' + pad(mi) + ': se intendevi un altro orario, correggilo.');
      } else if (g.mmc != null) {
        if (g.mmc.length > 2) return badTime(m[0]);
        mi = +g.mmc;
        if (g.mmc.length === 1) r.notes.push('Ho letto «' + m[0].trim() + '» come ' + pad(h) + ':' + pad(mi) + ': se intendevi un altro orario, correggilo.');
      } else if (g.mmc2 != null) mi = +g.mmc2;
      else if (g.incomplete !== undefined) return badTime(m[0], 'L\'orario «' + m[0].trim() + '» è incompleto: inserisci l\'ora giusta.');
      else if (g.emin != null) mi = minWord(g.emin);
      else if (g.meno != null) {
        const x = minWord(g.meno);
        if (!(x >= 1 && x <= 59) || h < 1 || h > 24) return badTime(m[0]);
        mi = 60 - x; hh = h - 1;
      }
      if (!(mi >= 0) || mi > 59 || hh > 24 || (hh === 24 && mi > 0)) return badTime(m[0]);
      if (hh === 24) { midnight24 = m[0].trim(); return setTime(0, 0, m[0], 'exact'); }
      setTime(hh, mi, m[0], qualPart(g.q));
    }) ||
    take(/(?<![\d/.-])(\d{1,2})\s*:\s*(\d+)((?:\s*[:.]\s*\d+)+)?(?![\d/.:])|(?<![\d/.-])(\d{1,2})\.(\d{2})(?![\d/.])/, m => {
      const colon = m[1] != null;
      const h = +(colon ? m[1] : m[4]), mm = colon ? m[2] : m[5], mi = +mm;
      if (colon && (m[3] || mm.length > 2)) return badTime(m[0]);
      if (h > 24 || mi > 59 || (h === 24 && mi > 0)) return colon ? badTime(m[0]) : false;
      if (h === 24) { midnight24 = m[0]; return setTime(0, 0, m[0], 'exact'); }
      if (mm.length === 1) r.notes.push('Ho letto «' + m[0] + '» come ' + pad(h) + ':' + pad(mi) + ': se intendevi un altro orario, correggilo.');
      setTime(h, mi, m[0]);
    });

    /* 5. Giorni relativi e nomi dei giorni */
    if (!r.date && !r.dateCandidates.length && !dateInvalid) {
      take(/\b(dopodomani|domani|oggi|stamattina|stamani|stasera|stanotte|questo pomeriggio|oggi pomeriggio)\b(?:\s+(mattina|pomeriggio|sera|notte))?/i, m => {
        const w = m[1].toLowerCase();
        const d = w === 'dopodomani' ? addDays(today, 2) : w === 'domani' ? addDays(today, 1) : today;
        const q = (m[2] || w).toLowerCase();
        if (/mattin|stamani/.test(q)) dayPart = 'am';
        if (/pomeriggio|sera/.test(q)) dayPart = 'pm';
        if (/notte/.test(q)) dayPart = 'night';
        if (w === 'stanotte') nightWord = true;
        setDate(d, m[0].trim());
      }) ||
      take(new RegExp('\\b(?:(tra|fra)\\s+' + NUMW + '\\s+(giorni|giorno|settimane|settimana|mesi|mese))\\b', 'i'), m => {
        const n = toNum(m[2]); if (!n) return false;
        const u = m[3].toLowerCase();
        let d = u.startsWith('giorn') ? addDays(today, n) : u.startsWith('settiman') ? addDays(today, 7 * n) : new Date(today.getFullYear(), today.getMonth() + n, Math.min(today.getDate(), new Date(today.getFullYear(), today.getMonth() + n + 1, 0).getDate()));
        setDate(d, m[0].trim());
        if (!u.startsWith('giorn')) r.notes.push('Data calcolata da «' + m[0].trim() + '»: verifica il giorno esatto.');
      }) ||
      take(new RegExp('\\b(?:(questo|questa|prossimo|prossima)\\s+)?' + WD + '(?:\\s+(prossimo|prossima|che viene|della prossima settimana|della settimana prossima|della settimana dopo))?' + E, 'i'), m => {
        const target = wdIndex(m[2]);
        const pre = (m[1] || '').toLowerCase(), post = (m[3] || '').toLowerCase();
        const diff = (target - today.getDay() + 7) % 7;
        const base = addDays(today, diff);
        const phrase = m[0].trim();
        if (/settimana/.test(post)) {
          // giorno della prossima settimana (lun–dom)
          const nextMon = addDays(today, 7 - isoDow(today));
          return setDate(addDays(nextMon, (target + 6) % 7), phrase);
        }
        if (/quest/.test(pre)) return setDate(base, phrase);
        const prossimo = /prossim|che viene/.test(pre + post);
        if (diff === 0) {
          if (prossimo) return setDate(addDays(today, 7), phrase);
          return ambiguous([today, addDays(today, 7)], phrase, '«' + phrase + '» può essere oggi o tra una settimana.');
        }
        if (prossimo && isoDow(base) > isoDow(today) && diff < 7 - isoDow(today) + 0) {
          // il giorno cade ancora in questa settimana: "prossimo" è ambiguo
          return ambiguous([base, addDays(base, 7)], phrase, '«' + phrase + '» può indicare questa settimana o la prossima.');
        }
        setDate(base, phrase);
      }) ||
      take(new RegExp('\\b(?:il|per il)\\s+(\\d{1,2}|primo|' + WORDS_RE + ')' + E + '(?![\\/\\-.]\\d)(?!\\s*(?:[:.]\\d|ore|minuti|giorni|or[ae]\\b))', 'i'), m => {
        const day = /primo/i.test(m[1]) ? 1 : toNum(m[1]);
        if (isNaN(day)) return false;
        if (day < 1 || day > 31) return invalidDate(String(day), m[0].trim());
        // primo mese (da questo in poi) in cui quel giorno esiste e non è passato
        let d = null;
        for (let k = 0; k < 13 && !d; k++) {
          const x = new Date(today.getFullYear(), today.getMonth() + k, day);
          if (x.getDate() === day && x >= today) d = x;
        }
        if (!d) return false;
        setDate(d, m[0].trim());
        r.notes.push('Hai indicato solo il giorno: ho scelto ' + fmtLong(ymd(d)) + '.');
      }) ||
      take(/\b(la settimana prossima|settimana prossima|la prossima settimana|il mese prossimo|il prossimo mese|a fine mese|ad? (?:inizio )?(?:gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre))\b/i, m => {
        r.found.push({ k: 'Data', v: 'generica («' + m[1] + '»)' });
        r.notes.push('«' + m[1] + '» non indica un giorno preciso: scegli la data.');
      });
    }

    take(/(?:^|\s)(?:di |in |nel |nella |la |il )?(mattinata|mattina|mattino|primo pomeriggio|tardo pomeriggio|pomeriggio|serata|sera|nottata|notte)(?![\wÀ-ÿ])/i, m => {
      const w = m[1].toLowerCase();
      const p = /mattin/.test(w) ? 'am' : /nott/.test(w) ? 'night' : 'pm';
      if (dayPart && dayPart !== p) r.notes.push('Hai indicato sia «' + w + '» sia un\'altra parte del giorno: controlla l\'orario.');
      dayPart = dayPart || p;
    });

    /* Parti del giorno contraddittorie: "domani mattina alle 8 di sera" */
    if (r.time && dayPart && timePart && timePart !== 'exact' && dayPart !== timePart && !(dayPart === 'night' || timePart === 'night')) {
      badTime(r.time, 'Hai indicato sia ' + (dayPart === 'am' ? 'mattina' : 'pomeriggio/sera') + ' sia ' + (timePart === 'am' ? 'mattina' : 'pomeriggio/sera') + ': l\'orario è contraddittorio, inseriscilo tu.');
    }
    /* Applica la parte del giorno ("domani sera alle 8" = 20:00) */
    if (r.time && dayPart && !timePart) {
      const [h, mi] = r.time.split(':').map(Number);
      if (time24 && dayPart === 'pm' && h >= 1 && h <= 11) {
        // "domani sera alle 08:00": orario a 24 ore e "sera" non vanno d'accordo → si chiede, niente conversione silenziosa
        r.timeCandidates = [r.time, pad(h + 12) + ':' + pad(mi)]; r.time = null;
        r.found = r.found.filter(f => f.k !== 'Ora'); r.found.push({ k: 'Ora', v: 'da verificare' });
        r.notes.push('Hai scritto le ' + pad(h) + ':' + pad(mi) + ' ma anche «sera/pomeriggio»: scegli l\'orario giusto.');
        dayPart = null;
      } else if (dayPart === 'am' && h >= 13) {
        badTime(r.time, 'Hai scritto le ' + r.time + ' ma anche «mattina»: l\'orario è contraddittorio, inseriscilo tu.');
        dayPart = null;
      }
    }
    if (r.time && dayPart && !timePart) {
      const [h, mi] = r.time.split(':').map(Number);
      const nh = dayPart === 'pm' && h >= 1 && h <= 11 ? h + 12
        : dayPart === 'night' && h >= 8 && h <= 11 ? h + 12 // "stanotte alle 11" = 23:00
        : dayPart === 'night' && h === 12 ? 0 : h;
      if (nh !== h) {
        r.time = pad(nh) + ':' + pad(mi);
        const f = r.found.find(x => x.k === 'Ora'); if (f) f.v = r.time;
      } else if (dayPart === 'am' && h >= 13) {
        r.notes.push('L\'orario ' + r.time + ' non è di mattina: controlla.');
      }
    }
    /* Risolve la parte del giorno per gli orari ambigui */
    if (r.timeCandidates.length && dayPart && !r.notes.some(n => /ma anche/.test(n))) {
      r.time = dayPart === 'pm' ? r.timeCandidates[1] : r.timeCandidates[0];
      r.timeCandidates = [];
      r.notes = r.notes.filter(n => !/orario/.test(n));
    }

    /* Passaggio al giorno dopo, gestito in UN solo punto (si applica una volta sola):
       - "alle 24:00" = mezzanotte alla fine del giorno indicato → 00:00 del giorno dopo
       - "stanotte alle 2" (detto di giorno o di sera) → notte tra oggi e domani */
    let shift = 0, why = '';
    if (midnight24) { shift = 1; why = '«' + midnight24 + '» è la mezzanotte alla fine del giorno indicato'; }
    else if (nightWord && r.time && +r.time.slice(0, 2) < 6 && now.getHours() >= 6) { shift = 1; why = '«Stanotte» alle ' + r.time + ' è la notte tra oggi e domani'; }
    if (shift) {
      if (r.date) {
        r.date = ymd(addDays(fromYmd(r.date), shift));
        const f = r.found.find(x => x.k === 'Data'); if (f) f.v = fmtLong(r.date);
        r.notes.push(why + ': ho messo le ' + r.time + ' di ' + fmtLong(r.date) + '. Controlla.');
      } else if (r.dateCandidates.length) {
        r.dateCandidates = r.dateCandidates.map(d => ymd(addDays(fromYmd(d), shift)));
        r.notes.push(why + ': le date proposte sono già quelle del giorno dopo.');
      } else { r.dayShift = shift; r.notes.push(why + ': ho messo le 00:00 del giorno dopo quello in scheda.'); }
    }

    /* Orario inesistente per il cambio dell'ora (es. 02:30 del giorno in cui scatta l'ora legale) */
    if (r.date && r.time && !timeExists(r.date, r.time)) {
      const t = r.time;
      badTime(t, 'Le ' + t + ' di ' + fmtLong(r.date) + ' non esistono (passaggio all\'ora legale): scegli un altro orario.');
    }

    if (r.date && r.time && timeAmbiguous(r.date, r.time)) r.notes.push('Le ' + r.time + ' di ' + fmtLong(r.date) + ' si ripetono due volte (ritorno all\'ora solare): l\'app userà la prima. Controlla con chi ti ha dato l\'appuntamento.');

    /* Frase con più orari o più date: probabilmente due appuntamenti */
    if (new RegExp('\\b(?:dopodomani|domani|oggi|' + WD.slice(1, -1) + ')' + E, 'i').test(s) || /\b(?:alle|ore)\s+(?:\d|una|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|undici|dodici)/i.test(s) || /\b\d{1,2}[\/.-]\d{1,2}(?:[\/.-]\d{2,4})?\b/.test(s) || new RegExp('\\b\\d{1,2}\\s+' + MESE_RE + '\\b', 'i').test(s) || /\b(?:tra|fra)\s+(?:\S+\s+)?(?:giorn[oi]|settiman[ae]|mes[ei]|ann[oi])\b|\b(?:la settimana|il mese) prossim[ao]\b|\bstasera\b|\bstamattina\b|\b(?:il|l[’'])\s*\d{1,2}\b(?![:.,]\d)/i.test(s)) {
      r.multiple = true;
      r.notes.push('La frase sembra contenere più di una data o di un orario: ne ho usato uno solo. Se sono due appuntamenti, inseriscili separatamente.');
    }

    /* 6. Luogo */
    const PLACE_WORDS = /^(ospedale|clinica|studio|ambulatorio|poliambulatorio|policlinico|centro|asl|ausl|ats|farmacia|palestra|ufficio|comune|banca|casa|laboratorio|istituto|via|viale|piazza|piazzale|corso|largo|vicolo|scuola|università|stazione|aeroporto|caf|inps|posta|parrocchia|bar|ristorante)\b/i;
    take(/(?:^|\s)(presso(?: (?:lo|la|il)(?= )| l[’'])?|c\/o|in (?:via|viale|piazza|piazzale|corso|largo)(?= )|nello studio|nell[’']ambulatorio|all[’']|(?:allo|alla|alle|agli|ai|al)(?= ))\s*((?:\b(?:dott|dr|prof|sig|ing|avv|geom|rag|s|ss|n|nr)\.|[^,.;|])+)/i, m => {
      let prep = m[1].toLowerCase();
      let place = m[2].trim().replace(/(?:\s+(?:e|per|con|di|del|della|dello|dei|in|a|presso))+$/i, '').trim();
      if (!place) return false;
      // "alle 15" rimasto nella frase è un orario, non un luogo
      if (/^(allo|alla|alle|agli|ai|al|all[’'])$/.test(prep) && /^\d/.test(place)) return false;
      const capital = /^[A-ZÀ-Ý0-9]/.test(place);
      const placeWord = PLACE_WORDS.test(place);
      if (/^(dal|dalla|dallo)$/.test(prep)) {
        // "dal dottor Rossi": è una persona, resta nel titolo; "dal dentista" idem
        return false;
      }
      if (!(capital || placeWord || /^(presso|c\/o|in )/.test(prep))) return false;
      if (/^in (via|viale|piazza|piazzale|corso|largo)/.test(prep)) place = prep.slice(3) + ' ' + place;
      place = place.charAt(0).toUpperCase() + place.slice(1);
      r.location = place;
      r.found.push({ k: 'Luogo', v: place });
    });

    /* 7. Titolo */
    let title = s.split('|').map(p => p.replace(/^[\s,.;:–-]+|[\s,.;:–-]+$/g, '')).filter(Boolean).join(' ');
    title = title
      .replace(/^(ehi|allora|ok|okay)\s+/i, '')
      .replace(/^di\s+/i, '')
      .replace(/^(ho|avrò|c[’']è|c[’']e|segna|aggiungi|metti|inserisci|nuovo appuntamento|appuntamento|devo andare|devo fare|devo)\s+(?:(?:una|uno|un|il|la|lo|al|alla|per|a)\s+|l[’'])?/i, '')
      .replace(/^(?:(?:la|il|lo|le|gli|i|una|uno|un)\s+|l[’'])(?=\S)/i, '')
      .replace(/\s+(il|la|lo|di|per|e|a|con|alle|ore)$/i, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (title) {
      r.title = title.charAt(0).toUpperCase() + title.slice(1);
      r.found.unshift({ k: 'Titolo', v: r.title });
    }

    /* 8. Tipo: medico o personale */
    const MED = /(visit|dott|medic|dentist|odontoi|analisi|esam|prelievo|ecograf|cardio|ospedal|clinic|ambulator|asl|fisio|oculist|ortott|radiograf|risonanz|\btac\b|vaccin|pediatr|ginecolog|dermatolog|ortoped|neurolog|psicolog|terapi|controllo|mammograf|ecg|holter|endoscop|colonscop|gastro|urolog|otorino|allergolog|day hospital|policlinic|cup\b|ricetta)/i;
    r.kind = MED.test(text) ? 'medico' : 'personale';

    byPos(r.remReq, text);
    decideReminder(r, r.remReq);
    if (!r.date && !r.dateCandidates.length && !dateInvalid && !r.notes.some(n => /giorno preciso/.test(n))) r.notes.push('Non ho trovato la data: inseriscila tu.');
    if (!r.time && !r.timeCandidates.length && !r.timeInvalid) r.notes.push("Non ho trovato l'orario: inseriscilo, oppure scegli «Tutto il giorno».");
    if (!r.title) r.notes.push('Manca il titolo: scrivi di cosa si tratta.');
    return r;

    function setDate(d, phrase, weekdayWord) {
      if (weekdayWord) {
        const wi = wdIndex(weekdayWord);
        if (wi !== d.getDay()) {
          r.notes.push('Il ' + d.getDate() + ' ' + MESI[d.getMonth()] + ' è ' + GIORNI[d.getDay()] + ', non ' + GIORNI[wi] + ': controlla la data.');
          // alternativa: il giorno della settimana indicato più vicino alla data scritta
          let diff = (wi - d.getDay() + 7) % 7; if (diff > 3) diff -= 7;
          let alt = addDays(d, diff); if (alt < today) alt = addDays(alt, 7);
          r.dateCandidates = [ymd(d), ymd(alt)];
          r.found.push({ k: 'Data', v: 'da verificare («' + phrase + '»)' });
          return;
        }
      }
      r.date = ymd(d);
      r.found.push({ k: 'Data', v: fmtLong(r.date) });
      if (d < today) r.notes.push('La data è nel passato: controlla.');
    }
    function badTime(phrase, note) {
      r.timeInvalid = true; r.time = null; r.timeCandidates = [];
      r.found = r.found.filter(f => f.k !== 'Ora');
      r.found.push({ k: 'Ora', v: 'non valida («' + phrase.trim() + '»)' });
      r.notes.push(note || 'L\'orario «' + phrase.trim() + '» non esiste: inserisci l\'ora giusta.');
    }
    function invalidDate(label, phrase) {
      dateInvalid = true; r.dateInvalid = true;
      r.found.push({ k: 'Data', v: 'inesistente («' + phrase + '»)' });
      r.notes.push('Il ' + label + ' non esiste: scegli la data giusta.');
    }
    function ambiguous(dates, phrase, note) {
      r.dateCandidates = dates.map(ymd);
      r.found.push({ k: 'Data', v: 'ambigua («' + phrase + '»)' });
      r.notes.push(note + ' Scegli il giorno giusto.');
    }
    function setTime(h, mi, phrase, part) {
      if (part === 'am' && h >= 13) { badTime(phrase, '«' + phrase.trim() + '» è contraddittorio (le ' + h + ' non sono di mattina): inserisci l\'ora giusta.'); return; }
      if (/(?:^|\D)0\d\s*[:.]/.test(phrase) || h >= 13) time24 = true;
      // "alle 08:00 di sera": formato 24 ore e "di sera" non vanno d'accordo → si chiede, niente conversione silenziosa
      if (part === 'pm' && h >= 1 && h <= 11 && /(?:^|\D)0\d\s*[:.]/.test(phrase)) {
        timePart = part;
        r.timeCandidates = [pad(h) + ':' + pad(mi), pad(h + 12) + ':' + pad(mi)];
        r.found.push({ k: 'Ora', v: 'da verificare' });
        r.notes.push('Hai scritto le ' + pad(h) + ':' + pad(mi) + ' ma anche «sera/pomeriggio»: scegli l\'orario giusto.');
        return;
      }
      if (part) timePart = part;
      if (part === 'pm' && h < 12) h += 12;
      if (part === 'am' && h === 12) h = 0;
      if (part === 'night') { if (h === 12) h = 0; else if (h >= 8 && h <= 11) h += 12; }
      // "02:30" scritto con lo zero davanti è già un orario a 24 ore: non è ambiguo
      if (!part && h >= 1 && h <= 7 && !/(?:^|\D)0\d\s*[:.]/.test(phrase)) {
        r.timeCandidates = [pad(h) + ':' + pad(mi), pad(h + 12) + ':' + pad(mi)];
        r.found.push({ k: 'Ora', v: 'ambigua («' + phrase.trim() + '»)' });
        r.notes.push('L\'orario «' + phrase.trim() + '» può essere di mattina o di pomeriggio: scegli.');
        return;
      }
      r.time = pad(h) + ':' + pad(mi);
      r.found.push({ k: 'Ora', v: r.time });
    }
  }

  /* Decisione finale sul promemoria, dopo aver raccolto TUTTE le richieste della frase.
     Nessuna richiesta viene ignorata in silenzio: conflitti e richieste non supportate obbligano a scegliere. */
  // richieste di promemoria nell'ordine in cui compaiono nella frase: «il primo vince» vale davvero per il primo
  function byPos(reqs, text) {
    const low = (text || '').toLowerCase();
    const pos = q => { if (!q.text) return 1e9; const i = low.indexOf(q.text.toLowerCase().replace(/^[,;\s]+|^e\s+/g, '')); return i < 0 ? 1e9 : i; };
    reqs.forEach((q, i) => { q._i = i; q._p = pos(q); });
    reqs.sort((a, b) => a._p - b._p || a._i - b._i);
    return reqs;
  }
  function decideReminder(r, reqs) {
    // toglie l'eventuale decisione precedente (parse() la ricalcola con le richieste di tutti i segmenti)
    if (r._remNotes) r.notes = r.notes.filter(n => !r._remNotes.includes(n));
    r.found = r.found.filter(f => f.k !== 'Promemoria');
    const notes = [];
    const codes = [...new Set(reqs.filter(q => q.k === 'code').map(q => q.code))];
    const none = reqs.some(q => q.k === 'none'), abs = reqs.filter(q => q.k === 'abs'), bad = reqs.filter(q => q.k === 'invalid');
    const key = reqs.some(q => q.k === 'ask' || q.k === 'abs' || q.k === 'invalid' || (q.k === 'code' && q.key));
    r.reminder = null; r.reminderAsked = false; r.reminderMustChoose = false; r.reminderAt = null;
    const asks = reqs.filter(q => q.k === 'ask');
    if (none && (codes.length || abs.length || bad.length || asks.length)) {
      r.reminderAsked = true; r.reminderMustChoose = true;
      notes.push('Hai chiesto sia un promemoria (' + [...codes.map(c => '«' + reminderLabel(c) + '»'), ...abs.map(a => a.at), ...bad.map(b => '«' + b.text + '»'), ...(asks.length && !codes.length && !abs.length && !bad.length ? ['senza indicare quando'] : [])].join(', ') + ') sia nessun promemoria: scegli tu.');
    } else if (none) {
      r.reminder = 'none';
    } else if (codes.length) {
      r.reminder = codes[0]; r.reminderAsked = key;
      const other = [...codes.slice(1).map(c => '«' + reminderLabel(c) + '»'), ...abs.map(a => a.at), ...bad.map(b => '«' + b.text + '»')];
      if (other.length) notes.push('Per ora si può impostare un solo promemoria per appuntamento: ho tenuto «' + reminderLabel(codes[0]) + '» e non ' + other.join(', ') + '. Per un secondo avviso aggiungi l’appuntamento al calendario del telefono.');
    } else if (abs.length) {
      r.reminderAsked = true; r.reminderMustChoose = true; r.reminderAt = abs[0].time;
      notes.push(abs.length > 1
        ? 'Hai chiesto più promemoria a orari precisi (' + abs.map(a => a.at).join(', ') + '): non sono ancora disponibili, scegli una delle opzioni della lista.'
        : 'Un promemoria a un orario preciso (' + abs[0].at + ') non è ancora disponibile: scegli una delle opzioni della lista.');
    } else if (bad.length) {
      r.reminderAsked = true; r.reminderMustChoose = true;
      notes.push('Il promemoria «' + bad[0].text + '» ' + bad[0].why + ': scegline uno dalla lista.');
    } else if (key) r.reminderAsked = true;
    if (r.reminderAsked && !r.reminder && !r.reminderMustChoose) notes.push('Hai chiesto un promemoria: scegli quando riceverlo.');
    if (r.reminder) r.found.push({ k: 'Promemoria', v: r.reminder === 'none' ? 'nessuno (richiesto)' : reminderLabel(r.reminder) });
    else if (r.reminderAsked) r.found.push({ k: 'Promemoria', v: r.reminderAt ? 'richiesto alle ' + r.reminderAt + ', da scegliere' : 'richiesto, da scegliere' });
    r.notes.push(...notes);
    r._remNotes = notes;
  }

  /* ---------- Segmentazione della frase ----------
     La frase viene divisa in parti (virgola seguita da spazio, punto e virgola) e ogni parte viene classificata:
     appuntamento, indirizzo, promemoria, note/istruzioni. Data e ora vengono cercate SOLO nelle parti
     «appuntamento»: un numero civico («via Roma 14/2»), un promemoria («ricordami alle 7 di sera») o
     un'istruzione («digiuno da mezzanotte», «portare l'impegnativa entro mezzogiorno») non possono più
     cambiare la data o l'orario della visita. */
  /* Indirizzo = PAROLA (via, piazza…) + NOME + CIVICO facoltativo + interno/scala facoltativi.
     L'indirizzo FINISCE dopo il civico: quello che segue («30 minuti prima», «20 dicembre», «alle 10»)
     torna alla frase. Il riconoscimento non dipende dalle maiuscole (la dettatura non le garantisce). */
  const ADDR_WORD = '(?:via|viale|v\\.le|piazza|p\\.zza|piazzale|corso|c\\.so|largo|vicolo|strada|località|loc\\.|contrada)';
  // "via email", "via whatsapp"… non sono indirizzi
  const NOT_ADDR = '(?!\\s+(?:e-?mail|mail|whatsapp|sms|telefono|posta|internet|web)(?![\\wÀ-ÿ]))';
  const B = '(?![\\wÀ-ÿ])';
  const MESI_FULL = '(?:gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)';
  // parole che non possono far parte del nome: tempo, promemoria, note, collegamenti della frase
  const ADDR_STOP = '(?:alle|ore|domani|dopodomani|oggi|stasera|stamattina|stanotte|mattina|pomeriggio|sera|notte|per|e|ed|con|verso|dalle|tra|fra|entro|prima|dopo|poi|oppure|o|in|a|al|alla|presso|un|una|uno|un[’\']ora|mezz[’\']?\\s?ora|mezzora|quarto|minut\\w*|or[ae]|giorn[oi]|settiman\\w*|ricord\\w*|avvis\\w*|promemoria|notific\\w*|portare|digiuno|senza|nessun|niente|non|interno|int|scala|piano|citofono|euro|stanza|sala|ambulatorio|codice|' + WD.replace('(', '(?:') + '|' + MESI_FULL + ')' + B;
  // dove comincia una persona finisce il nome di una via o struttura («… dal dottor Rossi», «… dalla dottoressa…»)
  // «dal/dalla» chiude il nome solo se segue davvero una persona: «Via Carlo Alberto Dalla Chiesa 12», «Via Dal Pozzo» restano interi
  const PERSON_TITLE = '(?:dott(?:or|ore|oressa|\\.ssa)?\\.?|dr\\.?|dssa\\.?|prof(?:essor|essore|essoressa|\\.ssa)?\\.?|sig(?:nor|nora|\\.ra)?\\.?)' + B;
  const PERSON_ROLE = '(?:medico|dentista|pediatra|oculista|cardiologo|cardiologa|dermatologo|dermatologa|ginecologo|ginecologa|ortopedico|urologo|neurologo|otorino|fisioterapista|fisiatra|specialista|veterinario|infermiere|infermiera|psicologo|psicologa|logopedista|nutrizionista)' + B;
  const PERSON_PREP = '(?:dal|dallo|dalla|dai|dagli|dalle)\\s+(?:(?:il|la|lo|l[’\'])\\s*)?(?:' + PERSON_TITLE + '|' + PERSON_ROLE + ')';
  const FAC_END = '(?:' + PERSON_PREP + '|' + PERSON_TITLE + ')';
  // articoli e preposizioni dentro il nome ("via la Spezia", "via dei Mille"): validi solo se seguiti da un'altra parola
  const ADDR_CONN = '(?:la|le|lo|il|l[’\']|dei|degli|delle|del|della|dello|di|da|de|d[’\']|san|santa|santo|s\\.)';
  // parola del nome: inizia con una lettera; non è una parola di stop; non è un numero in lettere seguito da "minuti/ore… prima"
  const ADDR_TOK = '(?!' + ADDR_STOP + ')(?!' + PERSON_PREP + ')(?![\\wÀ-ÿ]+\\s+(?:minut\\w*|or[ae]|giorn[oi]|settiman\\w*)' + B + ')[A-Za-zÀ-ÿ][\\wÀ-ÿ’\'.-]*';
  // nome che comincia con una data ("4 Novembre", "XX Settembre" è già una parola)
  const ADDR_LEAD = '(?:\\d{1,2}°?|[IVXLivxl]{1,6})\\s+' + MESI_FULL + B;
  const ADDR_NAME = '(?:\\s+' + ADDR_LEAD + '(?:\\s+(?:' + ADDR_CONN + '\\s*)*' + ADDR_TOK + '){0,4}|\\s+(?:' + ADDR_CONN + '\\s*)*' + ADDR_TOK + '(?:\\s+(?!' + FAC_END + ')(?:' + ADDR_CONN + '\\s*)*(?!' + FAC_END + ')' + ADDR_TOK + '){0,5})';
  // civico: 14, 14/2, 14 bis, 14A, n. 14; non è un civico se è un orario (10:30), una data (20 dicembre) o una durata (30 minuti)
  const ADDR_CIVIC = '\\s+(?:n\\.?\\s*|numero\\s+|civico\\s+)?\\d{1,4}(?:\\s*\\/\\s*[A-Za-z0-9]{1,3})?(?:\\s+(?:bis|ter|quater)|[A-Da-d])?(?![\\wÀ-ÿ\\/])(?!\\s*[:.]\\s*\\d)(?!,\\d)(?!\\s+' + MESI_FULL + ')(?!\\s+(?:minut|or[ae]|giorn|settiman)\\w*)';
  const ADDR_EXTRA = '(?:,?\\s+(?:interno|int\\.|scala|piano|citofono)\\s+[\\wÀ-ÿ\\/]+)*';
  const ADDR_BODY = ADDR_WORD + NOT_ADDR + ADDR_NAME + '(?:' + ADDR_CIVIC + ADDR_EXTRA + ')?';
  const ADDR_START = new RegExp('^(?:in\\s+|presso\\s+|c\\/o\\s+)?' + ADDR_WORD + NOT_ADDR + '\\s+\\S', 'i');
  const ADDR_HEAD = new RegExp('^(?:in\\s+|presso\\s+|c\\/o\\s+)?(' + ADDR_BODY + ')' + B + '(.*)$', 'i');
  // dentro una parte della frase: preceduto da "in"/"presso", oppure con il numero civico (es. "… alle 10 via roma 14/2")
  const ADDR_IN = new RegExp('(?:^|\\s)(?:(?:in|presso|c\\/o)\\s+(' + ADDR_BODY + ')|(' + ADDR_WORD + NOT_ADDR + ADDR_NAME + ADDR_CIVIC + ADDR_EXTRA + '))' + B, 'i');
  const ADDR_MORE = /^(?:interno|int\.|scala|piano|citofono|campanello|edificio|palazzina|lotto)\b/i;
  const NOTE_CUE = '(?:a\\s+digiuno|digiun\\w*|portare|portarsi|porta|munirsi|presentarsi|non mangiare|non bere|bere|entro|serve|servono|necessari\\w*|sospendere|ricordarsi di|ricordati di|prima di|occorre|attenzione|nota|note|non dimenticare|non scordare|tessera|impegnativa|referto|referti|documento|documenti|ricetta)';
  const NOTE_START = new RegExp('^(?:e\\s+)?' + NOTE_CUE + '(?![\\wÀ-ÿ])', 'i');
  const NOTE_MID = /\s((?:a\s+)?digiuno\s+da\b.*|portare\b.*|munirsi\b.*|presentarsi\b.*|non mangiare\b.*|non bere\b.*|non dimenticare\b.*|non scordare\b.*|e\s+(?:poi\s+)?[a-zà-ÿ]{2,}(?:are|ere|ire)\b.*)$/i;
  const REM_CUE = '(?:ricord\\w*|avvis\\w*|promemoria|notific\\w*|fammelo sapere|non ricordarm\\w*|non avvisarmi|senza promemoria|nessun promemoria|niente promemoria)';
  const REM_START = new RegExp('^(?:e\\s+)?' + REM_CUE, 'i');
  const REM_ONLY = /^(?:e\s+)?(?:la sera prima|la vigilia|(?:la |alla )?mattina stessa|la stessa mattina|una settimana prima|(?:il |un |1 )?giorno prima|\S+\s+(?:giorn[oi]|or[ae]|minut\w*|settiman[ae])\s+prima|un[’']?\s?ora prima|mezz[’']?\s?ora prima|(?:un )?quarto d[’']\s?ora prima)$/i;
  // "… portare impegnativa e ricordami un'ora prima": anche " e " separa le parti quando introduce un'altra categoria
  // dentro una nota: dove comincia un promemoria (non "ricordarsi di"/"ricordati di", che sono istruzioni)
  const REM_IN_NOTE = new RegExp('\\s(?:e\\s+)?(?=(?!ricordarsi di|ricordati di)' + REM_CUE + '|(?:un[’\']?\\s?ora|mezz[’\']?\\s?ora|\\d+\\s+(?:minut\\w*|or[ae]|giorn[oi])|il giorno|la sera)\\s+prima\\b)', 'i');
  // dentro un promemoria: dove comincia una nota (indicazioni concrete, non "prima di"/"entro")
  const NOTE_IN_REM = /\s(?:e\s+)?(?=(?:a\s+digiuno|digiun\w*|portare|portarsi|munirsi|presentarsi|non mangiare|non bere|non dimenticare|non scordare|tessera|impegnativa|referto|referti|documenti|ricetta)(?![\wÀ-ÿ]))/i;
  const CAT_SPLIT = new RegExp('\\s+e\\s+(?=' + REM_CUE + '|' + NOTE_CUE + '(?![\\wÀ-ÿ])|(?:un[’\']?\\s?ora|mezz[’\']?\\s?ora|\\S+\\s+(?:minut\\w*|or[ae]|giorn[oi])|la sera|il giorno)\\s+prima)', 'i');
  /* Riferimenti numerici che NON sono date né orari: importi, codici, telefoni, stanze/ambulatori.
     Vengono tolti prima di cercare data e ora, così «20 euro» non diventa «10:20». */
  const AMOUNT = '(?:€\\s*\\d+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?\\s*(?:euro|eur|€)' + B + ')';
  const PLACE_KW = '(?:stanza|sala|ambulatorio|sportello|box|reparto|padiglione|piano|ingresso|cancello|scala|studio|poliambulatorio|edificio|blocco|settore)';
  const CODE_KW = '(?:cup|codice|cod\\.|numero|n\\.|nr\\.?|n°|prenotazione|pratica|protocollo|ticket|tessera|ricetta|impegnativa|telefono|tel\\.?|cellulare|cell\\.?|interno|matricola)';
  const REF_TOKEN = '(?:n\\.?\\s*|n°\\s*)?[A-Za-z]{0,3}\\d[\\w\\/.-]*(?!\\s+(?:minut|or[ae]|giorn|settiman)\\w*)';
  // quantità: numero seguito da un nome che non è un'unità di tempo, un mese o "euro" (non dopo "alle"/"ore"/"e")
  const QTY = '(?<!(?:alle|ore|le|dalle|verso|entro|il|l[’\']|e|ed|di|del|dal|al)\\s)(?<![:.,\\d])\\d{1,3}\\s+(?!(?:minut\\w*|or[ae]|giorn[oi]|settiman\\w*|mes[ei]|ann[oi]|e|ed|euro|eur|bis|ter|' + MESI_FULL.slice(3, -1) + '|' + WD.slice(1, -1) + '|mattina|sera|pomeriggio|notte|di|del|della|dei|in|a|al|alle|per|prima|dopo)' + B + ')[a-zà-ÿ]{3,}';
  const NUMREF = new RegExp('(?:^|\\s)(' +
    '(?:ticket|costo|importo|prezzo|pagare|pagamento|quota|contributo)(?:\\s+(?:di|da))?\\s+' + AMOUNT + '|' + AMOUNT + '|' +
    CODE_KW + '(?:\\s+(?!(?:alle|ore|domani|oggi|ricord\\w*|avvis\\w*|promemoria|notific\\w*|e|ed)' + B + ')[a-zà-ÿ]+){0,2}\\s*(?::\\s*)?(?:(?:\\+39\\s?)?\\d{2,4}[\\s.-]?\\d{5,8}(?![\\d\\wÀ-ÿ])|' + REF_TOKEN + ')|' +
    PLACE_KW + '\\s+' + REF_TOKEN + '|' +
    // durate e quantità che non sono l'orario: "20 minuti di ritardo", "durata 30 minuti", "30 referti", "2 documenti"
    '\\d{1,3}\\s+(?:minut\\w*|or[ae])(?!\\s+(?:prima|dopo|avanti)' + B + ')' + B + '(?:\\s+(?:di|a|in|per|da)\\s+(?!(?:alle|ore|domani|oggi)' + B + ')[a-zà-ÿ]{3,})?|' +
    '(?:dura|durata|durerà|circa)\\s+(?:di\\s+)?\\d{1,3}\\s+(?:minut\\w*|or[ae])' + B + '|' +
    QTY + '|' +
    '\\d{5,}(?!\\s+minut\\w*\\s+prima)' + ')' + B, 'i');
  const TIME_OR_DATE = new RegExp('\\b(?:alle|ore|domani|dopodomani|oggi|stasera|stamattina)\\b|\\d{1,2}[:.]\\d{2}|\\b' + WD, 'i');
  const ORD_PIANO = '(?:(?:primo|secondo|terzo|quarto|quinto|sesto|settimo|ottavo|nono|decimo|\\d{1,2}°)\\s+piano|piano\\s+(?:terra|rialzato|seminterrato))';
  const FAC_WORD = '(?:ospedale|clinica|policlinico|poliambulatorio|casa di cura|centro medico|centro diagnostico|presidio ospedaliero|istituto|laboratorio analisi|azienda ospedaliera)';
  const FACILITY = new RegExp('(?:^|\\s)(?:(?:presso(?:\\s+(?:il|lo|la))?|in|al|all[’\']|allo|alla|nel|nell[’\']|nella|dal|dalla)\\s+)?(' + FAC_WORD + '(?:\\s+(?!' + FAC_END + ')(?:' + ADDR_CONN + '\\s*)*(?!' + ADDR_CONN + B + ')(?![a-zà-ÿ]{2,}(?:are|ere|ire)' + B + ')(?!' + FAC_END + ')' + ADDR_TOK + '){1,4})' + B, 'i');
  const PLACE_REF = new RegExp('^(?:' + PLACE_KW + '|' + ORD_PIANO + ')' + B, 'i');
  const PLACE_ORD = new RegExp('(?:^|\\s)(' + ORD_PIANO + ')' + B, 'i');
  // indizi che una parte riguarda l'appuntamento (data, ora, luogo)
  const APPT_STRONG = new RegExp('\\b(?:alle|ore|all[’\']|domani|dopodomani|oggi|stasera|stamattina|stanotte|mezzogiorno|mezzanotte|prossim\\w*|presso|c\\/o)\\b|\\d{1,2}\\s*[:.]\\s*\\d{2}|\\d{1,2}\\s*[\\/-]\\s*\\d{1,2}|\\b(?:il|l[’\'])\\s*\\d{1,2}\\b|\\b(?:tra|fra)\\s+\\S+\\s+(?:giorn|settiman|mes)|\\b' + WD + '|\\b' + MESE_RE + '(?![\\wÀ-ÿ])|^(?:al|allo|alla|ai|agli|nello|nella|in|dal|dalla|dallo)\\b', 'i');
  const APPT_CUE = new RegExp('\\d|\\b(?:alle|ore|domani|dopodomani|oggi|stasera|stamattina|stanotte|tra|fra|mattina|pomeriggio|sera|notte|mezzogiorno|mezzanotte|prossim\\w*|presso|c\\/o)\\b|\\b' + WD + '|\\b' + MESE_RE + '(?![\\wÀ-ÿ])|^(?:al|allo|alla|ai|agli|all[’\']|nello|nella|in|dal|dalla|dallo)\\b', 'i');

  /* Confini tra le parti della frase anche SENZA punteggiatura (la dettatura spesso non la mette):
     una nuova parte comincia dove inizia un promemoria, una tempistica («30 minuti prima»), un'istruzione
     («portare…»), un importo/codice/stanza, un indirizzo, o un verbo all'infinito dopo «e» o dopo «prima». */
  // verbi d'azione tipici delle istruzioni ("ritirare referto", "chiamare la segreteria"). Elenco chiuso: aggettivi
  // medici ("vascolare", "oculare", "nucleare") e nomi propri ("Cesare") non sono mai verbi.
  const INF = '(?:ritirare|chiamare|richiamare|telefonare|chiedere|domandare|prenotare|disdire|spostare|confermare|pagare|comprare|acquistare|prendere|passare|andare|tornare|mandare|inviare|spedire|consegnare|stampare|compilare|firmare|fotocopiare|preparare|controllare|verificare|scrivere|dire|avvisare il|avvertire|informare|accompagnare|cercare|scaricare|caricare|ricaricare|lasciare|ritirarlo|ritirarla|ritirarli|portarlo|portarla|portarli|chiamarlo|chiamarla|prenotarlo|prenotarla)' + B;
  // parola con la forma di un infinito («recuperare», «depositare») che non è nell'elenco dei verbi noti
  const UNK_INF = new RegExp('(?:^|\\s)((?!' + INF + ')[a-zà-ÿ]{3,}(?:are|ere|ire)(?:l[oaie]|ne)?' + B + ')', 'gi');
  // fine di una data o di un orario («alle 10», «domani», «venerdì», «di mattina»)
  const ANCHOR_END = new RegExp('(?:\\d|' + '(?:oggi|domani|dopodomani|stasera|stamattina|mattina|mattino|pomeriggio|sera|notte|mezzogiorno|mezzanotte|' + WD.replace('(', '(?:') + '|' + MESI_FULL + '))' + B + '\\s*$', 'i');
  // parole che dopo «alle 10,30» indicano sicuramente un'altra parte della frase (l'orario è quindi 10:30)
  const COMMA_SAFE = new RegExp('^(?:$|[,;.!?]|(?:di|del|della)\\s+(?:mattina|mattino|pomeriggio|sera|notte)' + B + '|(?:in|presso|c\\/o|al|allo|alla|all[’\']|nel|nello|nella|nell[’\']|dal|dallo|dalla|da|con|col|per|e|ed|poi|anzi|via|viale|piazza|piazzale|corso|largo|vicolo|stanza|piano|sala|ambulatorio|ricord\\w*|avvis\\w*|promemoria|notific\\w*|senza|nessun\\w*|niente|non|portare|porta|digiuno|a digiuno|un[’\']ora|mezz[’\']?\\s?ora|oggi|domani|dopodomani|stasera|stamattina|' + WD.replace('(', '(?:') + ')' + B + '|' + FAC_WORD + B + '|' + INF + '|' + PERSON_TITLE + ')', 'i');
  // nessun confine subito dopo una parola che introduce la parte successiva ("in via…", "codice prenotazione 123")
  const NO_BREAK_AFTER = '(?<!(?:^|\\s)(?:a|in|presso|c\\/o|di|da|del|della|ticket|costo|importo|prezzo|pagare|pagamento|senza|nessun|niente|non|cup|codice|cod\\.|numero|nr\\.?|n°|prenotazione|pratica|protocollo|telefono|tel\\.?|cellulare|cell\\.?|matricola|' + PLACE_KW + '))';
  const BOUNDARY = new RegExp(NO_BREAK_AFTER + '\\s+(?:e\\s+(?:poi\\s+)?)?(?=' + [
    REM_CUE,
    '(?:\\d+|' + WORDS_RE + ')\\s+(?:minut\\w*|or[ae]|giorn[oi]|settiman[ae])\\s+prima' + B,
    '(?:un[’\']?\\s?ora|mezz[’\']?\\s?ora|(?:un\\s+)?quarto\\s+d[’\']\\s?ora|il\\s+giorno|la\\s+sera|una\\s+settimana)\\s+prima' + B,
    'la vigilia' + B,
    '(?:portare|portarsi|munirsi|presentarsi|non mangiare|non bere|non dimenticare|non scordare|(?:a\\s+)?digiuno\\s+da)' + B,
    AMOUNT, '(?:ticket|costo|importo|prezzo|pagare|pagamento)\\s+(?:di\\s+|da\\s+)?' + AMOUNT,
    '(?:cup|codice|cod\\.|numero|nr\\.?|n°|prenotazione|pratica|protocollo|ticket|telefono|tel\\.?|cellulare|cell\\.?|matricola)(?:\\s+[a-zà-ÿ]+)?\\s*:?\\s*\\d(?!\\d*\\s+(?:minut|or[ae]|giorn|settiman))', PLACE_KW + '\\s+(?:n\\.?\\s*)?\\d(?!\\d*\\s+(?:minut|or[ae]|giorn|settiman))', ORD_PIANO + B,
    '(?:in|presso|c\\/o)\\s+' + ADDR_WORD + NOT_ADDR + '\\s',
    ADDR_WORD + NOT_ADDR + ADDR_NAME + ADDR_CIVIC
  ].join('|') + ')|(?<=\\sprima|(?:alle|ore)\\s+(?:\\d{1,2}(?:[:.]\\d{2})?|' + WORDS_RE + ')(?:\\s+e\\s+(?:mezza|un quarto|\\d{1,2}))?)\\s+(?=' + INF + ')|\\s+e\\s+(?:poi\\s+)?(?=' + INF + ')' +
    // verbo all'infinito dopo un nome ("presso Ospedale San Camillo ritirare referto"), ma non dopo "devo", "per", "a"...
    '|(?<!(?:^|[^\\wÀ-ÿ])(?:devo|dovrò|deve|devi|dobbiamo|vado|andare|vai|va|posso|può|puoi|voglio|vuole|bisogna|per|da|di|a|ad|e|ed|poi|non|mi|ti|si|ci|vi|lo|la|ho|hai|ha))(?<=[\\wÀ-ÿ.])\\s+(?=' + INF + ')', 'i');
  const INF_START = new RegExp('^' + INF, 'i');
  // Una parte della frase contiene data o ora SOLO se il riconoscimento di data/ora (parseCore, lo stesso usato per
  // l'appuntamento) ci trova qualcosa: nessun secondo elenco di regole che possa divergere ("dalle 10", "h 10", "8:5"…)
  const isTemporal = q => {
    const t = parseCore(q, new Date(2026, 0, 15, 12));
    return !!(t.time || t.date || t.timeCandidates.length || t.dateCandidates.length || t.timeInvalid || t.dateInvalid || t.dayShift);
  };
  const PERSON_START = new RegExp('^(?:e\\s+)?(?:(?:con|col|dal|dallo|dalla|da|per)\\s+)?(?:(?:il|la|lo|l[’\'])\\s*)?(?:dott(?:or|ore|oressa|\\.ssa)?\\.?|dr\\.?|dssa\\.?|prof(?:essor|essore|essoressa|\\.ssa)?\\.?)(?![\\wÀ-ÿ])', 'i');
  const LOC_START = /^(?:al|allo|alla|ai|agli|all[’']|nello|nella|in|dal|dalla|dallo|presso|c\/o)\b/i;
  function segment(text) {
    const raw = text.replace(/\s+/g, ' ').trim().split(/\s*;\s*|\s*,(?!\d)\s*/); // virgola anche senza spazio, ma non «36,15» o «14,30»
    const parts = [];
    raw.forEach((p, i) => p.split(BOUNDARY).forEach((q, j) => parts.push({ q: (q || '').trim(), first: i === 0 && j === 0, raw: i })));
    const seg = { appt: [], reminder: [], notes: [], unparsed: [], addresses: [], places: [], infNotes: [], noteAddrs: [], facilities: [] };
    let prev = null, noteRaw = -1;
    // indirizzo dentro un pezzo di nota/promemoria ("ricordami un'ora prima in via Roma 14/2"): tolto e conservato
    const pullAddr = q => {
      for (let k = 0; k < 3; k++) {
        const m = ADDR_IN.exec(q);
        if (!m) break;
        seg.addresses.push((m[1] || m[2]).trim().replace(/\s+/g, ' '));
        q = (q.slice(0, m.index) + ' ' + q.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
      }
      return q;
    };
    // indirizzo dentro una NOTA ("portare referto ritirato in via Verdi 18/3"): resta nella nota, così non perde
    // il suo significato; diventa il luogo dell'appuntamento solo se la frase non ne indica un altro
    const keepAddr = q => {
      const re = new RegExp(ADDR_IN.source, 'gi');
      for (const m of q.matchAll(re)) seg.noteAddrs.push((m[1] || m[2]).trim().replace(/\s+/g, ' '));
      return q;
    };
    // nota e promemoria nello stesso pezzo, anche senza virgola: si separano, niente va perso
    const splitAt = (q, re) => { const m = re.exec(q); return m && m.index > 0 ? [q.slice(0, m.index).trim(), q.slice(m.index).trim()] : [q, null]; };
    const queue = parts.slice();
    let unpRaw = -1;
    // verbo all'infinito che il parser non conosce («… presso Ospedale San Camillo recuperare il referto in via Verdi 18/3»)
    // subito dopo data, ora o struttura: istruzione incerta. Resta INTERA tra le cose da verificare, indirizzo compreso
    // (che viene solo proposto, mai spostato nel luogo).
    const pushAppt = (q, ri, afterAddr) => {
      for (const w of q.matchAll(UNK_INF)) {
        const at = w.index + w[0].length - w[1].length, before = q.slice(0, at);
        if (!(afterAddr && !before.trim()) && !ANCHOR_END.test(before) && !new RegExp(FACILITY.source + '\\s*$', 'i').test(before)) continue;
        if (before.trim()) seg.appt.push(before.trim());
        seg.unparsed.push(q.slice(at).trim()); prev = 'unparsed'; unpRaw = ri; return;
      }
      seg.appt.push(q); prev = 'appt';
    };
    while (queue.length) {
      const { q, first, raw: ri } = queue.shift();
      if (!q) continue;
      const again = rest => { if (rest && rest.trim()) queue.unshift({ q: rest.trim(), first: false, raw: ri }); };
      if (first) { pushAppt(q, ri); continue; }
      if (prev === 'place' && (ADDR_MORE.test(q) || PLACE_REF.test(q)) && !TIME_OR_DATE.test(q)) { seg.places.push(q); continue; } // "stanza 12, piano 2", "ambulatorio 3, scala B"
      if (prev === 'addr' && seg.addresses.length && ADDR_MORE.test(q)) {
        // "interno 2" completa l'indirizzo; quello che segue ("ricordami un'ora prima") viene classificato a parte
        const m = /^(?:interno|int\.|scala|piano|citofono|campanello|edificio|palazzina|lotto)\s+[\wÀ-ÿ\/]+/i.exec(q) || [q];
        seg.addresses[seg.addresses.length - 1] += ', ' + m[0]; again(q.slice(m[0].length)); continue;
      }
      if (NOTE_START.test(q)) {
        let [a, rest] = splitAt(q, REM_IN_NOTE);
        a = keepAddr(a.replace(/^e\s+/i, ''));
        if (a) { seg.notes.push(a); noteRaw = ri; }
        prev = 'note'; again(rest); continue;
      }
      if (REM_START.test(q) || REM_ONLY.test(q)) {
        let [a, rest] = splitAt(q, NOTE_IN_REM);
        a = pullAddr(a.replace(/^e\s+/i, ''));
        if (a) seg.reminder.push(a);
        prev = 'rem'; again(rest); continue;
      }
      if (ADDR_START.test(q)) {
        const m = ADDR_HEAD.exec(q);
        // indirizzo che continua un'istruzione senza virgola ("portare referto ritirato in via Verdi 18/3"): resta nella nota
        if (m && prev === 'unparsed' && unpRaw === ri && /^(?:in|presso|c\/o|da|dal|dalla|alla|al)\s/i.test(q)) {
          seg.unparsed[seg.unparsed.length - 1] += ' ' + q.slice(0, q.length - m[2].length).trim();
          seg.noteAddrs.push(m[1].replace(/^(?:in|presso|c\/o)\s+/i, '').trim().replace(/\s+/g, ' ')); again(m[2]); continue;
        }
        if (m && prev === 'note' && noteRaw === ri && /^(?:in|presso|c\/o|da|dal|dalla|alla|al)\s/i.test(q)) {
          const ad = m[1].replace(/^(?:in|presso|c\/o)\s+/i, '').trim().replace(/\s+/g, ' ');
          seg.notes[seg.notes.length - 1] += ' ' + q.slice(0, q.length - m[2].length).trim();
          seg.noteAddrs.push(ad); again(m[2]); continue;
        }
        if (m) {
          seg.addresses.push(m[1].replace(/^(?:in|presso|c\/o)\s+/i, '').trim().replace(/\s+/g, ' ')); prev = 'addr';
          const rest = m[2].trim();
          if (rest && (NOTE_START.test(rest) || REM_START.test(rest) || REM_ONLY.test(rest) || INF_START.test(rest) || NUMREF.test(rest) && NUMREF.exec(rest).index === 0)) again(rest);
          else if (rest) pushAppt(rest, ri, true); // dopo l'indirizzo anche un infinito iniziale è un'istruzione incerta
          continue;
        }
      }
      { // ", ospedale San Luca" / ", presso Ospedale San Marco": struttura sanitaria
        const m = FACILITY.exec(q);
        if (m && m.index === 0) { seg.facilities.push(m[1].trim()); prev = 'place'; again(q.slice(m[0].length)); continue; }
      }
      if (PLACE_REF.test(q) && !NUMREF.test(q) && !TIME_OR_DATE.test(q)) { seg.places.push(q); prev = 'place'; continue; } // "secondo piano"
      if (INF_START.test(q) && !first) { const t = keepAddr(q.replace(/^e\s+(?:poi\s+)?/i, '')); seg.notes.push(t); seg.infNotes.push(t); noteRaw = ri; prev = 'note'; continue; } // "chiedere a Marco di accompagnarmi"
      { // "20 euro", "stanza 12", "codice prenotazione 12345": niente data/ora qui
        const m = NUMREF.exec(q);
        if (m && m.index === 0 && !TIME_OR_DATE.test(q.slice(m[0].length))) { (PLACE_REF.test(m[1]) ? seg.places : seg.notes).push(q); prev = PLACE_REF.test(m[1]) ? 'place' : 'note'; continue; }
      }
      if (PERSON_START.test(q)) { seg.appt.push(q.replace(/^e\s+/i, '')); prev = 'appt'; continue; } // ", con il dottor Rossi": la persona va nel titolo
      if (prev === 'note' && !isTemporal(q) && !LOC_START.test(q)) { seg.notes.push(q); continue; } // "portare impegnativa, tessera sanitaria"
      if (!(isTemporal(q) || LOC_START.test(q))) { seg.unparsed.push(q); prev = 'unparsed'; unpRaw = ri; continue; } // es. «20 minuti dopo»: avviso, l'orario non cambia // non interpretato: conservato, mai scartato
      pushAppt(q, ri);
    }
    let appt = seg.appt.join(', ');
    // indirizzi dentro la parte principale ("… alle 10 in via 4 Novembre 14/2"): tolti PRIMA di cercare data e ora
    for (let k = 0; k < 3; k++) {
      const m = ADDR_IN.exec(appt);
      if (!m) break;
      seg.addresses.push((m[1] || m[2]).trim());
      appt = (appt.slice(0, m.index) + ' ' + appt.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
    }
    appt = appt.replace(/(?:\s+(?:e|ed|poi|e poi|oppure|o))+\s*$/i, '').trim(); // "… e poi" rimasto dopo aver tolto gli indirizzi
    // istruzione in coda senza virgola ("… alle 10 digiuno da mezzanotte"), solo se prima ci sono già data o ora
    const nm = NOTE_MID.exec(appt);
    if (nm && /\b(?:alle|ore|domani|oggi|dopodomani|\d)/i.test(appt.slice(0, nm.index))) { const [a, rest] = splitAt(nm[1].trim().replace(/^e\s+(?:poi\s+)?/i, ''), REM_IN_NOTE); seg.notes.unshift(keepAddr(a)); if (rest) seg.reminder.push(pullAddr(rest.replace(/^e\s+/i, ''))); appt = appt.slice(0, nm.index).trim(); }
    { // "Ecografia … ospedale San Luca": la struttura va nel luogo, non nel titolo
      for (let k = 0; k < 3; k++) {
        const m = FACILITY.exec(appt);
        if (!m || m.index === 0) break;
        seg.facilities.push(m[1].trim()); appt = (appt.slice(0, m.index) + ' ' + appt.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
      }
    }
    { const m = PLACE_ORD.exec(appt); if (m) { seg.places.push(m[1]); appt = (appt.slice(0, m.index) + ' ' + appt.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim(); } }
    for (let k = 0; k < 5; k++) { // riferimenti numerici dentro la parte principale
      const m = NUMREF.exec(appt);
      if (!m) break;
      (PLACE_REF.test(m[1]) ? seg.places : seg.notes).push(m[1].trim());
      appt = (appt.slice(0, m.index) + ' ' + appt.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
    }
    appt = appt.replace(/(?:\s+(?:e|ed|poi|e poi|oppure|o))+\s*$/i, '').trim();
    seg.apptText = appt;
    seg.address = seg.addresses.join(' / ') || null;
    return seg;
  }

  const cap = x => x.charAt(0).toUpperCase() + x.slice(1);
  const FILLER_RE = /(?:^|\s)(?:e|ed|di|me|mi|lo|la|il|ce|che|anche|pure|per favore|per piacere|grazie|ok|okay|perfavore|quando|tempo|con|un|una)(?=\s|$)/gi;
  const FILLER_WORDS = /^(?:per|favore|piacere|grazie|okay|anche|pure|quando|tempo|visita|appuntamento)$/i;

  /* ---------- Preparazione della frase ----------
     Tre casi in cui le parole di tempo NON vanno lette da sole. Si risolvono qui, sulla frase intera, prima
     della segmentazione; nel risultato tornano sempre le parole originali (vedi parse). */

  /* 1) Arrivo anticipato e preparazione: «presentarsi 30 minuti prima», «non mangiare 2 ore prima» sono istruzioni,
        non la richiesta di un promemoria. Vengono tolte dalla frase per intero e messe nelle note. */
  const DUR_NUM = '(?:\\d+|' + WORDS_RE + ')';
  const DUR_ONE = '(?:un[’\']\\s?ora|mezz[’\']?\\s?ora|(?:un\\s+)?quarto\\s+d[’\']\\s?ora|' + DUR_NUM + '\\s*(?:minut[oi]|min\\.?|or[ae]|h|giorn[oi]|settiman[ae])(?![\\wÀ-ÿ]))';
  // numero con la virgola: «1,25 ore», «1.5 ore», «due virgola cinque ore»
  const DUR_DEC = '(\\d{1,3}|' + WORDS_RE + ')(?:[,.]|\\s+virgola\\s+)(\\d{1,3}|' + WORDS_RE + ')\\s*(or[ae]|h|giorn[oi]|settiman[ae])(?![\\wÀ-ÿ])';
  const DUR_ITEM = '(?:' + DUR_DEC.replace(/\((?!\?)/g, '(?:') + '|' + DUR_ONE + ')';
  const DUR_ANY = DUR_ITEM + '(?:\\s*,?\\s+(?:e\\s+)?(?:' + DUR_ITEM + '|mezz[ao]|un\\s+quarto|tre\\s+quarti|' + DUR_NUM + '))*';
  const ARR_STOP = '(?:e|ed|alle|ore|dalle|entro|oggi|domani|dopodomani|stasera|stamattina|stanotte|' + WD.slice(1, -1) + '|ricord\\w*|avvis\\w*|promemoria|notific\\w*|portare|senza)' + B;
  const EAT = '(?:mangiare|bere|fumare|assumere|prendere)';
  const PREP_VERB = '(?:non\\s+(?:(?:si\\s+)?(?:dev[eoi]|può|puoi|posso|bisogna)\\s+)?' + EAT + '(?:\\s+(?:e|ed|o|né)\\s+(?:non\\s+)?' + EAT + ')*|(?:(?:stare|restare|rimanere|essere)\\s+)?(?:a\\s+)?digiuno|digiunare|bere|sospendere|' +
    '(?:prendere|assumere)\\s+(?:(?:il|lo|la|i|gli|le|un|uno|una|\\d+)\\s+|l[’\']\\s*)?(?:compress|pastigli|pillol|farmac|medicin|antibiotic|antistaminic|cortison|gocc|lassativ|purgant|preparat|sciropp|bustin)[a-zà-ÿ]*)';
  const ARRIVAL = new RegExp('(?:^|[\\s,;])(?:e\\s+)?(' +
    '(?:(?:si\\s+prega|vi\\s+preghiamo|la\\s+preghiamo|è\\s+(?:necessario|richiesto|obbligatorio)|bisogna|occorre|dev[oei]|dovrò|dobbiamo|si\\s+deve|ricordarsi|ricordati|meglio|conviene)\\s+(?:di\\s+)?)?' +
    '(?:presentar(?:si|mi|ti|ci|vi)|presentati|presentatevi|arrivare|venire|recar(?:si|mi|ti|ci|vi)|trovar(?:si|mi|ti|ci|vi)|esser(?:e|ci)|' + PREP_VERB + ')' + B +
    '(?:\\s+(?!' + ARR_STOP + ')[\\wÀ-ÿ’\'.]+){0,6}?\\s+' +
    '(?:' + DUR_ANY + '\\s+(?:prima|in\\s+anticipo|di\\s+anticipo)|(?:il|dal)\\s+giorno\\s+prima|(?:la|dalla)\\s+sera\\s+prima)' + B + ')' +
    // quello che completa l'istruzione: «… prima dell'orario», «… prima in accettazione», «… prima con l'impegnativa»
    '(\\s+(?:(?:della|dello|del)\\s+|dell[’\']\\s*)[\\wÀ-ÿ]+)?' +
    '((?:\\s+(?:in|al|allo|alla|all[’\']|presso(?:\\s+(?:il|lo|la|l[’\']))?)\\s*(?:accettazione|segreteria|reception|banco|cassa|cup|sportello(?:\\s+\\d+)?)' + B + ')?' +
    '(?:\\s+con\\s+(?!(?:(?:il|la)\\s+|l[’\'])?' + PERSON_TITLE + ')(?:(?!' + ARR_STOP + '|(?:in|a|al|allo|alla|presso|da|dal|dalla|via|piazza)' + B + ')[\\wÀ-ÿ’\']+' + B + '\\s*){1,5}(?:e\\s+(?!' + ARR_STOP + ')[\\wÀ-ÿ]+(?:\\s+sanitaria)?)?)?)', 'i');
  function pullArrival(text, out) {
    for (let k = 0; k < 4; k++) {
      const m = ARRIVAL.exec(text);
      if (!m) break;
      const before = text.slice(0, m.index).replace(/[\s,;]+$/, ''), after = text.slice(m.index + m[0].length);
      // «Presentarsi 30 minuti prima della visita domani alle 10»: la visita è l'appuntamento, non parte dell'istruzione
      const own = !before && m[2] ? m[2].replace(/^\s+(?:dell[’']|dello|della|del)\s*/i, '') : '';
      out.push((m[1] + (own ? '' : m[2] || '') + (m[3] || '')).trim());
      text = [before, (own + after).replace(/^[\s,;]+(?:e\s+)?/, '')].filter(Boolean).join('; ');
    }
    return text;
  }

  /* 2) Durate composte prima di «prima»: «2 ore e 30 minuti prima» → «150 minuti prima» (una sola tempistica).
        Solo unità decrescenti: «30 minuti e 2 ore prima» sono due richieste diverse. */
  const COMPOUND = new RegExp('(?<![\\wÀ-ÿ:./’\'])(' + DUR_ITEM + '(?:\\s*,?\\s+(?:e\\s+)?(?:' + DUR_ITEM + '|mezz[ao]|un\\s+quarto|tre\\s+quarti|' + DUR_NUM + '(?=\\s+prima)))*)\\s+prima' + B, 'gi');
  const DUR_PART = new RegExp(DUR_DEC + '|(' + DUR_ONE + ')|(mezz[ao]|un\\s+quarto|tre\\s+quarti)' + B + '|(' + DUR_NUM + ')' + B, 'gi');
  const REM_KEY_END = /(?:ricord\w*|avvis\w*|promemoria|notific\w*|fammelo sapere)(?:\s+me(?:lo)?)?\s+$/i;
  const LENGTH = new RegExp('((?:^|\\s)(?:dura\\w*(?:\\s+(?:di|circa))?|di|circa)\\s+)' + DUR_DEC.replace('(or[ae]|h|giorn[oi]|settiman[ae])', '(or[ae]|h)') + '(?!\\s+prima)', 'gi');
  const NOT_DECIMAL = /(?:^|\s)(?:alle|ore|dalle|(?:per|verso)\s+le|h|cup|codice|numero|n\.|nr\.?|n°|ticket|euro|€|stanza|sala|ambulatorio|sportello|piano|dura\w*|di|circa)\s+$/i;
  const unitOf = u => /^settiman/i.test(u) ? 10080 : /^giorn/i.test(u) ? 1440 : /^(?:or[ae]|h)/i.test(u) ? 60 : 1;
  const decimal = (whole, frac) => toNum(whole) + +('0.' + (/^\d+$/.test(frac) ? frac : toNum(frac))); // «1,25», «due virgola cinque»
  /* Somma le parti di una durata: { cal: minuti di calendario (giorni, settimane), exact: minuti effettivi (ore, minuti) };
     null se non è una durata sola (unità non decrescenti, frazione senza unità). */
  function sumDuration(dur) {
    let cal = 0, exact = 0, last = Infinity, n = 0, dec = false, half = false; // n = unità, half = c'è una parte senza unità
    for (const [t, whole, frac, u, one, fraction] of dur.matchAll(DUR_PART)) {
      let unit, val;
      if (u) { unit = unitOf(u); val = decimal(whole, frac) * unit; dec = true; }
      else if (one) {
        if (/^mezz/i.test(t)) { unit = 1; val = 30; }
        else if (/quarto/i.test(t)) { unit = 1; val = 15; }
        else if (/^un[’']/i.test(t)) { unit = 60; val = 60; }
        else { const [, q, w] = /^(\d+|[a-zà-ÿ]+)\s*([a-z]+)/i.exec(t); unit = unitOf(w); val = toNum(q) * unit; }
      } else if (fraction && /mezz/i.test(fraction) && last >= 1440 && last < Infinity) { unit = last / 2; val = last / 2; } // «un giorno e mezzo»
      else { // «e mezza», «e un quarto», «e 15»: minuti, solo dopo le ore
        if (last !== 60) return null;
        unit = 1; val = fraction ? (/mezz/i.test(t) ? 30 : /tre/i.test(t) ? 45 : 15) : toNum(t);
      }
      if (!(unit < last) || isNaN(val)) return null;
      if (unit > 60) cal += val; else exact += val;
      last = unit; if (u || one) n++; else half = true;
    }
    // la parte di giorno che avanza («1,5 giorni») sono ore: 1 giorno di calendario e 12 ore
    cal = Math.round(cal);
    return { cal: cal - cal % 1440, exact: Math.round(exact) + cal % 1440, n, dec, half };
  }
  function joinDurations(text, swaps) {
    // «durata 1,5 ore»: la durata della visita resta intera nelle note
    text = text.replace(LENGTH, (m, pre, whole, frac) => {
      const to = Math.round(decimal(whole, frac) * 60) + ' minuti'; swaps.push({ from: m.slice(pre.length), to }); return pre + to;
    });
    const join = (m, dur, i, str) => {
      const before = str.slice(0, i);
      // dopo «alle 8,…» o «CUP 12,…» la virgola non è decimale: si riparte da quello che segue
      if (/^\d+,\d/.test(dur) && NOT_DECIMAL.test(before)) { const k = m.indexOf(',') + 1; return m.slice(0, k) + m.slice(k).replace(COMPOUND, join); }
      if (/(?:^|\s)(?:dura\w*|di|circa|per)\s+$/i.test(before)) return m; // «durata 2 ore e…» è la durata della visita
      if (/,\s/.test(dur) && !REM_KEY_END.test(before)) return m; // «…2 ore, 30 minuti prima»: la virgola separa due cose
      const d = sumDuration(dur);
      if (!d || (d.n < 2 && !d.dec && !d.half)) return m; // una sola unità intera: la legge già timingCode
      const to = d.cal ? d.cal + ' minuticalendario' + d.exact + ' prima' : d.exact + ' minuti prima';
      swaps.push({ from: m, to, two: d.cal > 0 && d.n > 1, code: reminderCode(d.cal / 1440, d.exact) }); return to;
    };
    return text.replace(COMPOUND, join);
  }

  /* 3) Nomi di luoghi con parole di tempo: «Centro Sera», «Clinica Mattina», «Studio Lunedì». La parola che fa
        parte del nome viene resa illeggibile per il riconoscimento di data e ora (una «ÿ» dopo la prima lettera). */
  const MASK = 'ÿ';
  const PLACE_NOUN = /^(?:ospedale|clinica|studio|ambulatorio|poliambulatorio|policlinico|centro|farmacia|parafarmacia|palestra|laboratorio|istituto|residenza|villa|casa|ristorante|trattoria|osteria|pizzeria|bar|hotel|albergo|teatro|cinema|scuola|fondazione|associazione|cooperativa|parrocchia|via|viale|piazza|piazzale|corso|largo|vicolo)$/i;
  const PLACE_CARE = /^(?:clinica|studio|ambulatorio|poliambulatorio|policlinico|centro|farmacia|laboratorio|istituto)$/i; // «centro sera» dettato tutto in minuscolo
  const PLACE_STREET = /^(?:via|viale|piazza|piazzale|corso|largo|vicolo)$/i;
  const T_PART = /^(?:mattin[ao]|mattinata|pomeriggio|sera|serata|notte|nottata|mezzogiorno|mezzanotte)$/i;
  const T_DAY = new RegExp('^(?:oggi|domani|dopodomani|stasera|stamattina|stanotte|' + WD.slice(1, -1) + ')$', 'i');
  const T_MONTH = new RegExp('^' + MESI_FULL + '$', 'i');
  const NAME_CONN = /^(?:il|lo|la|i|gli|le|del|dello|della|dei|degli|delle|dell|l)$/i;
  const NAME_STOP = /^(?:alle|ore|h|e|ed|o|per|con|di|da|dal|dallo|dalla|dalle|in|nel|nella|a|ad|verso|entro|tra|fra|poi|anzi|cioè|scusa|no|non|senza|nessun|niente|portare|digiuno|prima|dopo|prossim[oa]|quest[oa]|ricord.*|avvis.*|promemoria|notific.*)$/i;
  function maskPlaceNames(text, now) {
    const words = [...text.matchAll(/[\wÀ-ÿ]+|[^\s\wÀ-ÿ]/g)].map(m => ({ w: m[0], i: m.index }));
    const noCase = text === text.toUpperCase(); // tutto maiuscolo: le maiuscole non dicono nulla
    const isCap = w => !noCase && /^[A-ZÀ-Þ]/.test(w);
    const hits = [], unsure = [];
    let place = false, names = 0, head = null, conn = false, num = null;
    const start = h => { place = true; names = h ? 1 : 0; head = h; conn = false; num = null; };
    words.forEach(({ w, i }, k) => {
      const next = words[k + 1]?.w || '';
      if (/^[’'.]$/.test(w)) return;
      if (/^[^\wÀ-ÿ]$/.test(w)) { place = false; return; }
      if (/^presso$/i.test(w)) return start(null);
      if (/^(?:al|allo|alla|all)$/i.test(w)) { start(null); names = -1; return; } // «al mattino»: serve almeno una parola di nome prima
      if (PLACE_NOUN.test(w)) return start(w);
      if (!place) return;
      const part = T_PART.test(w), day = T_DAY.test(w), month = T_MONTH.test(w);
      if (part || day || month) {
        const street = head && PLACE_STREET.test(head);
        let hit = false, ask = false;
        if (names < 0) hit = false;
        else if (part) {
          if (isCap(w) || (street && (names > 1 || conn || names === 1))) hit = true;
          else if (head && PLACE_CARE.test(head) && names === 1 && !conn) hit = ask = true;
        } else if (isCap(w) && !(month && (street || !num))) {
          // «Centro Medico Lunedì alle 8» può essere davvero la data: è un nome se la data è già altrove,
          // oppure se subito dopo non viene un orario
          const rest = parseCore(text.slice(0, i) + ' ' + text.slice(i + w.length), now);
          const other = !!(rest.date || rest.dateCandidates.length);
          hit = other || (day && !T_PART.test(next) && !/^(?:alle|ore|all|h|\d+)$/i.test(next));
        }
        if (!hit) { place = false; return; }
        hits.push(i); if (ask) unsure.push(w);
        names++; conn = false; num = null; return;
      }
      if (NAME_CONN.test(w)) { conn = true; return; }
      if (NAME_STOP.test(w)) { place = false; return; }
      num = /^\d{1,2}$|^primo$/i.test(w) ? w : null;
      names = Math.max(names, 0) + 1; conn = false;
      if (names > 6) place = false;
    });
    for (const i of hits.reverse()) text = text.slice(0, i + 1) + MASK + text.slice(i + 1);
    return { text, masked: hits.length > 0, unsure };
  }

  function parse(text, now) {
    now = now || new Date();
    if (!text || !text.trim()) return parseCore(text, now);
    const arrival = [], swaps = [];
    const prepared = joinDurations(pullArrival(text.replace(/\s+/g, ' ').trim(), arrival), swaps);
    const { text: ready, masked, unsure } = maskPlaceNames(prepared, now);
    let r = parsePrepared(ready, now, arrival);
    // nel risultato tornano le parole scritte dall'utente
    if (masked || swaps.length) {
      const back = v => {
        if (typeof v === 'string') { if (masked) v = v.split(MASK).join(''); for (const x of swaps) v = v.split(x.to).join(x.from); return v; }
        if (Array.isArray(v)) return v.map(back);
        if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, back(x)]));
        return v;
      };
      r = back(r);
    }
    for (const x of swaps) if (x.two && r.reminder === x.code) r.notes.push('Ho letto «' + x.from + '» come un solo promemoria, ' + reminderLabel(r.reminder) + ': se volevi due avvisi, scegline uno.');
    // «digiuno 2 ore prima» detto di seguito potrebbe anche voler dire «avvisami 2 ore prima»: lo si dice
    const fast = arrival.find(a => /^(?:a\s+)?digiuno/i.test(a));
    if (fast && !r.reminder && !r.reminderAsked) r.notes.push('Ho messo «' + fast + '» nelle note, non come promemoria: se vuoi un avviso, sceglilo dalla lista.');
    if (unsure.length) { r.multiple = true; r.notes.push('Ho considerato «' + unsure.join('», «') + '» parte del nome del luogo' + (r.time ? ' e tenuto le ' + r.time : '') + ': controlla l\'orario e il luogo e conferma.'); }
    return r;
  }
  function parsePrepared(text, now, arrival) {
    if (!text.trim()) { // solo un'istruzione di arrivo
      const r = parseCore(text, now); r.extraNotes = arrival.map(cap).join('. ');
      r.found.push({ k: 'Note', v: r.extraNotes }); return r;
    }
    // autocorrezioni ("alle 10, anzi alle 11", "alle 10 anzi 11", "il 20, anzi il 21 dicembre", "domani no dopodomani"):
    // 1) si riconosce l'intenzione di correggere; 2) si controlla QUALE campo viene corretto (ora o data);
    // 3) se il campo è certo vale la seconda indicazione (con un avviso), altrimenti si chiede conferma.
    const corr = [];
    let corrUnsure = null;
    const MARK = '\\s*,?\\s+(?:anzi|cioè|cioe|o meglio|no|scusa|scusate|pardon)\\s*,?\\s+';
    const TCORE = '(?:\\d{1,2}(?:\\s*[:.]\\s*\\d{2})?|' + WORDS_RE + ')(?:\\s+e\\s+(?:mezza|un quarto|tre quarti|\\d{1,2}))?(?:\\s+(?:di|del|della)\\s+(?:mattina|mattino|pomeriggio|sera|notte)|\\s*(?:a\\.\\s?m\\.?|p\\.\\s?m\\.?|am|pm)(?![\\wÀ-ÿ]))?';
    const TNEXT = '(?![\\wÀ-ÿ])(?!\\s+(?:' + MESI_FULL.slice(3, -1) + '|minut\\w*|or[ae]|giorn\\w*|euro|referti|documenti)(?![\\wÀ-ÿ]))';
    const DCORE = '(?:oggi|domani|dopodomani|' + WD.slice(1, -1) + '(?:\\s+prossim[oa])?|(?:il\\s+|l[’\']\\s*)?(?:\\d{1,2}|primo)(?:\\s+' + MESI_FULL + '(?:\\s+\\d{4})?)?)';
    // autocorrezioni concatenate («il 20, anzi il 21, anzi il 22»): si ripete finché non resta nulla da correggere
    for (let k = 0, prevText = null; k < 4 && prevText !== text; k++) {
      prevText = text;
      text = text
      .replace(new RegExp('\\b(?:alle|ore)\\s+(' + TCORE + ')' + MARK + '(?:alle\\s+|ore\\s+)?(' + TCORE + ')' + TNEXT, 'gi'), (m, t1, t2) => {
        // "alle 8 di sera, anzi 9" → "alle 9 di sera": la fascia oraria della prima indicazione resta
        t1 = t1.replace(/\s*(?:p\.\s?m\.?|pm)$/i, ' di sera').replace(/\s*(?:a\.\s?m\.?|am)$/i, ' di mattina'); // normalizzati PRIMA di ereditare
        const q1 = /\s+((?:di|del|della)\s+(?:mattina|mattino|pomeriggio|sera|notte))$/i.exec(t1);
        // anche la seconda indicazione è normalizzata PRIMA: «9am», «9 pm» valgono da sole
        t2 = t2.replace(/\s*(?:p\.\s?m\.?|pm)$/i, ' di sera').replace(/\s*(?:a\.\s?m\.?|am)$/i, ' di mattina');
        // un orario già esplicito (fascia detta, oppure formato 24 ore come «21:30» o «0:15») non eredita nulla
        const h2 = parseInt(t2, 10), explicit24 = !isNaN(h2) && (h2 > 12 || h2 === 0);
        if (q1 && !explicit24 && !/(?:mattin|pomeriggio|sera|notte)/i.test(t2)) t2 += ' ' + q1[1];
        corr.push(m.trim()); return 'alle ' + t2;
      })
      .replace(new RegExp('\\b(' + DCORE + ')' + MARK + '(' + DCORE + ')(?![\\wÀ-ÿ])(?!\\s*[:.]\\d)', 'gi'), (m, d1, d2) => {
        // "il 20 gennaio 2027, anzi il 21" → "il 21 gennaio 2027": mese e anno della prima indicazione restano
        const mon = x => (new RegExp(MESI_FULL, 'i').exec(x) || [])[0], yr = x => (/\b(\d{4})\b/.exec(x) || [])[1];
        const day = x => /\b(\d{1,2}|primo)\b/i.test(x) && !/^(?:oggi|domani|dopodomani)$/i.test(x.trim());
        let out = d2;
        if (day(d2) && !mon(d2) && mon(d1)) out += ' ' + mon(d1);
        if (day(d2) && !yr(d2) && yr(d1) && mon(out)) out += ' ' + yr(d1); // anche cambiando mese: l'anno detto resta
        corr.push(m.trim()); return out;
      });
    }
    { const m = new RegExp('(?:^|\\s|,)(anzi|cioè|o meglio|scusa)(?![\\wÀ-ÿ])', 'i').exec(text); if (m) { const a = text.slice(0, m.index).split(/\s+/).slice(-3).join(' '), z = text.slice(m.index).split(/\s+/).filter(Boolean).slice(0, 5).join(' '); corrUnsure = (a + ' ' + z).replace(/^[\s,]+/, '').trim(); } }
    const TPRE = '\\b(alle|ore|dalle|per le|verso le|h)\\s+(\\d{1,2})';
    // unità e oggetti contabili: solo davanti a questi la cifra dopo la virgola è una quantità ("alle 10,30 documenti");
    // davanti a luoghi, preposizioni, promemoria, istruzioni ("alle 10,30 in via Roma") resta il minuto dell'orario
    const COUNT_UNIT = '(?:minut\\w*|min|sec|second[io]|or[ae]|euro|eur|documenti|documento|referti|referto|copie|fogli|esami|campioni|compresse|pastiglie|capsule|flaconi|provette|fiale|gocce|dosi|ricette|impegnative|lastre|radiografie|cd|giorni|settimane|mesi|anni|persone|pezzi|kg|chili|grammi|mg|ml|km|metri|posti|numeri)(?![\\wÀ-ÿ])';
    const QUALW = '(?:di|del|della)\\s+(?:mattina|mattino|pomeriggio|sera|notte)';
    let commaTime = null, commaAmb = null;
    text = text
      // "CUP 12/4,2 ore di attesa": la virgola senza spazio prima di una durata separa le parti
      .replace(/(\d),(\d{1,3}\s+(?:minut\w*|or[ae])(?![\wÀ-ÿ]))/gi, (m, a, b, i, str) => /\b(?:alle|ore|dalle|per le|verso le|h)\s+\d{1,2}$/i.test(str.slice(0, i + 1)) ? m : a + ', ' + b)
      // "alle 10,20 euro", "alle 10,30 minuti a piedi", "alle 10,30 documenti": dopo la virgola c'è una quantità, non i minuti
      // «alle 10,30 X» e «alle 10, 30 X» seguono la STESSA regola, a tre esiti:
      //  1) X è un'unità o un oggetto contabile («documenti», «euro», «min») → quantità, l'orario resta 10:00;
      //  2) X è certamente un'altra parte della frase (fine, luogo, medico, promemoria, istruzione, data) → 10:30
      //     (con lo spazio dopo la virgola si chiede comunque conferma);
      //  3) X è una parola che il parser non conosce («certificati», «fotografie») → ambiguo: niente si perde, conferma obbligatoria.
      .replace(new RegExp(TPRE + '\\s*,(\\s*)(\\d{1,3})(?![\\d:.])', 'gi'), (m, a, h, sp, mi, off, str) => {
        const rest = str.slice(off + m.length).replace(/^\s+/, '');
        if (new RegExp('^(?:€|' + COUNT_UNIT + ')', 'i').test(rest)) return a + ' ' + h + ', ' + mi;
        if (mi.length !== 2 || +mi > 59) return m;
        if (COMMA_SAFE.test(rest)) { if (sp) commaTime = m; return a + ' ' + h + ':' + mi; }
        commaAmb = (m + ' ' + rest.split(/[\s,;.]+/)[0]).trim(); return a + ' ' + h + ', ' + mi;
      })
      // "alle 10, 30" / "alle 10, 30 di sera" a fine parte: probabilmente 10:30, ma con la conferma

    const seg = segment(text);
    const r = parseCore(seg.apptText, now);
    if (r.title && new RegExp('(?:^|\\s)(?:e|meno)\\s+(?:mezz[ao]|un quarto|tre quarti|\\d{1,2})(?![\\wÀ-ÿ])|(?:^|\\s)(?:alle|ore|dalle)\\s+(?:\\d|' + WORDS_RE + ')|(?:^|\\s)(?:alle|dalle|verso le|per le)\\s+[a-zà-ÿ]', 'i').test(r.title)) {
      if (!r.time && !r.timeInvalid) r.timeInvalid = true; // orario citato ma non capito: quello vecchio non resta
      r.multiple = true; r.notes.push('Una parte dell\'orario non è chiara («' + r.title + '»): controlla l\'orario e conferma.');
    }
    if (commaAmb) { r.multiple = true; r.notes.push('Non è chiaro se «' + commaAmb + '» indica i minuti dell\'orario o una quantità: ho tenuto ' + (r.time || 'l\'ora') + ' e messo il numero nelle note. Controlla l\'orario e conferma.'); }
    if (commaTime) { r.multiple = true; r.notes.push('Ho letto «' + commaTime + '» come ' + (r.time || 'orario con i minuti') + ': controlla l\'orario e conferma.'); }
    if (corrUnsure) { r.multiple = true; r.notes.push('Hai corretto la frase («' + corrUnsure + '»), ma non è chiaro cosa: controlla data, ora e luogo.'); }
    // "domani alle 10 andare dal dentista": senza altro titolo, l'attività è il titolo (non una nota)
    if (!r.title && seg.infNotes.length) {
      const i = seg.notes.findIndex(n => n.startsWith(seg.infNotes[0])); const t = i >= 0 ? seg.notes.splice(i, 1)[0] : seg.infNotes[0];
      r.title = cap(t); r.found.unshift({ k: 'Titolo', v: r.title }); r.notes = r.notes.filter(n => !/Manca il titolo/.test(n));
    }
    if (corr.length) { r.corrected = true; r.multiple = true; r.notes.push('Hai corretto la frase («' + corr.join('», «') + '»): ho usato la seconda indicazione. Controlla data e ora e conferma.'); }
    r.segments = { appuntamento: seg.apptText, promemoria: seg.reminder.join(', '), indirizzo: seg.address, note: [...arrival, ...seg.notes].join('. '), nonInterpretato: seg.unparsed.join(', ') };
    // tutte le richieste di promemoria (parte principale + parti dedicate) decise INSIEME
    let reqs = r.remReq;
    if (seg.reminder.length) {
      const rp = parseCore(seg.reminder.join(', '), now, { reminderOnly: true });
      reqs = reqs.concat(rp.remReq);
      // testo residuo della parte «promemoria»: va nelle note con un avviso, salvo che sia solo riempitivo
      // o ripeta parole già nel titolo ("ricordami la visita un'ora prima")
      const rest = (rp.rest || '').replace(FILLER_RE, ' ').replace(/\s+/g, ' ').trim();
      const known = seg.apptText.toLowerCase();
      const words = rest.toLowerCase().match(/[a-zà-ÿ0-9]{3,}/g) || [];
      if (rest && words.some(w => !known.includes(w) && !FILLER_WORDS.test(w))) seg.unparsed.push(rp.rest.replace(/^(?:(?:e|ed|di|che|poi|me|mi|lo|ce)\s+)+/i, '').trim());
    }
    r.remReq = byPos(reqs, text);
    decideReminder(r, reqs);
    if (seg.addresses.length) {
      const a = seg.addresses.map(cap).join(' / ');
      r.location = r.location && !r.location.toLowerCase().includes(seg.addresses[0].toLowerCase()) ? r.location + ', ' + a : a;
      r.found = r.found.filter(f => f.k !== 'Luogo'); r.found.push({ k: 'Luogo', v: r.location });
      if (seg.addresses.length > 1) { r.multipleAddress = true; r.notes.push('La frase contiene più indirizzi (' + seg.addresses.join('; ') + '): controlla il luogo.'); }
    }
    if (seg.facilities.length) { // "ospedale San Luca": struttura sanitaria (anche dopo una virgola)
      const low = text.toLowerCase(); const byKey = new Map();
      for (const f of seg.facilities) { const k = f.toLowerCase().replace(/\s+/g, ' '); const c = byKey.get(k); if (!c || (/[A-Z]/.test(f.slice(1)) && !/[A-Z]/.test(c.slice(1)))) byKey.set(k, f); }
      const fac = [...byKey.values()].map(cap).sort((a, b) => low.indexOf(a.toLowerCase()) - low.indexOf(b.toLowerCase()));
      const loc = r.location && !fac.some(f => r.location.toLowerCase().includes(f.toLowerCase())) ? r.location : null;
      r.location = [fac.join(' / '), loc].filter(Boolean).join(', ');
      if (fac.length > 1) { r.multipleAddress = true; r.notes.push('La frase contiene più strutture (' + fac.join('; ') + '): controlla il luogo.'); }
      r.found = r.found.filter(f => f.k !== 'Luogo'); r.found.push({ k: 'Luogo', v: r.location });
    }
    if (seg.places.length) { // "stanza 12", "ambulatorio 3": completano il luogo
      r.location = [r.location, ...seg.places.map(cap)].filter(Boolean).join(', ');
      r.found = r.found.filter(f => f.k !== 'Luogo'); r.found.push({ k: 'Luogo', v: r.location });
    }
    // indirizzo che compare in una nota: resta nella nota; se manca il luogo viene solo PROPOSTO (pulsante nella scheda)
    if (seg.noteAddrs.length && !r.location) {
      r.noteAddress = cap(seg.noteAddrs[0]);
      r.notes.push('Nelle note c\'è un indirizzo («' + seg.noteAddrs[0] + '»): se è il luogo dell\'appuntamento, usa il pulsante sotto «Luogo».');
    }
    { // una parte non interpretata che sembra un orario: l'orario va controllato (mai tenuto quello vecchio in silenzio)
      // anche una parola sconosciuta dopo «alle/dalle/verso le…» («alle xx», trascrizione malformata) è un orario citato ma non capito
      const hint = seg.unparsed.find(u => new RegExp('\\b(?:alle|ore|dalle|per le|verso le|h|all[’\'])\\s*(?:\\d|(?:' + WORDS_RE + ')(?![\\wÀ-ÿ]))|(?:^|\\s)(?:alle|dalle|verso le|per le)\\s+[a-zà-ÿ]|^(?:ore|h)\\s+[a-zà-ÿ]|\\b\\d{1,2}\\s*[:.]\\s*\\d|\\bmezzogiorno\\b|\\bmezzanotte\\b', 'i').test(u));
      const dhint = seg.unparsed.find(u => new RegExp('\\b(?:oggi|domani|dopodomani|' + WD.slice(1, -1) + ')\\b|\\b' + MESE_RE + '(?![\\wÀ-ÿ])|\\b(?:il|l[’\'])\\s*\\d{1,2}\\b', 'i').test(u));
      if (dhint) {
        if (!r.date && !r.dateCandidates.length && !r.dateInvalid) { r.dateInvalid = true; r.notes.push('Non ho capito la data in «' + dhint + '»: inseriscila tu.'); }
        else r.multiple = true;
      }
      if (hint) {
        if (!r.time && !r.timeCandidates.length && !r.timeInvalid) { r.timeInvalid = true; r.notes.push('Non ho capito l\'orario in «' + hint + '»: inseriscilo tu.'); }
        else r.multiple = true;
      }
    }
    const extra = [...arrival, ...seg.notes, ...seg.unparsed].map(cap);
    if (extra.length) { r.extraNotes = extra.join('. '); r.found.push({ k: 'Note', v: r.extraNotes }); }
    if (seg.unparsed.length) { r.unparsed = seg.unparsed.join(', '); r.notes.push('Non ho interpretato «' + r.unparsed + '»: l\'ho aggiunto alle note, controlla.'); }
    // il tipo (medico/personale) guarda tutta la frase, note comprese
    const MED = /(visit|dott|medic|dentist|analisi|esam|prelievo|digiun|impegnativ|ospedal|clinic|ambulator|asl|fisio|terapi|ecograf|vaccin)/i;
    if (r.kind !== 'medico' && MED.test(text)) r.kind = 'medico';
    return r;
  }

  const api = { MAX_REMINDER_MIN, reminderParts, timeAmbiguous, segment, timeExists, parse, isValidYmd, isValidTime, fmtLong, fmtShort, ymd, fromYmd, addDays, reminderTime, reminderLabel, REMINDER_OPTIONS, MESI, GIORNI };
  root.AgendaParser = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
