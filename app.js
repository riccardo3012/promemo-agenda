/* Agenda appuntamenti – logica dell'app (nessun server, dati in IndexedDB) */
{
const P = window.AgendaParser;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const todayYmd = () => P.ymd(new Date());
const IN_ARTIFACT = !!window.claude;
/* App Android: la stessa pagina gira dentro l'app (cartella android/) e questo oggetto dà accesso a sveglie, file e
   calendario del telefono. Nel browser non esiste e tutto funziona come prima. */
const NATIVE = window.PromemoAndroid || null;
const SITE = 'https://riccardo3012.github.io/promemo-agenda/';
const ANDROID_VERSION = '1.1.3'; // ultima versione dell'app Android pubblicata sul sito
const ANDROID_INVITO = false; // avviso nella pagina Oggi: da attivare quando l'app è stata provata su telefoni veri
const ANDROID_APK = 'scarica/Promemo-' + ANDROID_VERSION + '.apk';

/* ---------- Archivio: IndexedDB con ripiego in memoria ---------- */
const DB = {
  db: null, mem: new Map(), meta: new Map(), ok: true,
  stuck: false,      // l'archivio esiste ma non ha risposto: NON si passa alla memoria, si riprova
  WAIT_START: 4000,  // attesa massima perché l'operazione inizi (un'altra finestra può tenere occupato l'archivio)
  WAIT_END: 20000,   // attesa massima per finirla
  /* La memoria si usa SOLO se il browser ha detto che l'archivio non è disponibile (ok = false), mai mentre
     l'archivio si sta ancora aprendo: quello che finisse in memoria in quel momento andrebbe perso. */
  get useMem() { return !this.db && !this.stuck && !this.ok; },
  opening: null,     // apertura in corso, condivisa da tutte le operazioni che la aspettano
  open() { return this.opening ||= this.openOnce().finally(() => { this.opening = null; }); },
  /* ogni operazione aspetta che la prima apertura sia finita (vedi sotto DB) */
  async ready() { if (!this.db && !this.stuck && this.ok) await this.open(); },
  openOnce() {
    return new Promise(res => {
      let late = false;
      const end = ok => { clearTimeout(timer); res(ok); };
      const timer = setTimeout(() => { late = true; this.stuck = true; res(false); }, this.WAIT_START);
      try {
        const rq = indexedDB.open('agenda-appuntamenti', 1);
        rq.onupgradeneeded = () => {
          const db = rq.result;
          const st = db.createObjectStore('appuntamenti', { keyPath: 'id' });
          st.createIndex('date', 'date');
          db.createObjectStore('meta');
        };
        rq.onsuccess = () => {
          const db = rq.result;
          if (late) { db.close(); return; }
          // il browser può chiudere la connessione (memoria scarsa, app in sospensione): si riapre al prossimo uso
          db.onclose = () => { if (this.db === db) { this.db = null; this.stuck = true; } };
          db.onversionchange = () => { db.close(); db.onclose(); };
          this.db = db; this.stuck = false; this.ok = true; end(true);
        };
        // «blocked» NON è un errore: un'altra finestra sta usando l'archivio e l'apertura può ancora riuscire.
        // Si continua ad aspettare (fino a WAIT_START, poi vale «stuck»), senza passare alla memoria temporanea.
        rq.onerror = () => { if (!late) { this.ok = false; end(false); } };
      } catch { this.ok = false; end(false); }
    });
  },
  /* Tutte le operazioni sull'archivio passano da qui. Se l'archivio non risponde entro il tempo massimo
     l'operazione viene ANNULLATA (quindi non può completarsi più tardi di nascosto), si riapre la
     connessione e si riprova una volta; poi si restituisce un errore invece di aspettare all'infinito.
     body(st, fail) prepara le richieste e restituisce la funzione che fornisce il risultato. */
  async run(store, mode, body) {
    for (let n = 0; ; n++) {
      try {
        if (!this.db && !await this.open()) throw this.stuckError();
        return await this.once(store, mode, body);
      } catch (e) {
        if (n || !e?.retry) throw e;
        const old = this.db; this.db = null; this.stuck = true;
        try { old?.close(); } catch { }
      }
    }
  },
  stuckError() { const e = new Error('l’archivio del telefono non risponde'); e.stuck = true; return e; },
  once(store, mode, body) {
    return new Promise((res, rej) => {
      let t, timer, err = null, result;
      try { t = this.db.transaction(store, mode); }
      catch (e) { const x = new Error(e?.message || 'errore'); x.retry = e?.name === 'InvalidStateError'; rej(x); return; } // connessione chiusa dal browser
      const giveUp = () => {
        const e = this.stuckError();
        try { t.abort(); e.retry = true; } catch { } // già in chiusura: esito sconosciuto, non si ripete
        rej(e);
      };
      const fail = e => { err = e; try { t.abort(); } catch { } };
      t.oncomplete = () => { clearTimeout(timer); try { res(result?.()); } catch (e) { rej(e); } };
      t.onerror = () => { clearTimeout(timer); rej(err || t.error); };
      t.onabort = () => { clearTimeout(timer); rej(err || t.error || new Error('Operazione annullata')); };
      timer = setTimeout(giveUp, this.WAIT_START);
      const st = t.objectStore(store);
      // la prima risposta dice che l'operazione è partita: da qui vale l'attesa più lunga
      st.getKey('-').onsuccess = () => { clearTimeout(timer); timer = setTimeout(giveUp, this.WAIT_END); };
      try { result = body(st, fail); }
      catch (e) { clearTimeout(timer); fail(e); rej(e); }
    });
  },
  tx(store, mode, fn) {
    return this.run(store, mode, st => { const out = fn(st); return () => out && 'result' in out ? out.result : undefined; });
  },
  async all() { return !this.useMem ? this.tx('appuntamenti', 'readonly', s => s.getAll()) : [...this.mem.values()]; },
  async put(a) { return !this.useMem ? this.tx('appuntamenti', 'readwrite', s => s.put(a)) : void this.mem.set(a.id, a); },
  async putMany(arr) { return !this.useMem ? this.tx('appuntamenti', 'readwrite', s => arr.forEach(a => s.put(a))) : arr.forEach(a => this.mem.set(a.id, a)); },
  async del(id) { return !this.useMem ? this.tx('appuntamenti', 'readwrite', s => s.delete(id)) : void this.mem.delete(id); },
  /* Inserisce solo record NUOVI: se un id esiste già non viene toccato (mai sovrascrivere dati reali) */
  async addMany(arr) {
    if (this.useMem) { let n = 0; arr.forEach(a => { if (!this.mem.has(a.id)) { this.mem.set(a.id, a); n++; } }); return n; }
    return this.run('appuntamenti', 'readwrite', (st, fail) => {
      let n = 0;
      arr.forEach(a => { const g = st.getKey(a.id); g.onsuccess = () => { if (g.result === undefined) { st.add(a); n++; } }; });
      return () => n;
    });
  },
  /* Cancella solo i record che, riletti NELLA transazione, soddisfano ancora la condizione
     (es. un esempio appena modificato in un'altra finestra non viene cancellato) */
  async delWhere(ids, pred) {
    if (this.useMem) { let n = 0; ids.forEach(id => { const c = this.mem.get(id); if (c && pred(c)) { this.mem.delete(id); n++; } }); return n; }
    return this.run('appuntamenti', 'readwrite', (st, fail) => {
      let n = 0;
      ids.forEach(id => { const g = st.get(id); g.onsuccess = () => { if (g.result && pred(g.result)) { st.delete(id); n++; } }; });
      return () => n;
    });
  },
  async delMany(ids) { return !this.useMem ? this.tx('appuntamenti', 'readwrite', s => ids.forEach(id => s.delete(id))) : ids.forEach(id => this.mem.delete(id)); },
  // Ripristino "sostituisci tutto": cancellazione e scrittura nella STESSA transazione.
  // Se una scrittura fallisce, la transazione si annulla e i dati precedenti restano.
  async replaceAll(arr) {
    if (this.useMem) { const m = new Map(); arr.forEach(a => m.set(a.id, a)); this.mem = m; return; }
    return this.tx('appuntamenti', 'readwrite', s => { s.clear(); arr.forEach(a => s.put(a)); });
  },
  /* Lettura e scrittura nella STESSA transazione: si modifica sempre la versione più recente
     del record (anche se un'altra scheda dell'app l'ha appena cambiata). fn(cur) restituisce il
     nuovo record, oppure null per non scrivere nulla; se lancia un errore non si scrive niente. */
  async mutate(id, fn) {
    if (this.useMem) { const cur = this.mem.get(id); const nx = fn(cur ? { ...cur } : undefined); if (nx) this.mem.set(id, nx); return nx || null; }
    return this.run('appuntamenti', 'readwrite', (st, fail) => {
      let out = null;
      const g = st.get(id);
      g.onsuccess = () => {
        try { const nx = fn(g.result); if (nx) { st.put(nx); out = nx; } }
        catch (e) { fail(e); }
      };
      return () => out;
    });
  },
  /* Ripristino: confronto con i dati ATTUALI dell'archivio e scrittura in un'unica transazione.
     Dati dell'appuntamento e stato del promemoria vengono fusi SEPARATAMENTE:
     - dati: con «Aggiungi» vince la versione modificata più di recente; con «Sostituisci tutto» il backup;
     - stato del promemoria (stesso appuntamento e stesso momento del promemoria): vince lo stato più avanzato
       (in attesa < da leggere < scaduto < visualizzato), ma solo tra stati REALI. Uno stato dedotto (vecchio
       backup senza stato) non prende mai il posto di uno stato reale presente sul telefono.
     Restituisce gli appuntamenti scritti. */
  async importMany(arr, replace) {
    const rank = st => REM_RANK[st] ?? -1;
    const strip = a => { const { _deduced, ...x } = a; return x; };
    const mergeState = (target, a, cur) => {
      // target = record che verrà scritto; a = riga del backup; cur = record attuale (se esiste)
      if (!cur || !a.remFor || !sameRem(cur, a) || !isRemState(cur.remState)) return target;
      let st;
      if (a._deduced) st = cur.remState;                                   // stato del file solo dedotto: vince il reale
      else st = rank(cur.remState) > rank(a.remState) ? cur.remState : a.remState;
      return { ...target, remState: st, remFor: a.remFor, ...(a.remKey ? { remKey: a.remKey } : {}), ...(cur.notifiedAt && !target.notifiedAt ? { notifiedAt: cur.notifiedAt } : {}) };
    };
    const plan = curList => {
      const cur = new Map(curList.map(x => [x.id, x]));
      const out = [];
      for (const a of arr) {
        const c = cur.get(a.id);
        const dataFromBackup = replace || !c || (a.updatedAt || '') >= (c.updatedAt || '');
        if (dataFromBackup) out.push(strip(mergeState(a, a, c)));
        else {
          // dati locali più recenti: si tengono, ma lo stato di lettura del backup può aggiornarli
          const m = mergeState(c, a, c);
          if (m.remState !== c.remState) out.push(m);
        }
      }
      return out;
    };
    if (this.useMem) { const list = plan([...this.mem.values()]); if (replace) this.mem = new Map(); list.forEach(a => this.mem.set(a.id, a)); return list; }
    return this.run('appuntamenti', 'readwrite', (st, fail) => {
      let list = [];
      const g = st.getAll();
      g.onsuccess = () => {
        list = plan(g.result);
        if (replace) st.clear(); // «Sostituisci tutto»: restano solo gli appuntamenti del backup
        list.forEach(a => st.put(a));
      };
      return () => list;
    });
  },
  /* Esempi: inseriti solo se nell'archivio non ce ne sono già (controllo e inserimento nella STESSA
     transazione: due tocchi rapidi non creano doppioni) */
  async addDemosIfNone(arr, isDemoFn) {
    if (this.useMem) { if ([...this.mem.values()].some(isDemoFn)) return 0; arr.forEach(a => this.mem.set(a.id, a)); return arr.length; }
    return this.run('appuntamenti', 'readwrite', (st, fail) => {
      let n = 0;
      const g = st.getAll();
      g.onsuccess = () => { if (g.result.some(isDemoFn)) return; arr.forEach(a => { if (!g.result.some(c => c.id === a.id)) { st.add(a); n++; } }); };
      return () => n;
    });
  },
  async clear() { return !this.useMem ? this.tx('appuntamenti', 'readwrite', s => s.clear()) : this.mem.clear(); },
  async getMeta(k) { return !this.useMem ? this.tx('meta', 'readonly', s => s.get(k)) : this.meta.get(k); },
  async setMeta(k, v) { return !this.useMem ? this.tx('meta', 'readwrite', s => s.put(v, k)) : void this.meta.set(k, v); }
};
for (const k of ['all', 'put', 'putMany', 'del', 'addMany', 'delWhere', 'delMany', 'mutate', 'importMany', 'addDemosIfNone', 'clear', 'getMeta', 'setMeta', 'replaceAll']) {
  const op = DB[k];
  DB[k] = async function (...args) { await this.ready(); return op.apply(this, args); };
}

let items = [];
const startOf = a => { const d = P.fromYmd(a.date); if (!a.allDay && a.time) { const [h, m] = a.time.split(':').map(Number); d.setHours(h, m); } return d; };
const cmp = (a, b) => (a.date + (a.allDay ? '00:00' : a.time || '00:00')).localeCompare(b.date + (b.allDay ? '00:00' : b.time || '00:00'));
const isUpcoming = (a, now = new Date()) => a.allDay ? a.date >= P.ymd(now) : startOf(a).getTime() + 60 * 60000 > now.getTime();
const isDemo = a => !!a.demo && a.source === 'esempio' && a.updatedAt === a.createdAt;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

let archiveRead = false; // almeno una lettura dell'archivio riuscita: prima di allora «items» vuoto non significa «nessun appuntamento»
async function reload() {
  items = (await DB.all()).sort(cmp);
  archiveRead = true;
  storageOk();
  renderAll();
  nativeSync();
}
/* Dopo una scrittura riuscita: se la rilettura non riesce si aggiorna comunque lo schermo con apply(items) */
async function reloadOr(apply) {
  try { await reload(); } catch { items = apply(items).sort(cmp); renderAll(); nativeSync(); }
}
/* Più schede o finestre dell'app aperte: dopo ogni modifica le altre ricaricano i dati */
const bc = 'BroadcastChannel' in window ? new BroadcastChannel('agenda-appuntamenti') : null;
const changed = () => { try { bc?.postMessage('changed'); } catch { } };
if (bc) bc.onmessage = ev => {
  if (ev.data && typeof ev.data === 'object' && 'privacyNotif' in ev.data) { privacyNotif = !!ev.data.privacyNotif; $('#privacyNotif').checked = privacyNotif; return; } reload().catch(() => { }).then(() => { if (D.dlg.open && D.a) { const a = items.find(x => x.id === D.a.id); a ? openDetail(a.id, true) : D.dlg.close(); } }); };

/* ---------- Stato dei promemoria ----------
   pending  = in attesa (programmato)
   due      = scattato, da leggere (resta finché l'utente non preme «Ho visto»)
   seen     = visualizzato
   expired  = appuntamento passato senza che il promemoria sia stato confermato
   remFor memorizza il momento del promemoria a cui si riferisce lo stato: se l'appuntamento
   viene spostato, il promemoria torna «in attesa». */
const REM_LABEL = { pending: 'In attesa', due: 'Da leggere', seen: 'Visualizzato', expired: 'Scaduto, non confermato' };
const REM_RANK = { pending: 0, due: 1, expired: 2, seen: 3 };
const isRemState = v => typeof v === 'string' && Object.prototype.hasOwnProperty.call(REM_LABEL, v);
/* remKey = i dati da cui si calcola il promemoria (data, ora, anticipo). Cambiando fuso orario il momento (remFor)
   si sposta, ma il promemoria è lo stesso: lo stato resta valido. */
const remKey = a => [a.date, a.allDay ? '' : a.time, a.reminder].join('|');
const remSame = (x, a, t) => x.remFor === t || (!!x.remKey && x.remKey === remKey(a));
const sameRem = (x, y) => x.remFor === y.remFor || (!!x.remKey && x.remKey === y.remKey);
function remState(a) {
  const t = P.reminderTime(a);
  if (!t) return null;
  if (remSame(a, a, t) && isRemState(a.remState)) return a.remState;
  if (a.remFor == null && a.notifiedAt) return isUpcoming(a) ? 'due' : 'seen'; // dati della 1.0.3
  return 'pending';
}
/* Dati salvati prima della 1.1.1: si aggiunge remKey finché il fuso è ancora quello in cui sono stati scritti */
async function addRemKeys() {
  const ok = c => c && !c.remKey && c.remFor && c.remState && P.reminderTime(c) === c.remFor;
  for (const { id } of items.filter(ok)) {
    try {
      const upd = await DB.mutate(id, c => ok(c) ? { ...c, remKey: remKey(c) } : null);
      const i = upd ? items.findIndex(x => x.id === id) : -1; if (i >= 0) items[i] = upd;
    } catch { return; } // si riprova alla prossima apertura
  }
}
/* stato iniziale per un appuntamento nuovo o modificato */
function initRem(a, base) {
  const t = P.reminderTime(a);
  delete a.remState; delete a.remFor; delete a.remKey; delete a.notifiedAt;
  if (!t) return a;
  a.remKey = remKey(a);
  if (base && remSame(base, a, t) && base.remState) { a.remState = base.remState; a.remFor = t; if (base.notifiedAt) a.notifiedAt = base.notifiedAt; }
  else { a.remFor = t; a.remState = isUpcoming(a) ? 'pending' : 'seen'; }
  return a;
}

/* ---------- Utilità di formato ---------- */
const timeLbl = a => a.allDay ? 'Tutto il giorno' : a.time.replace(':', '.');
function dayLabel(ymd) {
  const t = todayYmd(), tm = P.ymd(P.addDays(new Date(), 1));
  if (ymd === t) return 'Oggi · ' + P.fmtLong(ymd);
  if (ymd === tm) return 'Domani · ' + P.fmtLong(ymd);
  return P.fmtLong(ymd);
}
function relative(a) {
  const now = new Date(), s = startOf(a);
  const days = Math.round((P.fromYmd(a.date) - P.fromYmd(todayYmd())) / 864e5);
  if (days === 0) {
    if (a.allDay) return 'oggi';
    const min = Math.round((s - now) / 60000);
    if (min <= 0) return 'in corso';
    if (min < 60) return 'tra ' + min + ' min';
    return 'tra ' + Math.round(min / 60) + ' h';
  }
  if (days === 1) return 'domani';
  if (days < 0) return days === -1 ? 'ieri' : days * -1 + ' giorni fa';
  return 'tra ' + days + ' giorni';
}
const ICON = {
  pin: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0119 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  bell: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 16V11a6 6 0 1112 0v5l1.5 2h-15zM10 20.5a2 2 0 004 0"/></svg>',
  cal: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  clock: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  note: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 4h14v16H5zM8 9h8M8 13h8M8 17h5"/></svg>',
  tag: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/></svg>'
};

function itemHTML(a, opts = {}) {
  const past = !isUpcoming(a);
  const d = P.fromYmd(a.date);
  return `<button type="button" class="item ${a.kind === 'medico' ? 'med' : 'per'}${past ? ' past' : ''}" data-open="${esc(a.id)}">
    <span class="t">${a.allDay ? 'Giorno' : esc(a.time.replace(':', '.'))}${opts.showDate ? `<small>${esc(P.fmtShort(a.date))}</small>` : ''}</span>
    <span><b>${esc(a.title)}</b><span class="s">${a.location ? `<span>${ICON.pin} ${esc(a.location)}</span>` : ''}${a.reminder && a.reminder !== 'none' ? `<span>${ICON.bell} ${esc(P.reminderLabel(a.reminder))}</span>` : ''}<span class="tag ${a.kind === 'medico' ? '' : 'per'}">${a.kind === 'medico' ? 'Medico' : 'Personale'}</span></span></span>
  </button>`;
}

/* ---------- Vista Oggi ---------- */
function renderToday() {
  $('#todayLbl').textContent = P.fmtShort(todayYmd());
  const up = items.filter(a => isUpcoming(a));
  const next = up[0];
  $('#demoBanner').classList.toggle('hide', !items.some(isDemo));
  const box = $('#nextBox');
  if (!next) {
    box.innerHTML = `<div class="empty"><h2>Nessun appuntamento in arrivo</h2><p>Tocca <strong>+ Appuntamento</strong> e scrivi o detta una frase, ad esempio «Analisi del sangue giovedì alle 8 all'ospedale».</p>${items.length ? '' : '<button class="btn" type="button" id="emptyDemo">Prova con appuntamenti di esempio</button>'}</div>`;
    $('#emptyDemo')?.addEventListener('click', loadDemo);
  } else {
    const d = P.fromYmd(next.date);
    box.innerHTML = `<div class="hero">
      <span class="bigdate" aria-hidden="true">${d.getDate()}</span>
      <div class="k">Prossimo appuntamento · ${next.kind === 'medico' ? 'medico' : 'personale'}</div>
      <h2>${esc(next.title)}</h2>
      <div class="when">${esc(P.fmtLong(next.date))}${next.allDay ? ', tutto il giorno' : ', ore ' + esc(next.time.replace(':', '.'))}</div>
      <div class="meta">${next.location ? `<span>${ICON.pin} ${esc(next.location)}</span>` : ''}${next.reminder && next.reminder !== 'none' ? `<span>${ICON.bell} ${esc(P.reminderLabel(next.reminder))}</span>` : ''}</div>
      <span class="rel">${esc(relative(next))}</span>
      <button class="open" type="button" data-open="${esc(next.id)}" aria-label="Apri ${esc(next.title)}"></button>
    </div>`;
  }
  const rest = up.slice(1);
  const groups = new Map();
  rest.forEach(a => { if (!groups.has(a.date)) groups.set(a.date, []); groups.get(a.date).push(a); });
  let html = '';
  if (rest.length) {
    html += '<h3 class="sec">Nei prossimi giorni</h3>';
    let n = 0;
    for (const [day, arr] of groups) {
      if (n++ > 40) break;
      html += `<div class="day"><div class="dl"><span style="text-transform:capitalize">${esc(dayLabel(day))}</span><span>${arr.length > 1 ? arr.length + ' appuntamenti' : ''}</span></div>${arr.map(a => itemHTML(a)).join('')}</div>`;
    }
  }
  $('#upcoming').innerHTML = html;
  renderReminderBanner();
}
function renderReminderBanner() {
  const b = $('#remBanner');
  const list = items.filter(a => { const st = remState(a); return st === 'due' || st === 'expired'; });
  if (!list.length) { b.classList.add('hide'); b.innerHTML = ''; return; }
  b.classList.remove('hide');
  b.innerHTML = `<p style="flex-basis:100%"><strong>Promemoria da leggere</strong></p>` + list.map(a => {
    const exp = remState(a) === 'expired';
    return `<p>${esc(a.title)} – ${esc(P.fmtShort(a.date))}${a.allDay ? '' : ' alle ' + esc(a.time.replace(':', '.'))} (${exp ? 'appuntamento già passato' : esc(relative(a))})</p><button type="button" data-seen="${esc(a.id)}" data-for="${P.reminderTime(a)}">Ho visto</button>`;
  }).join('') + (list.length > 1 ? '<button type="button" data-seen="*">Ho visto tutti</button>' : '');
}
/* entries: [{ id, at }] dove at è il momento del promemoria che l'utente ha visto sullo schermo.
   Se nel frattempo (es. in un'altra finestra) l'appuntamento è stato spostato, il NUOVO promemoria non
   viene segnato come letto. */
async function markSeen(entries) {
  let stale = 0;
  for (const { id, at } of entries) {
    try {
      const res = await DB.mutate(id, cur => {
        if (!cur) return null;
        const t = P.reminderTime(cur);
        if (at != null && t !== at) { stale++; return null; }
        const st = remState(cur);
        if (st !== 'due' && st !== 'expired') return null;
        return { ...cur, remState: 'seen', remFor: t, remKey: remKey(cur) };
      });
      void res;
    } catch (e) { storageProblem('Non è stato possibile registrare la lettura del promemoria (' + (e?.message || 'errore') + ').'); }
  }
  if (stale) toast('Il promemoria è stato cambiato in un’altra finestra: controlla quello aggiornato.', 4200);
  changed();
  try { await reload(); } catch { }
  if (D.dlg.open && D.a) openDetail(D.a.id, true); // il dettaglio aperto mostra subito il nuovo stato
}

/* ---------- Calendario ---------- */
/* Una sola data di riferimento (cursor = sel) condivisa da settimana, mese e anno:
   cambiando vista si resta sempre sullo stesso giorno. */
const cal = { view: 'week', cursor: P.fromYmd(todayYmd()), sel: todayYmd() };
function calRef(d) { cal.cursor = new Date(d.getFullYear(), d.getMonth(), d.getDate()); cal.sel = P.ymd(cal.cursor); }
const clampDay = (y, m, d) => new Date(y, m, Math.min(d, new Date(y, m + 1, 0).getDate()));
const DOW = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'];
const mondayOf = d => P.addDays(d, -((d.getDay() + 6) % 7));
const byDate = () => { const m = new Map(); items.forEach(a => { if (!m.has(a.date)) m.set(a.date, []); m.get(a.date).push(a); }); return m; };

function renderCal() {
  $$('.seg [data-cv]').forEach(b => b.setAttribute('aria-pressed', b.dataset.cv === cal.view));
  const map = byDate();
  const c = cal.cursor, body = $('#calBody');
  if (cal.view === 'week') {
    const mon = mondayOf(c), sun = P.addDays(mon, 6);
    $('#calLabel').textContent = mon.getMonth() === sun.getMonth()
      ? `${mon.getDate()}–${sun.getDate()} ${P.MESI[sun.getMonth()]} ${sun.getFullYear()}`
      : `${mon.getDate()} ${P.MESI[mon.getMonth()].slice(0, 3)} – ${sun.getDate()} ${P.MESI[sun.getMonth()].slice(0, 3)} ${sun.getFullYear()}`;
    let h = '<div class="week">';
    for (let i = 0; i < 7; i++) {
      const d = P.addDays(mon, i), k = P.ymd(d), arr = map.get(k) || [];
      h += `<div class="wd${k === todayYmd() ? ' today' : ''}"><button type="button" class="n" data-new="${k}" aria-label="Nuovo appuntamento ${esc(P.fmtLong(k))}"><b>${d.getDate()}</b><span>${DOW[i]}</span></button><div>${arr.length ? arr.map(a => itemHTML(a)).join('') : `<button type="button" class="free" data-new="${k}">Libero · tocca per aggiungere</button>`}</div></div>`;
    }
    body.innerHTML = h + '</div>';
  } else if (cal.view === 'month') {
    const y = c.getFullYear(), m = c.getMonth();
    $('#calLabel').textContent = P.MESI[m] + ' ' + y;
    const first = new Date(y, m, 1), start = mondayOf(first);
    let h = '<div class="mgrid">' + DOW.map(d => `<div class="h">${d}</div>`).join('');
    for (let i = 0; i < 42; i++) {
      const d = P.addDays(start, i), k = P.ymd(d);
      if (i >= 35 && d.getMonth() !== m) break;
      const arr = map.get(k) || [];
      h += `<button type="button" data-day="${k}" class="${d.getMonth() !== m ? 'out' : ''}${k === todayYmd() ? ' today' : ''}" aria-pressed="${k === cal.sel}" aria-label="${esc(P.fmtLong(k))}${arr.length ? ', ' + arr.length + ' appuntamenti' : ''}">${d.getDate()}<span class="dots">${arr.slice(0, 3).map(a => `<i class="${a.kind === 'medico' ? '' : 'per'}"></i>`).join('')}</span></button>`;
    }
    h += '</div><div id="dayList"></div>';
    body.innerHTML = h;
    const arr = map.get(cal.sel) || [];
    $('#dayList').innerHTML = `<div class="day"><div class="dl"><span style="text-transform:capitalize">${esc(dayLabel(cal.sel))}</span><button class="txtbtn" type="button" data-new="${cal.sel}">+ Aggiungi</button></div>${arr.length ? arr.map(a => itemHTML(a)).join('') : '<p style="color:var(--mut);margin:4px 0">Nessun appuntamento.</p>'}</div>`;
  } else {
    const y = c.getFullYear();
    $('#calLabel').textContent = 'Anno ' + y;
    const yi = items.filter(a => a.date.startsWith(y + '-'));
    const med = yi.filter(a => a.kind === 'medico').length;
    const counts = Array.from({ length: 12 }, (_, m) => yi.filter(a => +a.date.slice(5, 7) === m + 1).length);
    const max = Math.max(1, ...counts);
    let h = `<div class="ysum"><div><b>${yi.length}</b><span>appuntamenti</span></div><div class="m"><b>${med}</b><span>medici</span></div><div><b>${yi.length - med}</b><span>personali</span></div></div><div class="ygrid">`;
    const now = new Date();
    for (let m = 0; m < 12; m++) {
      const first = new Date(y, m, 1), lead = (first.getDay() + 6) % 7, nd = new Date(y, m + 1, 0).getDate();
      let mini = '';
      for (let i = 0; i < lead; i++) mini += '<i class="e"></i>';
      for (let d = 1; d <= nd; d++) {
        const arr = map.get(`${y}-${pad(m + 1)}-${pad(d)}`) || [];
        mini += `<i class="${arr.length ? (arr.some(a => a.kind === 'medico') ? 'on' : 'onp') : ''}"></i>`;
      }
      h += `<button type="button" class="ymon${y === now.getFullYear() && m === now.getMonth() ? ' cur' : ''}" data-month="${m}"><div class="hd"><b>${P.MESI[m]}</b><span>${counts[m] || '–'}</span></div><div class="mini">${mini}</div><div class="bar"><i style="width:${counts[m] / max * 100}%"></i></div></button>`;
    }
    body.innerHTML = h + '</div>';
  }
}
function calMove(dir) {
  const c = cal.cursor;
  if (cal.view === 'week') calRef(P.addDays(c, 7 * dir));
  else if (cal.view === 'month') calRef(clampDay(c.getFullYear(), c.getMonth() + dir, c.getDate()));
  else calRef(clampDay(c.getFullYear() + dir, c.getMonth(), c.getDate()));
  renderCal();
}

/* ---------- Altro / Backup ---------- */
function renderAltro() {
  const n = items.length, demo = items.filter(isDemo).length;
  $('#dataInfo').textContent = n ? `${n} appuntament${n === 1 ? 'o salvato' : 'i salvati'} su questo dispositivo${demo ? ` (di cui ${demo} di esempio)` : ''}.` : 'Nessun appuntamento salvato su questo dispositivo.';
  $('#appUrl').value = appUrl();
  $('#shareBackupBtn').classList.toggle('hide', !canShareFiles());
  renderNotif();
}
const appUrl = () => NATIVE ? SITE : location.origin + location.pathname;

function renderAll() { renderToday(); renderCal(); renderAltro(); }

/* ---------- Navigazione ---------- */
function route() {
  const t = (location.hash || '#oggi').slice(1);
  const tab = ['oggi', 'calendario', 'altro'].includes(t) ? t : 'oggi';
  $$('section.view').forEach(s => s.classList.toggle('hide', s.id !== 'v-' + tab));
  $$('nav.tabs a').forEach(a => a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  window.scrollTo(0, 0);
}

/* ---------- Toast ---------- */
let toastT;
function toast(msg, ms = 2800) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms);
}

