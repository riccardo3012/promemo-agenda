package it.promemo.agenda;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Sveglia scattata, telefono riacceso, app aggiornata, ora o fuso cambiati, notifiche riattivate, «Ho visto» sulla notifica. */
public class AlarmReceiver extends BroadcastReceiver {
    static final String VISTO = "it.promemo.agenda.VISTO";

    @Override public void onReceive(Context ctx, Intent in) {
        if (VISTO.equals(in.getAction()) && in.getStringExtra("key") == null && in.getStringExtra("wall") != null) Reminders.seenOld(ctx, in.getStringExtra("id"), in.getStringExtra("wall"));
        else if (VISTO.equals(in.getAction())) Reminders.seen(ctx, in.getStringExtra("id"), in.getStringExtra("key"), in.getLongExtra("at", 0));
        else Reminders.tick(ctx, in.getAction() == null ? "sveglia" : in.getAction().replaceFirst(".*\\.", ""));
    }
}
