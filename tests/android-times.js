/* Genera i momenti dei promemoria calcolati da parser.js, con cui RemindersTest.java controlla che la parte Android
   dia lo stesso risultato. Esecuzione: node tests/android-times.js > android/app/src/test/resources/momenti.txt */
globalThis.window = globalThis;
const P = require('../parser.js').reminderTime ? require('../parser.js') : globalThis.AgendaParser;
const days = ['2026-03-28', '2026-03-29', '2026-03-30', '2026-10-24', '2026-10-25', '2026-10-26', '2026-03-08', '2026-03-09', '2026-11-01', '2026-11-02', '2027-01-01', '2028-03-01'];
for (const zone of ['Europe/Rome', 'Europe/London', 'America/New_York', 'Asia/Tokyo', 'Australia/Lord_Howe', 'UTC']) {
  process.env.TZ = zone; new Date().getTimezoneOffset();
  for (const date of days) for (const time of ['', '00:30', '01:30', '02:30', '03:00', '07:45', '10:00', '23:59'])
    for (const reminder of ['eve', 'morning', 'm0', 'm60', 'm1440', 'm1500', 'h24', 'h26', 'm1440h1440', 'm10080'])
      console.log([zone, date, time, reminder, P.reminderTime({ date, time, reminder })].join(','));
}