/* ---------- Scheda appuntamento ---------- */
const F = {
  dlg: $('#formDlg'), editing: null, saving: false, suggested: new Set(), touched: new Set(), reviewing: false, parseT: null, parsePending: false, reviewed: null,
  base: {},            // valori di partenza della scheda (appuntamento esistente o giorno scelto nel calendario)
  reminderAsked: false, // la frase chiede esplicitamente un promemoria
  conflict: {},        // campo -> valore dettato diverso da quello inserito a mano
  force: false         // l'utente ha scelto di sovrascrivere una modifica fatta in un'altra finestra
};
function fillReminderOptions(extra) {
  const sel = $('#f-reminder');
  const opts = [...P.REMINDER_OPTIONS];
  if (extra && !opts.some(o => o.code === extra)) opts.splice(opts.length - 1, 0, { code: extra, label: P.reminderLabel(extra) });
  const cur = sel.value;
  sel.innerHTML = opts.map(o => `<option value="${esc(o.code)}">${esc(o.label)}</option>`).join('');
  if (cur && opts.some(o => o.code === cur)) sel.value = cur;
}
function setField(name, value) {
  const el = name === 'kind' ? null : $('#f-' + name);
  if (name === 'kind') { $(value === 'medico' ? '#f-kind-med' : '#f-kind-per').checked = true; }
  else el.value = value ?? '';
}
function markSug(name, on) { $('#w-' + name)?.classList.toggle('sug', on); on ? F.suggested.add(name) : F.suggested.delete(name); }
function updateDateLong() {
  const v = $('#f-date').value;
  $('#dateLong').textContent = v ? P.fmtLong(v) : '';
}
function updateAllDay() {
  const on = $('#f-allday').checked;
  $('#f-time').disabled = on;
  if (on && !F.conflict.time) { $('#timeChips').innerHTML = ''; clearErr('time'); } // i pulsanti di un conflitto restano
  updateRemHelp();
}
function updateRemHelp() {
  const v = $('#f-reminder').value;
  const h = $('#remHelp');
  if (v === 'none') { h.textContent = 'Per questo appuntamento non arriverà nessun avviso: se lo vuoi, scegli quando.'; return; }
  const a = { date: $('#f-date').value, time: $('#f-allday').checked ? '09:00' : $('#f-time').value, reminder: v };
  const t = a.date ? P.reminderTime(a) : null;
  const when = t ? new Date(t) : null;
  h.innerHTML = (when ? `Arriva <strong>${esc(P.fmtLong(P.ymd(when)))} alle ${pad(when.getHours())}.${pad(when.getMinutes())}</strong>. ` : '') +
    (NATIVE ? 'Arriva anche ad app chiusa e senza Internet.' : 'Funziona con l’app aperta o usata di recente; <strong>con l’app chiusa la notifica non arriva</strong>. Per un avviso più affidabile, dopo il salvataggio usa «Aggiungi al calendario del telefono».');
}
function clearErr(name) { const w = $('#w-' + name); if (w) { w.classList.remove('err'); w.querySelector('.msg')?.remove(); } }
function setErr(name, msg) { const w = $('#w-' + name); w.classList.add('err'); if (!w.querySelector('.msg')) w.insertAdjacentHTML('beforeend', `<div class="msg">${esc(msg)}</div>`); }

