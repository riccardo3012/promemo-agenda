package it.promemo.agenda;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Promemoria programmati nel telefono. La pagina manda l'elenco completo (sync), qui se ne tiene una copia
 * e si impostano le sveglie di sistema: suonano offline e ad app chiusa.
 * tick() è l'unico punto che decide: mostra ciò che è arrivato a scadenza e riprogramma il resto. Si può
 * chiamare quante volte si vuole, un promemoria già mostrato (fired) non si ripete.
 *
 * Voce: { id, key, date, time, code, at, until, title, body, over }. Data, ora e codice dell'anticipo sono quelli scritti
 * dall'utente: il momento si ricalcola da lì a ogni tick con le stesse regole di reminderTime() in parser.js, quindi
 * resta giusto anche se cambiano fuso orario o ora legale. «key» identifica il promemoria senza dipendere dal fuso.
 * «over»: appuntamento già passato ma non ancora letto. Si tiene solo se era già programmato qui, così un promemoria
 * rimasto in attesa (notifiche disattivate) non si perde e i vecchi appuntamenti di un backup non suonano.
 * L'archivio è quello leggibile prima dello sblocco: dopo un riavvio notturno l'avviso suona comunque.
 */
final class Reminders {
    static final String CHANNEL = "promemoria";
    private static final String LATE = "Promemoria non arrivato in tempo";
    static final String TEST_ID = "__prova__";
    static final int SLOTS = 50; // sveglie impostate insieme (le più vicine); le altre subentrano a ogni tick

    private Reminders() { }

