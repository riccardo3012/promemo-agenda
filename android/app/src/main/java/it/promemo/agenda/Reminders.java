package it.promemo.agenda;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Promemoria programmati nel telefono. La pagina manda l'elenco completo (sync), qui se ne tiene una copia
 * e si impostano le sveglie di sistema: suonano offline e ad app chiusa.
 * tick() è l'unico punto che decide: mostra ciò che è arrivato a scadenza e riprogramma il resto. Si può
 * chiamare quante volte si vuole, un promemoria già mostrato (fired) non si ripete.
 *
 * Voce: { id, at, until, wall, wallUntil, title, body }. «wall» è l'ora locale: se cambia il fuso del telefono,
 * i momenti si ricalcolano da lì, perché un appuntamento alle 10 resta alle 10.
 * L'archivio è quello leggibile prima dello sblocco: dopo un riavvio notturno l'avviso suona comunque.
 */
final class Reminders {
    static final String CHANNEL = "promemoria";
    static final String TEST_ID = "__prova__";
    static final int SLOTS = 50; // sveglie impostate insieme (le più vicine); le altre subentrano a ogni tick

    private Reminders() { }

    static SharedPreferences prefs(Context c) {
        return c.createDeviceProtectedStorageContext().getSharedPreferences("promemoria", Context.MODE_PRIVATE);
    }
    private static JSONArray arr(SharedPreferences p, String k) {
        try { return new JSONArray(p.getString(k, "[]")); } catch (JSONException e) { return new JSONArray(); }
    }
    private static String key(JSONObject o) { return o.optString("wall") + "@" + o.optString("id"); }
    private static Set<String> firedSet(SharedPreferences p) {
        Set<String> s = new HashSet<>();
        JSONArray a = arr(p, "fired");
        for (int i = 0; i < a.length(); i++) s.add(a.optString(i));
        return s;
    }

    /** Sostituisce l'elenco. Lancia un'eccezione se non è leggibile (l'elenco precedente resta valido). */
    static synchronized void sync(Context c, String json) throws JSONException {
        JSONArray in = new JSONArray(json), list = new JSONArray();
        SharedPreferences p = prefs(c);
        Set<String> keep = new HashSet<>();
        for (int i = 0; i < in.length(); i++) {
            JSONObject o = in.getJSONObject(i);
            o.getString("id"); o.getLong("at"); o.getLong("until");
            LocalDateTime.parse(o.getString("wall")); LocalDateTime.parse(o.getString("wallUntil"));
            list.put(o); keep.add(key(o));
        }
        // la prova «tra 1 minuto» non fa parte dell'elenco della pagina
        JSONArray old = arr(p, "list");
        for (int i = 0; i < old.length(); i++) {
            JSONObject o = old.optJSONObject(i);
            if (o != null && TEST_ID.equals(o.optString("id"))) { list.put(o); keep.add(key(o)); }
        }
        // promemoria già letti, spostati o eliminati: si toglie anche la notifica rimasta
        JSONArray fired = new JSONArray();
        for (String k : firedSet(p)) {
            if (keep.contains(k)) fired.put(k);
            else nm(c).cancel(k.substring(k.indexOf('@') + 1), 1);
        }
        p.edit().putString("list", list.toString()).putString("fired", fired.toString())
            .putString("zone", ZoneId.systemDefault().getId()).commit();
        tick(c);
    }