function openForm(appt, presetDate) {
  F.editing = appt || null; F.suggested.clear(); F.touched.clear(); clearTimeout(F.parseT); F.parsePending = false; showEdit();
  F.reminderAsked = false; F.conflict = {}; F.force = false; F.decided = {}; F.midnight = null; F.lastParse = null; F.parseText = '';
  F.base = {
    notes: appt?.notes || '',
    title: appt?.title || '', kind: appt?.kind || 'medico', date: appt?.date || presetDate || '',
    time: appt?.allDay ? '' : appt?.time || '', allDay: !!appt?.allDay, location: appt?.location || '', reminder: appt?.reminder || 'none'
  };
  $('#formTitle').textContent = appt ? 'Modifica appuntamento' : 'Nuovo appuntamento';
  fillReminderOptions(appt?.reminder);
  $('#f-say').value = '';
  resetChecks();
  ['title', 'date', 'time', 'location', 'reminder', 'notes'].forEach(n => { markSug(n, false); clearErr(n); });
  setField('title', appt?.title || '');
  setField('kind', appt?.kind || 'medico');
  setField('date', appt?.date || presetDate || '');
  setField('time', appt?.allDay ? '' : appt?.time || '');
  $('#f-allday').checked = !!appt?.allDay;
  setField('location', appt?.location || '');
  $('#f-reminder').value = appt?.reminder || 'none';
  $('#f-notes').value = appt?.notes || '';
  // il giorno scelto nel calendario è solo un punto di partenza: una data dettata lo sostituisce (e lo segnala)
  updateDateLong(); updateAllDay();
  F.dlg.showModal();
  $('#formBody').scrollTop = 0;
  if (!appt) setTimeout(() => $('#f-say').focus(), 60);
}
function showEdit() {
  F.reviewing = false; F.reviewed = null;
  $('#editPane').inert = false;
  $('#editPane').classList.remove('hide'); $('#reviewPane').classList.add('hide');
  $('#formBack').textContent = 'Annulla'; $('#formSave').textContent = 'Salva';
}

const fmtVal = (n, v) => !v ? 'vuoto' : n === 'date' ? P.fmtLong(v) : n === 'time' ? v.replace(':', '.') : n === 'reminder' ? P.reminderLabel(v) : v;
const FIELD_LBL = { title: 'Titolo', date: 'Data', time: 'Ora', location: 'Luogo', reminder: 'Promemoria' };
/* riporta un campo al valore di partenza (frase cancellata o che non indica più quel dato) */
function restoreBase(n) {
  if (n === 'reminder') { fillReminderOptions(F.base.reminder); $('#f-reminder').value = F.base.reminder; }
  else if (n === 'time') { setField('time', F.base.time); $('#f-allday').checked = F.base.allDay; }
  else setField(n, F.base[n]);
  markSug(n, false);
}
// tutti i pulsanti di scelta e tutti gli avvisi della scheda: usata all'apertura e quando la frase viene cancellata
const CHIP_BOXES = ['dateChips', 'timeChips', 'remChips', 'notesChips', 'multiChips', 'locChips'];
function resetChecks() {
  CHIP_BOXES.forEach(id => { $('#' + id).innerHTML = ''; });
  $('#found').innerHTML = ''; $('#notes').innerHTML = ''; $('#notes').classList.add('hide');
}
// avvisi legati a un campo: spariscono quando il conflitto di quel campo è risolto
function dropNotes(field) {
  $$('#notes li[data-f="' + field + '"]').forEach(li => li.remove());
  if (!$('#notes').children.length) $('#notes').classList.add('hide');
}
function clearParse() {
  for (const n of [...F.suggested]) restoreBase(n);
  if (!F.touched.has('kind')) setField('kind', F.base.kind);
  F.reminderAsked = false; F.conflict = {}; F.decided = {}; F.midnight = null; F.lastParse = null;
  resetChecks();
  ['date', 'time', 'reminder', 'notes'].forEach(clearErr);
  updateDateLong(); updateAllDay();
}
/* "alle 24:00" con una data inserita a mano: proposta del giorno dopo, una volta sola.
   F.midnight ricorda la data originale e quella proposta: se la data in scheda è già quella proposta
   (o l'utente ha scelto di tenere l'originale) non si propone un ulteriore spostamento. */
