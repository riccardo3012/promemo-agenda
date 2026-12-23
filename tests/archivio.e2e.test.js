/* Archivio che non risponde, data dal calendario, etichetta e aggiornamento dell'app (1.0.15).
   Si esegue come app.e2e.test.js (vedi le istruzioni in cima a quel file). */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
let chromium;
try { ({ chromium } = require('playwright')); } catch { }
const ROOT = path.join(__dirname, '..');
const P_TOMORROW = () => { const d = new Date(Date.now() + 864e5); return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(d); };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

test('archivio, calendario e aggiornamento', { skip: !chromium && 'playwright non installato', concurrency: 4 }, async t => {
  const patch = {}; // file serviti con un contenuto diverso (per simulare una nuova versione)
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x').pathname, name = u === '/' ? 'index.html' : u.slice(1);
    const f = path.join(ROOT, name);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    const body = fs.readFileSync(f);
    res.end(patch[name] ? patch[name](body.toString()) : body);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND'] });
  const errors = [];
  const start = async () => {
    const ctx = await browser.newContext({ locale: 'it-IT', timezoneId: 'Europe/Rome' });
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.goto(BASE); await page.waitForSelector('#demoRemove'); await page.waitForTimeout(500);
    return { ctx, page };
  };
  // una seconda finestra tiene occupato l'archivio finché non si chiama release()
  const lock = async ctx => {
    const h = await ctx.newPage(); await h.goto(BASE + 'manifest.webmanifest');
    await h.evaluate(() => new Promise(r => { const q = indexedDB.open('agenda-appuntamenti'); q.onsuccess = () => { const s = q.result.transaction('appuntamenti', 'readwrite').objectStore('appuntamenti'); const k = () => { if (!window.stop_) s.get('x').onsuccess = k; }; k(); r(); }; }));
    return () => h.evaluate(() => { window.stop_ = true; });
  };
  const titles = p => p.evaluate(() => new Promise(r => { const q = indexedDB.open('agenda-appuntamenti'); q.onsuccess = () => { q.result.transaction('appuntamenti').objectStore('appuntamenti').getAll().onsuccess = e => r(e.target.result.map(a => a.title)); }; }));
  const compile = async (p, title) => { await p.click('#fab'); await p.fill('#f-title', title); await p.fill('#f-date', '2027-09-15'); await p.fill('#f-time', '10:00'); await p.click('#formSave'); await p.waitForTimeout(150); };

  try {
    await Promise.all([
      t.test('salvataggio con archivio occupato: errore chiaro, dati conservati, poi un solo salvataggio', async () => {
        const { ctx, page } = await start(); const release = await lock(ctx);
        await compile(page, 'Bloccata'); await page.click('#formSave');
        await page.waitForFunction(() => /Non salvato/.test(document.querySelector('#reviewInfo').textContent), null, { timeout: 15000 });
        assert.equal(await page.isEnabled('#formSave'), true);
        assert.equal(await page.textContent('#formSave'), 'Conferma e salva');
        assert.match(await page.textContent('#reviewList'), /Bloccata/);
        await release(); await page.waitForTimeout(400);
        assert.ok(!(await titles(page)).includes('Bloccata'), 'il tentativo annullato non si completa di nascosto');
        await page.click('#formSave'); await page.waitForSelector('#formDlg', { state: 'hidden' });
        assert.equal((await titles(page)).filter(x => x === 'Bloccata').length, 1);
        assert.equal(await page.isVisible('#storeBanner'), false, 'avviso temporaneo tolto');
        await ctx.close();
      }),
      t.test('archivio occupato per poco: il salvataggio riesce da solo', async () => {
        const { ctx, page } = await start(); const release = await lock(ctx);
        await compile(page, 'Attesa'); await page.click('#formSave'); setTimeout(release, 5500);
        await page.waitForSelector('#formDlg', { state: 'hidden', timeout: 15000 });
        assert.equal((await titles(page)).filter(x => x === 'Attesa').length, 1);
        await ctx.close();
      }),
      t.test('«Rimuovi esempi» con archivio occupato: avviso, poi funziona', async () => {
        const { ctx, page } = await start(); const release = await lock(ctx);
        await page.click('#demoRemove'); assert.equal(await page.textContent('#demoRemove'), 'Rimozione…');
        await page.waitForSelector('#storeBanner:not(.hide)', { timeout: 15000 });
        assert.match(await page.textContent('#storeBanner'), /non sono stati rimossi/);
        await release(); await page.click('#demoRemove'); await page.waitForSelector('#demoBanner', { state: 'hidden' });
        assert.deepEqual(await titles(page), []);
        await ctx.close();
      }),
      t.test('avvio con archivio occupato: avviso, poi gli appuntamenti compaiono da soli', async () => {
        const { ctx, page } = await start(); await page.click('#demoRemove'); await page.waitForTimeout(300);
        await compile(page, 'Vera'); await page.click('#formSave'); await page.waitForTimeout(400);
        const release = await lock(ctx); await page.reload();
        await page.waitForSelector('#storeBanner:not(.hide)', { timeout: 15000 });
        await release(); await page.waitForSelector('#nextBox .hero', { timeout: 15000 });
        assert.deepEqual(await titles(page), ['Vera']);
        await ctx.close();
      }),
      t.test('connessione chiusa dal browser: si riapre da sola', async () => {
        const { ctx, page } = await start();
        await page.evaluate(() => { const o = IDBDatabase.prototype.transaction; let n = 0; IDBDatabase.prototype.transaction = function (...a) { if (a[1] === 'readwrite' && !n++) this.close(); return o.apply(this, a); }; });
        await compile(page, 'Riaperta'); await page.click('#formSave'); await page.waitForSelector('#formDlg', { state: 'hidden', timeout: 5000 });
        assert.ok((await titles(page)).includes('Riaperta'));
        await ctx.close();
      }),
      t.test('1.0.17: salvataggio durante un avvio lento: l\'appuntamento non va perso', async () => {
        const ctx = await browser.newContext({ locale: 'it-IT', timezoneId: 'Europe/Rome' });
        // un'altra finestra sta ancora creando l'archivio: per l'app l'apertura resta in attesa
        const h = await ctx.newPage(); await h.goto(BASE + 'manifest.webmanifest');
        await h.evaluate(() => new Promise(r => { const q = indexedDB.open('agenda-appuntamenti', 1); q.onupgradeneeded = () => {
          const st = q.result.createObjectStore('appuntamenti', { keyPath: 'id' }); st.createIndex('date', 'date'); q.result.createObjectStore('meta').put(true, 'seeded');
          const k = () => { if (!window.stop_) st.get('x').onsuccess = k; }; k(); r(); }; q.onsuccess = () => q.result.close(); }));
        const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
        await page.goto(BASE); await compile(page, 'Avvio lento'); await page.click('#formSave'); await page.waitForTimeout(500);
        assert.equal(await page.isVisible('#formDlg'), true, 'nessun «salvato» prima che l\'archivio sia pronto');
        await h.evaluate(() => { window.stop_ = true; });
        await page.waitForSelector('#formDlg', { state: 'hidden', timeout: 15000 }); await page.waitForTimeout(300);
        assert.deepEqual(await titles(page), ['Avvio lento']);
        await page.reload(); await page.waitForSelector('#nextBox .hero'); assert.match(await page.textContent('#nextBox'), /Avvio lento/);
        await ctx.close();
      }),
      t.test('1.0.20: «1 giorno e 24 ore prima» dalla frase al file .ics e al backup', async () => {
        const { ctx, page } = await start();
        await page.evaluate(() => { window.blobs_ = []; const o = URL.createObjectURL; URL.createObjectURL = b => { b.text().then(t => window.blobs_.push(t)); return o.call(URL, b); }; Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true }); });
        const saved = () => page.evaluate(() => new Promise(r => { const q = indexedDB.open('agenda-appuntamenti'); q.onsuccess = () => { q.result.transaction('appuntamenti').objectStore('appuntamenti').getAll().onsuccess = e => { const a = e.target.result.find(x => x.title === 'Biopsia'); r(a && { id: a.id, reminder: a.reminder, remFor: a.remFor }); }; }; }));
        await page.click('#fab'); await page.fill('#f-say', 'Biopsia il 29 marzo 2027 alle 10, ricordami 1 giorno e 24 ore prima'); await page.click('#parseBtn');
        await page.click('#formSave'); await page.waitForTimeout(150); await page.click('#formSave'); await page.waitForSelector('#formDlg', { state: 'hidden' });
        const a = await saved();
        assert.deepEqual([a.reminder, a.remFor], ['m1440h1440', Date.parse('2027-03-27T09:00:00+01:00')]);
        await page.goto(BASE + '#altro'); await page.click('#exportBtn');
        await page.waitForFunction(() => window.blobs_.length > 0);
        const backup = await page.evaluate(() => window.blobs_[0]);
        await page.setInputFiles('#importFile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(backup) }); await page.waitForSelector('#impBox');
        assert.doesNotMatch(await page.textContent('#impBox'), /non valid/);
        await page.click('#impReplace'); await page.click('#impReplaceYes'); await page.waitForFunction(() => /Ripristino completato/.test(document.querySelector('#backupStatus').textContent));
        assert.deepEqual(await saved(), a);
        await page.evaluate(id => { const b = document.createElement('button'); b.dataset.open = id; document.body.append(b); b.click(); window.blobs_.length = 0; }, a.id);
        await page.click('#dIcs'); await page.waitForFunction(() => window.blobs_.length > 0);
        assert.match(await page.evaluate(() => window.blobs_[0]), /TRIGGER:-P1DT1440M\r?\n/);
        await ctx.close();
      }),
      t.test('1.0.19: evento «blocked» all\'apertura: si aspetta, niente finisce in memoria', async () => {
        const ctx = await browser.newContext({ locale: 'it-IT', timezoneId: 'Europe/Rome' });
        const h = await ctx.newPage(); await h.goto(BASE + 'manifest.webmanifest');
        await h.evaluate(() => new Promise(r => { const q = indexedDB.open('agenda-appuntamenti', 1); q.onupgradeneeded = () => {
          const st = q.result.createObjectStore('appuntamenti', { keyPath: 'id' }); st.createIndex('date', 'date'); q.result.createObjectStore('meta').put(true, 'seeded');
          const k = () => { if (!window.stop_) st.get('x').onsuccess = k; }; k(); r(); }; q.onsuccess = () => q.result.close(); }));
        const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
        await page.addInitScript(() => { const o = IDBFactory.prototype.open; IDBFactory.prototype.open = function (...a) { const q = o.apply(this, a); setTimeout(() => q.dispatchEvent(new Event('blocked')), 30); return q; }; });
        await page.goto(BASE); await page.waitForTimeout(300);
        assert.equal(await page.isVisible('#storeBanner'), false, '«blocked» non è un archivio mancante');
        await compile(page, 'Bloccato'); await page.click('#formSave'); await page.waitForTimeout(500);
        assert.equal(await page.isVisible('#formDlg'), true);
        await h.evaluate(() => { window.stop_ = true; });
        await page.waitForSelector('#formDlg', { state: 'hidden', timeout: 15000 }); await page.waitForTimeout(300);
        assert.deepEqual(await titles(page), ['Bloccato']);
        await ctx.close();
      }),
      t.test('1.0.19: incollare un testo vuoto toglie l\'anteprima precedente', async () => {
        const { ctx, page } = await start(); await page.goto(BASE + '#altro');
        await page.evaluate(() => { document.querySelector('#pasteBackup').closest('details')?.setAttribute('open', ''); });
        for (const empty of ['', '   \n ']) {
          await page.fill('#pasteBackup', JSON.stringify({ appuntamenti: [{ id: 'v1', title: 'Vecchio', date: '2027-05-01', time: '09:00', allDay: false, reminder: 'h1440' }] }));
          await page.click('#pasteRestore'); await page.waitForSelector('#impBox');
          assert.doesNotMatch(await page.textContent('#impBox'), /promemoria non valid/, 'h1440 è un promemoria valido');
          await page.fill('#pasteBackup', empty); await page.click('#pasteRestore');
          assert.equal(await page.locator('#impBox').count(), 0); assert.match(await page.textContent('#backupStatus'), /Incolla prima/);
        }
        assert.ok(!(await titles(page)).includes('Vecchio'));
        await ctx.close();
      }),
      t.test('1.0.17: due backup scelti di seguito: l\'anteprima è dell\'ultimo, anche se il primo finisce dopo', async () => {
        const { ctx, page } = await start(); await page.goto(BASE + '#altro');
        const file = (name, n, body) => ({ name, mimeType: 'application/json', buffer: Buffer.from(body ?? JSON.stringify({ appuntamenti: Array.from({ length: n }, (_, i) => ({ id: name + i, title: name, date: '2027-05-0' + (i + 1), time: '09:00', allDay: false })) })) });
        await page.evaluate(() => { const o = File.prototype.text; File.prototype.text = async function () { const t = await o.call(this); if (/^lento/.test(this.name)) await new Promise(r => setTimeout(r, 800)); if (/rotto/.test(this.name)) throw new Error('x'); return t; }; });
        for (const first of [file('lento', 1), file('lento-rotto', 1), file('lento-non-valido', 0, '{')]) {
          await page.setInputFiles('#importFile', first); await page.setInputFiles('#importFile', file('ultimo', 3));
          await page.waitForSelector('#impBox'); await page.waitForTimeout(1200);
          assert.match(await page.textContent('#impBox'), /3 appuntamenti/, first.name);
          assert.equal(await page.isVisible('#backupStatus'), false, first.name);
        }
        await page.click('#impMerge'); await page.waitForFunction(() => /Ripristino completato: 3/.test(document.querySelector('#backupStatus').textContent));
        assert.equal((await titles(page)).filter(x => x === 'ultimo').length, 3); assert.ok(!(await titles(page)).includes('lento'));
        await ctx.close();
      }),
      ...[false, true].map(replace => t.test('1.0.17: ripristino riuscito ma rilettura fallita: conferma e dati a schermo' + (replace ? ' (sostituisci tutto)' : ''), async () => {
        const { ctx, page } = await start(); await page.goto(BASE + '#altro');
        await page.evaluate(() => { const o = IDBObjectStore.prototype.getAll; IDBObjectStore.prototype.getAll = function (...a) { if (window.fail_ && this.transaction.mode === 'readonly') throw new Error('rilettura fallita'); return o.apply(this, a); }; });
        await page.setInputFiles('#importFile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ appuntamenti: [{ id: 'rip-1', title: 'Ripristinato', date: P_TOMORROW(), time: '00:05', allDay: false }] })) }); await page.waitForSelector('#impBox');
        await page.evaluate(() => { window.fail_ = true; });
        if (replace) { await page.click('#impReplace'); await page.click('#impReplaceYes'); } else await page.click('#impMerge');
        await page.waitForFunction(() => /Ripristino completato: 1/.test(document.querySelector('#backupStatus').textContent), null, { timeout: 5000 });
        await page.goto(BASE + '#oggi'); await page.waitForTimeout(300);
        assert.match(await page.textContent('#v-oggi'), /Ripristinato/);
        await page.evaluate(() => { window.fail_ = false; });
        const all = await titles(page); assert.ok(all.includes('Ripristinato')); assert.equal(all.length, replace ? 1 : 14);
        await ctx.close();
      })),
      t.test('calendario mensile: il giorno toccato è già nella scheda; altrove no; etichetta Promemo', async () => {
        const { ctx, page } = await start();
        for (const h of ['#oggi', '#calendario', '#altro']) { await page.goto(BASE + h); assert.equal(await page.textContent('header.top h1'), 'Promemo.'); }
        await page.goto(BASE + '#calendario'); await page.click('[data-cv=month]');
        const day = page.locator('#calBody [data-day$="-15"]').first(), ymd = await day.getAttribute('data-day');
        await day.click(); await page.click('#fab');
        assert.equal(await page.inputValue('#f-date'), ymd);
        await page.fill('#f-say', 'Visita alle 10:30'); await page.click('#parseBtn');
        assert.equal(await page.inputValue('#f-date'), ymd, 'una frase senza data non la cambia');
        await page.click('#formSave'); await page.waitForTimeout(150); await page.click('#formSave'); await page.waitForSelector('#formDlg', { state: 'hidden' });
        assert.match(await page.textContent('#dayList'), /Visita/);
        await page.goto(BASE + '#oggi'); await page.click('#fab');
        assert.equal(await page.inputValue('#f-date'), '');
        await ctx.close();
      }),
      t.test('grafica: conto alla rovescia sotto i dati; conferma come pulsante pieno', async () => {
        const { ctx, page } = await start(); await page.setViewportSize({ width: 320, height: 700 });
        const ok = await page.evaluate(() => { const r = s => document.querySelector('.hero ' + s).getBoundingClientRect(); return ['h2', '.when', '.meta'].every(s => r(s).bottom <= r('.rel').top); });
        assert.ok(ok, 'il conto alla rovescia non copre titolo, data o luogo');
        await page.click('#fab'); await page.fill('#f-say', 'Visita domani e venerdì alle 10'); await page.click('#parseBtn');
        const bg = await page.locator('.confirmBox button').evaluate(b => getComputedStyle(b).backgroundColor);
        assert.equal(bg, 'rgb(201, 54, 16)');
        await page.click('.confirmBox button'); assert.equal(await page.locator('.confirmBox').count(), 0);
        await page.click('#formSave'); await page.waitForSelector('#reviewPane:not(.hide)');
        await ctx.close();
      })
    ]);
    await t.test('nuova versione: la pagina si ricarica da sola, ma non con una scheda aperta', async () => {
      const { ctx, page } = await start();
      await page.waitForFunction(() => navigator.serviceWorker.controller); await page.reload(); await page.waitForTimeout(500);
      await page.click('#fab'); await page.fill('#f-title', 'In scrittura');
      patch['sw.js'] = s => s.replace(/v1\.\d+\.\d+/, 'v9.9.9'); patch['app.js'] = s => s + '\nwindow.nuova = true;';
      await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()));
      await page.waitForTimeout(2000);
      assert.equal(await page.inputValue('#f-title'), 'In scrittura');
      await page.click('#formBack');
      await page.waitForFunction(() => window.nuova === true, null, { timeout: 8000 });
      await ctx.close();
    });
    assert.deepEqual(errors, []);
  } finally { await browser.close(); server.close(); }
});
