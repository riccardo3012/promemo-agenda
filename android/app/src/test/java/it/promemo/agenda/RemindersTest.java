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
        return new JSONObject().put("id", id).put("at", at).put("until", until).put("wall", wall(at)).put("wallUntil", wall(until)).put("title", "T " + id).put("body", "B");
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
            o.put("at", at).put("until", u).put("wall", wall(at)).put("wallUntil", wall(u));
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

    @Test public void cambioFusoMantieneLOraLocale() throws Exception {
        long t = now() + 48 * 60 * MIN;
        sync(one("a", t, t + 60 * MIN));
        TimeZone.setDefault(TimeZone.getTimeZone("Europe/London")); // un'ora indietro: le 10 arrivano un'ora dopo
        new AlarmReceiver().onReceive(c, new Intent(Intent.ACTION_TIMEZONE_CHANGED));
        assertEquals(t + 60 * MIN, firstAlarm());
    }

    @Test public void hoVistoPassaAllaPagina() throws Exception {
        long t = now() - MIN;
        sync(one("a", t, t + 60 * MIN));
        Notification n = shadowOf(Reminders.nm(c)).getNotification("a", 1);
        assertEquals("Ho visto", n.actions[0].title.toString());
        new AlarmReceiver().onReceive(c, shadowOf(n.actions[0].actionIntent).getSavedIntent());
        assertEquals(0, shown());
        JSONArray s = new JSONArray(Reminders.takeSeen(c));
        assertEquals("a", s.getJSONObject(0).getString("id")); assertEquals(t, s.getJSONObject(0).getLong("at"));
        assertEquals("[]", Reminders.takeSeen(c));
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
}