function midnightOffer(curDate, extra, text) {
  if (F.midnight && (curDate === F.midnight.to || (F.midnight.kept && curDate === F.midnight.from))) return;
  const nd = P.ymd(P.addDays(P.fromYmd(curDate), 1));
  F.midnight = { from: curDate, to: nd };
  F.conflict.date = nd;
  $('#dateChips').innerHTML = `<button type="button" data-pickdate="${nd}">Usa ${esc(P.fmtLong(nd))} alle 00:00 (mezzanotte)</button><button type="button" data-keep="date">Tieni ${esc(P.fmtLong(curDate))}</button>`;
  const msg = `Le 24:00 sono la mezzanotte alla fine di ${P.fmtLong(curDate)}, cioè le 00:00 di ${P.fmtLong(nd)}: scegli quale data tenere.`;
  dropNotes('date');
  if (extra) extra.push({ f: 'date', t: msg });
  else { const li = document.createElement('li'); li.textContent = msg; li.dataset.f = 'date'; $('#notes').appendChild(li); $('#notes').classList.remove('hide'); }
}
function applyParse(manual) {
  clearTimeout(F.parseT); F.parsePending = false;
  if (F.reviewing) return; // durante il riepilogo la scheda è bloccata
  const text = $('#f-say').value;
  if (!text.trim()) { clearParse(); if (manual) toast('Scrivi o detta prima una frase.'); return; }
  const r = P.parse(text);
  F.parseText = text; F.parseId = (F.parseId || 0) + 1; // ogni pulsante di scelta appartiene a QUESTA analisi
  const can = n => !F.touched.has(n);
  const extra = []; // segnalazioni aggiunte dalla scheda (cambi e conflitti): testo, oppure { f: campo, t: testo }
  F.conflict = {};
  F.reminderAsked = r.reminderAsked;
  F.lastParse = r;
  // una scelta già fatta dall'utente per QUESTA frase non viene richiesta di nuovo (analisi ripetuta = stesso risultato)
  const decided = n => F.decided[n] === text;
  ['date', 'time', 'reminder'].forEach(clearErr);
  const changedFrom = (n, newV) => { const b = F.base[n]; if (b && b !== newV) extra.push(`${FIELD_LBL[n]} cambiata: prima ${fmtVal(n, b)}, ora ${fmtVal(n, newV)} (dalla frase).`); };
  // Titolo
  if (can('title')) {
    if (r.title) { setField('title', r.title); markSug('title', true); clearErr('title'); }
    else if (F.suggested.has('title')) restoreBase('title');
  }
  if (can('kind')) setField('kind', r.kind || F.base.kind);
  // Data
  const dc = $('#dateChips'); dc.innerHTML = '';
  const curDate = $('#f-date').value;
  if (can('date')) {
    if (r.date) { changedFrom('date', r.date); setField('date', r.date); markSug('date', true); }
    else if (r.dateCandidates.length || r.dateInvalid) {
      // data dettata ambigua o inesistente: NON resta la data precedente, così non si può salvare per sbaglio
      setField('date', ''); markSug('date', true);
      if (r.dateCandidates.length) dc.innerHTML = r.dateCandidates.map(d => `<button type="button" data-pickdate="${d}">${esc(P.fmtLong(d))}</button>`).join('');
      if (F.base.date) extra.push(`La data di partenza (${P.fmtLong(F.base.date)}) è stata tolta: scegli quella giusta.`);
    } else if (r.dayShift && F.base.date) {
      // "alle 24:00" senza data nella frase: mezzanotte alla fine del giorno in scheda → giorno dopo.
      // Si parte SEMPRE dalla data originale (F.base), quindi ripetere l'analisi non sposta di nuovo la data.
      const nd = P.ymd(P.addDays(P.fromYmd(F.base.date), r.dayShift));
      setField('date', nd); markSug('date', true);
      F.midnight = { from: F.base.date, to: nd };
      extra.push(`Le 24:00 sono la mezzanotte tra ${P.fmtLong(F.base.date)} e ${P.fmtLong(nd)}: ho messo ${P.fmtLong(nd)} alle 00:00.`);
    } else if (F.suggested.has('date')) restoreBase('date');
  } else if (r.dayShift && !r.date && !r.dateCandidates.length && curDate) {
    midnightOffer(curDate, extra, text);
  } else if (r.date && r.date !== curDate && !decided('date')) {
    F.conflict.date = r.date;
    dc.innerHTML = `<button type="button" data-pickdate="${r.date}">Usa ${esc(P.fmtLong(r.date))} (dalla frase)</button>` + (curDate ? `<button type="button" data-keep="date">Tieni ${esc(P.fmtLong(curDate))}</button>` : '');
    extra.push({ f: 'date', t: `Hai inserito a mano ${curDate ? P.fmtLong(curDate) : 'un’altra data'}, ma la frase dice ${P.fmtLong(r.date)}: scegli quale tenere.` });
  } else if (r.dateInvalid || r.dateCandidates.length) {
    extra.push('La data della frase non è valida o è ambigua: resta quella inserita a mano, controllala.');
  }
  // Ora
  const tc = $('#timeChips'); tc.innerHTML = '';
  const curTime = $('#f-allday').checked ? '' : $('#f-time').value;
  if (can('time')) {
    if (r.time) { changedFrom('time', r.time); setField('time', r.time); $('#f-allday').checked = false; markSug('time', true); clearErr('time'); }
    else if (r.timeCandidates.length || r.timeInvalid) {
      // orario dettato ambiguo o inesistente: NON resta l'orario precedente
      setField('time', ''); $('#f-allday').checked = false; markSug('time', true);
      if (r.timeCandidates.length) tc.innerHTML = r.timeCandidates.map(t => `<button type="button" data-picktime="${t}">${t.replace(':', '.')}</button>`).join('');
      if (r.timeInvalid && (F.base.time || F.base.allDay)) extra.push(`L’orario di partenza (${F.base.allDay ? 'tutto il giorno' : F.base.time.replace(':', '.')}) è stato tolto: inserisci quello giusto.`);
    } else if (F.suggested.has('time')) restoreBase('time');
  } else if (r.time && r.time !== curTime && !decided('time')) {
    F.conflict.time = r.time;
    tc.innerHTML = `<button type="button" data-picktime="${r.time}">Usa ${r.time.replace(':', '.')} (dalla frase)</button><button type="button" data-keep="time">Tieni ${curTime ? curTime.replace(':', '.') : '«Tutto il giorno»'}</button>`;
    extra.push({ f: 'time', t: `Hai inserito a mano ${curTime ? 'le ' + curTime.replace(':', '.') : '«Tutto il giorno»'}, ma la frase dice ${r.time.replace(':', '.')}: scegli quale tenere.` });
  } else if (r.timeInvalid || r.timeCandidates.length) {
    extra.push('L’orario della frase non è valido o è ambiguo: resta quello inserito a mano, controllalo.');
  }
  if (can('location')) {
    if (r.location) { changedFrom('location', r.location); setField('location', r.location); markSug('location', true); }
    else if (F.suggested.has('location')) restoreBase('location');
  }
  const rc = $('#remChips'); rc.innerHTML = '';
  if (r.reminderMustChoose && !decided('reminder')) {
    // promemoria a orario preciso, contraddittorio o non valido: serve una scelta esplicita ANCHE se un
    // promemoria è già impostato (es. modificando un appuntamento)
    if (can('reminder') && F.suggested.has('reminder')) restoreBase('reminder');
    F.conflict.reminder = 'choose';
    const cur = $('#f-reminder').value;
    rc.innerHTML = cur !== 'none' ? `<button type="button" data-keep="reminder">Tieni «${esc(P.reminderLabel(cur))}»</button>` : '';
    extra.push({ f: 'reminder', t: 'Scegli il promemoria dalla lista' + (cur !== 'none' ? ` oppure conferma «${P.reminderLabel(cur)}»` : '') + '.' });
  } else if (can('reminder')) {
    if (r.reminder) { fillReminderOptions(r.reminder); $('#f-reminder').value = r.reminder; markSug('reminder', true); }
    else if (F.suggested.has('reminder')) restoreBase('reminder');
  } else if (r.reminder && r.reminder !== $('#f-reminder').value && !decided('reminder')) {
    // es. «senza promemoria» con un promemoria scelto a mano: conflitto esplicito
    F.conflict.reminder = r.reminder;
    const cur = $('#f-reminder').value;
    rc.innerHTML = `<button type="button" data-pickrem="${esc(r.reminder)}">Usa «${esc(P.reminderLabel(r.reminder))}» (dalla frase)</button><button type="button" data-keep="reminder">Tieni «${esc(P.reminderLabel(cur))}»</button>`;
    extra.push({ f: 'reminder', t: `Hai scelto a mano «${P.reminderLabel(cur)}», ma la frase dice «${P.reminderLabel(r.reminder)}»: scegli quale tenere.` });
  }
  // istruzioni e note dettate ("digiuno da mezzanotte", "portare l'impegnativa") vanno nel campo Note
  const nc = $('#notesChips'); nc.innerHTML = '';
  if (can('notes')) {
    if (r.extraNotes) { setField('notes', [F.base.notes, r.extraNotes].filter(Boolean).join('\n')); markSug('notes', true); }
    else if (F.suggested.has('notes')) restoreBase('notes');
  } else if (r.extraNotes && !$('#f-notes').value.includes(r.extraNotes) && !decided('notes')) {
    F.conflict.notes = r.extraNotes;
    nc.innerHTML = '<button type="button" data-notes="add">Aggiungi alle note</button><button type="button" data-notes="replace">Sostituisci le note</button><button type="button" data-keep="notes">Mantieni le note attuali</button>';
    extra.push({ f: 'notes', t: `La frase contiene una nota («${r.extraNotes}») ma hai già scritto delle note: scegli se aggiungerla, sostituire o mantenere le tue.` });
  }

  // indirizzo trovato in una nota: solo una proposta, il luogo non cambia finché l'utente non la sceglie
  const lc = $('#locChips'); lc.innerHTML = '';
  if (r.noteAddress && !$('#f-location').value.trim()) lc.innerHTML = `<button type="button" data-useloc="${esc(r.noteAddress)}">Usa «${esc(r.noteAddress)}» come luogo</button>`;

  // più date, orari o indirizzi nella stessa frase (o una frase corretta a voce): non si salva finché l'utente non conferma
  const mc = $('#multiChips'); mc.innerHTML = '';
  if ((r.multiple || r.multipleAddress) && !decided('multi')) {
    F.conflict.multi = true;
    mc.innerHTML = '<div class="confirmBox"><p>La frase si può leggere in più modi. Controlla data, ora e luogo nella scheda, poi tocca qui per confermare:</p><button type="button" data-keep="multi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>Confermo, è tutto giusto</button></div>';
  }
  CHIP_BOXES.forEach(id => $$('#' + id + ' button').forEach(b => { b.dataset.pid = F.parseId; }));
  updateDateLong(); updateAllDay();
  $('#found').innerHTML = r.found.length ? r.found.map(f => `<span>${esc(f.k)}: <b>${esc(f.v)}</b></span>`).join('') : '';
  // gli avvisi del parser su promemoria e più date/indirizzi appartengono a quel controllo: spariscono con la scelta
  // ogni avviso del parser appartiene a un controllo: sparisce quando il controllo è risolto e NON ricompare
  // ripetendo l'analisi della stessa frase dopo una scelta già fatta
  const tag = n => /Nelle note c.è un indirizzo/.test(n) ? 'location'
    : /promemoria/i.test(n) && /scegli|scegline/i.test(n) ? 'reminder'
    : /più (?:di una data|indirizzi)|più date|corretto la frase/.test(n) ? 'multi'
    : /orario|le \d{2}:\d{2}/i.test(n) && /scegli/i.test(n) ? 'time' : '';
  const notes = [...extra, ...r.notes.filter(n => !(/orario/.test(n) && $('#f-allday').checked)).map(n => ({ f: tag(n), t: n }))]
    .map(n => typeof n === 'string' ? { f: '', t: n } : n)
    .filter(n => !(n.f && decided(n.f) && !F.conflict[n.f]))
    .filter(n => !(n.f === 'location' && $('#f-location').value.trim())); // luogo già presente: la proposta non serve
  $('#notes').innerHTML = notes.map(n => `<li${n.f ? ` data-f="${n.f}"` : ''}>${esc(n.t)}</li>`).join('');
  $('#notes').classList.toggle('hide', !notes.length);
  if (manual && !r.found.length) toast('Non ho riconosciuto dati: compila la scheda a mano.');
}

function readForm() {
  return {
    title: $('#f-title').value.trim(),
    kind: $('#f-kind-med').checked ? 'medico' : 'personale',
    date: $('#f-date').value,
    allDay: $('#f-allday').checked,
    time: $('#f-allday').checked ? '' : $('#f-time').value,
    location: $('#f-location').value.trim(),
    reminder: $('#f-reminder').value,
    notes: $('#f-notes').value.trim()
  };
}
function validate(v) {
  ['title', 'date', 'time', 'reminder'].forEach(clearErr);
  const bad = [];
  if (!v.title) { setErr('title', 'Scrivi un titolo.'); bad.push('title'); }
  if (F.conflict.date) { setErr('date', 'La frase indica un’altra data: scegli quale tenere.'); bad.push('date'); }
  else if (!v.date) { setErr('date', $('#dateChips').children.length ? 'La data è ambigua: scegli uno dei giorni proposti.' : 'Scegli la data.'); bad.push('date'); }
  if (F.conflict.multi) { setErr('date', 'La frase contiene più date, orari o indirizzi: controlla la scheda e conferma.'); bad.push('date'); }
  if (F.conflict.reminder) { setErr('reminder', F.conflict.reminder === 'choose' ? 'Scegli il promemoria (quello richiesto nella frase non si può impostare così).' : 'La frase indica un altro promemoria: scegli quale tenere.'); bad.push('reminder'); }
  if (F.conflict.notes) { setErr('notes', 'Scegli cosa fare della nota dettata.'); bad.push('notes'); }
  if (F.conflict.time) { setErr('time', 'La frase indica un altro orario: scegli quale tenere.'); bad.push('time'); }
  else if (!v.allDay && v.time && v.date && !P.timeExists(v.date, v.time)) { setErr('time', 'Questo orario non esiste in quel giorno (passaggio all’ora legale): scegline un altro.'); bad.push('time'); }
  else if (!v.allDay && !v.time) { setErr('time', $('#timeChips').children.length ? 'Scegli mattina o pomeriggio.' : 'Inserisci l’ora o seleziona «Tutto il giorno».'); bad.push('time'); }
  // «Ricordami…»: il promemoria è stato chiesto, quindi va scelto (si può comunque scegliere a mano «Nessun promemoria»)
  if (F.reminderAsked && v.reminder === 'none' && !F.touched.has('reminder')) { setErr('reminder', 'Hai chiesto un promemoria: scegli quando riceverlo.'); bad.push('reminder'); }
  if (bad.length) {
    const el = $('#w-' + bad[0]);
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setTimeout(() => el.querySelector('input,select')?.focus({ preventScroll: true }), 250);
    toast('Completa la scheda: mancano alcuni dati.');
    return false;
  }
  return true;
}
function showReview() {
  // se c'è un'analisi della frase in attesa la applico ORA, così il riepilogo mostra i valori definitivi
  if (F.parsePending) applyParse(false);
  clearTimeout(F.parseT); F.parsePending = false;
  const v = readForm();
  if (!validate(v)) return;
  F.reviewing = true;
  // l'id viene fissato qui: anche un secondo salvataggio scriverebbe lo STESSO appuntamento
  F.reviewed = Object.freeze({ ...v, id: F.editing?.id || uid() });
  $('#editPane').inert = true;
  const s = n => F.suggested.has(n) ? '<small>dalla frase</small>' : '';
  const rows = [
    ['Titolo', esc(v.title) + s('title')],
    ['Tipo', v.kind === 'medico' ? 'Medico' : 'Personale'],
    ['Data', `<span class="big">${esc(P.fmtLong(v.date))}</span>${s('date')}`],
    ['Ora', (v.allDay ? 'Tutto il giorno' : esc(v.time.replace(':', '.'))) + s('time')],
    ['Luogo', v.location ? esc(v.location) + s('location') : '<span style="color:var(--mut);font-weight:400">non indicato</span>'],
    ['Promemoria', esc(P.reminderLabel(v.reminder)) + s('reminder')]
  ];
  if (v.notes) rows.push(['Note', esc(v.notes)]);
  $('#reviewList').innerHTML = rows.map(([k, x]) => `<dt>${k}</dt><dd>${x}</dd>`).join('');
  const t = P.reminderTime(v);
  const amb = !v.allDay && v.time && P.timeAmbiguous(v.date, v.time) ? `<strong>Attenzione:</strong> le ${esc(v.time.replace(':', '.'))} di quel giorno si ripetono due volte per il ritorno all’ora solare; l’app usa la prima. ` : '';
  $('#reviewInfo').innerHTML = amb + (v.reminder === 'none' ? 'Nessun promemoria impostato.' :
    (t && t < Date.now() ? '<strong>Attenzione:</strong> il momento del promemoria è già passato. ' : '') +
    'Il promemoria compare come notifica solo se l’app è aperta o usata di recente. Con l’app chiusa non arriva: aggiungi l’appuntamento anche al calendario del telefono.');
  $('#editPane').classList.add('hide'); $('#reviewPane').classList.remove('hide');
  $('#formBack').textContent = 'Correggi'; $('#formSave').textContent = 'Conferma e salva';
  $('#formBody').scrollTop = 0; $('#reviewPane').focus();
}
async function saveForm() {
  const v = F.reviewed; // esattamente ciò che l'utente ha confermato nel riepilogo
  if (!F.reviewing || !v || F.saving) return; // secondo tocco ignorato
  F.saving = true;
  const btn = $('#formSave'); btn.disabled = true; btn.textContent = 'Salvataggio…';
  try { await doSave(v); } finally { F.saving = false; btn.disabled = false; }
}
async function doSave(v) {
  const now = new Date().toISOString();
  const prev = F.editing;
  const force = F.force;
  let a;
  try {
    // controllo e scrittura nella stessa transazione: non si sovrascrive una modifica fatta in un'altra finestra
    a = await DB.mutate(v.id, cur => {
      if (prev && !force && (!cur || (cur.updatedAt || '') !== (prev.updatedAt || ''))) {
        const e = new Error(cur ? 'changed' : 'deleted'); e.conflict = true; throw e;
      }
      const base = cur || prev;
      const x = {
        ...(base || {}),
        id: v.id,
        title: v.title, kind: v.kind, date: v.date, time: v.allDay ? '' : v.time, allDay: v.allDay,
        location: v.location, reminder: v.reminder, notes: v.notes,
        createdAt: base?.createdAt || now, updatedAt: now,
        source: base?.source || ($('#f-say').value.trim() ? 'frase' : 'scheda')
      };
      // un esempio modificato e salvato diventa un appuntamento reale: «Rimuovi esempi» non lo cancella più
      delete x.demo;
      if (x.source === 'esempio') x.source = 'scheda';
      return initRem(x, base); // il promemoria riparte se cambia il momento
    });
  } catch (e) {
    if (e?.conflict) {
      $('#reviewInfo').innerHTML = `<strong>Attenzione:</strong> ${e.message === 'deleted' ? 'questo appuntamento è stato eliminato' : 'questo appuntamento è stato modificato'} in un’altra finestra dell’app dopo che hai aperto la scheda. ` +
        'Puoi chiudere e riaprire l’appuntamento per vedere la versione aggiornata, oppure salvare comunque la tua versione.' +
        '<div class="btns" style="margin-top:8px"><button class="btn danger" type="button" id="forceSave">Salva comunque la mia versione</button></div>';
      $('#forceSave').onclick = () => { F.force = true; saveForm(); };
      $('#formSave').textContent = 'Conferma e salva';
      $('#reviewInfo').scrollIntoView({ block: 'nearest' });
      return;
    }
    storageProblem('Il salvataggio non è riuscito (' + (e?.message || 'errore') + '). ' + (e?.stuck ? STUCK_HELP : 'Riprova; se il problema continua, esporta un backup.'), e?.stuck);
    // l'avviso va anche DENTRO la scheda: quelli della pagina restano coperti finché è aperta
    $('#reviewInfo').innerHTML = `<strong>Non salvato:</strong> ${esc(e?.message || 'errore')}. ${e?.stuck ? esc(STUCK_HELP) + ' ' : ''}I dati che hai scritto sono ancora qui: premi di nuovo «Conferma e salva».`;
    $('#reviewInfo').scrollIntoView({ block: 'nearest' });
    $('#formSave').textContent = 'Conferma e salva'; return;
  }
  F.dlg.close();
  changed();
  await reloadOr(list => [...list.filter(x => x.id !== a.id), a]);
  toast(DB.useMem ? 'Salvato solo temporaneamente: verrà perso alla chiusura' : prev ? 'Modifiche salvate' : 'Appuntamento salvato per ' + P.fmtLong(a.date), DB.useMem ? 5000 : 2800);
  if (NATIVE) { if (a.reminder !== 'none' && !nativeStatus().notif) NATIVE.askNotif(); }
  else if (a.reminder !== 'none' && 'Notification' in window && Notification.permission === 'default') setTimeout(() => toast('Per ricevere i promemoria attiva le notifiche nella sezione Backup.', 4200), 3000);
  checkReminders();
}