    static synchronized void tick(Context c) {
        SharedPreferences p = prefs(c);
        JSONArray list = arr(p, "list");
        Set<String> fired = firedSet(p);
        String zone = ZoneId.systemDefault().getId();
        boolean moved = !zone.equals(p.getString("zone", zone));
        long now = System.currentTimeMillis();
        JSONArray left = new JSONArray();
        List<JSONObject> due = new ArrayList<>();
        List<Long> next = new ArrayList<>();
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.optJSONObject(i);
            if (o == null) continue;
            if (moved) try {
                o.put("at", millis(o.optString("wall"))); o.put("until", millis(o.optString("wallUntil")));
            } catch (JSONException ignored) { }
            boolean test = TEST_ID.equals(o.optString("id"));
            if (!fired.contains(key(o))) {
                if (o.optLong("at") <= now) { due.add(o); if (!test) fired.add(key(o)); }
                else next.add(o.optLong("at"));
            }
            if (!test || o.optLong("at") > now) left.put(o);
        }
        // prima si imposta il seguito, poi si mostrano gli avvisi: se qualcosa va storto le sveglie ci sono già
        next.sort(null);
        schedule(c, next);
        for (JSONObject o : due) show(c, o, now);
        p.edit().putString("list", left.toString()).putString("fired", new JSONArray(fired).toString())
            .putString("zone", zone).commit();
    }

    private static long millis(String wall) {
        return LocalDateTime.parse(wall).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
    }

    static boolean canExact(Context c) {
        return Build.VERSION.SDK_INT < 31 || c.getSystemService(AlarmManager.class).canScheduleExactAlarms();
    }

    private static void schedule(Context c, List<Long> times) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        boolean exact = canExact(c);
        for (int i = 0; i < SLOTS; i++) {
            Intent in = new Intent(c, AlarmReceiver.class);
            if (i >= times.size()) {
                PendingIntent old = PendingIntent.getBroadcast(c, i, in, PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE);
                if (old != null) { am.cancel(old); old.cancel(); }
                continue;
            }
            PendingIntent pi = PendingIntent.getBroadcast(c, i, in, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            // setAlarmClock: l'unico tipo di sveglia che il risparmio energetico non rimanda
            if (exact) am.setAlarmClock(new AlarmManager.AlarmClockInfo(times.get(i), open(c)), pi);
            else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, times.get(i), pi);
        }
    }

    private static PendingIntent open(Context c) {
        Intent in = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, 0, in, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static NotificationManager nm(Context c) { return c.getSystemService(NotificationManager.class); }

    static void channel(Context c) {
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Promemoria degli appuntamenti", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Avvisi programmati sul telefono: arrivano anche offline e ad app chiusa.");
        ch.enableVibration(true);
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm(c).createNotificationChannel(ch);
    }

    static boolean enabled(Context c) {
        channel(c);
        NotificationChannel ch = nm(c).getNotificationChannel(CHANNEL);
        return nm(c).areNotificationsEnabled() && (ch == null || ch.getImportance() != NotificationManager.IMPORTANCE_NONE);
    }

    private static void show(Context c, JSONObject o, long now) {
        channel(c);
        String id = o.optString("id"), body = o.optString("body");
        boolean late = o.optLong("until") <= now;
        // il testo è già stato scelto dalla pagina in base a «Nascondi titolo e luogo»
        String title = late ? "Promemoria non arrivato in tempo" : o.optString("title");
        if (late) body = "Il telefono era spento e l’appuntamento è già passato. Apri l’app per i dettagli.";
        Notification.Builder b = new Notification.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_notifica).setColor(0xffff4a1c)
            .setContentTitle(title).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body))
            .setCategory(Notification.CATEGORY_REMINDER).setVisibility(Notification.VISIBILITY_PUBLIC)
            .setWhen(o.optLong("at")).setShowWhen(true).setAutoCancel(true).setContentIntent(open(c));
        if (!TEST_ID.equals(id)) {
            Intent seen = new Intent(c, AlarmReceiver.class).setAction(AlarmReceiver.VISTO)
                .setData(android.net.Uri.fromParts("promemo", key(o), null)).putExtra("id", id).putExtra("wall", o.optString("wall"));
            b.addAction(new Notification.Action.Builder(null, "Ho visto",
                PendingIntent.getBroadcast(c, 0, seen, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)).build());
        }
        try { nm(c).notify(id, 1, b.build()); } catch (RuntimeException e) { android.util.Log.w("Promemo", "notifica non mostrata", e); }
    }

    /** «Ho visto» sulla notifica: la pagina lo registra nell'archivio alla prossima apertura. */
    static synchronized void seen(Context c, String id, String wall) {
        nm(c).cancel(id, 1);
        try {
            SharedPreferences p = prefs(c);
            JSONArray a = arr(p, "seen");
            a.put(new JSONObject().put("id", id).put("at", millis(wall)));
            p.edit().putString("seen", a.toString()).commit();
        } catch (JSONException ignored) { }
    }
    static synchronized String takeSeen(Context c) {
        String s = prefs(c).getString("seen", "[]");
        if (!"[]".equals(s)) prefs(c).edit().remove("seen").commit();
        return s;
    }

    static synchronized void test(Context c, long at) {
        SharedPreferences p = prefs(c);
        JSONArray old = arr(p, "list"), list = new JSONArray();
        for (int i = 0; i < old.length(); i++) {
            JSONObject o = old.optJSONObject(i);
            if (o != null && !TEST_ID.equals(o.optString("id"))) list.put(o);
        }
        try {
            LocalDateTime w = LocalDateTime.ofInstant(java.time.Instant.ofEpochMilli(at), ZoneId.systemDefault());
            list.put(new JSONObject().put("id", TEST_ID).put("at", at).put("until", at + 864e5).put("wall", w.toString())
                .put("wallUntil", w.plusDays(1).toString()).put("title", "Prova riuscita")
                .put("body", "I promemoria arrivano anche con l’app chiusa e senza Internet."));
        } catch (JSONException ignored) { }
        p.edit().putString("list", list.toString()).commit();
        tick(c);
    }

    /** Momento del prossimo avviso programmato, 0 se non ce ne sono. */
    static synchronized long next(Context c) {
        SharedPreferences p = prefs(c);
        JSONArray list = arr(p, "list");
        long now = System.currentTimeMillis(), best = 0;
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.optJSONObject(i);
            if (o == null || TEST_ID.equals(o.optString("id"))) continue;
            long at = o.optLong("at");
            if (at > now && (best == 0 || at < best)) best = at;
        }
        return best;
    }
}
