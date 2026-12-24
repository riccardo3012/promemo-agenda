/* La pagina dentro l'app Android: qui il telefono è simulato da un finto window.PromemoAndroid.
   Esecuzione come app.e2e.test.js. Le sveglie vere sono provate in android/app/src/test. */
process.env.TZ = 'Europe/Rome';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
let chromium;
try { ({ chromium } = require('playwright')); } catch { }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png' };
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

test('app Android (telefono simulato)', { skip: !chromium && 'playwright non installato' }, async t => {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x').pathname, f = path.join(ROOT, u === '/' ? 'index.html' : u);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND'] });
  const errors = [];
  const open = async (native = true, url = '#oggi', opts = {}, init) => {
    const ctx = await browser.newContext({ locale: 'it-IT', timezoneId: 'Europe/Rome', viewport: { width: 393, height: 800 }, ...opts });
    if (native) await ctx.addInitScript(() => {
      const c = window.calls = []; window.seenQ = '[]'; window.st = { notif: true, exact: true, battery: false, next: 0 };
      const log = n => (...a) => { c.push([n, ...a]); };
      window.PromemoAndroid = {
        version: () => '1.1.3', sync: j => { c.push(['sync', JSON.parse(j)]); return ''; }, pendingSeen: () => window.seenQ, seenDone: (id, key) => { c.push(['seenDone', id, key]); window.seenQ = JSON.stringify(JSON.parse(window.seenQ).filter(e => !(e.id === id && (e.key || '') === key))); },
        takeSeen: () => { const s = window.seenQ; window.seenQ = '[]'; return s; } /* 1.1.0 */,
        status: () => JSON.stringify(window.st), diagnosis: () => JSON.stringify(window.dg || {}), saveFile: (n, m, x) => { c.push(['saveFile', n, m, x]); setTimeout(() => promemoNative.saved(true), 50); return true; }, shareFile: (n, x) => { c.push(['shareFile', n, x]); return true; },
        ...Object.fromEntries(['askNotif', 'askExact', 'askBattery', 'sound', 'test', 'shareText', 'askAutostart', 'copy', 'openUrl', 'addToCalendar'].map(n => [n, log(n)]))
      };
    });
    if (init) await ctx.addInitScript(init);
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
    await p.goto(BASE + url); await p.waitForTimeout(600);
    return p;
  };
  const last = (p, n) => p.evaluate(n => window.calls.filter(c => c[0] === n).pop(), n);
  const add = async (p, date, time, title, rem) => {
    await p.click('#fab'); await p.fill('#f-title', title); await p.fill('#f-date', date); await p.fill('#f-time', time); await p.selectOption('#f-reminder', rem);
    await p.click('#formSave'); await p.waitForTimeout(150); await p.click('#formSave'); await p.waitForTimeout(400);
  };
  const tomorrow = ymd(new Date(Date.now() + 2 * 864e5));
  try {
    const p = await open();
    await t.test('nessun esempio al primo avvio, elenco vuoto inviato', async () => {
      assert.equal(await p.locator('.hero').count(), 0);
      assert.deepEqual((await last(p, 'sync'))[1], []);
    });
    await t.test('salvare programma la sveglia, senza titolo né luogo', async () => {
      await add(p, tomorrow, '10:00', 'Visita Rossi', 'm60');
      const [r] = (await last(p, 'sync'))[1];
      assert.deepEqual([r.date, r.time, r.code], [tomorrow, '10:00', 'm60']); assert.equal(r.at, new Date(tomorrow + 'T09:00').getTime());
      assert.equal(r.until, new Date(tomorrow + 'T11:00').getTime());
      assert.doesNotMatch(r.title + r.body, /Rossi/);
    });
    await t.test('togliere la riservatezza riscrive gli avvisi già programmati', async () => {
      await p.goto(BASE + '#altro'); await p.click('#privacyNotif'); await p.waitForTimeout(200);
      assert.equal((await last(p, 'sync'))[1][0].title, 'Visita Rossi');
    });
    await t.test('gli esempi non suonano', async () => {
      await p.click('#demoLoad'); await p.waitForTimeout(500);
      assert.equal((await last(p, 'sync'))[1].length, 1);
    });
    await t.test('backup: salva, condivide, copia', async () => {
      await p.click('#exportBtn'); await p.waitForTimeout(300);
      assert.match((await last(p, 'saveFile'))[3], /Visita Rossi/);
      assert.match(await p.textContent('#backupStatus'), /salvato/);
      await p.click('#shareBackupBtn'); assert.match((await last(p, 'shareFile'))[1], /^agenda-backup-.*json$/);
      await p.click('#shareApp'); assert.match((await last(p, 'shareText'))[1], /riccardo3012\.github\.io\/promemo-agenda\/$/);
    });
    await t.test('stato delle autorizzazioni e prova', async () => {
      assert.equal(await p.isVisible('#natBattery'), true); assert.equal(await p.isVisible('#natExact'), false);
      await p.evaluate(() => { st.notif = false; promemoNative.resume(); });
      assert.equal(await p.isVisible('#notifBtn'), true); assert.match(await p.textContent('#notifStatus'), /non attive/);
      await p.evaluate(() => { st.notif = true; promemoNative.resume(); });
      await p.click('#natTest'); assert.ok(await last(p, 'test'));
      assert.equal(await p.isVisible('#c-android'), false);
      await p.click('#natUpdate'); assert.match((await last(p, 'openUrl'))[1], /\?app=1\.1\.3#altro$/);
    });
    await t.test('tasto Indietro', async () => {
      assert.equal(await p.evaluate(() => promemoNative.back()), true); await p.waitForTimeout(100);
      await p.click('#fab'); assert.equal(await p.evaluate(() => promemoNative.back()), true);
      assert.equal(await p.locator('dialog[open]').count(), 0);
      assert.equal(await p.evaluate(() => promemoNative.back()), false);
    });
    await t.test('calendario del telefono', async () => {

      await p.evaluate(() => document.querySelector('.hero .open').click());
      await p.click('#dIcs'); const c = await last(p, 'addToCalendar'); assert.equal(c[7] - c[6], 36e5);
      assert.match(c[1], /\.ics$/); assert.match(c[2], /BEGIN:VALARM[\s\S]*TRIGGER/);
      await p.evaluate(() => promemoNative.back());
    });
    await t.test('archivio non leggibile: le sveglie non si toccano', async () => {
      const n = await p.evaluate(() => calls.filter(c => c[0] === 'sync').length);
      await p.evaluate(() => { IDBObjectStore.prototype.getAll = () => { throw new Error('x'); }; document.dispatchEvent(new Event('visibilitychange')); });
      await p.waitForTimeout(600);
      assert.equal(await p.evaluate(() => calls.filter(c => c[0] === 'sync').length), n);
    });
    await t.test('promemoria scattato, «Ho visto» dalla notifica', async () => {
      const q = await open();
      await q.evaluate(d => new Promise(r => { const o = indexedDB.open('agenda-appuntamenti'); o.onsuccess = () => {
        const s = new Date(Date.now() + 30 * 6e4), f = x => String(x).padStart(2, '0');
        const tx = o.result.transaction('appuntamenti', 'readwrite'); tx.objectStore('appuntamenti').put({ id: 'k', title: 'K', kind: 'medico', date: `${s.getFullYear()}-${f(s.getMonth() + 1)}-${f(s.getDate())}`, time: `${f(s.getHours())}:${f(s.getMinutes())}`, allDay: false, reminder: 'm60', location: '', notes: '' });
        tx.oncomplete = r; }; }));
      const fire = () => q.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await fire(); await q.waitForTimeout(500);
      assert.equal(await q.isVisible('#remBanner'), true);
      const at = (await last(q, 'sync'))[1][0].at;
      await q.evaluate(at => { seenQ = JSON.stringify([{ id: 'k', at }]); }, at);
      await fire(); await q.waitForTimeout(600);
      assert.equal(await q.isVisible('#remBanner'), false);
      assert.deepEqual((await last(q, 'sync'))[1], []);
    });
    const put = (q, mins, extra = {}) => q.evaluate(([mins, extra]) => new Promise(r => { const o = indexedDB.open('agenda-appuntamenti'); o.onsuccess = () => {
      const s = new Date(Date.now() + mins * 6e4), f = x => String(x).padStart(2, '0');
      const a = { id: 'k', title: 'K', kind: 'medico', date: `${s.getFullYear()}-${f(s.getMonth() + 1)}-${f(s.getDate())}`, time: `${f(s.getHours())}:${f(s.getMinutes())}`, allDay: false, reminder: 'm60', location: '', notes: '', ...extra };
      const tx = o.result.transaction('appuntamenti', 'readwrite'); tx.objectStore('appuntamenti').put(a); tx.oncomplete = () => { o.result.close(); r(a); }; }; }), [mins, extra]);
    const get = q => q.evaluate(() => new Promise(r => { const o = indexedDB.open('agenda-appuntamenti'); o.onsuccess = () => { const g = o.result.transaction('appuntamenti').objectStore('appuntamenti').get('k'); g.onsuccess = () => { o.result.close(); r(g.result); }; }; }));
    const wake = q => q.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await t.test('1.1.1: prima lettura dell\'archivio fallita: nessun elenco vuoto al telefono', async () => {
      const q = await open(true, '#oggi', {}, () => { const g = IDBObjectStore.prototype.getAll; window.fix = () => { IDBObjectStore.prototype.getAll = g; }; IDBObjectStore.prototype.getAll = () => { throw new Error('lettura non riuscita'); }; });
      await q.waitForTimeout(500);
      assert.equal(await last(q, 'sync'), undefined);
      await q.evaluate(() => fix()); await put(q, 300); await wake(q); await q.waitForTimeout(500);
      assert.equal((await last(q, 'sync'))[1].length, 1, 'appena l\'archivio risponde l\'elenco vero parte');
    });
    await t.test('1.1.1: «Ho visto» con scrittura fallita resta in coda e si registra dopo', async () => {
      const q = await open(); const a = await put(q, 30); await wake(q); await q.waitForTimeout(500);
      const key = `${a.date}|${a.time}|m60`;
      await q.evaluate(key => { const p = IDBObjectStore.prototype.put; window.fix = () => { IDBObjectStore.prototype.put = p; }; IDBObjectStore.prototype.put = () => { throw new Error('disco pieno'); }; seenQ = JSON.stringify([{ id: 'k', key, at: 0 }]); }, key);
      await wake(q); await q.waitForTimeout(600);
      assert.equal(JSON.parse(await q.evaluate(() => seenQ)).length, 1); assert.equal((await get(q)).remState, 'due');
      await q.evaluate(() => fix()); await wake(q); await q.waitForTimeout(600);
      assert.equal(await q.evaluate(() => seenQ), '[]'); assert.equal((await get(q)).remState, 'seen');
    });
    await t.test('1.1.1: conferma di un promemoria spostato: il nuovo non risulta letto', async () => {
      const q = await open(); await put(q, 30); await wake(q); await q.waitForTimeout(400);
      await q.evaluate(() => { seenQ = JSON.stringify([{ id: 'k', key: '2020-01-01|10:00|m60', at: 0 }]); });
      await wake(q); await q.waitForTimeout(500);
      assert.equal(await q.evaluate(() => seenQ), '[]'); assert.equal((await get(q)).remState, 'due');
    });
    await t.test('1.1.1: cambiando fuso orario i promemoria già visti restano visti (anche nella versione web)', async () => {
      const ctx = await browser.newContext({ locale: 'it-IT' }), q = await ctx.newPage();
      await q.goto(BASE); await q.waitForTimeout(500);
      const at = new Date(Date.now() - 3 * 864e5); at.setHours(10, 0, 0, 0);
      await put(q, 0, { date: ymd(at), time: '10:00', remState: 'seen', remFor: at.getTime() - 36e5 }); // salvato da una versione precedente
      await q.reload(); await q.waitForTimeout(900);
      const cdp = await ctx.newCDPSession(q);  /* fuso di partenza: quello del browser, Europe/Rome */
      await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'America/New_York' });
      assert.equal(await q.evaluate(() => new Date(2026, 0, 1).getTimezoneOffset()), 300);
      await wake(q); await q.waitForTimeout(600);
      assert.equal((await get(q)).remState, 'seen'); assert.doesNotMatch(await q.textContent('#remBanner'), /K/);
      await ctx.close();
    });
    await t.test('1.1.2: diagnosi degli avvisi', async () => {
      const q = await open(true, '#altro');
      await q.evaluate(() => { st.notif = false; dg = { phone: 'Xiaomi X', android: '14', app: '1.1.3', test: { stato: 'bloccata', at: Date.now(), ritardo: 0 }, wiped: Date.now(), popup: false, restricted: true, autostart: true, log: ['24/12 02:00:00 sveglia ricevuta'] }; promemoNative.resume(); });
      const txt = await q.textContent('#diagList');
      for (const w of [/disattivate/, /Possibile causa/, /notifiche erano disattivate/, /background/]) assert.match(txt, w);
      assert.equal(await q.isVisible('#diagSend'), true, 'si apre da sola se le sveglie sono state cancellate');
      await q.click('#natTest'); assert.ok(await last(q, 'askNotif')); assert.equal(await last(q, 'test'), undefined);
      await q.click('#diagSend'); assert.match((await last(q, 'shareText'))[1], /Xiaomi X[\s\S]*Ultima prova: non mostrata[\s\S]*sveglia ricevuta/);
      await q.click('#diagAuto'); assert.ok(await last(q, 'askAutostart'));
      if (process.env.SHOT) await q.locator('.card', { hasText: 'Promemoria' }).nth(0).screenshot({ path: process.env.SHOT + '/diag.png' });
    });
    await t.test('1.1.3: un promemoria scaduto e non letto resta nell\'elenco (over) finché non si legge', async () => {
      const q = await open(); await put(q, -90); await wake(q); await q.waitForTimeout(600);
      const l = (await last(q, 'sync'))[1]; assert.equal(l.length, 1); assert.equal(l[0].over, true); assert.equal((await get(q)).remState, 'expired');
      await q.evaluate(k => { seenQ = JSON.stringify([{ id: 'k', key: k, at: 0 }]); }, l[0].key); await wake(q); await q.waitForTimeout(600);
      assert.equal((await get(q)).remState, 'seen'); assert.deepEqual((await last(q, 'sync'))[1], []);
    });
    await t.test('sul sito: scheda per scaricare, avviso di aggiornamento, niente parti dell\'app', async () => {
      const w = await open(false, '?app=1.0.9#altro', { userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130' });
      assert.match(await w.getAttribute('#apkBtn', 'href'), /^scarica\/Promemo-[\d.]+\.apk$/);
      assert.match(await w.textContent('#apkStatus'), /disponibile/);
      assert.equal(await w.isVisible('#natTest'), false); assert.equal(await w.inputValue('#appUrl'), BASE);
      assert.equal(await w.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      if (process.env.SHOT) { await w.locator('#c-android').screenshot({ path: process.env.SHOT + '/web-card.png' }); await w.goto(BASE + '#oggi'); await w.waitForTimeout(300); await w.screenshot({ path: process.env.SHOT + '/web-oggi.png' }); await p.goto(BASE + '#altro'); await p.waitForTimeout(500); await p.screenshot({ path: process.env.SHOT + '/nat.png', fullPage: true }); }
    });
    assert.deepEqual(errors, []);
  } finally { await browser.close(); server.close(); }
});