/* ---------- Dettaglio ---------- */
const D = { dlg: $('#detDlg'), a: null };
function openDetail(id, refresh) {
  const a = items.find(x => x.id === id); if (!a) return;
  const rs = remState(a);
  D.a = a;
  const t = P.reminderTime(a);
  const rw = t ? new Date(t) : null;
  $('#detBody').innerHTML = `
    <span class="tag ${a.kind === 'medico' ? '' : 'per'}">${a.kind === 'medico' ? 'Medico' : 'Personale'}</span>
    <div class="big">${esc(a.title)}</div>
    <div class="when">${esc(P.fmtLong(a.date))}</div>
    <ul>
      <li>${ICON.clock}<span>${a.allDay ? 'Tutto il giorno' : 'Ore ' + esc(a.time.replace(':', '.'))} · ${esc(relative(a))}</span></li>
      ${a.location ? `<li>${ICON.pin}<span>${esc(a.location)}</span></li>` : ''}
      <li>${ICON.bell}<span>${a.reminder === 'none' || !a.reminder ? 'Nessun promemoria' : esc(P.reminderLabel(a.reminder)) + (rw ? ` – ${esc(P.fmtShort(P.ymd(rw)))} alle ${pad(rw.getHours())}.${pad(rw.getMinutes())}` : '') + '<br><small style="color:var(--mut)">Stato: ' + esc(REM_LABEL[rs] || '') + (NATIVE ? (isDemo(a) ? ' · è un esempio: non suona.' : ' · arriva anche ad app chiusa.') : ' · solo con l’app aperta o usata di recente.') + '</small>' + (rs === 'due' || rs === 'expired' ? ` <button class="txtbtn" type="button" data-seen="${esc(a.id)}" data-for="${t}">Ho visto</button>` : '')}</span></li>
      ${a.notes ? `<li>${ICON.note}<span style="white-space:pre-wrap">${esc(a.notes)}</span></li>` : ''}
    </ul>
    <div class="acts">
      <button class="btn pri" type="button" id="dEdit">Modifica</button>
      <button class="btn" type="button" id="dIcs">${ICON.cal} Aggiungi al calendario del telefono</button>
      <button class="btn danger" type="button" id="dDel">Elimina</button>
      <div id="dDelBox"></div>
    </div>`;
  $('#dEdit').onclick = () => { D.dlg.close(); openForm(a); };
  $('#dIcs').onclick = () => exportIcs(a);
  $('#dDel').onclick = () => {
    $('#dDelBox').innerHTML = `<div class="confirmDel"><p>Eliminare «${esc(a.title)}»? Non si può annullare.</p><div class="btns"><button class="btn" type="button" id="dDelNo">Annulla</button><button class="btn danger" type="button" id="dDelYes" style="background:#c0261b;color:#fff">Elimina</button></div></div>`;
    $('#dDelNo').onclick = () => { $('#dDelBox').innerHTML = ''; };
    $('#dDelYes').onclick = async () => {
      try { await DB.del(a.id); } catch (e) { toast('Eliminazione non riuscita'); return; }
      D.dlg.close(); changed(); await reloadOr(list => list.filter(x => x.id !== a.id)); toast('Appuntamento eliminato');
    };
    $('#dDelBox').scrollIntoView({ block: 'nearest' });
  };
  if (!refresh) D.dlg.showModal();
}

/* ---------- File: salvataggio e condivisione ---------- */
let downloadsCap;
async function saveFile(name, text, mime) {
  if (NATIVE) return nativeSave(name, mime, text);
  if (IN_ARTIFACT) {
    try {
      if (downloadsCap === undefined) downloadsCap = await window.claude.use('downloads');
      if (downloadsCap) { await downloadsCap.save({ filename: name, data: text }); return true; }
    } catch (e) { /* rifiutato: si prova il metodo standard */ }
  }
  try {
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  } catch { return false; }
}
function canShareFiles() {
  if (NATIVE) return true;
  try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.json', { type: 'application/json' })] })); } catch { return false; }
}
function backupData() {
  // versione 2: include lo stato dei promemoria (i file versione 1 restano leggibili)
  return {
    app: 'agenda-appuntamenti', versione: 2, esportatoIl: new Date().toISOString(),
    appuntamenti: items.map(a => {
      const st = remState(a);
      const { notifiedAt, remState: _s, remFor: _f, remKey: _k, ...clean } = a;
      return st ? { ...clean, promemoriaStato: st, promemoriaPer: P.reminderTime(a), promemoriaChiave: remKey(a) } : clean;
    })
  };
}
const backupName = () => `agenda-backup-${todayYmd()}.json`;

function statusMsg(id, msg, ok) { const s = $(id); s.textContent = msg; s.classList.remove('hide'); s.classList.toggle('ok', !!ok); s.scrollIntoView({ block: 'center', behavior: 'smooth' }); }

async function exportBackup() {
  if (!items.length) { statusMsg('#backupStatus', 'Non ci sono appuntamenti da esportare.'); return; }
  const json = JSON.stringify(backupData(), null, 1);
  const ok = await saveFile(backupName(), json, 'application/json');
  try { await DB.setMeta('ultimoBackup', new Date().toISOString()); } catch { }
  if (NATIVE) { statusMsg('#backupStatus', ok ? `Backup di ${items.length} appuntamenti salvato nella cartella che hai scelto.` : 'Backup non salvato.', ok); return; }
  statusMsg('#backupStatus', ok ? `Backup «${backupName()}» creato con ${items.length} appuntamenti. Lo trovi nei Download (o in File su iPhone).` : 'Il download non è riuscito: usa «Copia backup» qui sotto.', ok);
}
async function shareBackup() {
  if (NATIVE) { if (!NATIVE.shareFile(backupName(), JSON.stringify(backupData(), null, 1))) statusMsg('#backupStatus', 'Invio non riuscito: prova «Esporta backup».'); return; }
  const file = new File([JSON.stringify(backupData(), null, 1)], backupName(), { type: 'application/json' });
  try { await navigator.share({ files: [file], title: 'Backup agenda' }); statusMsg('#backupStatus', 'Backup inviato.', true); }
  catch (e) { if (e?.name !== 'AbortError') statusMsg('#backupStatus', 'Invio non riuscito: prova «Esporta backup».'); }
}

/* ---------- Ripristino ---------- */
function sanitize(raw) {
  const list = Array.isArray(raw) ? raw : raw?.appuntamenti || raw?.items;
  if (!Array.isArray(list)) throw new Error('Il file non sembra un backup di questa agenda.');
  // I testi (titolo, luogo, note) vengono ripristinati per intero, senza tagli.
  const str = v => typeof v === 'string' ? v : '';
  const meta = (v, n) => typeof v === 'string' && v.length <= n ? v : '';
  const out = [];
  const fix = { reminder: 0, state: 0, deduced: 0 }; // correzioni da mostrare nell'anteprima
  for (const x of list) {
    if (!x || typeof x !== 'object' || !P.isValidYmd(x.date) || !str(x.title).trim()) continue;
    // validazione rigorosa: «tutto il giorno» solo se dichiarato; un orario mancante o non valido scarta la riga
    // (prima un orario mancante trasformava l'appuntamento in «tutto il giorno»)
    const allDay = x.allDay === true || (x.allDay === undefined && x.time === ''); // vecchi file senza il campo allDay
    if (!allDay && !(P.isValidTime(x.time) && P.timeExists(x.date, x.time))) continue;
    if (x.kind != null && x.kind !== 'medico' && x.kind !== 'personale') continue;
    if (['location', 'notes'].some(k => x[k] != null && typeof x[k] !== 'string')) continue;
    // stesso limite della scheda e della frase (fino a un anno prima): «45 giorni prima» non va perso
    const remOk = typeof x.reminder === 'string' && (/^(none|eve|morning)$/.test(x.reminder) || P.reminderParts(x.reminder)?.total <= P.MAX_REMINDER_MIN);
    if (!remOk && x.reminder != null && x.reminder !== '') fix.reminder++; // promemoria non valido: tolto, ma lo si dice
    const reminder = remOk ? x.reminder : 'none';
    const rec = {
      id: meta(x.id, 200) || uid(), title: str(x.title).trim(), kind: x.kind === 'personale' ? 'personale' : 'medico',
      date: x.date, time: allDay ? '' : x.time, allDay, location: str(x.location), reminder, notes: str(x.notes),
      createdAt: meta(x.createdAt, 40) || new Date().toISOString(), updatedAt: meta(x.updatedAt, 40) || new Date().toISOString(),
      source: meta(x.source, 20) || 'backup', ...(x.demo ? { demo: true } : {})
    };
    // backup versione 2: stato del promemoria conservato se si riferisce allo stesso momento
    const t = P.reminderTime(rec);
    if (t && isRemState(x.promemoriaStato) && ((typeof x.promemoriaPer === 'number' && x.promemoriaPer === t) || x.promemoriaChiave === remKey(rec))) { out.push({ ...rec, remState: x.promemoriaStato, remFor: t, remKey: remKey(rec) }); continue; }
    if (t && x.promemoriaStato != null) fix.state++; // stato presente ma non valido o riferito a un altro momento
    const a = initRem(rec);
    if (t) {
      // stato DEDOTTO (vecchio backup senza stato): appuntamento finito da meno di 7 giorni = «scaduto, non
      // confermato» (meglio un avviso in più che un promemoria non letto dato per visto); più vecchio = visto
      if (!isUpcoming(a) && startOf(a).getTime() > Date.now() - 7 * 864e5) a.remState = 'expired';
      a._deduced = true; fix.deduced++;
    }
    out.push(a);
  }
  // record con lo stesso identificativo nel file: si tiene la versione modificata più di recente (non l'ultima del file)
  const byId = new Map();
  let dupes = 0;
  const groups = new Map();
  for (const a of out) {
    const c = byId.get(a.id);
    (groups.get(a.id) || groups.set(a.id, []).get(a.id)).push(a);
    if (!c) { byId.set(a.id, a); continue; }
    dupes++;
    if ((a.updatedAt || '') > (c.updatedAt || '')) byId.set(a.id, a);
  }
  fix.dupes = dupes;
  // stato del promemoria: come nel ripristino (DB.importMany), separato dai dati. Tra le copie che si
  // riferiscono allo STESSO momento del promemoria vince lo stato reale più avanzato: un «Visualizzato»
  // di una copia più vecchia non va perso (il promemoria non deve ricomparire).
  const dedup = [...byId.values()].map(keep => {
    const same = groups.get(keep.id).filter(x => x !== keep && x.remFor && x.remFor === keep.remFor && !x._deduced && isRemState(x.remState));
    if (!same.length) return keep;
    let best = keep._deduced ? null : keep.remState;
    for (const x of same) if (best == null || REM_RANK[x.remState] > REM_RANK[best]) best = x.remState;
    if (best === keep.remState && !keep._deduced) return keep;
    const { _deduced, ...k } = keep;
    if (_deduced) fix.deduced--;
    return { ...k, remState: best };
  });
  return { list: dedup, skipped: list.length - out.length, fix, exported: typeof raw?.esportatoIl === 'string' ? raw.esportatoIl : null };
}
let pendingImport = null;
let importSeq = 0; // ultimo backup scelto: la lettura di un file scelto prima, se finisce dopo, viene ignorata
const MAX_BACKUP = 20 * 1024 * 1024;
function previewImport(text) {
  if (importing) { statusMsg('#backupStatus', 'Attendi la fine del ripristino in corso prima di scegliere un altro backup.'); return; }
  importSeq++;
  // qualunque esito abbia questo file, l'anteprima del file precedente non è più valida
  pendingImport = null; $('#importPreview').innerHTML = '';
  if (text.length > MAX_BACKUP) { statusMsg('#backupStatus', 'Il file è troppo grande per essere un backup di questa agenda (oltre 20 MB).'); return; }
  let parsed;
  try { parsed = sanitize(JSON.parse(text)); }
  catch (e) { statusMsg('#backupStatus', e instanceof SyntaxError ? 'Il file non è leggibile: deve essere un backup .json esportato da questa agenda.' : e.message); return; }
  if (!parsed.list.length) { statusMsg('#backupStatus', 'Il backup non contiene appuntamenti validi.'); return; }
  pendingImport = parsed.list;
  $('#backupStatus').classList.add('hide');
  const ds = parsed.list.map(a => a.date).sort();
  const dup = parsed.list.filter(a => items.some(b => b.id === a.id)).length;
  $('#backupStatus').classList.add('hide');
  $('#importPreview').innerHTML = `<div class="preview" id="impBox">
    <p><strong>${parsed.list.length} appuntament${parsed.list.length === 1 ? 'o' : 'i'}</strong> ${ds[0] === ds[ds.length - 1] ? 'del ' + esc(P.fmtLong(ds[0])) : 'dal ' + esc(P.fmtLong(ds[0])) + ' al ' + esc(P.fmtLong(ds[ds.length - 1]))}${parsed.exported ? `, esportati il ${esc(new Date(parsed.exported).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }))}` : ''}.${parsed.skipped ? ` <strong>${parsed.skipped} appuntament${parsed.skipped === 1 ? 'o non valido verrà ignorato' : 'i non validi verranno ignorati'}</strong> (data o ora mancante o inesistente, titolo mancante, valori non validi).` : ''}${parsed.fix.reminder ? ` <strong>${parsed.fix.reminder} promemoria non valid${parsed.fix.reminder === 1 ? 'o' : 'i'} ${parsed.fix.reminder === 1 ? 'verrà impostato' : 'verranno impostati'} su «Nessun promemoria»</strong>: controllali dopo il ripristino.` : ''}${parsed.fix.state ? ` ${parsed.fix.state} stat${parsed.fix.state === 1 ? 'o' : 'i'} del promemoria non valid${parsed.fix.state === 1 ? 'o è stato ricalcolato' : 'i sono stati ricalcolati'}.` : ''}${parsed.fix.dupes ? ` <strong>${parsed.fix.dupes} record duplicat${parsed.fix.dupes === 1 ? 'o' : 'i'}</strong> (stesso appuntamento ripetuto nel file): tenuta la versione modificata più di recente.` : ''}${parsed.fix.deduced ? ` Il file non contiene lo stato di ${parsed.fix.deduced} promemoria (backup di una versione precedente): non sostituirà quello già presente sul telefono.` : ''}</p>
    <p style="font-size:14px;color:var(--mut)">${items.length ? `Su questo telefono ci sono già ${items.length} appuntamenti${dup ? `, ${dup} dei quali sono anche nel backup` : ''}.` : 'Questo telefono non ha ancora appuntamenti.'}</p>
    <div class="btns">
      <button class="btn pri" type="button" id="impMerge">${items.length ? 'Aggiungi a quelli presenti' : 'Ripristina'}</button>
      ${items.length ? '<button class="btn danger" type="button" id="impReplace">Sostituisci tutto</button>' : ''}
      <button class="btn" type="button" id="impCancel">Annulla</button>
    </div><div id="impConfirm"></div></div>`;
  $('#impBox').scrollIntoView({ block: 'center', behavior: 'smooth' });
  $('#impMerge').onclick = () => doImport(false);
  $('#impCancel').onclick = () => { pendingImport = null; $('#importPreview').innerHTML = ''; };
  $('#impReplace')?.addEventListener('click', () => {
    $('#impConfirm').innerHTML = `<div class="confirmDel" style="margin-top:10px"><p>Gli ${items.length} appuntamenti attuali verranno cancellati e sostituiti. Procedere?</p><button class="btn danger" type="button" id="impReplaceYes" style="background:#c0261b;color:#fff;width:100%">Sì, sostituisci</button></div>`;
    $('#impReplaceYes').onclick = () => doImport(true);
  });
}
let importing = false;
async function doImport(replace) {
  if (!pendingImport || importing) return;
  importing = true;
  const lock = ['#importBtn', '#pasteRestore', '#exportBtn', '#wipeBtn'];
  $$('#impBox button').forEach(b => b.disabled = true);
  lock.forEach(id => $(id).disabled = true);
  try { await runImport(replace); }
  finally { importing = false; $$('#impBox button').forEach(b => b.disabled = false); lock.forEach(id => $(id).disabled = false); }
}
async function runImport(replace) {
  const all = pendingImport; // copia locale: non dipende da ciò che succede durante l'attesa
  let written;
  try {
    // in caso di doppioni vince la versione modificata più di recente (confronto con i dati attuali dell'archivio)
    written = await DB.importMany(all, replace);
  } catch (e) {
    reload().catch(() => { });
    statusMsg('#backupStatus', 'Ripristino non riuscito (' + (e?.message || 'errore') + '). Nessuna modifica: i tuoi appuntamenti sono rimasti com’erano.');
    return;
  }
  const n = all.length;
  if (pendingImport === all) { pendingImport = null; $('#importPreview').innerHTML = ''; }
  changed();
  // Il ripristino è riuscito: la conferma si dà subito e non dipende dalla rilettura dell'archivio, che è
  // un'operazione a parte. Se la rilettura fallisce, lo schermo si aggiorna con gli appuntamenti appena scritti.
  const done = written.length;
  const pl = k => k === 1 ? '1 appuntamento' : k + ' appuntamenti';
  statusMsg('#backupStatus', replace ? `Ripristino completato: ${pl(n)}.` : `Ripristino completato: ${pl(done)} ${done === 1 ? 'aggiunto o aggiornato' : 'aggiunti o aggiornati'}${done < n ? ` (${n - done} già presenti in una versione più recente)` : ''}.`, true);
  toast('Backup ripristinato');
  const ids = new Set(written.map(a => a.id));
  await reloadOr(list => replace ? written : [...list.filter(a => !ids.has(a.id)), ...written]);
}

