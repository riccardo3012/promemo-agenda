package it.promemo.agenda;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.CalendarContract;
import android.provider.Settings;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Collections;

/** Mostra la stessa pagina del sito (inclusa nell'app) e le dà accesso a sveglie, file e calendario del telefono. */
public class MainActivity extends Activity {
    // indirizzo riservato da Google ai contenuti interni delle app: non esiste in rete.
    // NON va cambiato: gli appuntamenti sono salvati sotto questo indirizzo.
    static final String HOST = "appassets.androidplatform.net";
    static final String HOME = "https://" + HOST + "/index.html";
    private static final int REQ_NOTIF = 1, REQ_OPEN = 2, REQ_SAVE = 3;

    private WebView web;
    private ValueCallback<Uri[]> picking;
    private static long lastCrash;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        Reminders.channel(this);
        FrameLayout root = new FrameLayout(this);
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.sfondo));
        root.addView(web);
        setContentView(root);
        // da Android 15 la pagina va fin sotto le barre di sistema: si lascia il posto a barre, fotocamera e tastiera
        if (Build.VERSION.SDK_INT >= 35) root.setOnApplyWindowInsetsListener((View v, WindowInsets in) -> {
            Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(true); // lettura del file di backup scelto dall'utente
        web.addJavascriptInterface(new Bridge(), "PromemoAndroid");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (picking != null) picking.onReceiveValue(null);
                picking = cb;
                // qualsiasi tipo: molti telefoni non riconoscono i file .json e li mostrerebbero in grigio
                if (!start(new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), REQ_OPEN)) { picking = null; return false; }
                return true;
            }
        });
        web.loadUrl(HOME + "#oggi");
        if (state == null) checkWebView();
    }

    /** I colori dell'app richiedono un componente WebView del 2024 o più recente: di solito si aggiorna da solo. */
    private void checkWebView() {
        PackageInfo p = WebView.getCurrentWebViewPackage();
        if (p == null || p.versionName == null) return;
        try {
            if (Integer.parseInt(p.versionName.split("\\.")[0]) >= 123) return;
        } catch (NumberFormatException e) { return; }
        new AlertDialog.Builder(this).setTitle("Aggiorna un componente")
            .setMessage("Per vedere bene Promemo aggiorna «Android System WebView» (o Chrome) dal Play Store. I promemoria funzionano comunque.")
            .setPositiveButton("Apri il Play Store", (d, w) -> start(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + p.packageName)), 0))
            .setNegativeButton("Più tardi", null).show();
    }

    private boolean start(Intent in, int req) {
        try { if (req > 0) startActivityForResult(in, req); else startActivity(in); return true; }
        catch (ActivityNotFoundException | SecurityException e) { Toast.makeText(this, "Questo telefono non ha un’app per farlo.", Toast.LENGTH_LONG).show(); return false; }
    }

    private class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            String path = u.getPath() == null ? "" : u.getPath().replaceFirst("^/", "");
            if ("fonts.googleapis.com".equals(u.getHost())) path = "fonts/fonts.css";
            else if (!HOST.equals(u.getHost())) return empty();
            if (path.isEmpty()) path = "index.html";
            String mime = path.endsWith(".html") ? "text/html" : path.endsWith(".js") ? "text/javascript"
                : path.endsWith(".css") ? "text/css" : path.endsWith(".woff2") ? "font/woff2" : "application/octet-stream";
            try {
                InputStream in = getAssets().open(path);
                return new WebResourceResponse(mime, mime.startsWith("text/") ? "utf-8" : null, in);
            } catch (IOException e) { return empty(); }
        }
        private WebResourceResponse empty() {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            if (HOST.equals(r.getUrl().getHost())) return false;
            start(new Intent(Intent.ACTION_VIEW, r.getUrl()), 0);
            return true;
        }
        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            long now = android.os.SystemClock.elapsedRealtime();
            boolean again = lastCrash > 0 && now - lastCrash < 60000;
            lastCrash = now;
            if (!again) { recreate(); return true; } // memoria scarsa: si riapre la pagina invece di chiudere l'app
            // va in errore di continuo: un messaggio invece di riaprirsi all'infinito
            ((FrameLayout) web.getParent()).removeView(web);
            web.destroy();
            web = null;
            android.widget.TextView t = new android.widget.TextView(MainActivity.this);
            t.setPadding(60, 200, 60, 60);
            t.setTextSize(18);
            t.setText("Promemo non riesce ad aprire la pagina.\n\nAggiorna «Android System WebView» e Chrome dal Play Store, poi chiudi e riapri l’app.\n\nGli appuntamenti non sono persi e i promemoria già programmati suonano comunque.");
            setContentView(t);
            return true;
        }
    }

    private void js(String call) { if (web != null) web.evaluateJavascript("window.promemoNative&&promemoNative." + call, null); }

    @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); js("resume()");
        new Thread(() -> Reminders.tick(getApplicationContext(), "app")).start(); // escono i promemoria rimasti in attesa e si controlla che le sveglie ci siano ancora
    }
    @Override protected void onPause() { if (web != null) web.onPause(); super.onPause(); }
    @Override protected void onNewIntent(Intent in) { super.onNewIntent(in); js("today()"); }
    @Override protected void onDestroy() {
        if (web != null) { ((FrameLayout) web.getParent()).removeView(web); web.destroy(); web = null; }
        super.onDestroy();
    }

    /** Indietro: chiude la scheda aperta, poi torna a Oggi, poi esce. */
    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        if (web == null) { finish(); return; }
        web.evaluateJavascript("!!(window.promemoNative&&promemoNative.back())", done -> { if (!"true".equals(done)) moveTaskToBack(true); });
    }

    @Override public void onRequestPermissionsResult(int req, String[] p, int[] r) { js("resume()"); }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        Uri u = res == RESULT_OK && data != null ? data.getData() : null;
        if (req == REQ_OPEN && picking != null) { picking.onReceiveValue(u == null ? null : new Uri[] { u }); picking = null; }
        if (req == REQ_SAVE) {
            boolean ok = false;
            if (u != null) try (OutputStream out = getContentResolver().openOutputStream(u, "wt")) {
                Files.copy(pending().toPath(), out);
                ok = true;
            } catch (IOException | RuntimeException e) { android.util.Log.w("Promemo", "salvataggio", e); }
            pending().delete();
            js("saved(" + ok + ")");
        }
    }
    private File pending() { return new File(getCacheDir(), "da-salvare"); }

    /** Funzioni chiamate da app.js (window.PromemoAndroid). Girano fuori dal thread dell'interfaccia. */
    public class Bridge {
        @JavascriptInterface public String version() { 
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return ""; }
        }
        /** Elenco completo dei promemoria. Risposta vuota = programmati; altrimenti il motivo dell'errore. */
        @JavascriptInterface public String sync(String json) {
            try { Reminders.sync(getApplicationContext(), json); return ""; }
            catch (Exception e) { android.util.Log.w("Promemo", "sync", e); return String.valueOf(e.getMessage()); }
        }
        @JavascriptInterface public String pendingSeen() { return Reminders.pendingSeen(getApplicationContext()); }
        @JavascriptInterface public void seenDone(String id, String key) { Reminders.seenDone(getApplicationContext(), id, key); }
        @JavascriptInterface public String status() {
            try {
                return new JSONObject().put("notif", Reminders.enabled(MainActivity.this)).put("exact", Reminders.canExact(MainActivity.this))
                    .put("battery", getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName()))
                    .put("next", Reminders.next(getApplicationContext())).toString();
            } catch (JSONException e) { return "{}"; }
        }
        /** Tutto ciò che può fermare un avviso, più il registro degli ultimi eventi. Nessun dato degli appuntamenti. */
        @JavascriptInterface public String diagnosis() {
            Context c = getApplicationContext();
            JSONObject o = new JSONObject();
            try {
                android.app.NotificationManager nm = Reminders.nm(c);
                android.app.NotificationChannel ch = nm.getNotificationChannel(Reminders.CHANNEL);
                o.put("phone", Build.MANUFACTURER + " " + Build.MODEL).put("android", Build.VERSION.RELEASE).put("app", version())
                    .put("autostart", autostart().length > 0)
                    .put("popup", ch == null || ch.getImportance() >= android.app.NotificationManager.IMPORTANCE_HIGH)
                    .put("dnd", nm.getCurrentInterruptionFilter() > android.app.NotificationManager.INTERRUPTION_FILTER_ALL)
                    .put("wiped", Reminders.prefs(c).getLong("cancellate", 0))
                    .put("test", new JSONObject(Reminders.prefs(c).getString("esito", "{}")))
                    .put("log", new org.json.JSONArray(Reminders.prefs(c).getString("registro", "[]")));
                if (Build.VERSION.SDK_INT >= 28) o.put("restricted", getSystemService(android.app.ActivityManager.class).isBackgroundRestricted());
                if (Build.VERSION.SDK_INT >= 30) {
                    org.json.JSONArray exits = new org.json.JSONArray();
                    for (android.app.ApplicationExitInfo e : getSystemService(android.app.ActivityManager.class).getHistoricalProcessExitReasons(getPackageName(), 0, 5))
                        exits.put(Reminders.stamp(e.getTimestamp()) + " chiusura, motivo " + e.getReason() + (e.getDescription() == null ? "" : " (" + e.getDescription() + ")"));
                    o.put("exits", exits);
                }
            } catch (JSONException | RuntimeException e) { android.util.Log.w("Promemo", "diagnosi", e); }
            return o.toString();
        }
        /** Schermate «avvio automatico» delle marche che chiudono le app a forza (non fanno parte di Android: possono mancare). */
        private String[] autostart() {
            switch (Build.MANUFACTURER.toLowerCase(java.util.Locale.ROOT)) {
                case "xiaomi": case "redmi": case "poco": return new String[] { "com.miui.securitycenter/com.miui.permcenter.autostart.AutoStartManagementActivity" };
                case "huawei": return new String[] { "com.huawei.systemmanager/com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity", "com.huawei.systemmanager/com.huawei.systemmanager.optimize.process.ProtectActivity" };
                case "honor": return new String[] { "com.hihonor.systemmanager/com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity", "com.huawei.systemmanager/com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity" };
                case "oppo": case "realme": case "oneplus": return new String[] { "com.coloros.safecenter/com.coloros.safecenter.startupapp.StartupAppListActivity", "com.coloros.safecenter/com.coloros.safecenter.permission.startup.StartupAppListActivity", "com.oneplus.security/com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity" };
                case "vivo": return new String[] { "com.vivo.permissionmanager/com.vivo.permissionmanager.activity.BgStartUpManagerActivity" };
                case "samsung": return new String[] { "com.samsung.android.lool/com.samsung.android.sm.battery.ui.BatteryActivity" };
                default: return new String[0];
            }
        }
        @JavascriptInterface public void askAutostart() {
            runOnUiThread(() -> {
                for (String s : autostart()) try {
                    startActivity(new Intent().setComponent(android.content.ComponentName.unflattenFromString(s)));
                    return;
                } catch (ActivityNotFoundException | SecurityException e) { android.util.Log.i("Promemo", "assente: " + s); }
                start(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())), 0);
            });
        }
        @JavascriptInterface public void askNotif() {
            runOnUiThread(() -> {
                boolean asked = getPreferences(MODE_PRIVATE).getBoolean("chiesto", false);
                // dopo un rifiuto Android non mostra più la domanda: si aprono le impostazioni
                if (Build.VERSION.SDK_INT >= 33 && !Reminders.nm(MainActivity.this).areNotificationsEnabled()
                    && (!asked || shouldShowRequestPermissionRationale("android.permission.POST_NOTIFICATIONS"))) {
                    getPreferences(MODE_PRIVATE).edit().putBoolean("chiesto", true).apply();
                    requestPermissions(new String[] { "android.permission.POST_NOTIFICATIONS" }, REQ_NOTIF);
                } else start(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()), 0);
            });
        }
        @JavascriptInterface public void askExact() {
            if (Build.VERSION.SDK_INT >= 31) runOnUiThread(() -> start(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + getPackageName())), 0));
        }
        @JavascriptInterface public void askBattery() {
            runOnUiThread(() -> start(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())), 0));
        }
        @JavascriptInterface public void sound() {
            runOnUiThread(() -> start(new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID, Reminders.CHANNEL), 0));
        }
        @JavascriptInterface public void test() { Reminders.test(getApplicationContext(), System.currentTimeMillis() + 60000); }

        /** Chiede dove salvare; l'esito arriva a promemoNative.saved(). */
        @JavascriptInterface public boolean saveFile(String name, String mime, String text) {
            try { Files.write(pending().toPath(), text.getBytes(StandardCharsets.UTF_8)); } catch (IOException e) { return false; }
            runOnUiThread(() -> {
                if (!start(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, name), REQ_SAVE)) js("saved(false)");
            });
            return true;
        }
        /** Mette il testo in un file leggibile solo dall'app scelta dall'utente; null se non riesce. */
        private Uri shared(String name, String text) {
            File dir = new File(getCacheDir(), "condivisi");
            try {
                dir.mkdirs();
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) f.delete();
                Files.write(new File(dir, name).toPath(), text.getBytes(StandardCharsets.UTF_8));
            } catch (IOException e) { return null; }
            return Uri.parse("content://it.promemo.agenda.file/" + Uri.encode(name));
        }
        @JavascriptInterface public boolean shareFile(String name, String text) {
            Uri u = shared(name, text);
            if (u == null) return false;
            Intent in = new Intent(Intent.ACTION_SEND).setType("application/json").putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            in.setClipData(ClipData.newRawUri(name, u));
            runOnUiThread(() -> start(Intent.createChooser(in, "Invia il backup"), 0));
            return true;
        }
        @JavascriptInterface public void shareText(String text) {
            runOnUiThread(() -> start(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), "Condividi"), 0));
        }
        @JavascriptInterface public void copy(String text) {
            runOnUiThread(() -> getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Promemo", text)));
        }
        @JavascriptInterface public void openUrl(String url) {
            if (url.startsWith("https://")) runOnUiThread(() -> start(new Intent(Intent.ACTION_VIEW, Uri.parse(url)), 0));
        }
        @JavascriptInterface public void addToCalendar(String name, String ics, String title, String location, String notes, double begin, double end, boolean allDay) {
            Intent in = new Intent(Intent.ACTION_INSERT).setData(CalendarContract.Events.CONTENT_URI)
                .putExtra(CalendarContract.Events.TITLE, title).putExtra(CalendarContract.Events.EVENT_LOCATION, location)
                .putExtra(CalendarContract.Events.DESCRIPTION, notes).putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, allDay)
                .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, (long) begin).putExtra(CalendarContract.EXTRA_EVENT_END_TIME, (long) end);
            Uri u = shared(name, ics);
            runOnUiThread(() -> {
                // il file .ics contiene anche l'allarme; la scheda «nuovo evento» di Android non permette di indicarlo
                if (u != null) try {
                    startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(u, "text/calendar").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                    Toast.makeText(MainActivity.this, "Controlla che nel calendario ci sia anche l’avviso.", Toast.LENGTH_LONG).show();
                    return;
                } catch (ActivityNotFoundException | SecurityException e) { android.util.Log.w("Promemo", "ics", e); }
                if (start(in, 0)) Toast.makeText(MainActivity.this, "Questo calendario non riceve l’avviso: impostalo qui, oppure lascia che suoni Promemo.", Toast.LENGTH_LONG).show();
            });
        }
    }
}