    static SharedPreferences prefs(Context c) {
        return c.createDeviceProtectedStorageContext().getSharedPreferences("promemoria", Context.MODE_PRIVATE);
    }
    private static JSONArray arr(SharedPreferences p, String k) {
        try { return new JSONArray(p.getString(k, "[]")); } catch (JSONException e) { return new JSONArray(); }
    }
    private static String key(JSONObject o) { return (o.has("key") ? o.optString("key") : o.optString("wall")) /* 1.1.0 */ + "@" + o.optString("id"); }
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
        Set<String> shown = firedSet(p), known = new HashSet<>();
        JSONArray old = arr(p, "list");
        for (int i = 0; i < old.length(); i++) if (old.optJSONObject(i) != null) known.add(key(old.optJSONObject(i)));
        for (int i = 0; i < in.length(); i++) {
            JSONObject o = in.getJSONObject(i);
            o.getString("id"); o.getString("key"); o.getLong("at"); o.getLong("until");
            retime(o);
            // dati della 1.1.0: lì un promemoria era riconosciuto dall'ora locale
            String wall = LocalDateTime.ofInstant(Instant.ofEpochMilli(o.getLong("at")), ZoneId.systemDefault()) + "@" + o.getString("id");
            if (o.optBoolean("over") && !known.contains(key(o)) && !known.contains(wall)) continue;
            list.put(o); keep.add(key(o));
            if (shown.contains(wall)) shown.add(key(o));
        }
        // la prova «tra 1 minuto» non fa parte dell'elenco della pagina
        for (int i = 0; i < old.length(); i++) {
            JSONObject o = old.optJSONObject(i);
            if (o != null && TEST_ID.equals(o.optString("id"))) { list.put(o); keep.add(key(o)); }
        }
        // promemoria già letti, spostati o eliminati: si toglie anche la notifica rimasta
        JSONArray fired = new JSONArray();
        Set<String> ids = new HashSet<>();
        for (String k : shown) if (keep.contains(k)) { fired.put(k); ids.add(k.substring(k.indexOf('@') + 1)); }
        for (String k : shown) if (!ids.contains(k.substring(k.indexOf('@') + 1))) nm(c).cancel(k.substring(k.indexOf('@') + 1), 1);
        refresh(c, list, ids);
        p.edit().putString("list", list.toString()).putString("fired", fired.toString()).commit();
        tick(c);
    }

    static void tick(Context c) { tick(c, ""); }

    /** why: «sveglia», «app» (apertura), un evento di sistema oppure vuoto. Serve al registro della diagnosi. */
    static synchronized void tick(Context c, String why) {
        SharedPreferences p = prefs(c);
        if (!why.isEmpty() && !"app".equals(why)) log(c, "sveglia".equals(why) ? "sveglia ricevuta" : "evento " + why);
        if ("app".equals(why)) checkWiped(c, p);
        JSONArray list = arr(p, "list");
        Set<String> fired = firedSet(p);
        boolean on = enabled(c);
        long now = System.currentTimeMillis();
        JSONArray left = new JSONArray();
        List<JSONObject> due = new ArrayList<>();
        List<Long> next = new ArrayList<>();
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.optJSONObject(i);
            if (o == null) continue;
            retime(o);
            boolean test = TEST_ID.equals(o.optString("id"));
            if (!fired.contains(key(o))) {
                if (o.optLong("at") <= now) due.add(o);
                else next.add(o.optLong("at"));
            }
            if (test && !on && o.optLong("at") <= now && !o.optBoolean("off")) try {
                // la prova resta in attesa: il suo esito si vede nella sezione Backup e nell'avviso, quando le notifiche tornano attive
                o.put("off", true).put("title", "La prova era bloccata").put("body", "All’ora della prova le notifiche erano disattivate. Ora sono attive: ripetila.");
                outcome(c, "bloccata", o.optLong("at"), 0);
            } catch (JSONException ignored) { }
            if (!test || o.optLong("at") > now || (!on && o.optLong("until") > now)) left.put(o);
        }
        // prima si imposta il seguito, poi si mostrano gli avvisi: se qualcosa va storto le sveglie ci sono già
        next.sort(null);
        schedule(c, next);
        // con le notifiche disattivate un promemoria NON risulta dato: resta in attesa e compare quando si riattivano
        if (on) for (JSONObject o : due) {
            boolean test = TEST_ID.equals(o.optString("id"));
            long late = (now - o.optLong("at")) / 60000;
            // il ritardo conta sempre, qualunque sia l'evento che ha fatto comparire l'avviso
            boolean off = o.optBoolean("off");
            if (test && !off && late > 0) try {
                o.put("title", "La prova è arrivata in ritardo").put("body", "Ritardo: " + late + " min. Vedi «Non arrivano gli avvisi?» nella sezione Backup.");
            } catch (JSONException ignored) { }
            boolean ok = show(c, o, now, false);
            log(c, (test ? "prova" : "promemoria") + (ok ? " mostrato" : " NON mostrato") + (late > 0 ? ", in ritardo di " + late + " min" : "")
                + (late > 0 && (why.isEmpty() || "app".equals(why)) ? ", con l’app aperta" : ""));
            if (test && !off) outcome(c, !ok ? "nonMostrata" : late > 0 ? "ritardo" : "riuscita", o.optLong("at"), late);
            if (ok && !test) fired.add(key(o));
        }
        else if (!due.isEmpty()) log(c, "avviso in attesa: notifiche disattivate");
        p.edit().putString("list", left.toString()).putString("fired", new JSONArray(fired).toString()).commit();
    }

    private static final Pattern CODE = Pattern.compile("(?:m(\\d{1,6})(?:h(\\d{1,6}))?|h(\\d{1,6}))");
    private static long millis(LocalDateTime t) { return t.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli(); }
    private static long num(String s) { return s == null ? 0 : Long.parseLong(s); }

    /** Come reminderTime() in parser.js (stesse prove in RemindersTest): 0 se il codice non è riconosciuto. */
    static long reminderTime(String date, String time, String code) {
        LocalDate d = LocalDate.parse(date);
        LocalTime t = LocalTime.parse(time.isEmpty() ? "09:00" : time);
        if ("eve".equals(code)) return millis(d.minusDays(1).atTime(20, 0));
        if ("morning".equals(code)) return Math.min(millis(d.atTime(8, 0)), millis(d.atTime(t)));
        Matcher m = CODE.matcher(code);
        if (!m.matches()) return 0;
        long cal = num(m.group(1)), exact = num(m.group(2)) + num(m.group(3));
        // prima i giorni di calendario, poi il tempo effettivo
        return millis(d.minusDays(cal / 1440).atTime(t)) - (cal % 1440 + exact) * 60000;
    }
    /** Ricalcola i momenti con il fuso attuale. Le voci senza data (prova, dati della 1.1.0) restano come sono. */
    private static void retime(JSONObject o) {
        if (!o.has("date")) return;
        try {
            String time = o.optString("time");
            long at = reminderTime(o.optString("date"), time, o.optString("code"));
            if (at == 0) return;
            LocalDate d = LocalDate.parse(o.optString("date"));
            o.put("at", at).put("until", time.isEmpty() ? millis(d.plusDays(1).atStartOfDay()) : millis(d.atTime(LocalTime.parse(time))) + 3600000);
        } catch (JSONException | DateTimeException e) { android.util.Log.w("Promemo", "ricalcolo", e); }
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
        SharedPreferences p = prefs(c);
        long first = times.isEmpty() ? 0 : times.get(0);
        if (first != p.getLong("primo", 0)) log(c, times.isEmpty() ? "nessuna sveglia da impostare" : "sveglie impostate: " + times.size() + ", la prima per " + stamp(first) + (exact ? "" : " (non precise)"));
        p.edit().putLong("primo", first).putLong("impostate", System.currentTimeMillis())
            .putLong("avvio", boots(c)).putLong("installata", installed(c)).commit();
    }

    /* ---------- Diagnosi: registro degli ultimi eventi, senza titoli né luoghi ---------- */
    static String stamp(long t) { return new SimpleDateFormat("dd/MM HH:mm:ss", Locale.ITALY).format(new Date(t)); }
    static synchronized void log(Context c, String what) {
        SharedPreferences p = prefs(c);
        JSONArray a = arr(p, "registro"), out = new JSONArray();
        for (int i = Math.max(0, a.length() - 29); i < a.length(); i++) out.put(a.opt(i));
        out.put(stamp(System.currentTimeMillis()) + " " + what);
        p.edit().putString("registro", out.toString()).commit();
    }
    /** Esito dell'ultima prova: attesa, riuscita, ritardo, bloccata (notifiche disattivate) o nonMostrata. */
    private static void outcome(Context c, String state, long at, long late) {
        try { prefs(c).edit().putString("esito", new JSONObject().put("stato", state).put("at", at).put("ritardo", late).toString()).commit(); }
        catch (JSONException ignored) { }
    }
    private static long boots(Context c) { return Settings.Global.getInt(c.getContentResolver(), Settings.Global.BOOT_COUNT, -1); }
    private static long installed(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).lastUpdateTime; } catch (PackageManager.NameNotFoundException e) { return 0; }
    }
    /**
     * Le sveglie impostate non risultano più, senza riavvii né aggiornamenti di mezzo: di solito l'app è stata chiusa a forza.
     * È un indizio, non una prova: Android non dice chi le ha tolte né perché, e può averlo fatto anche l'utente.
     */
    private static void checkWiped(Context c, SharedPreferences p) {
        long set = p.getLong("impostate", 0), boot = System.currentTimeMillis() - SystemClock.elapsedRealtime();
        if (p.getLong("primo", 0) == 0 || set == 0 || boot > set) return;
        if (p.getLong("avvio", boots(c)) != boots(c) || p.getLong("installata", installed(c)) != installed(c)) return;
        if (PendingIntent.getBroadcast(c, 0, new Intent(c, AlarmReceiver.class), PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE) != null) return;
        log(c, "possibile cancellazione: le sveglie impostate non risultavano più");
        p.edit().putLong("cancellate", System.currentTimeMillis()).commit();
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

    /** Notifiche ancora visibili con un testo superato (es. è stato attivato «Nascondi titolo e luogo»): si riscrivono in silenzio. */
    private static void refresh(Context c, JSONArray list, Set<String> ids) {
        long now = System.currentTimeMillis();
        for (StatusBarNotification s : nm(c).getActiveNotifications()) {
            if (s.getTag() == null || !ids.contains(s.getTag())) continue;
            for (int i = 0; i < list.length(); i++) {
                JSONObject o = list.optJSONObject(i);
                if (!s.getTag().equals(o.optString("id"))) continue;
                CharSequence t = s.getNotification().extras.getCharSequence(Notification.EXTRA_TITLE), b = s.getNotification().extras.getCharSequence(Notification.EXTRA_TEXT);
                if (LATE.contentEquals(t == null ? "" : t)) continue; // non contiene dati dell'appuntamento
                if (!o.optString("title").contentEquals(t == null ? "" : t) || !o.optString("body").contentEquals(b == null ? "" : b)) show(c, o, now, true);
            }
        }
    }

    /** Restituisce true se Android ha accettato la notifica. */
    private static boolean show(Context c, JSONObject o, long now, boolean quiet) {
        channel(c);
        String id = o.optString("id"), body = o.optString("body");
        boolean late = !quiet && o.optLong("until") <= now;
        // il testo è già stato scelto dalla pagina in base a «Nascondi titolo e luogo»
        String title = late ? LATE : o.optString("title");
        if (late) body = "L’appuntamento è già passato. Apri l’app per i dettagli.";
        Notification.Builder b = new Notification.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_notifica).setColor(0xffff4a1c)
            .setContentTitle(title).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body))
            .setCategory(Notification.CATEGORY_REMINDER).setVisibility(Notification.VISIBILITY_PUBLIC)
            .setWhen(o.optLong("at")).setShowWhen(true).setAutoCancel(true).setOnlyAlertOnce(quiet).setContentIntent(open(c));
        if (!TEST_ID.equals(id)) {
            Intent seen = new Intent(c, AlarmReceiver.class).setAction(AlarmReceiver.VISTO)
                .setData(android.net.Uri.fromParts("promemo", key(o), null)).putExtra("id", id).putExtra("key", o.optString("key")).putExtra("at", o.optLong("at"));
            b.addAction(new Notification.Action.Builder(null, "Ho visto",
                PendingIntent.getBroadcast(c, 0, seen, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)).build());
        }
        try { nm(c).notify(id, 1, b.build()); return true; }
        catch (RuntimeException e) { android.util.Log.w("Promemo", "notifica non mostrata", e); return false; }
    }

    /** «Ho visto» sulla notifica: resta in coda finché la pagina non conferma di averlo scritto nell'archivio (seenDone). */
    static synchronized void seen(Context c, String id, String key, long at) {
        if (id == null) return;
        try {
            SharedPreferences p = prefs(c);
            JSONArray a = without(arr(p, "seen"), id, key);
            a.put(new JSONObject().put("id", id).put("key", key).put("at", at));
            p.edit().putString("seen", a.toString()).commit();
        } catch (JSONException ignored) { }
        nm(c).cancel(id, 1);
    }
    /** «Ho visto» premuto su una notifica della 1.1.0, che portava solo l'ora locale (wall). */
    static void seenOld(Context c, String id, String wall) {
        try { seen(c, id, null, millis(LocalDateTime.parse(wall))); } catch (DateTimeException e) { android.util.Log.w("Promemo", "vecchia notifica", e); }
    }
    static synchronized String pendingSeen(Context c) { return arr(prefs(c), "seen").toString(); }
    static synchronized void seenDone(Context c, String id, String key) {
        SharedPreferences p = prefs(c);
        p.edit().putString("seen", without(arr(p, "seen"), id, key).toString()).commit();
    }
    private static JSONArray without(JSONArray a, String id, String key) {
        JSONArray out = new JSONArray();
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = a.optJSONObject(i);
            if (o != null && !(id.equals(o.optString("id")) && String.valueOf(key).equals(o.optString("key")))) out.put(o);
        }
        return out;
    }

    static synchronized void test(Context c, long at) {
        SharedPreferences p = prefs(c);
        JSONArray old = arr(p, "list"), list = new JSONArray();
        for (int i = 0; i < old.length(); i++) {
            JSONObject o = old.optJSONObject(i);
            if (o != null && !TEST_ID.equals(o.optString("id"))) list.put(o);
        }
        try {
            list.put(new JSONObject().put("id", TEST_ID).put("at", at).put("until", at + 864e5).put("key", "")
                .put("title", "Prova riuscita")
                .put("body", "I promemoria arrivano anche con l’app chiusa e senza Internet."));
        } catch (JSONException ignored) { }
        p.edit().putString("list", list.toString()).commit();
        nm(c).cancel(TEST_ID, 1); // l'esito di una prova precedente non deve confondersi con questo
        outcome(c, "attesa", at, 0);
        log(c, "prova richiesta per " + stamp(at));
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