/* ---------- File .ics per il calendario del telefono ---------- */
function exportIcs(a) {
  const d = a.date.replace(/-/g, '');
  const icsEsc = s => String(s).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Agenda appuntamenti//IT', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    'UID:' + a.id + '@agenda-appuntamenti', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')];
  if (a.allDay) {
    L.push('DTSTART;VALUE=DATE:' + d, 'DTEND;VALUE=DATE:' + P.ymd(P.addDays(P.fromYmd(a.date), 1)).replace(/-/g, ''));
  } else {
    const s = startOf(a), e = new Date(s.getTime() + 60 * 60000);
    const f = x => P.ymd(x).replace(/-/g, '') + 'T' + pad(x.getHours()) + pad(x.getMinutes()) + '00';
    L.push('DTSTART:' + f(s), 'DTEND:' + f(e));
  }
  L.push('SUMMARY:' + icsEsc(a.title));
  if (a.location) L.push('LOCATION:' + icsEsc(a.location));
  if (a.notes) L.push('DESCRIPTION:' + icsEsc(a.notes));
  const t = P.reminderTime(a);
  if (t) {
    let trig;
    const c = P.reminderParts(a.reminder);
    if (c && !a.allDay) {
      trig = 'TRIGGER:' + (!c.total ? 'PT0M' : '-P' + (c.days ? c.days + 'D' : '') + (c.exact ? 'T' + c.exact + 'M' : ''));
    } else {
      const u = new Date(t);
      trig = 'TRIGGER;VALUE=DATE-TIME:' + u.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    }
    L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEsc(a.title), trig, 'END:VALARM');
  }
  L.push('END:VEVENT', 'END:VCALENDAR');
  const name = (a.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 40) || 'appuntamento') + '.ics';
  // righe lunghe spezzate a 75 byte come richiesto dallo standard (alcuni calendari altrimenti scartano l'allarme)
  const fold = line => {
    const out = []; let cur = '', bytes = 0, limit = 75;
    for (const ch of line) {
      const b = new TextEncoder().encode(ch).length;
      if (bytes + b > limit) { out.push(cur); cur = ' '; bytes = 1; limit = 75; }
      cur += ch; bytes += b;
    }
    out.push(cur);
    return out.join('\r\n');
  };
  const ics = L.map(fold).join('\r\n') + '\r\n';
  if (NATIVE) {
    // stesso file .ics della versione web, con l'allarme. I dati singoli servono solo se nessun calendario apre i file .ics
    // («tutto il giorno»: il calendario di Android vuole la mezzanotte UTC)
    const b = a.allDay ? Date.UTC(...a.date.split('-').map((n, i) => i === 1 ? n - 1 : +n)) : startOf(a).getTime();
    NATIVE.addToCalendar(name, ics, a.title, a.location || '', a.notes || '', b, b + (a.allDay ? 864e5 : 36e5), !!a.allDay);
    return;
  }
  saveFile(name, ics, 'text/calendar').then(ok => toast(ok ? 'File calendario creato: aprilo per aggiungerlo al calendario del telefono.' : 'Impossibile creare il file calendario.', 4200));
}

