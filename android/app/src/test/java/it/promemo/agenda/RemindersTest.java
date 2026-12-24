package it.promemo.agenda;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

import android.app.AlarmManager;
import android.app.Notification;
import android.content.Context;
import android.content.Intent;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.TimeZone;

/** Promemoria programmati nel telefono: una prova per ogni comportamento da non perdere. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class RemindersTest {
    private static final long MIN = 60000;
    private Context c;

    @Before public void start() { TimeZone.setDefault(TimeZone.getTimeZone("Europe/Rome")); c = RuntimeEnvironment.getApplication(); }
    @After public void end() { TimeZone.setDefault(null); }

    private static String wall(long t) { return LocalDateTime.ofInstant(Instant.ofEpochMilli(t), ZoneId.systemDefault()).toString(); }
    private static JSONObject one(String id, long at, long until) throws Exception {
        return new JSONObject().put("id", id).put("at", at).put("until", until).put("key", wall(at)).put("title", "T " + id).put("body", "B");
    }
    private void sync(JSONObject... l) throws Exception { Reminders.sync(c, new JSONArray(java.util.Arrays.asList(l)).toString()); }
    private int alarms() { return shadowOf(c.getSystemService(AlarmManager.class)).getScheduledAlarms().size(); }
    private long firstAlarm() { return shadowOf(c.getSystemService(AlarmManager.class)).getScheduledAlarms().stream().mapToLong(a -> a.getTriggerAtMs()).min().orElse(0); }
    private int shown() { return shadowOf(Reminders.nm(c)).size(); }
    private long now() { return System.currentTimeMillis() / MIN * MIN; }
    /** come se il tempo fosse passato: l'elenco salvato viene spostato indietro, poi arriva la sveglia o il riavvio */
    private void later(long ms, String action) throws Exception {
        JSONArray a = new JSONArray(Reminders.prefs(c).getString("list", "[]"));
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = a.getJSONObject(i); long at = o.getLong("at") - ms, u = o.getLong("until") - ms;
            o.put("at", at).put("until", u).put("key", wall(at));
        }
        Reminders.prefs(c).edit().putString("list", a.toString()).commit();
        new AlarmReceiver().onReceive(c, new Intent(action));
    }

    @Test public void programmaSveglieEsatte() throws Exception {
        long t = now() + 60 * MIN;
        sync(one("a", t, t + 60 * MIN), one("b", t + MIN, t + 60 * MIN));
        assertEquals(2, alarms()); assertEquals(t, firstAlarm()); assertEquals(0, shown());
        assertEquals(t, Reminders.next(c));
    }

    @Test public void suonaUnaVoltaSola() throws Exception {
        long t = now() + 60 * MIN;
        JSONObject a = one("a", t, t + 60 * MIN);
        sync(a);
        later(61 * MIN, null);
        assertEquals(1, shown()); assertEquals(0, alarms());
        Reminders.nm(c).cancelAll();
        Reminders.tick(c);
        JSONArray l = new JSONArray(Reminders.prefs(c).getString("list", "[]"));
        Reminders.sync(c, l.toString()); // la pagina rimanda lo stesso promemoria, ora «da leggere»
        assertEquals("non si ripete", 0, shown());
    }

    @Test public void dopoIlRiavvioRiprogrammaERecupera() throws Exception {
        long t = now() + 60 * MIN;
        sync(one("a", t, t + 600 * MIN), one("b", t + 300 * MIN, t + 600 * MIN));
        c.getSystemService(AlarmManager.class); shadowOf(c.getSystemService(AlarmManager.class)).getScheduledAlarms().clear();
        later(61 * MIN, Intent.ACTION_BOOT_COMPLETED);
        assertEquals(1, shown()); assertEquals(1, alarms());
        assertEquals("T a", shadowOf(shadowOf(Reminders.nm(c)).getNotification("a", 1)).getContentTitle());
    }

    @Test public void appuntamentoGiaPassatoATelefonoSpento() throws Exception {
        long t = now() + 60 * MIN;
        sync(one("a", t, t + 60 * MIN));
        later(300 * MIN, Intent.ACTION_BOOT_COMPLETED);
        assertEquals("Promemoria non arrivato in tempo", shadowOf(shadowOf(Reminders.nm(c)).getNotification("a", 1)).getContentTitle());
    }

    @Test public void eliminatoOLettoToglieSvegliaENotifica() throws Exception {
        long t = now() + 60 * MIN;
        sync(one("a", now() - MIN, t), one("b", t, t + MIN));
        assertEquals(1, shown()); assertEquals(1, alarms());
        sync();
        assertEquals(0, shown()); assertEquals(0, alarms());
    }

    @Test public void spostatoSuonaDiNuovo() throws Exception {
        sync(one("a", now() - MIN, now() + 60 * MIN));
        long t = now() + 120 * MIN;
        sync(one("a", t, t + 60 * MIN));
        assertEquals(0, shown()); assertEquals(t, firstAlarm());
    }

    /** voce completa come la manda la pagina */
    private static JSONObject appt(String id, LocalDateTime t, String code) throws Exception {
        String date = t.toLocalDate().toString(), time = t.toLocalTime().toString();
        return new JSONObject().put("id", id).put("key", date + "|" + time + "|" + code).put("date", date).put("time", time).put("code", code)
            .put("at", Reminders.reminderTime(date, time, code)).put("until", 0).put("title", "T " + id).put("body", "B");
    }
    private static LocalDateTime in(long min) { return LocalDateTime.ofInstant(Instant.ofEpochMilli(System.currentTimeMillis() / MIN * MIN + min * MIN), ZoneId.systemDefault()); }
    private static void zone(String z) { TimeZone.setDefault(TimeZone.getTimeZone(z)); }

    @Test public void cambioFusoMantieneLOraLocale() throws Exception {
        long t = now() + 48 * 60 * MIN;
        sync(appt("a", in(48 * 60), "m0"));
        assertEquals(t, firstAlarm());
        zone("Europe/London"); // un'ora indietro: le 10 arrivano un'ora dopo
        new AlarmReceiver().onReceive(c, new Intent(Intent.ACTION_TIMEZONE_CHANGED));
        assertEquals(t + 60 * MIN, firstAlarm());
    }

    /** Ogni fuso, cambio d'ora e anticipo: stesso momento calcolato dalla pagina (tests/android-times.js) */
    @Test public void stessiMomentiDellaPagina() throws Exception {
        int n = 0;
        try (java.io.BufferedReader r = new java.io.BufferedReader(new java.io.InputStreamReader(getClass().getResourceAsStream("/momenti.txt")))) {
            for (String l; (l = r.readLine()) != null; n++) {
                String[] v = l.split(",");
                zone(v[0]);
                assertEquals(l, Long.parseLong(v[4]), Reminders.reminderTime(v[1], v[2], v[3]));
            }
        }
        assertTrue(n > 5000);
    }

    @Test public void cambioFusoNonRipeteUnPromemoriaGiaDato() throws Exception {
        sync(appt("a", in(59), "m60"));
        assertEquals(1, shown());
        Reminders.nm(c).cancelAll();
        zone("Europe/London"); Reminders.tick(c);
        zone("Europe/Rome"); Reminders.tick(c);
        assertEquals(0, shown());
    }

    @Test public void hoVistoRestaInCodaFinoAllaConferma() throws Exception {
        JSONObject a = appt("a", in(59), "m60");
        sync(a);
        Notification n = shadowOf(Reminders.nm(c)).getNotification("a", 1);
        assertEquals("Ho visto", n.actions[0].title.toString());
        new AlarmReceiver().onReceive(c, shadowOf(n.actions[0].actionIntent).getSavedIntent());
        assertEquals(0, shown());
        for (int i = 0; i < 2; i++) { // leggerla non la toglie dalla coda
            JSONArray s = new JSONArray(Reminders.pendingSeen(c));
            assertEquals(1, s.length()); assertEquals("a", s.getJSONObject(0).getString("id"));
            assertEquals(a.getString("key"), s.getJSONObject(0).getString("key"));
        }
        sync(a); // la pagina non è riuscita a scrivere e rimanda il promemoria «da leggere»: non ricompare
        assertEquals(0, shown());
        Reminders.seenDone(c, "b", a.getString("key"));
        assertEquals(1, new JSONArray(Reminders.pendingSeen(c)).length());
        Reminders.seenDone(c, "a", a.getString("key"));
        assertEquals("[]", Reminders.pendingSeen(c));
    }

    @Test public void riservatezzaAncheSulleNotificheVisibili() throws Exception {
        JSONObject a = appt("a", in(59), "m60");
        sync(a);
        sync(a.put("title", "Promemoria appuntamento").put("body", "Generico"));
        assertEquals(1, shown());
        Notification n = shadowOf(Reminders.nm(c)).getNotification("a", 1);
        assertEquals("Promemoria appuntamento", shadowOf(n).getContentTitle()); assertEquals("Generico", shadowOf(n).getContentText());
        assertTrue("in silenzio", (n.flags & Notification.FLAG_ONLY_ALERT_ONCE) != 0);
        Reminders.nm(c).cancelAll();
        sync(a.put("title", "Altro"));
        assertEquals("una notifica già chiusa non ricompare", 0, shown());
    }

    @Test public void notificheDisattivateIlPromemoriaAspetta() throws Exception {
        shadowOf(Reminders.nm(c)).setNotificationsEnabled(false);
        JSONObject a = appt("a", in(59), "m60");
        sync(a, appt("b", in(300), "m60"));
        assertEquals(0, shown()); assertEquals("[]", Reminders.prefs(c).getString("fired", "")); assertEquals(1, alarms());
        shadowOf(Reminders.nm(c)).setNotificationsEnabled(true);
        new AlarmReceiver().onReceive(c, new Intent("android.app.action.APP_BLOCK_STATE_CHANGED"));
        assertEquals(1, shown());
        Reminders.nm(c).cancelAll(); Reminders.tick(c);
        assertEquals("una volta sola", 0, shown());
    }

    @Test public void aggiornamentoDallaUnoUnoZero() throws Exception {
        LocalDateTime t = in(59);
        String wall = t.minusHours(1).toString();
        JSONObject old = new JSONObject().put("id", "a").put("at", now() - MIN).put("until", now() + 100 * MIN).put("wall", wall).put("wallUntil", wall).put("title", "T").put("body", "B");
        Reminders.prefs(c).edit().putString("list", new JSONArray().put(old).toString()).putString("fired", new JSONArray().put(wall + "@a").toString()).commit();
        new AlarmReceiver().onReceive(c, new Intent(Intent.ACTION_MY_PACKAGE_REPLACED));
        sync(appt("a", t, "m60"));
        assertEquals("già dato con la versione precedente", 0, shown());
    }

    @Test public void moltiPromemoria() throws Exception {
        JSONObject[] l = new JSONObject[700];
        for (int i = 0; i < l.length; i++) l[i] = one("x" + i, now() + (i + 5) * MIN, now() + 5000 * MIN);
        sync(l);
        assertEquals(Reminders.SLOTS, alarms());
        later(10 * MIN, null);
        assertEquals("le successive subentrano", Reminders.SLOTS, alarms());
    }

    @Test public void elencoIllegibileNonToccaLeSveglie() throws Exception {
        long t = now() + 60 * MIN;
        sync(one("a", t, t + MIN));
        try { Reminders.sync(c, "[{\"id\":\"a\"}]"); fail(); } catch (org.json.JSONException ok) { }
        assertEquals(1, alarms());
    }

    @Test public void provaNonDisturbaIPromemoria() throws Exception {
        long t = now() + 60 * MIN;
        sync(one("a", t, t + MIN));
        Reminders.test(c, System.currentTimeMillis() + MIN);
        assertEquals(2, alarms()); assertEquals(t, Reminders.next(c));
        sync(one("a", t, t + MIN));
        assertEquals("la prova resta dopo un salvataggio", 2, alarms());
        later(2 * MIN, null);
        assertNotNull(shadowOf(Reminders.nm(c)).getNotification(Reminders.TEST_ID, 1));
        assertEquals(1, alarms());
    }

    private String registro() { return Reminders.prefs(c).getString("registro", ""); }

    @Test public void diagnosiSveglieCancellateDalTelefono() throws Exception {
        sync(appt("a", in(300), "m60"));
        Reminders.prefs(c).edit().putLong("impostate", System.currentTimeMillis() + 1000).commit(); // dopo l'accensione
        Reminders.tick(c, "app");
        assertFalse(registro().contains("possibile cancellazione"));
        // arresto forzato: Android toglie sveglie e PendingIntent
        android.app.PendingIntent.getBroadcast(c, 0, new Intent(c, AlarmReceiver.class), android.app.PendingIntent.FLAG_NO_CREATE | android.app.PendingIntent.FLAG_IMMUTABLE).cancel();
        Reminders.prefs(c).edit().putLong("impostate", System.currentTimeMillis() + 1000).commit();
        Reminders.tick(c, "app");
        assertTrue(registro().contains("possibile cancellazione")); assertTrue(Reminders.prefs(c).getLong("cancellate", 0) > 0);
        assertEquals("sveglia reimpostata", 1, alarms());
    }

    @Test public void provaNonArrivataNonSiDiceRiuscita() throws Exception {
        Reminders.test(c, System.currentTimeMillis() - 5 * MIN); // equivale a una sveglia mai arrivata…
        Reminders.nm(c).cancelAll();
        Reminders.prefs(c).edit().putString("list", new JSONArray().put(one(Reminders.TEST_ID, now() - 5 * MIN, now() + 999 * MIN)).toString()).commit();
        Reminders.tick(c, "app"); // …trovata aprendo l'app
        assertEquals("La prova è arrivata in ritardo", shadowOf(shadowOf(Reminders.nm(c)).getNotification(Reminders.TEST_ID, 1)).getContentTitle());
        assertTrue(registro().contains("in ritardo di 5 min"));
    }

    @Test public void ilRegistroNonContieneDatiPersonali() throws Exception {
        sync(appt("a", in(59), "m60"), appt("b", in(300), "m60"));
        for (int i = 0; i < 60; i++) Reminders.log(c, "x");
        assertEquals(30, new JSONArray(registro()).length());
        sync(appt("a", in(59), "m60").put("title", "Visita Rossi")); later(1, null);
        assertFalse(registro().contains("Rossi")); assertTrue(registro().contains("sveglia ricevuta"));
    }

    private String titolo(String id) { android.app.Notification n = shadowOf(Reminders.nm(c)).getNotification(id, 1); return n == null ? null : String.valueOf(shadowOf(n).getContentTitle()); }
    private String esito() throws Exception { return new JSONObject(Reminders.prefs(c).getString("esito", "{}")).optString("stato"); }
    private void notifiche(boolean on) { shadowOf(Reminders.nm(c)).setNotificationsEnabled(on); }

    /** 1.1.3: la pagina manda anche gli appuntamenti passati non ancora letti (over) */
    @Test public void scadutoConNotificheDisattivateNonSiPerde() throws Exception {
        notifiche(false);
        JSONObject a = appt("a", in(30), "m60"); sync(a);
        a = appt("a", in(-90), "m60"); // l'appuntamento passa…
        Reminders.prefs(c).edit().putString("list", new JSONArray().put(a).toString()).commit();
        sync(new JSONObject(a.toString()).put("over", true)); // …e si apre l'app
        assertEquals(0, shown());
        notifiche(true); Reminders.tick(c, "APP_BLOCK_STATE_CHANGED");
        assertEquals("Promemoria non arrivato in tempo", titolo("a"));
        sync(new JSONObject(a.toString()).put("over", true));
        assertEquals("aprire l'app non toglie l'avviso", 1, shown());
        Reminders.nm(c).cancelAll(); Reminders.tick(c, "app"); assertEquals("non si ripete", 0, shown());
        sync(new JSONObject(a.toString()).put("over", true)); assertEquals(0, shown());
    }

    @Test public void vecchiAppuntamentiMaiProgrammatiNonSuonano() throws Exception {
        sync(appt("a", in(-90), "m60").put("over", true)); // es. da un backup ripristinato o da una versione precedente
        assertEquals(0, shown());
    }

    @Test public void scadutoLettoOEliminatoNonCompare() throws Exception {
        notifiche(false);
        Reminders.prefs(c).edit().putString("list", new JSONArray().put(appt("a", in(-90), "m60")).toString()).commit();
        sync(); notifiche(true); Reminders.tick(c, "app");
        assertEquals(0, shown());
    }

    @Test public void riservatezzaSuUnAvvisoArrivatoInTempo() throws Exception {
        JSONObject a = appt("a", in(-90), "m60");
        Reminders.prefs(c).edit().putString("list", new JSONArray().put(a).toString()).putString("fired", new JSONArray().put(a.getString("key") + "@a").toString()).commit();
        Reminders.nm(c).notify("a", 1, new android.app.Notification.Builder(c, Reminders.CHANNEL).setSmallIcon(1).setContentTitle("Visita Rossi").build());
        sync(new JSONObject(a.toString()).put("over", true).put("title", "Appuntamento"));
        assertEquals("Appuntamento", titolo("a"));
    }

    @Test public void provaInRitardoDaQualsiasiEvento() throws Exception {
        for (String why : new String[] { "sync", "", "app", "sveglia", "BOOT_COMPLETED" }) {
            Reminders.nm(c).cancelAll();
            Reminders.prefs(c).edit().putString("list", new JSONArray().put(one(Reminders.TEST_ID, now() - 5 * MIN, now() + 999 * MIN).put("title", "Prova riuscita")).toString()).commit();
            if ("sync".equals(why)) sync(); else Reminders.tick(c, why);
            assertEquals(why, "La prova è arrivata in ritardo", titolo(Reminders.TEST_ID));
            assertEquals(why, "ritardo", esito());
        }
    }

    @Test public void provaRiuscitaHaUnEsito() throws Exception {
        Reminders.test(c, System.currentTimeMillis() + MIN); assertEquals("attesa", esito());
        Reminders.test(c, System.currentTimeMillis() - 1000);
        assertEquals("Prova riuscita", titolo(Reminders.TEST_ID)); assertEquals("riuscita", esito());
    }

    @Test public void provaConNotificheDisattivateHaUnEsito() throws Exception {
        notifiche(false);
        Reminders.test(c, System.currentTimeMillis() - 1000);
        assertEquals("bloccata", esito()); assertEquals(0, shown());
        sync(); Reminders.tick(c, "app"); assertEquals("bloccata", esito());
        notifiche(true); Reminders.tick(c, "app");
        assertEquals("La prova era bloccata", titolo(Reminders.TEST_ID)); assertEquals("bloccata", esito());
        Reminders.nm(c).cancelAll(); Reminders.tick(c, "app"); assertEquals(0, shown());
    }

    @Test public void hoVistoSuUnaNotificaDellaUnoUnoZero() throws Exception {
        String wall = in(60).toString();
        new AlarmReceiver().onReceive(c, new Intent(AlarmReceiver.VISTO).putExtra("id", "a").putExtra("wall", wall));
        JSONObject o = new JSONArray(Reminders.pendingSeen(c)).getJSONObject(0);
        assertEquals(LocalDateTime.parse(wall).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli(), o.getLong("at"));
        Reminders.seenDone(c, "a", ""); assertEquals("[]", Reminders.pendingSeen(c));
    }

    @Test public void riavvioOAggiornamentoNonSonoCancellazioni() throws Exception {
        for (String k : new String[] { "avvio", "installata" }) {
            sync(); sync(appt("a", in(300), "m60"));
            android.app.PendingIntent.getBroadcast(c, 0, new Intent(c, AlarmReceiver.class), android.app.PendingIntent.FLAG_NO_CREATE | android.app.PendingIntent.FLAG_IMMUTABLE).cancel();
            Reminders.prefs(c).edit().putLong(k, 12345).putLong("impostate", System.currentTimeMillis() + 1000).commit();
            Reminders.tick(c, "app");
            assertEquals(k, 0, Reminders.prefs(c).getLong("cancellate", 0));
        }
    }
}
