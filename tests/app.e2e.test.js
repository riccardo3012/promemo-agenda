/* Test automatici dell'app in un browser vero (Chrome/Chromium headless).
   Preparazione (una volta):   npm install --no-save playwright && npx playwright install chromium
   Esecuzione:                 node --test tests/app.e2e.test.js
   Per usare un Chrome già installato: CHROME_PATH=/percorso/di/chrome node --test tests/app.e2e.test.js
   Per eseguirne una parte (anche più parti insieme): E2E_RANGE=1-23 oppure E2E_RANGE=24-99 (numeri d'ordine delle prove).
   Il test avvia da solo un piccolo server locale sulla cartella dell'app. */
process.env.TZ = 'Europe/Rome'; // stesso fuso del browser: senza, le prove falliscono intorno a mezzanotte
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
let chromium;
try { ({ chromium } = require('playwright')); } catch { }

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const hm = d => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');

test('app nel browser', { skip: !chromium && 'playwright non installato (vedi istruzioni in cima al file)' }, async t => {
  const [from, to] = (process.env.E2E_RANGE || '1-999').split('-').map(Number);
  let num = 0;
  const step = (name, fn) => { num++; return num >= from && num <= to ? t.test(name, fn) : undefined; };
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const f = path.join(ROOT, u === '/' ? 'index.html' : u);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${server.address().port}/`;
  let browser;
  const errors = [];
  const newCtx = async () => {
    const ctx = await browser.newContext({ locale: 'it-IT', timezoneId: 'Europe/Rome', acceptDownloads: true });
    return ctx;
  };
  const open = async (ctx, hash = '#oggi') => {
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(BASE + hash); await p.waitForTimeout(700);
    return p;
  };
  const idb = p => p.evaluate(() => new Promise(r => { const q = indexedDB.open('agenda-appuntamenti'); q.onsuccess = () => { const g = q.result.transaction('appuntamenti').objectStore('appuntamenti').getAll(); g.onsuccess = () => r(g.result); }; }));
  const save2 = async p => { await p.click('#formSave'); await p.waitForTimeout(150); await p.click('#formSave'); await p.waitForTimeout(500); };

  try {
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND'] });
    const ctx = await newCtx();
    const page = await open(ctx);

    await step('«Ricordami…» obbliga a scegliere il promemoria', async () => {
      await page.click('#fab'); await page.fill('#f-say', 'Ricordami la visita domani alle 10'); await page.click('#parseBtn');
      await page.click('#formSave'); await page.waitForTimeout(200);
      assert.match(await page.locator('#w-reminder .msg').textContent(), /promemoria/);
      assert.equal(await page.locator('#reviewPane').isVisible(), false);
      await page.selectOption('#f-reminder', 'm60'); await page.click('#formSave'); await page.waitForTimeout(200);
      assert.equal(await page.locator('#reviewPane').isVisible(), true);
      await page.click('#formBack'); await page.click('#formBack');
    });

    await step('«senza promemoria» vale come scelta', async () => {
      await page.click('#fab'); await page.fill('#f-say', 'Visita domani alle 10 senza promemoria'); await page.click('#parseBtn');
      await page.click('#formSave'); await page.waitForTimeout(200);
      assert.equal(await page.locator('#reviewPane').isVisible(), true);
      await page.click('#formBack'); await page.click('#formBack');
    });

    await step('data dettata sostituisce il giorno scelto nel calendario; cancellare la frase ripristina', async () => {
      await page.goto(BASE + '#calendario'); await page.waitForTimeout(300);
      await page.locator('[data-new]').first().click();
      const preset = await page.inputValue('#f-date');
      await page.fill('#f-say', 'Visita il 5 gennaio 2030 alle 10'); await page.click('#parseBtn');
      assert.equal(await page.inputValue('#f-date'), '2030-01-05');
      assert.match(await page.locator('#notes').textContent(), /Data cambiata/);
      await page.fill('#f-say', ''); await page.waitForTimeout(100);
      assert.equal(await page.inputValue('#f-date'), preset);
      assert.equal(await page.inputValue('#f-title'), '');
      await page.click('#formBack');
    });

    await step('conflitto data a mano / data dettata', async () => {
      await page.click('#fab'); await page.fill('#f-date', '2030-02-10');
      await page.fill('#f-say', 'Visita il 5 gennaio 2030 alle 10'); await page.click('#parseBtn');
      await page.click('#formSave'); await page.waitForTimeout(200);
      assert.match(await page.locator('#w-date .msg').textContent(), /altra data/);
      await page.locator('[data-keep="date"]').click(); await page.click('#formSave'); await page.waitForTimeout(200);
      assert.equal(await page.locator('#reviewPane').isVisible(), true);
      await page.click('#formBack'); await page.click('#formBack');
    });

    await step('conflitto con «Tutto il giorno»: i pulsanti restano', async () => {
      await page.click('#fab'); await page.check('#f-allday');
      await page.fill('#f-say', 'Visita domani alle 10'); await page.click('#parseBtn');
      assert.equal(await page.locator('#timeChips button').count(), 2);
      await page.locator('[data-picktime]').click();
      assert.equal(await page.inputValue('#f-time'), '10:00');
      assert.equal(await page.isChecked('#f-allday'), false);
      await page.click('#formBack');
    });

    await step('modifica con data o orario inesistente: niente salvataggio con i vecchi valori', async () => {
      for (const frase of ['il 31 febbraio', 'il 32 gennaio', 'alle 25:90', 'alle 24:30']) {
        await page.goto(BASE + '#oggi'); await page.waitForTimeout(200);
        await page.locator('#upcoming .item').first().click(); await page.click('#dEdit');
        await page.fill('#f-say', frase); await page.click('#parseBtn');
        await page.click('#formSave'); await page.waitForTimeout(200);
        assert.equal(await page.locator('#reviewPane').isVisible(), false, frase);
        await page.click('#formBack');
      }
    });

    let testId;
    await step('promemoria «da leggere» persiste e «Ho visto» aggiorna subito il dettaglio', async () => {
      const soon = new Date(Date.now() + 3 * 3600e3);
      await page.click('#fab'); await page.fill('#f-title', 'Test promemoria'); await page.fill('#f-date', ymd(soon)); await page.fill('#f-time', hm(soon));
      await page.selectOption('#f-reminder', 'm1440'); await save2(page);
      testId = (await idb(page)).find(a => a.title === 'Test promemoria').id;
      await page.reload(); await page.waitForTimeout(700);
      assert.match(await page.locator('#remBanner').textContent(), /Test promemoria/);
      await page.locator(`[data-open="${testId}"]`).first().click(); await page.waitForTimeout(200);
      assert.match(await page.locator('#detBody').textContent(), /Stato: Da leggere/);
      await page.locator(`#detBody [data-seen="${testId}"]`).click(); await page.waitForTimeout(400);
      assert.match(await page.locator('#detBody').textContent(), /Stato: Visualizzato/);
      await page.click('#detDlg [data-close]');
    });

    await step('backup versione 2 conserva lo stato dei promemoria', async () => {
      await page.goto(BASE + '#altro'); await page.waitForTimeout(200);
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#exportBtn')]);
      const json = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
      assert.equal(json.versione, 2);
      const rec = json.appuntamenti.find(a => a.id === testId);
      assert.equal(rec.promemoriaStato, 'seen');
      const ctx2 = await newCtx(); const p2 = await open(ctx2, '#altro');
      await p2.click('#wipeBtn'); await p2.click('#wipeYes'); await p2.waitForTimeout(300);
      await p2.locator('details').first().evaluate(d => { d.open = true; }).catch(() => { });
      await p2.fill('#pasteBackup', JSON.stringify(json)); await p2.click('#pasteRestore'); await p2.click('#impMerge'); await p2.waitForTimeout(400);
      const restored = (await idb(p2)).find(a => a.id === testId);
      assert.equal(restored.remState, 'seen');
      await ctx2.close();
    });

    await step('un esempio modificato non viene cancellato da «Rimuovi esempi»', async () => {
      await page.goto(BASE + '#oggi'); await page.waitForTimeout(200);
      const demo = (await idb(page)).find(a => a.demo && a.title === 'Cena con Marta e Luca');
      await page.locator(`[data-open="${demo.id}"]`).first().click(); await page.click('#dEdit');
      await page.fill('#f-title', 'Cena vera'); await save2(page);
      await page.click('#demoRemove'); await page.waitForTimeout(400);
      const all = await idb(page);
      assert.ok(all.some(a => a.id === demo.id && a.title === 'Cena vera'));
      assert.ok(!all.some(a => a.source === 'esempio' && a.demo));
    });

    await step('ricaricare gli esempi non sovrascrive un esempio diventato reale', async () => {
      await page.goto(BASE + '#altro'); await page.waitForTimeout(200);
      await page.click('#demoLoad'); await page.waitForTimeout(500);
      const all = await idb(page);
      const real = all.find(a => a.title === 'Cena vera');
      assert.ok(real && !real.demo, 'appuntamento reale conservato');
      assert.ok(all.some(a => a.demo && a.title === 'Cena con Marta e Luca' && a.id !== real.id), 'esempi ricaricati con nuovi identificativi');
      await page.click('#demoLoad'); await page.waitForTimeout(400);
      assert.equal((await idb(page)).filter(a => a.demo && a.title === 'Cena con Marta e Luca').length, 1, 'nessun doppione');
    });

    await step('«Rimuovi esempi» da una finestra non aggiornata non cancella un esempio appena reso reale', async () => {
      // finestra "vecchia": senza sincronizzazione tra schede, quindi con dati non aggiornati
      const stale = await ctx.newPage();
      stale.on('pageerror', e => errors.push(e.message));
      await stale.addInitScript(() => { delete window.BroadcastChannel; });
      await stale.goto(BASE + '#oggi'); await stale.waitForTimeout(700);
      const demo = (await idb(page)).find(a => a.demo && a.title === 'Fisioterapia spalla');
      await page.goto(BASE + '#oggi'); await page.waitForTimeout(300);
      await page.locator(`[data-open="${demo.id}"]`).first().click(); await page.click('#dEdit');
      await page.fill('#f-title', 'Fisioterapia vera'); await save2(page);
      assert.equal(await stale.locator('#demoBanner').isVisible(), true, 'la finestra vecchia crede ci siano ancora esempi');
      await stale.evaluate(() => document.getElementById('demoRemove').click()); await stale.waitForTimeout(500);
      const kept = (await idb(page)).find(a => a.id === demo.id);
      assert.ok(kept && kept.title === 'Fisioterapia vera');
      await stale.close();
    });

    await step('ripristino «Sostituisci tutto»: vince lo stato del promemoria più avanzato', async () => {
      const later = new Date(Date.now() + 10 * 864e5);
      await page.goto(BASE + '#oggi'); await page.waitForTimeout(200);
      await page.click('#fab'); await page.fill('#f-title', 'Controllo futuro'); await page.fill('#f-date', ymd(later)); await page.fill('#f-time', '10:00');
      await page.selectOption('#f-reminder', 'm60'); await save2(page);
      const id = (await idb(page)).find(a => a.title === 'Controllo futuro').id;
      await page.goto(BASE + '#altro'); await page.waitForTimeout(200);
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#exportBtn')]);
      const json = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
      const rec = json.appuntamenti.find(a => a.id === id);
      assert.equal(rec.promemoriaStato, 'pending');
      rec.promemoriaStato = 'seen';
      await page.locator('details').first().evaluate(d => { d.open = true; }).catch(() => { });
      await page.fill('#pasteBackup', JSON.stringify(json)); await page.click('#pasteRestore');
      await page.click('#impReplace'); await page.click('#impReplaceYes'); await page.waitForTimeout(500);
      assert.equal((await idb(page)).find(a => a.id === id).remState, 'seen');
    });

    await step('backup malformato: righe non valide scartate, stati non validi ignorati', async () => {
      const bad = { app: 'agenda-appuntamenti', versione: 2, appuntamenti: [
        { id: 'm1', title: 'Senza orario', date: '2027-05-10', allDay: false },
        { id: 'm2', title: 'Stato strano', date: '2027-05-11', time: '10:00', allDay: false, reminder: 'm60', promemoriaStato: 'toString', promemoriaPer: 1 },
        { id: 'm3', title: 'Ora legale', date: '2027-03-28', time: '02:30', allDay: false },
        { id: 'm4', title: 'Tipo strano', date: '2027-05-12', time: '10:00', allDay: false, kind: 'boh' }
      ] };
      await page.fill('#pasteBackup', JSON.stringify(bad)); await page.click('#pasteRestore');
      assert.match(await page.locator('#importPreview').textContent(), /3 appuntamenti non validi/);
      await page.click('#impMerge'); await page.waitForTimeout(400);
      const all = await idb(page);
      assert.ok(!all.some(a => ['m1', 'm3', 'm4'].includes(a.id)));
      assert.equal(all.find(a => a.id === 'm2').remState, 'pending');
    });

    await step('«alle 24:00» con la data scelta nel calendario porta al giorno dopo', async () => {
      await page.goto(BASE + '#calendario'); await page.waitForTimeout(200);
      await page.locator('[data-new]').nth(2).click();
      const d0 = await page.inputValue('#f-date');
      await page.fill('#f-say', 'Visita alle 24:00'); await page.click('#parseBtn');
      const d1 = await page.inputValue('#f-date');
      const exp = new Date(d0 + 'T12:00'); exp.setDate(exp.getDate() + 1);
      assert.equal(d1, ymd(exp)); assert.equal(await page.inputValue('#f-time'), '00:00');
      // ripetere l'analisi non sposta la data una seconda volta
      await page.click('#parseBtn'); assert.equal(await page.inputValue('#f-date'), d1);
      await page.click('#formBack');
    });

    await step('note dettate finiscono nel campo Note, non nell\'orario', async () => {
      await page.click('#fab'); await page.fill('#f-say', 'Prelievo domani alle 10, digiuno da mezzanotte'); await page.click('#parseBtn');
      assert.equal(await page.inputValue('#f-time'), '10:00');
      assert.equal(await page.inputValue('#f-notes'), 'Digiuno da mezzanotte');
      await page.fill('#f-say', ''); await page.waitForTimeout(100);
      assert.equal(await page.inputValue('#f-notes'), '');
      await page.click('#formBack');
    });

    await step('«senza promemoria» con un promemoria scelto a mano: conflitto esplicito', async () => {
      await page.click('#fab'); await page.selectOption('#f-reminder', 'm60');
      await page.fill('#f-say', 'Visita domani alle 10 senza promemoria'); await page.click('#parseBtn');
      assert.equal(await page.locator('#remChips button').count(), 2);
      await page.click('#formSave'); await page.waitForTimeout(200);
      assert.equal(await page.locator('#reviewPane').isVisible(), false);
      await page.locator('[data-pickrem="none"]').click();
      assert.equal(await page.inputValue('#f-reminder'), 'none');
      await page.click('#formBack');
    });

    await step('«Ho visto» su un promemoria superato non segna come letto quello nuovo', async () => {
      const soon = new Date(Date.now() + 3 * 3600e3);
      await page.goto(BASE + '#oggi'); await page.waitForTimeout(200);
      await page.click('#fab'); await page.fill('#f-title', 'Promemoria spostato'); await page.fill('#f-date', ymd(soon)); await page.fill('#f-time', hm(soon));
      await page.selectOption('#f-reminder', 'm1440'); await save2(page);
      const id = (await idb(page)).find(a => a.title === 'Promemoria spostato').id;
      const stale = await ctx.newPage();
      await stale.addInitScript(() => { delete window.BroadcastChannel; });
      await stale.goto(BASE + '#oggi'); await stale.waitForTimeout(700);
      // nell'altra finestra l'orario cambia: nuovo promemoria, anch'esso già scattato
      await page.locator(`[data-open="${id}"]`).first().click(); await page.click('#dEdit');
      const soon2 = new Date(soon.getTime() + 30 * 60000);
      await page.fill('#f-time', hm(soon2)); await save2(page); await page.waitForTimeout(500);
      await stale.locator(`#remBanner [data-seen="${id}"]`).click(); await stale.waitForTimeout(500);
      assert.equal((await idb(page)).find(a => a.id === id).remState, 'due');
      await stale.close();
    });

    await step('ripristino: stato del backup applicato anche se i dati locali sono più recenti; stati dedotti non vincono', async () => {
      await page.goto(BASE + '#altro'); await page.waitForTimeout(200);
      const all = await idb(page);
      const due = all.find(a => a.title === 'Promemoria spostato');           // locale: da leggere
      const fut = all.find(a => a.title === 'Controllo futuro');              // locale: visto (test precedente)
      const later = all.filter(a => a.remState === 'pending' && a.reminder !== 'none')[0];
      const old = s => ({ ...s, updatedAt: '2000-01-01T00:00:00.000Z' });     // backup più vecchio dei dati locali
      const { remState: _a, remFor: _b, notifiedAt: _c, ...laterClean } = later;
      const { remState: _d, remFor: _e, notifiedAt: _f, ...dueClean } = due;
      const bk = { app: 'agenda-appuntamenti', versione: 2, appuntamenti: [
        { ...old(laterClean), promemoriaStato: 'seen', promemoriaPer: later.remFor },     // stato reale nel backup
        { ...dueClean, updatedAt: '2999-01-01T00:00:00.000Z' },                         // senza stato (vecchio formato)
        { id: 'rx', title: 'Promemoria strano', date: '2027-09-09', time: '10:00', allDay: false, reminder: 'm99999999' }
      ] };
      await page.locator('details').first().evaluate(d => { d.open = true; }).catch(() => { });
      await page.fill('#pasteBackup', JSON.stringify(bk)); await page.click('#pasteRestore');
      const prev = await page.locator('#importPreview').textContent();
      assert.match(prev, /1 promemoria non valido/); assert.match(prev, /non contiene lo stato/);
      await page.click('#impMerge'); await page.waitForTimeout(500);
      const after = await idb(page);
      assert.equal(after.find(a => a.id === later.id).remState, 'seen', 'stato reale del backup applicato');
      assert.equal(after.find(a => a.id === later.id).title, later.title, 'dati locali più recenti conservati');
      assert.equal(after.find(a => a.id === due.id).remState, 'due', 'stato dedotto non sostituisce quello reale');
      assert.equal(after.find(a => a.id === 'rx').reminder, 'none');
      void fut;
    });

    await step('doppio tocco rapido su «Carica esempi»: nessun doppione', async () => {
      await page.goto(BASE + '#oggi'); await page.waitForTimeout(200);
      await page.click('#demoRemove').catch(() => { }); await page.waitForTimeout(300);
      await page.goto(BASE + '#altro'); await page.waitForTimeout(200);
      await page.evaluate(() => { const b = document.getElementById('demoLoad'); b.click(); b.click(); });
      const other = await open(ctx, '#altro');
      await other.evaluate(() => document.getElementById('demoLoad').click());
      await page.waitForTimeout(800);
      const demos = (await idb(page)).filter(a => a.demo && a.source === 'esempio' && a.updatedAt === a.createdAt);
      assert.equal(demos.length, 13);
      await other.close();
    });

    await step('calendario: settimana → mese → settimana resta sulla stessa settimana', async () => {
      await page.goto(BASE + '#calendario'); await page.waitForTimeout(200);
      await page.click('[data-cv="week"]');
      for (let i = 0; i < 6; i++) await page.click('#calNext');
      const w = await page.textContent('#calLabel');
      await page.click('[data-cv="month"]'); await page.click('[data-cv="year"]'); await page.click('[data-cv="week"]');
      assert.equal(await page.textContent('#calLabel'), w);
    });

    // ---- 1.0.8 ----
    await step('«alle 24:00» con data inserita a mano: nessuno spostamento ripetuto (12→13, mai 14)', async () => {
      await page.goto(BASE + '#oggi'); await page.waitForTimeout(200);
      await page.click('#fab'); await page.fill('#f-date', '2030-03-12');
      await page.fill('#f-say', 'Visita alle 24:00'); await page.click('#parseBtn');
      assert.equal(await page.inputValue('#f-date'), '2030-03-12', 'la data a mano non cambia da sola');
      await page.locator('[data-pickdate="2030-03-13"]').click();
      assert.equal(await page.inputValue('#f-date'), '2030-03-13');
      for (let i = 0; i < 3; i++) { await page.click('#parseBtn'); assert.equal(await page.inputValue('#f-date'), '2030-03-13'); }
      assert.equal(await page.locator('#dateChips button').count(), 0);
      await page.click('#formBack');
      // «Tieni» la data originale: le nuove analisi non ripropongono lo spostamento
      await page.click('#fab'); await page.fill('#f-date', '2030-03-12');
      await page.fill('#f-say', 'Visita alle 24:00'); await page.click('#parseBtn');
      await page.locator('[data-keep="date"]').click();
      for (let i = 0; i < 3; i++) { await page.click('#parseBtn'); assert.equal(await page.inputValue('#f-date'), '2030-03-12'); }
      assert.equal(await page.locator('#dateChips button').count(), 0);
      await page.click('#formBack');
    });

    await step('«alle 24:00» dettato prima e data scelta dopo: proposta una volta sola', async () => {
      await page.click('#fab'); await page.fill('#f-date', '');
      await page.fill('#f-say', 'Visita alle 24:00'); await page.click('#parseBtn');
      await page.fill('#f-date', '2030-03-12'); await page.waitForTimeout(100);
      assert.equal(await page.locator('[data-pickdate="2030-03-13"]').count(), 1);
      await page.locator('[data-pickdate="2030-03-13"]').click();
      for (let i = 0; i < 3; i++) { await page.click('#parseBtn'); assert.equal(await page.inputValue('#f-date'), '2030-03-13'); }
      assert.equal(await page.inputValue('#f-time'), '00:00');
      await page.click('#formBack');
    });

    await step('nota dettata con Note già scritte a mano: Aggiungi / Sostituisci / Mantieni', async () => {
      for (const [scelta, atteso] of [['add', 'Mie note\nPortare impegnativa'], ['replace', 'Portare impegnativa'], ['keep', 'Mie note']]) {
        await page.click('#fab'); await page.fill('#f-notes', 'Mie note');
        await page.fill('#f-say', 'Visita domani alle 10, portare impegnativa, senza promemoria'); await page.click('#parseBtn');
        assert.equal(await page.inputValue('#f-notes'), 'Mie note', 'le note scritte a mano non cambiano da sole');
        assert.equal(await page.locator('#notesChips button').count(), 3);
        await page.click('#formSave'); await page.waitForTimeout(200);
        assert.equal(await page.locator('#reviewPane').isVisible(), false, 'non si salva senza scegliere');
        await page.locator(scelta === 'keep' ? '[data-keep="notes"]' : `[data-notes="${scelta}"]`).click();
        assert.equal(await page.inputValue('#f-notes'), atteso, scelta);
        await page.click('#parseBtn');
        assert.equal(await page.locator('#notesChips button').count(), 0, 'scelta non richiesta di nuovo');
        await page.click('#formSave'); await page.waitForTimeout(200);
        assert.equal(await page.locator('#reviewPane').isVisible(), true, scelta);
        await page.click('#formBack'); await page.click('#formBack');
      }
    });

    await step('modifica: «ricordami alle 7 di sera» non tiene in silenzio il vecchio promemoria', async () => {
      const later = new Date(Date.now() + 26 * 3600e3);
      await page.goto(BASE + '#oggi'); await page.waitForTimeout(200);
      await page.click('#fab'); await page.fill('#f-title', 'Visita con promemoria'); await page.fill('#f-date', ymd(later)); await page.fill('#f-time', hm(later));
      await page.selectOption('#f-reminder', 'm30'); await save2(page);
      const id = (await idb(page)).find(a => a.title === 'Visita con promemoria').id;
      await page.locator(`[data-open="${id}"]`).first().click(); await page.click('#dEdit');
      assert.equal(await page.inputValue('#f-reminder'), 'm30');
      await page.fill('#f-say', 'ricordami alle 7 di sera'); await page.click('#parseBtn');
      await page.click('#formSave'); await page.waitForTimeout(200);
      assert.equal(await page.locator('#reviewPane').isVisible(), false, 'serve una scelta esplicita');
      assert.match(await page.locator('#w-reminder .msg').textContent(), /Scegli il promemoria/);
      await page.locator('[data-keep="reminder"]').click();
      await page.click('#formSave'); await page.waitForTimeout(200);
      assert.equal(await page.locator('#reviewPane').isVisible(), true);
      await page.click('#formBack'); await page.click('#formBack');
    });

    await step('più indirizzi nella frase: si salva solo dopo la conferma', async () => {
      const p = page;
      await p.click('#fab'); await p.fill('#f-say', 'Visita domani alle 10 in via Roma 3 e poi in piazza Duomo 5, senza promemoria'); await p.click('#parseBtn');
      assert.equal(await p.inputValue('#f-location'), 'Via Roma 3 / Piazza Duomo 5');
      await p.click('#formSave'); await p.waitForTimeout(200);
      assert.equal(await p.locator('#reviewPane').isVisible(), false);
      await p.locator('[data-keep="multi"]').click();
      await p.click('#parseBtn');
      await p.click('#formSave'); await p.waitForTimeout(200);
      assert.equal(await p.locator('#reviewPane').isVisible(), true);
      await p.click('#formBack'); await p.click('#formBack');
    });

    await step('nota e promemoria nella stessa parte della frase: entrambi conservati', async () => {
      const p = page;
      for (const frase of ["Visita domani alle 10, portare impegnativa e ricordami un'ora prima", "Visita domani alle 10, ricordami un'ora prima e portare impegnativa"]) {
        await p.click('#fab'); await p.fill('#f-say', frase); await p.click('#parseBtn');
        assert.equal(await p.inputValue('#f-reminder'), 'm60', frase);
        assert.equal(await p.inputValue('#f-notes'), 'Portare impegnativa', frase);
        assert.equal(await p.inputValue('#f-time'), '10:00', frase);
        await p.click('#formBack');
      }
    });

    await step('backup con id duplicati: tenuto il record più recente, segnalato nell\'anteprima', async () => {
      const p = page;
      await p.goto(BASE + '#altro'); await p.waitForTimeout(200);
      const bk = { app: 'agenda-appuntamenti', versione: 2, appuntamenti: [
        { id: 'dup1', title: 'Versione vecchia', date: '2027-06-10', time: '10:00', allDay: false, updatedAt: '2026-01-01T00:00:00.000Z' },
        { id: 'dup1', title: 'Versione nuova', date: '2027-06-11', time: '11:00', allDay: false, updatedAt: '2026-06-01T00:00:00.000Z' },
        { id: 'dup1', title: 'Versione media', date: '2027-06-12', time: '12:00', allDay: false, updatedAt: '2026-03-01T00:00:00.000Z' }
      ] };
      await p.locator('details').first().evaluate(d => { d.open = true; }).catch(() => { });
      await p.fill('#pasteBackup', JSON.stringify(bk)); await p.click('#pasteRestore');
      assert.match(await p.locator('#importPreview').textContent(), /2 record duplicati/);
      await p.click('#impMerge'); await p.waitForTimeout(400);
      const recs = (await idb(p)).filter(a => a.id === 'dup1');
      assert.equal(recs.length, 1); assert.equal(recs[0].title, 'Versione nuova');
    });

    // ---- 1.0.9 ----
    await step('24:00: cambiando la data a mano la decisione precedente non vale più', async () => {
      await page.goto(BASE + '#oggi'); await page.waitForTimeout(200);
      await page.click('#fab'); await page.fill('#f-date', '2031-01-12');
      await page.fill('#f-say', 'Visita alle 24:00'); await page.click('#parseBtn');
      await page.locator('[data-pickdate="2031-01-13"]').click();            // conferma della mezzanotte
      assert.equal(await page.inputValue('#f-date'), '2031-01-13');
      await page.fill('#f-date', '2031-02-01'); await page.waitForTimeout(100); // la data cambia: la conferma non vale più
      assert.equal(await page.locator('[data-pickdate="2031-02-02"]').count(), 1, 'nuova proposta per la nuova data');
      await page.click('#formSave'); await page.waitForTimeout(200);
      assert.equal(await page.locator('#reviewPane').isVisible(), false, 'non si salva senza scegliere');
      await page.locator('[data-keep="date"]').click();
      assert.equal(await page.locator('#notes li[data-f="date"]').count(), 0, 'avviso sulla mezzanotte tolto dopo la scelta');
      await page.click('#parseBtn'); assert.equal(await page.inputValue('#f-date'), '2031-02-01');
      assert.equal(await page.locator('#dateChips button').count(), 0);
      await page.click('#formBack');
    });

    await step('promemoria scelto dalla lista: la scelta resta dopo una nuova analisi', async () => {
      await page.goto(BASE + '#oggi'); await page.waitForTimeout(200);
      await page.click('#fab'); await page.fill('#f-say', 'Visita domani alle 10, ricordami alle 7 di sera'); await page.click('#parseBtn');
      assert.match(await page.locator('#notes').textContent(), /Scegli il promemoria/);
      await page.selectOption('#f-reminder', 'm60');
      assert.equal(await page.locator('#notes li[data-f="reminder"]').count(), 0, 'avviso tolto dopo la scelta');
      await page.click('#parseBtn');
      assert.equal(await page.inputValue('#f-reminder'), 'm60');
      assert.equal(await page.locator('#notes li[data-f="reminder"]').count(), 0, 'scelta non richiesta di nuovo');
      await page.click('#formSave'); await page.waitForTimeout(200);
      assert.equal(await page.locator('#reviewPane').isVisible(), true);
      await page.click('#formBack'); await page.click('#formBack');
    });

    await step('nuova scheda dopo «Annulla»: nessun pulsante o avviso della scheda precedente', async () => {
      await page.click('#fab'); await page.fill('#f-notes', 'Mie note');
      await page.fill('#f-say', 'Visita domani alle 10 in via Roma 3 e poi in piazza Duomo 5, portare impegnativa'); await page.click('#parseBtn');
      assert.equal(await page.locator('#notesChips button').count(), 3);
      assert.equal(await page.locator('#multiChips button').count(), 1);
      await page.click('#formBack');
      await page.click('#fab');
      for (const id of ['#dateChips', '#timeChips', '#remChips', '#notesChips', '#multiChips']) assert.equal(await page.locator(id + ' button').count(), 0, id);
      assert.equal(await page.locator('#notes li').count(), 0);
      await page.fill('#f-title', 'Scheda pulita'); await page.fill('#f-date', '2031-03-03'); await page.fill('#f-time', '10:00');
      await page.click('#formSave'); await page.waitForTimeout(200);
      assert.equal(await page.locator('#reviewPane').isVisible(), true, 'nessun conflitto rimasto dalla scheda precedente');
      await page.click('#formBack'); await page.click('#formBack');
    });

    await step('frasi del feedback 1.0.8 nella scheda: luogo, promemoria, orario e note giusti', async () => {
      const casi = [
        ['Visita domani alle 10 in via Roma 14/2 30 minuti prima', { time: '10:00', location: 'Via Roma 14/2', reminder: 'm30', notes: '' }],
        ['Visita domani alle 10, portare impegnativa, 20 euro', { time: '10:00', location: '', notes: 'Portare impegnativa. 20 euro' }],
        ["Visita domani alle 10, ricordami un'ora prima e chiamare la segreteria", { time: '10:00', reminder: 'm60', notes: 'Chiamare la segreteria' }],
        ['visita domani alle 10 via roma 14/2', { time: '10:00', location: 'Via roma 14/2' }]
      ];
      for (const [frase, att] of casi) {
        await page.click('#fab'); await page.fill('#f-say', frase); await page.click('#parseBtn');
        for (const [k, v] of Object.entries(att)) assert.equal(await page.inputValue('#f-' + k), v, frase + ' → ' + k);
        await page.click('#formBack');
      }
      // «senza promemoria» + promemoria a orario preciso: non si salva senza scegliere
      await page.click('#fab'); await page.fill('#f-say', 'Visita domani alle 10, senza promemoria, ricordami alle 7 di sera'); await page.click('#parseBtn');
      await page.click('#formSave'); await page.waitForTimeout(200);
      assert.equal(await page.locator('#reviewPane').isVisible(), false);
      await page.click('#formBack');
    });

    await step('backup con id duplicati: dati della copia più recente, stato «Visualizzato» della più vecchia conservato', async () => {
      await page.goto(BASE + '#altro'); await page.waitForTimeout(200);
      const base = { date: '2031-06-10', time: '10:00', allDay: false, reminder: 'm60' };
      const per = await page.evaluate(b => AgendaParser.reminderTime(b), base);
      const bk = { app: 'agenda-appuntamenti', versione: 2, appuntamenti: [
        { id: 'dupst', title: 'Copia vecchia', ...base, updatedAt: '2026-01-01T09:00:00.000Z', promemoriaStato: 'seen', promemoriaPer: per },
        { id: 'dupst', title: 'Copia nuova', ...base, updatedAt: '2026-01-01T13:00:00.000Z', promemoriaStato: 'pending', promemoriaPer: per }
      ] };
      await page.locator('details').first().evaluate(d => { d.open = true; }).catch(() => { });
      await page.fill('#pasteBackup', JSON.stringify(bk)); await page.click('#pasteRestore');
      assert.match(await page.locator('#importPreview').textContent(), /1 record duplicato/);
      await page.click('#impMerge'); await page.waitForTimeout(400);
      const rec = (await idb(page)).find(a => a.id === 'dupst');
      assert.equal(rec.title, 'Copia nuova'); assert.equal(rec.remState, 'seen');
    });

    // ---- 1.0.10 ----
    const forceOld = (p, sel) => p.evaluate(s => { const b = document.querySelector(s); if (!b) return false; b.disabled = false; b.click(); return true; }, sel);
    await step('pulsante di una conferma vecchia (frase cambiata, nuova analisi non ancora partita): non si applica', async () => {
      await page.goto(BASE + '#oggi'); await page.waitForTimeout(200);
      // data
      await page.click('#fab'); await page.fill('#f-date', '2031-01-10');
      await page.fill('#f-say', 'Visita il 15 gennaio 2027 alle 16:00'); await page.click('#parseBtn');
      assert.equal(await page.locator('[data-pickdate="2027-01-15"]').count(), 1);
      await page.fill('#f-say', 'Visita il 20 febbraio 2027 alle 16:00');           // entro i 700 ms: analisi in attesa
      assert.equal(await page.locator('[data-pickdate="2027-01-15"]').isDisabled(), true, 'pulsante vecchio disattivato');
      assert.equal(await forceOld(page, '[data-pickdate="2027-01-15"]'), true);     // anche forzando il tocco
      assert.notEqual(await page.inputValue('#f-date'), '2027-01-15', 'la vecchia conferma non è applicata');
      assert.equal(await page.locator('[data-pickdate="2027-02-20"]').count(), 1, 'proposte della frase nuova');
      await page.locator('[data-pickdate="2027-02-20"]').click();
      assert.equal(await page.inputValue('#f-date'), '2027-02-20');
      await page.click('#formBack');
      // note
      await page.click('#fab'); await page.fill('#f-notes', 'Mie note');
      await page.fill('#f-say', 'Visita domani alle 10, portare referto'); await page.click('#parseBtn');
      await page.fill('#f-say', 'Visita domani alle 10, portare impegnativa');
      await forceOld(page, '[data-notes="replace"]');
      assert.equal(await page.inputValue('#f-notes'), 'Mie note', 'la nota vecchia non sostituisce nulla');
      await page.locator('[data-notes="replace"]').click();
      assert.equal(await page.inputValue('#f-notes'), 'Portare impegnativa');
      await page.click('#formBack');
      // promemoria
      await page.click('#fab'); await page.selectOption('#f-reminder', 'm60');
      await page.fill('#f-say', 'Visita domani alle 10, ricordami 30 minuti prima'); await page.click('#parseBtn');
      assert.equal(await page.locator('[data-pickrem="m30"]').count(), 1);
      await page.fill('#f-say', 'Visita domani alle 10, ricordami il giorno prima');
      await forceOld(page, '[data-pickrem="m30"]');
      assert.notEqual(await page.inputValue('#f-reminder'), 'm30', 'il vecchio promemoria non è applicato');
      await page.locator('[data-pickrem="m1440"]').click();
      assert.equal(await page.inputValue('#f-reminder'), 'm1440');
      await page.click('#formBack');
    });

    await step('stanza, piano e scala restano nel luogo; quantità e durate non cambiano l\'orario', async () => {
      const casi = [
        ['Visita domani alle 10, stanza 12, piano 2', { time: '10:00', location: 'Stanza 12, Piano 2' }],
        ['Visita domani alle 10, ambulatorio 3, scala B', { time: '10:00', location: 'Ambulatorio 3, Scala B' }],
        ['Visita domani alle 10, 20 minuti di ritardo', { time: '10:00', notes: '20 minuti di ritardo' }],
        ['Visita domani alle 10, 30 referti', { time: '10:00', notes: '30 referti' }],
        ['Visita domani alle 10,20 euro', { time: '10:00', notes: '20 euro' }]
      ];
      for (const [frase, att] of casi) {
        await page.click('#fab'); await page.fill('#f-say', frase); await page.click('#parseBtn');
        for (const [k, v] of Object.entries(att)) assert.equal(await page.inputValue('#f-' + k), v, frase + ' → ' + k);
        await page.click('#formBack');
      }
      await page.click('#fab'); await page.fill('#f-say', 'Visita domani alle 10 senza promemoria avvisami'); await page.click('#parseBtn');
      await page.click('#formSave'); await page.waitForTimeout(200);
      assert.equal(await page.locator('#reviewPane').isVisible(), false, '«senza promemoria» + «avvisami»: scelta obbligatoria');
      await page.click('#formBack');
    });

    await step('avvisi già risolti non ricompaiono ripetendo l\'analisi', async () => {
      await page.click('#fab'); await page.fill('#f-say', 'Visita domani alle 10 in via Roma 3 e poi in piazza Duomo 5'); await page.click('#parseBtn');
      assert.match(await page.locator('#notes').textContent(), /più indirizzi/);
      await page.locator('[data-keep="multi"]').click();
      await page.click('#parseBtn');
      assert.doesNotMatch(await page.locator('#notes').textContent(), /più indirizzi/);
      await page.click('#formBack');
    });

    // ---- 1.0.11 ----
    await step('autocorrezione: solo la parte corretta cambia e il salvataggio chiede conferma', async () => {
      await page.goto(BASE + '#oggi'); await page.waitForTimeout(200);
      await page.click('#fab'); await page.fill('#f-say', 'Visita il 20 gennaio 2027, anzi il 21 alle 10, senza promemoria'); await page.click('#parseBtn');
      assert.equal(await page.inputValue('#f-date'), '2027-01-21', 'mese e anno ereditati');
      assert.equal(await page.inputValue('#f-time'), '10:00');
      await page.click('#formSave'); await page.waitForTimeout(200);
      assert.equal(await page.locator('#reviewPane').isVisible(), false, 'serve la conferma');
      await page.locator('[data-keep="multi"]').click();
      await page.click('#formSave'); await page.waitForTimeout(200);
      assert.equal(await page.locator('#reviewPane').isVisible(), true);
      await page.click('#formBack'); await page.click('#formBack');
      await page.click('#fab'); await page.fill('#f-say', 'Visita domani alle 8 di sera, anzi 9'); await page.click('#parseBtn');
      assert.equal(await page.inputValue('#f-time'), '21:00', 'fascia oraria ereditata');
      await page.click('#formBack');
    });

    await step('indirizzo dentro una nota: proposto come luogo, mai applicato da solo', async () => {
      await page.click('#fab'); await page.fill('#f-say', 'Visita domani alle 10, portare impegnativa in via Roma 14/2'); await page.click('#parseBtn');
      assert.equal(await page.inputValue('#f-location'), '', 'il luogo non cambia da solo');
      assert.equal(await page.inputValue('#f-notes'), 'Portare impegnativa in via Roma 14/2');
      await page.locator('[data-useloc]').click();
      assert.equal(await page.inputValue('#f-location'), 'Via Roma 14/2');
      await page.click('#formBack');
      await page.click('#fab'); await page.fill('#f-say', 'Visita domani alle 10 presso Ospedale San Camillo, portare referto ritirato in via Verdi 18/3'); await page.click('#parseBtn');
      assert.equal(await page.inputValue('#f-location'), 'Ospedale San Camillo');
      assert.equal(await page.locator('[data-useloc]').count(), 0);
      await page.click('#formBack');
    });

    await step('durate e quantità non toccano l\'orario; struttura sanitaria nel luogo', async () => {
      const casi = [
        ['Visita domani alle 10, 20 minuti a piedi', { time: '10:00', notes: '20 minuti a piedi' }],
        ['Visita domani alle 10, 30 minuti di preparazione', { time: '10:00', notes: '30 minuti di preparazione' }],
        ['Visita domani alle 10, 30 documenti', { time: '10:00', notes: '30 documenti' }],
        ['Ecografia il 12 gennaio alle 9.15 ospedale San Luca piano 2 stanza 14', { title: 'Ecografia', location: 'Ospedale San Luca, Piano 2, Stanza 14' }]
      ];
      for (const [frase, att] of casi) {
        await page.click('#fab'); await page.fill('#f-say', frase); await page.click('#parseBtn');
        for (const [k, v] of Object.entries(att)) assert.equal(await page.inputValue('#f-' + k), v, frase + ' → ' + k);
        await page.click('#formBack');
      }
    });

    // ---- 1.0.12 ----
    await step('modifica di un appuntamento alle 15:00 con «Visita domani, dalle 10»: l\'orario diventa 10:00', async () => {
      const later = new Date(Date.now() + 26 * 3600e3);
      await page.goto(BASE + '#oggi'); await page.waitForTimeout(200);
      await page.click('#fab'); await page.fill('#f-title', 'Visita delle 15'); await page.fill('#f-date', ymd(later)); await page.fill('#f-time', '15:00');
      await save2(page);
      const id = (await idb(page)).find(a => a.title === 'Visita delle 15').id;
      await page.locator(`[data-open="${id}"]`).first().click(); await page.click('#dEdit');
      for (const [frase, ora] of [['Visita domani, dalle 10', '10:00'], ['Visita domani, verso le 11', '11:00'], ['Visita domani, h 9', '09:00']]) {
        await page.fill('#f-say', frase); await page.click('#parseBtn');
        assert.equal(await page.inputValue('#f-time'), ora, frase);
      }
      await page.click('#formBack');
    });

    await step('virgola ambigua nell\'orario: conferma obbligatoria; quantità dopo la virgola: orario invariato', async () => {
      await page.click('#fab'); await page.fill('#f-say', 'Visita domani alle 10, 30, senza promemoria'); await page.click('#parseBtn');
      assert.equal(await page.inputValue('#f-time'), '10:30');
      await page.click('#formSave'); await page.waitForTimeout(200);
      assert.equal(await page.locator('#reviewPane').isVisible(), false, 'serve la conferma');
      await page.locator('[data-keep="multi"]').click();
      await page.click('#formSave'); await page.waitForTimeout(200);
      assert.equal(await page.locator('#reviewPane').isVisible(), true);
      await page.click('#formBack'); await page.click('#formBack');
      await page.click('#fab'); await page.fill('#f-say', 'Visita domani alle 10,30 minuti a piedi'); await page.click('#parseBtn');
      assert.equal(await page.inputValue('#f-time'), '10:00');
      assert.equal(await page.inputValue('#f-notes'), '30 minuti a piedi');
      await page.click('#formBack');
    });

    await step('luogo: struttura dopo la virgola, istruzione con indirizzo, avviso che sparisce dopo la scelta', async () => {
      await page.click('#fab'); await page.fill('#f-say', 'Visita domani alle 10, ospedale San Luca'); await page.click('#parseBtn');
      assert.equal(await page.inputValue('#f-location'), 'Ospedale San Luca');
      await page.click('#formBack');
      await page.click('#fab'); await page.fill('#f-say', 'Visita domani alle 10 presso Ospedale San Camillo, ritirare referto in via Verdi 18/3'); await page.click('#parseBtn');
      assert.equal(await page.inputValue('#f-location'), 'Ospedale San Camillo');
      assert.equal(await page.inputValue('#f-notes'), 'Ritirare referto in via Verdi 18/3');
      await page.click('#formBack');
      await page.click('#fab'); await page.fill('#f-say', 'Visita domani alle 10, portare impegnativa in via Roma 14/2'); await page.click('#parseBtn');
      assert.equal(await page.locator('#notes li[data-f="location"]').count(), 1);
      await page.locator('[data-useloc]').click();
      assert.equal(await page.locator('#notes li[data-f="location"]').count(), 0, 'avviso tolto dopo la scelta');
      await page.click('#parseBtn');
      assert.equal(await page.locator('#notes li[data-f="location"]').count(), 0, 'e non ricompare');
      await page.click('#formBack');
      // luogo già scritto a mano: nessun avviso né pulsante
      await page.click('#fab'); await page.fill('#f-location', 'Studio Bianchi');
      await page.fill('#f-say', 'Visita domani alle 10, portare impegnativa in via Roma 14/2'); await page.click('#parseBtn');
      assert.equal(await page.locator('#notes li[data-f="location"]').count(), 0);
      assert.equal(await page.locator('[data-useloc]').count(), 0);
      await page.click('#formBack');
    });

    // ---- 1.0.13 ----
    const openEdit = async (p, id) => { await p.goto(BASE + '#oggi'); await p.waitForTimeout(250); await p.locator(`[data-open="${id}"]`).first().click(); await p.click('#dEdit'); };
    await step('modifica di un appuntamento (12 gennaio, 15:00): aggettivi medici, orari in lettere, orario non capito', async () => {
      await page.goto(BASE + '#oggi'); await page.waitForTimeout(200);
      const y = new Date().getFullYear() + 1;
      await page.click('#fab'); await page.fill('#f-title', 'Controllo del 12'); await page.fill('#f-date', y + '-01-12'); await page.fill('#f-time', '15:00');
      await save2(page);
      const id = (await idb(page)).find(a => a.title === 'Controllo del 12').id;
      const tomorrow = ymd(new Date(Date.now() + 24 * 3600e3));
      for (const [frase, titolo, ora] of [['Visita oculare domani alle 10', 'Visita oculare', '10:00'], ['Risonanza magnetica nucleare domani alle 11', 'Risonanza magnetica nucleare', '11:00'], ['Visita vascolare domani, dalle dieci', 'Visita vascolare', '10:00'], ['Visita dal dottor Cesare domani alle 9', 'Visita dal dottor Cesare', '09:00']]) {
        await openEdit(page, id);
        await page.fill('#f-say', frase); await page.click('#parseBtn');
        assert.equal(await page.inputValue('#f-date'), tomorrow, frase + ': la data vecchia non resta');
        assert.equal(await page.inputValue('#f-time'), ora, frase + ': l\'ora vecchia non resta');
        assert.equal(await page.inputValue('#f-title'), titolo, frase);
        await page.click('#formBack');
      }
      // orario non interpretabile: le 15:00 di partenza vengono tolte, non tenute in silenzio
      await openEdit(page, id);
      await page.fill('#f-say', 'Visita domani alle quaranta'); await page.click('#parseBtn');
      assert.equal(await page.inputValue('#f-time'), '');
      await page.click('#formBack');
    });

    await step('orario con la virgola seguito da luogo, medico o istruzione', async () => {
      const casi = [
        ['Visita domani alle 10,30 presso ospedale San Luca', { time: '10:30', location: 'Ospedale San Luca' }],
        ['Visita domani alle 10,30 in via Cesare Battisti 12', { time: '10:30', location: 'Via Cesare Battisti 12' }],
        ['Visita domani alle 10,30 portare referti', { time: '10:30', notes: 'Portare referti' }],
        ['Visita domani alle 10,30, con il dottor Rossi', { time: '10:30', title: 'Visita con il dottor Rossi' }],
        ['Visita domani alle 8 pm, anzi 9', { time: '21:00' }]
      ];
      for (const [frase, att] of casi) {
        await page.click('#fab'); await page.fill('#f-say', frase); await page.click('#parseBtn');
        for (const [k, v] of Object.entries(att)) assert.equal(await page.inputValue('#f-' + k), v, frase + ' → ' + k);
        await page.click('#formBack');
      }
    });

    // ---- 1.0.14 ----
    await step('modifica alle 15:00 con orario malformato («alle xx»): l\'orario vecchio viene tolto', async () => {
      const id = (await idb(page)).find(a => a.title === 'Controllo del 12').id;
      await openEdit(page, id);
      await page.fill('#f-say', 'Visita domani, alle xx'); await page.click('#parseBtn');
      assert.equal(await page.inputValue('#f-time'), '');
      assert.equal(await page.inputValue('#f-date'), ymd(new Date(Date.now() + 24 * 3600e3)));
      await page.click('#formBack');
    });

    await step('quantità sconosciuta dopo la virgola e cognomi composti negli indirizzi', async () => {
      await page.click('#fab'); await page.fill('#f-say', 'Visita domani alle 10,20 certificati'); await page.click('#parseBtn');
      assert.equal(await page.inputValue('#f-time'), '10:00');
      assert.equal(await page.inputValue('#f-notes'), '20 certificati');
      await page.click('#formSave'); await page.waitForTimeout(200);
      assert.equal(await page.locator('#reviewPane').isVisible(), false, 'serve la conferma');
      await page.click('#formBack');
      await page.click('#fab'); await page.fill('#f-say', 'Visita domani alle 10 in via Carlo Alberto Dalla Chiesa 12'); await page.click('#parseBtn');
      assert.equal(await page.inputValue('#f-location'), 'Via Carlo Alberto Dalla Chiesa 12');
      assert.equal(await page.inputValue('#f-title'), 'Visita');
      await page.click('#formBack');
      await page.click('#fab'); await page.fill('#f-say', 'Visita domani alle 10 presso Ospedale San Camillo recuperare il referto in via Verdi 18/3'); await page.click('#parseBtn');
      assert.equal(await page.inputValue('#f-location'), 'Ospedale San Camillo');
      assert.equal(await page.inputValue('#f-notes'), 'Recuperare il referto in via Verdi 18/3');
      await page.click('#formBack');
    });

    await step('due finestre: nessuna sovrascrittura silenziosa e riservatezza sincronizzata', async () => {
      const p2 = await open(ctx);
      await page.goto(BASE + '#oggi'); await page.waitForTimeout(300);
      // il primo appuntamento in arrivo: la prova non dipende da quelle precedenti
      const testId = await page.locator('#nextBox [data-open]').getAttribute('data-open');
      await page.locator(`[data-open="${testId}"]`).first().click(); await page.click('#dEdit');
      await p2.locator(`[data-open="${testId}"]`).first().click(); await p2.click('#dEdit');
      await p2.fill('#f-title', 'Da finestra 2'); await save2(p2);
      await page.fill('#f-title', 'Da finestra 1'); await save2(page);
      assert.match(await page.locator('#reviewInfo').textContent(), /altra finestra/);
      await page.click('#formBack'); await page.click('#formBack');
      // riservatezza: attiva di default, sincronizzata
      await page.goto(BASE + '#altro'); await p2.goto(BASE + '#altro'); await page.waitForTimeout(500);
      assert.equal(await page.isChecked('#privacyNotif'), true);
      await page.uncheck('#privacyNotif'); await p2.waitForTimeout(300);
      assert.equal(await p2.isChecked('#privacyNotif'), false);
      await p2.close();
    });

    assert.deepEqual(errors, [], 'errori JavaScript nella pagina');
  } finally {
    if (browser) await browser.close().catch(() => { });
    server.close();
  }
});