/* ---------- Promemoria ---------- */
function notifSupport() {
  if (!('Notification' in window)) return 'none';
  return Notification.permission;
}
function renderNotif() {
  if (NATIVE) { renderNative(); return; }
  const s = notifSupport();
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  $('#notifExplain').innerHTML = 'I promemoria vengono mostrati <strong>solo mentre l’app è aperta o è stata usata da poco</strong>. Con l’app chiusa il telefono non li riceve, perché questa versione non usa server. Quelli persi compaiono appena riapri l’app e restano visibili finché non premi «Ho visto». Per un avviso più affidabile, apri un appuntamento e scegli «Aggiungi al calendario del telefono»: l’avviso lo darà il calendario (la prima volta controlla che l’allarme sia stato importato).';
  const st = $('#notifStatus'), btn = $('#notifBtn');
  btn.classList.toggle('hide', s !== 'default');
  st.classList.remove('ok');
  if (s === 'granted') { st.textContent = 'Notifiche attive su questo dispositivo.'; st.classList.add('ok'); }
  else if (s === 'denied') st.textContent = 'Notifiche bloccate: puoi riattivarle dalle impostazioni del browser. I promemoria compariranno comunque dentro l’app.';
  else if (s === 'none') st.textContent = /iPhone|iPad/.test(navigator.userAgent) && !standalone ? 'Su iPhone le notifiche sono disponibili dopo aver aggiunto l’app alla schermata Home (iOS 16.4 o successivo). Intanto i promemoria compaiono dentro l’app.' : 'Questo browser non supporta le notifiche: i promemoria compariranno dentro l’app.';
  else st.textContent = 'Notifiche non ancora attivate.';
}
async function askNotif() {
  if (NATIVE) { NATIVE.askNotif(); return; }
  try { await Notification.requestPermission(); } catch { }
  renderNotif();
  if (Notification.permission === 'granted') showNotification('Notifiche attive', 'Riceverai qui i promemoria degli appuntamenti mentre l’app è in uso.');
}
async function showNotification(title, body, tag) {
  if (notifSupport() !== 'granted') return false;
  const opt = { body, tag, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', requireInteraction: true };
  try {
    const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
    if (reg) { await reg.showNotification(title, opt); return true; }
    new Notification(title, opt); return true;
  } catch { return false; }
}
/* Riservatezza: nelle notifiche (visibili anche a schermo bloccato) niente titolo né luogo */
let privacyNotif = true;
const notifText = a => privacyNotif ? ['Promemoria appuntamento', 'Hai un appuntamento in arrivo. Apri l’app per i dettagli.']
  : [a.title, `${P.fmtLong(a.date)}${a.allDay ? '' : ' alle ' + a.time.replace(':', '.')}${a.location ? ' · ' + a.location : ''}`];
function notifyReminder(a) {
  if (NATIVE) return; // nell'app Android l'avviso lo dà la sveglia di sistema
  return showNotification(...notifText(a), a.id);
}

/* ---------- App Android ----------
   Dopo ogni lettura dell'archivio si manda al telefono l'elenco COMPLETO dei promemoria ancora da dare; il telefono
   imposta le sveglie, toglie quelle non più valide e ricorda da sé quali ha già mostrato. Se l'archivio non è leggibile
   non si manda nulla: le sveglie già impostate restano. */
let nativeSent = null, nativeWarned = false;
function nativeList() {
  // anche quelli passati e non ancora letti (over): il telefono tiene solo i promemoria che aveva già in programma
  return items.filter(a => !isDemo(a) && ['pending', 'due', 'expired'].includes(remState(a))).map(a => {
    const at = P.reminderTime(a), [title, body] = notifText(a);
    const until = a.allDay ? P.addDays(P.fromYmd(a.date), 1) : new Date(startOf(a).getTime() + 36e5);
    // data, ora e codice bastano al telefono per ricalcolare il momento da sé quando cambia il fuso orario
    return { id: a.id, key: remKey(a), date: a.date, time: a.allDay ? '' : a.time, code: a.reminder, at, until: until.getTime(), title, body, ...(isUpcoming(a) ? {} : { over: true }) };
  });
}
function nativeSync(force) {
  if (!NATIVE || !DB.db || !archiveRead) return;
  const json = JSON.stringify(nativeList());
  if (json === nativeSent && !force) return;
  const err = NATIVE.sync(json);
  if (!err) { nativeSent = json; nativeWarned = false; }
  else if (!nativeWarned) { nativeWarned = true; toast('I promemoria non sono stati programmati: chiudi e riapri l’app.', 5000); }
  renderNative();
}
const nativeStatus = () => { try { return JSON.parse(NATIVE.status()); } catch { return {}; } };
/* «Ho visto» premuto sulla notifica. La conferma resta nella coda del telefono finché non è scritta nell'archivio:
   se la scrittura non riesce si riprova più tardi e non si perde nulla. */
let seenBusy = false;
async function nativeSeen() {
  if (!NATIVE || seenBusy) return;
  let list = []; try { list = JSON.parse(NATIVE.pendingSeen()); } catch { }
  if (!list.length) return;
  seenBusy = true;
  let done = 0;
  try {
    for (const e of list) {
      try {
        if (DB.useMem) break; // archivio non disponibile: in memoria andrebbe persa
        await DB.mutate(e.id, cur => {
          const t = cur && P.reminderTime(cur);
          if (!t || (e.key ? e.key !== remKey(cur) : e.at !== t) || remState(cur) === 'seen') return null; // eliminato, spostato o già letto
          return { ...cur, remState: 'seen', remFor: t, remKey: remKey(cur) };
        });
        if (DB.useMem) break;
        NATIVE.seenDone(e.id, e.key || ''); done++;
      } catch { break; }
    }
  } finally { seenBusy = false; }
  if (!done) return;
  changed();
  try { await reload(); } catch { }
  if (D.dlg.open && D.a) openDetail(D.a.id, true);
}
let nativeSaved = null;
function nativeSave(name, mime, text) {
  return new Promise(res => { nativeSaved?.(false); nativeSaved = res; if (!NATIVE.saveFile(name, mime, text)) { nativeSaved = null; res(false); } });
}
function renderNative() {
  if (!NATIVE) return;
  const s = nativeStatus();
  $('#notifExplain').innerHTML = 'I promemoria sono programmati nel telefono, come una sveglia: arrivano <strong>anche ad app chiusa e senza Internet</strong>. Non arrivano a telefono spento: compaiono alla riaccensione.';
  $('#notifBtn').classList.toggle('hide', !!s.notif);
  $('#natExact').classList.toggle('hide', !!s.exact);
  $('#natBattery').classList.toggle('hide', !!s.battery);
  renderDiag(s);
  const st = $('#notifStatus'), d = s.next ? new Date(s.next) : null;
  st.classList.toggle('ok', !!(s.notif && s.exact));
  st.textContent = !s.notif ? 'Notifiche non attive: senza, i promemoria non possono suonare.'
    : !s.exact ? 'Autorizza le sveglie precise, altrimenti gli avvisi possono arrivare in ritardo.'
    : d ? `Tutto pronto. Prossimo avviso: ${P.fmtLong(P.ymd(d))} alle ${pad(d.getHours())}.${pad(d.getMinutes())}.` : 'Tutto pronto. Nessun avviso in programma.';
}
/* «Non arrivano gli avvisi?»: elenca solo ciò che può davvero averli fermati su questo telefono */
const nativeDiag = () => { try { return JSON.parse(NATIVE.diagnosis()); } catch { return {}; } };
function testResult(t) {
  if (!t?.stato) return '';
  const d = new Date(t.at), late = Date.now() - t.at >= 6e4;
  return { attesa: late ? 'l’avviso non è ancora comparso' : 'in attesa', riuscita: 'riuscita', ritardo: `arrivata con ${t.ritardo} min di ritardo`,
    bloccata: 'non mostrata, le notifiche erano disattivate', nonMostrata: 'non mostrata, Android ha rifiutato la notifica' }[t.stato]
    + ` (${P.ymd(d) === P.ymd(new Date()) ? '' : pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' '}${pad(d.getHours())}.${pad(d.getMinutes())})`;
}
function renderDiag(s) {
  const g = nativeDiag(), out = [];
  const wiped = g.wiped && Date.now() - g.wiped < 7 * 864e5;
  if (!s.notif) out.push('<strong>Le notifiche sono disattivate.</strong> Tocca «Attiva le notifiche».');
  const last = testResult(g.test);
  if (last) out.push('Ultima prova: ' + last + '.');
  if (!s.exact) out.push('<strong>Le sveglie precise non sono autorizzate.</strong>');
  if (wiped) out.push('<strong>Possibile causa: il telefono potrebbe aver tolto le sveglie mentre l’app era chiusa.</strong> All’apertura non risultavano più impostate: di solito succede quando l’app viene chiusa a forza. Ora sono di nuovo impostate; controlla che l’avvio automatico sia consentito.');
  if (g.restricted) out.push('<strong>L’attività in background è limitata.</strong> Impostala su «Senza restrizioni» nelle impostazioni della batteria.');
  if (!s.battery) out.push('Il risparmio batteria è attivo per Promemo: toglilo.');
  if (s.notif && g.popup === false) out.push('Le notifiche arrivano senza comparire sullo schermo: in «Suono e vibrazione» attiva la visualizzazione a comparsa.');
  if (g.dnd) out.push('«Non disturbare» è attivo: gli avvisi possono restare silenziosi.');
  if (!wiped && g.autostart) out.push('Questa marca può chiudere le app per risparmiare batteria: controlla che per Promemo l’avvio automatico sia consentito.');
  if (out.length === (last ? 1 : 0)) out.push('Le autorizzazioni sono a posto. Fai «Prova tra 1 minuto»; se l’avviso non arriva, invia la diagnosi.');
  $('#diagList').innerHTML = out.map(x => `<li>${x}</li>`).join('');
  if (wiped) $('#natDiag').open = true;
}
function diagText() {
  const s = nativeStatus(), g = nativeDiag(), si = v => v ? 'sì' : 'NO';
  return ['Diagnosi Promemo ' + (g.app || ''), `Telefono: ${g.phone}, Android ${g.android}`,
    `Notifiche: ${si(s.notif)} · a comparsa: ${si(g.popup)} · sveglie precise: ${si(s.exact)}`,
    `Senza risparmio batteria: ${si(s.battery)} · background limitato: ${g.restricted ? 'SÌ' : 'no'} · non disturbare: ${g.dnd ? 'SÌ' : 'no'}`,
    'Ultima prova: ' + (testResult(g.test) || 'nessuna'), 'Registro:', ...(g.log || []), ...(g.exits?.length ? ['Chiusure:', ...g.exits] : [])].join('\n');
}
function setupNative() {
  document.documentElement.classList.add('native');
  $('#natVersion').textContent = `Hai la versione ${NATIVE.version()}. Gli aggiornamenti si scaricano dallo stesso link e si installano sopra: gli appuntamenti restano.`;
  $('#natUpdate').onclick = () => NATIVE.openUrl(SITE + '?app=' + encodeURIComponent(NATIVE.version()) + '#altro');
  $('#natExact').onclick = () => NATIVE.askExact();
  $('#natBattery').onclick = () => NATIVE.askBattery();
  $('#natSound').onclick = () => NATIVE.sound();
  $('#diagAuto').onclick = () => NATIVE.askAutostart();
  $('#diagSend').onclick = () => NATIVE.shareText(diagText());
  $('#natTest').onclick = () => {
    if (!nativeStatus().notif) { statusMsg('#natTestStatus', 'Prima attiva le notifiche, poi ripeti la prova.'); NATIVE.askNotif(); return; }
    NATIVE.test(); statusMsg('#natTestStatus', 'Avviso di prova tra 1 minuto: ora chiudi l’app e, se vuoi, metti il telefono in modalità aereo.', true);
  };
  // chiamate che arrivano dall'app (MainActivity.java)
  window.promemoNative = {
    resume: renderNative,
    today() { $$('dialog[open]').length || (location.hash = '#oggi'); },
    saved(ok) { const f = nativeSaved; nativeSaved = null; f?.(ok); },
    back() {
      const open = $$('dialog[open]').pop();
      if (open) { if (open === F.dlg && F.reviewing) showEdit(); else open.close(); return true; }
      if ((location.hash || '#oggi') !== '#oggi') { location.hash = '#oggi'; return true; }
      return false;
    }
  };
}
/* Nel browser: scheda per scaricare l'app Android */
function setupDownload() {
  $('#apkBtn').href = ANDROID_APK;
  $('#apkBtn').textContent = 'Scarica per Android (versione ' + ANDROID_VERSION + ')';
  const cur = new URLSearchParams(location.search).get('app'); // arrivo da «Cerca aggiornamenti» dentro l'app
  if (cur && /^\d+(\.\d+)*$/.test(cur)) {
    const n = v => v.split('.').map(Number), a = n(cur), b = n(ANDROID_VERSION);
    const d = [0, 1, 2].map(i => (b[i] || 0) - (a[i] || 0)).find(Boolean) || 0;
    statusMsg('#apkStatus', d > 0 ? `È disponibile la versione ${ANDROID_VERSION} (tu hai la ${cur}): scaricala e installala sopra quella che hai.` : `Hai già la versione più recente (${cur}).`, d <= 0);
  }
  let seen = null; try { seen = localStorage.getItem('apkVisto'); } catch { }
  if (ANDROID_INVITO && /Android/.test(navigator.userAgent) && !seen) $('#apkBanner').classList.remove('hide');
  $('#apkBannerBtn').onclick = () => { try { localStorage.setItem('apkVisto', '1'); } catch { } $('#apkBanner').classList.add('hide'); location.hash = '#altro'; setTimeout(() => $('#c-android').scrollIntoView({ block: 'start' }), 50); };
}
/* Controllo dei promemoria: nessuna finestra temporale (quelli persi vengono recuperati alla riapertura),
   lo stato è salvato nell'archivio e si aggiorna SOLO lo stato del promemoria sulla versione più recente
   del record, così non si sovrascrivono modifiche fatte in un'altra finestra. */
let checking = false;
async function checkReminders() {
  if (checking) return;
  checking = true;
  const fired = [];
  try {
    const now = Date.now();
    for (const a of items) {
      const t = P.reminderTime(a);
      if (!t || t > now) continue;
      const st = remState(a), over = !isUpcoming(a);
      const next = st === 'pending' ? (over ? 'expired' : 'due') : st === 'due' && over ? 'expired' : null;
      if (!next) continue;
      let upd = null;
      try {
        upd = await DB.mutate(a.id, cur => {
          if (!cur || P.reminderTime(cur) !== t || remState(cur) !== st) return null; // cambiato altrove
          return { ...cur, remState: next, remFor: t, remKey: remKey(cur), ...(st === 'pending' ? { notifiedAt: new Date().toISOString() } : {}) };
        });
      } catch { upd = { ...a, remState: next, remFor: t, remKey: remKey(a) }; } // archivio non disponibile: almeno in memoria
      if (!upd) continue;
      const i = items.findIndex(x => x.id === a.id); if (i >= 0) items[i] = upd;
      if (st === 'pending') fired.push(upd);
    }
  } finally { checking = false; }
  if (fired.length) {
    changed();
    for (const a of fired) if (a.remState === 'due') notifyReminder(a);
    if (!$('#v-oggi').classList.contains('hide')) toast('Promemoria: ' + fired[0].title);
  }
  renderReminderBanner();
  if (NATIVE) { nativeSync(); await nativeSeen(); }
}

/* ---------- Dati di esempio ---------- */
let demoLoading = false;
async function loadDemo() {
  // niente doppioni: se ci sono ancora esempi non modificati non se ne aggiungono altri
  if (demoLoading) return;
  if (items.some(isDemo)) { toast('Gli appuntamenti di esempio sono già presenti'); return; }
  demoLoading = true; $('#demoLoad').disabled = true;
  try { await loadDemoNow(); }
  catch (e) { storageProblem('Gli esempi non sono stati caricati (' + (e?.message || 'errore') + '). ' + (e?.stuck ? STUCK_HELP : 'Riprova.'), e?.stuck); toast('Caricamento non riuscito'); }
  finally { demoLoading = false; $('#demoLoad').disabled = false; }
}
async function loadDemoNow() {
  const t = new Date(), d = n => P.ymd(P.addDays(t, n));
  const next = wd => { const diff = (wd - t.getDay() + 7) % 7 || 7; return d(diff); };
  const y = t.getFullYear();
  const demo = [
    ['Visita cardiologica', 'medico', next(2), '15:30', 'Ospedale San Luca, ambulatorio 4', 'm1440', 'Portare ECG precedente'],
    ['Prelievo del sangue', 'medico', d(1), '07:45', 'Laboratorio analisi Centro Salute', 'eve', 'A digiuno'],
    ['Cena con Marta e Luca', 'personale', d(3), '20:00', 'Trattoria da Gino', 'm120', ''],
    ['Dentista – igiene', 'medico', d(6), '09:30', 'Studio dott.ssa Bianchi, via Roma 12', 'm60', ''],
    ['Fisioterapia spalla', 'medico', d(8), '18:00', 'Centro Fisio Più', 'm60', 'Ciclo di 5 sedute'],
    ['Riunione condominio', 'personale', d(10), '21:00', 'Sala comune, scala B', 'none', ''],
    ['Ecografia addome', 'medico', d(15), '11:15', 'Poliambulatorio Niguarda', 'm1440', 'Impegnativa nel cassetto'],
    ['Rinnovo patente – visita', 'medico', d(22), '10:00', 'ASL, sportello 3', 'm1440', ''],
    ['Compleanno papà', 'personale', d(26), '', '', 'eve', 'Prendere la torta'],
    ['Controllo oculistico', 'medico', d(40), '16:00', 'Clinica Oculistica Visus', 'm2880', ''],
    ['Vaccino antinfluenzale', 'medico', d(-5), '08:30', 'Farmacia Centrale', 'none', ''],
    ['Dermatologo – controllo nei', 'medico', `${y + 1}-03-12`, '14:30', 'Ospedale San Luca', 'm1440', ''],
    ['Vacanze al mare', 'personale', `${y + 1}-07-18`, '', 'Rimini', 'm10080', '']
  ];
  const now = new Date().toISOString();
  // identificativi univoci (non più demo-0, demo-1…) e solo inserimenti: un esempio diventato
  // appuntamento reale non può essere sovrascritto ricaricando gli esempi
  const list = demo.map(([title, kind, date, time, location, reminder, notes]) => ({
    id: 'esempio-' + uid(), title, kind, date, time, allDay: !time, location, reminder, notes, createdAt: now, updatedAt: now, source: 'esempio', demo: true
  })).map(a => initRem(a));
  const added = await DB.addDemosIfNone(list, isDemo);
  try { await DB.setMeta('seeded', true); } catch { }
  changed();
  await reloadOr(cur => added ? [...cur, ...list] : cur);
  toast(added ? 'Appuntamenti di esempio caricati' : 'Gli appuntamenti di esempio sono già presenti');
}
async function removeDemo() {
  // si cancellano solo gli esempi mai modificati (anche quelli modificati con la 1.0.4, che avevano ancora il contrassegno)
  const btn = $('#demoRemove');
  if (btn.disabled) return;
  btn.disabled = true; btn.textContent = 'Rimozione…';
  try {
    await DB.delWhere(items.filter(isDemo).map(a => a.id), isDemo);
    changed(); await reloadOr(list => list.filter(a => !isDemo(a))); toast('Esempi rimossi');
  } catch (e) {
    storageProblem('Gli esempi non sono stati rimossi (' + (e?.message || 'errore') + '). ' + (e?.stuck ? STUCK_HELP : 'Riprova.'), e?.stuck);
    window.scrollTo(0, 0); toast('Rimozione non riuscita');
  } finally { btn.disabled = false; btn.textContent = 'Rimuovi esempi'; }
}

/* ---------- Installazione e condivisione ---------- */
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#installBtn').classList.remove('hide'); });
addEventListener('appinstalled', () => { $('#installBtn').classList.add('hide'); $('#installState').textContent = 'App installata. Aprila dall’icona sulla schermata Home.'; });
async function shareApp() {
  const url = appUrl();
  if (NATIVE) { NATIVE.shareText('Un’agenda semplice per gli appuntamenti: ' + url); return; }
  const data = { title: 'Agenda appuntamenti', text: 'Un’agenda semplice per gli appuntamenti: si installa dal link e ognuno tiene i propri dati sul telefono, senza account.', url };
  try { if (navigator.share) { await navigator.share(data); return; } } catch (e) { if (e?.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('Link copiato'); }
  catch { $('#appUrl').select(); toast('Copia il link qui sotto'); }
}

/* ---------- Eventi ---------- */
document.addEventListener('click', e => {
  const o = e.target.closest('[data-open]'); if (o) { openDetail(o.dataset.open); return; }
  const n = e.target.closest('[data-new]'); if (n) { openForm(null, n.dataset.new); return; }
  const dd = e.target.closest('[data-day]'); if (dd) { calRef(P.fromYmd(dd.dataset.day)); renderCal(); return; }
  const mo = e.target.closest('[data-month]'); if (mo) { cal.view = 'month'; const c = cal.cursor, now = new Date(); calRef(c.getFullYear() === now.getFullYear() && +mo.dataset.month === now.getMonth() ? now : new Date(c.getFullYear(), +mo.dataset.month, 1)); renderCal(); return; }
  const sn = e.target.closest('[data-seen]'); if (sn) {
    markSeen(sn.dataset.seen === '*' ? items.filter(a => ['due', 'expired'].includes(remState(a))).map(a => ({ id: a.id, at: P.reminderTime(a) }))
      : [{ id: sn.dataset.seen, at: sn.dataset.for ? +sn.dataset.for : null }]);
    return;
  }
  // pulsante di scelta di un'analisi superata (la frase è cambiata e la nuova analisi non è ancora partita):
  // non si applica; si rianalizza subito la frase attuale e si mostrano le scelte nuove
  const chip = e.target.closest('[data-keep],[data-notes],[data-pickrem],[data-pickdate],[data-picktime],[data-useloc]');
  if (chip && F.dlg.contains(chip) && (F.parsePending || ($('#f-say').value.trim() && $('#f-say').value !== F.parseText) || (chip.dataset.pid && +chip.dataset.pid !== F.parseId))) {
    applyParse(false); toast('La frase è cambiata: controlla le nuove proposte.'); return;
  }
  const kp = e.target.closest('[data-keep]'); if (kp) {
    const n = kp.dataset.keep;
    delete F.conflict[n]; F.decided[n] = F.parseText;
    if (n !== 'multi') F.touched.add(n);
    if (n === 'date' && F.midnight) F.midnight.kept = true;
    clearErr(n === 'multi' ? 'date' : n); dropNotes(n);
    $('#' + ({ reminder: 'remChips', multi: 'multiChips', notes: 'notesChips' }[n] || n + 'Chips')).innerHTML = '';
    return;
  }
  const nb = e.target.closest('[data-notes]'); if (nb) {
    const add = F.conflict.notes;
    if (add) setField('notes', nb.dataset.notes === 'add' ? [$('#f-notes').value.trim(), add].filter(Boolean).join('\n') : add);
    delete F.conflict.notes; F.decided.notes = F.parseText; F.touched.add('notes'); clearErr('notes'); dropNotes('notes'); $('#notesChips').innerHTML = '';
    return;
  }
  const ul = e.target.closest('[data-useloc]'); if (ul) { setField('location', ul.dataset.useloc); F.touched.add('location'); F.decided.location = F.parseText; markSug('location', false); $('#locChips').innerHTML = ''; dropNotes('location'); return; }
  const pr = e.target.closest('[data-pickrem]'); if (pr) { delete F.conflict.reminder; F.decided.reminder = F.parseText; fillReminderOptions(pr.dataset.pickrem); $('#f-reminder').value = pr.dataset.pickrem; F.touched.add('reminder'); clearErr('reminder'); dropNotes('reminder'); $('#remChips').innerHTML = ''; updateRemHelp(); return; }
  const pd = e.target.closest('[data-pickdate]'); if (pd) { delete F.conflict.date; F.decided.date = F.parseText; setField('date', pd.dataset.pickdate); F.touched.add('date'); markSug('date', false); clearErr('date'); dropNotes('date'); $('#dateChips').innerHTML = ''; updateDateLong(); updateRemHelp(); return; }
  const pt = e.target.closest('[data-picktime]'); if (pt) { delete F.conflict.time; F.decided.time = F.parseText; setField('time', pt.dataset.picktime); $('#f-allday').checked = false; updateAllDay(); F.touched.add('time'); markSug('time', false); clearErr('time'); dropNotes('time'); $('#timeChips').innerHTML = ''; updateRemHelp(); return; }
  const c = e.target.closest('[data-close]'); if (c) { c.closest('dialog').close(); }
});
// Cambiando vista resta la stessa data di riferimento
$$('.seg [data-cv]').forEach(b => b.onclick = () => { cal.view = b.dataset.cv; renderCal(); });
$('#calPrev').onclick = () => calMove(-1);
$('#calNext').onclick = () => calMove(1);
$('#calToday').onclick = () => { calRef(new Date()); renderCal(); };
// nel calendario mensile il giorno toccato (evidenziato) diventa la data del nuovo appuntamento
const fabDate = () => !$('#v-calendario').classList.contains('hide') && cal.view === 'month' ? cal.sel : null;
$('#fab').onclick = () => openForm(null, fabDate());
$('#parseBtn').onclick = () => applyParse(true);
$('#f-say').addEventListener('input', () => {
  clearTimeout(F.parseT);
  if (!$('#f-say').value.trim()) { F.parsePending = false; applyParse(false); return; } // frase cancellata: tolgo subito i dati suggeriti
  F.parsePending = true; F.parseT = setTimeout(() => applyParse(false), 700);
  CHIP_BOXES.forEach(id => $$('#' + id + ' button').forEach(b => { b.disabled = true; })); // scelte della frase precedente: non valgono più
});
$('#f-say').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); applyParse(true); } });
// i campi modificati a mano non vengono più sovrascritti dalla frase
for (const n of ['title', 'date', 'time', 'location', 'reminder', 'notes']) {
  $('#f-' + n).addEventListener('input', () => {
    if (n === 'location' && $('#f-location').value.trim()) { dropNotes('location'); $('#locChips').innerHTML = ''; }
    // risolvere un conflitto scrivendo/scegliendo a mano è una decisione per questa frase: non va richiesta di nuovo
    if (F.conflict[n]) { F.decided[n] = F.parseText; dropNotes(n); if (n === 'reminder') $('#remChips').innerHTML = ''; if (n === 'notes') $('#notesChips').innerHTML = ''; }
    F.touched.add(n); delete F.conflict[n]; markSug(n, false); clearErr(n); if (n === 'date') { $('#dateChips').innerHTML = ''; updateDateLong(); } if (n === 'time') $('#timeChips').innerHTML = ''; updateRemHelp(); });
  $('#f-' + n).addEventListener('change', () => {
    F.touched.add(n); markSug(n, false); updateDateLong(); updateRemHelp();
    if (n === 'reminder' && F.conflict.reminder) { delete F.conflict.reminder; F.decided.reminder = F.parseText; $('#remChips').innerHTML = ''; clearErr('reminder'); }
    // data scelta DOPO aver dettato «alle 24:00» senza data: si propone il giorno dopo
    if (n === 'date') {
      // la scelta sulle 24:00 dipende dalla data: se la data cambia in un valore diverso, la decisione non vale più
      const d = $('#f-date').value;
      if (F.midnight && d !== F.midnight.from && d !== F.midnight.to) { F.midnight = null; delete F.decided.date; }
      if (F.lastParse?.dayShift && !F.lastParse.date && d) midnightOffer(d, null, $('#f-say').value);
    }
  });
}
$$('input[name=kind]').forEach(r => r.addEventListener('change', () => F.touched.add('kind')));
$('#f-allday').addEventListener('change', () => { F.touched.add('time'); delete F.conflict.time; $('#timeChips').innerHTML = ''; markSug('time', false); clearErr('time'); updateAllDay(); });
$('#formSave').onclick = () => F.reviewing ? saveForm() : showReview();
F.dlg.addEventListener('close', () => { clearTimeout(F.parseT); F.parsePending = false; F.reviewed = null; F.reviewing = false; $('#editPane').inert = false; });
$('#formBack').onclick = () => F.reviewing ? showEdit() : F.dlg.close();
$('#apptForm').addEventListener('submit', e => e.preventDefault());
for (const dlg of [F.dlg, D.dlg]) dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

$('#exportBtn').onclick = exportBackup;
$('#shareBackupBtn').onclick = shareBackup;
$('#importBtn').onclick = () => $('#importFile').click();
$('#importFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  if (importing) { statusMsg('#backupStatus', 'Attendi la fine del ripristino in corso prima di scegliere un altro backup.'); return; }
  const seq = ++importSeq;
  pendingImport = null; $('#importPreview').innerHTML = ''; $('#backupStatus').classList.add('hide');
  if (f.size > MAX_BACKUP) { statusMsg('#backupStatus', 'Il file è troppo grande per essere un backup di questa agenda (oltre 20 MB).'); return; }
  let text;
  try { text = await f.text(); }
  catch { if (seq === importSeq) statusMsg('#backupStatus', 'Impossibile leggere il file scelto.'); return; }
  if (seq !== importSeq) return; // nel frattempo è stato scelto un altro backup
  previewImport(text);
};
$('#copyBackup').onclick = async () => {
  if (!items.length) { statusMsg('#backupStatus', 'Non ci sono appuntamenti da copiare.'); return; }
  const txt = JSON.stringify(backupData());
  try { if (NATIVE) NATIVE.copy(txt); else await navigator.clipboard.writeText(txt); statusMsg('#backupStatus', 'Backup copiato: incollalo in una nota o in un messaggio a te stesso.', true); }
  catch { $('#pasteBackup').value = txt; $('#pasteBackup').select(); statusMsg('#backupStatus', 'Copia non consentita: il backup è nel riquadro qui sotto, selezionalo e copialo.'); }
};
$('#pasteRestore').onclick = () => { const t = $('#pasteBackup').value.trim(); 
  if (t || importing) { previewImport(t); return; }
  importSeq++; pendingImport = null; $('#importPreview').innerHTML = ''; // testo vuoto: l'anteprima di prima non è più valida
  statusMsg('#backupStatus', 'Incolla prima il testo del backup.');
};
$('#notifBtn').onclick = askNotif;
$('#privacyNotif').addEventListener('change', async e => {
  privacyNotif = e.target.checked;
  try { await DB.setMeta('privacyNotif', privacyNotif); } catch { }
  try { bc?.postMessage({ privacyNotif }); } catch { }
  nativeSync(); // il testo degli avvisi già programmati cambia subito
  toast(privacyNotif ? 'Le notifiche non mostreranno titolo e luogo' : 'Le notifiche mostreranno titolo e luogo');
});
$('#installBtn').onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('#installBtn').classList.add('hide'); };
$('#shareApp').onclick = shareApp;
$('#demoLoad').onclick = loadDemo;
$('#demoRemove').onclick = removeDemo;
$('#wipeBtn').onclick = () => {
  const w = $('#wipeConfirm');
  if (!items.length) { w.textContent = 'Non c’è niente da cancellare.'; w.classList.remove('hide'); return; }
  w.innerHTML = `Cancellare tutti i ${items.length} appuntamenti da questo telefono? Esporta prima un backup se ti servono. <button class="btn danger" type="button" id="wipeYes" style="width:100%;margin-top:8px;background:#c0261b;color:#fff">Sì, cancella tutto</button>`;
  w.classList.remove('hide');
  $('#wipeYes').onclick = async () => {
    try { await DB.clear(); }
    catch (e) { w.textContent = 'Cancellazione non riuscita (' + (e?.message || 'errore') + '). ' + (e?.stuck ? STUCK_HELP : 'Riprova.'); return; }
    w.classList.add('hide'); changed(); await reloadOr(() => []); toast('Agenda svuotata');
  };
};

function updateNet() { if (NATIVE) return; /* l'app non usa Internet */ $('#net').classList.toggle('hide', navigator.onLine); $('#net').classList.add('off'); }
addEventListener('online', updateNet); addEventListener('offline', updateNet);
addEventListener('hashchange', route);
document.addEventListener('visibilitychange', async () => { if (!document.hidden) { try { await reload(); } catch { } checkReminders(); } });

/* ---------- Problemi di archiviazione: avviso che resta visibile ---------- */
const STUCK_HELP = 'Di solito succede quando l’app è aperta anche in un’altra finestra (per esempio in Chrome oltre che dall’icona): chiudi le altre, poi riprova. Se non basta, chiudi e riapri l’app.';
let storageStuck = false;
/* un problema temporaneo (archivio occupato) sparisce da solo appena l'archivio risponde di nuovo */
function storageOk() {
  if (!storageStuck) return;
  storageStuck = false;
  for (const id of ['#storeBanner', '#storeBanner2']) $(id).classList.add('hide');
}
function storageProblem(msg, temporary) {
  storageStuck = !!temporary;
  for (const id of ['#storeBanner', '#storeBanner2']) {
    const b = $(id); b.classList.remove('hide');
    b.innerHTML = `<p><strong>Attenzione:</strong> ${esc(msg)}</p>`;
  }
}

/* ---------- Avvio ---------- */
(async () => {
  if (NATIVE) setupNative(); else setupDownload();
  route(); updateNet();
  const ok = await DB.open();
  if (!ok && !DB.stuck) storageProblem('Questo browser non permette di salvare i dati (forse sei in navigazione privata o lo spazio è pieno). Gli appuntamenti restano solo finché l’app è aperta e andranno persi alla chiusura.');
  try { navigator.storage?.persist?.(); } catch { }
  let seeded = false;
  try { seeded = await DB.getMeta('seeded'); } catch { }
  // riservatezza attiva per impostazione predefinita (si disattiva solo se l'utente lo sceglie)
  try { const v = await DB.getMeta('privacyNotif'); privacyNotif = v === undefined || v === null ? true : !!v; } catch { privacyNotif = true; }
  $('#privacyNotif').checked = privacyNotif;
  let loaded = false;
  try { items = await DB.all(); loaded = archiveRead = true; }
  catch (e) { storageProblem('Non riesco a leggere gli appuntamenti (' + (e?.message || 'errore') + '): non sono persi. ' + STUCK_HELP, true); renderAll(); }
  if (loaded) { if (!seeded && !items.length && !NATIVE) await loadDemo(); else { items.sort(cmp); renderAll(); nativeSync(true); } }
  else { const again = setInterval(async () => { try { await reload(); clearInterval(again); } catch { } }, 10000); }
  checkReminders().then(addRemKeys);
  setInterval(checkReminders, 20000);
  setInterval(renderToday, 60000);
  if ('serviceWorker' in navigator && !IN_ARTIFACT && !NATIVE) {
    navigator.serviceWorker.register('sw.js').catch(() => { });
  }
})();
}
