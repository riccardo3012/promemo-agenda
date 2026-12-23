package it.promemo.agenda;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/** Dà in lettura all'app scelta dall'utente l'unico file che si sta condividendo (il backup o l'appuntamento per il calendario). */
public class FileCondiviso extends ContentProvider {
    private File file(Uri u) { return new File(new File(getContext().getCacheDir(), "condivisi"), new File(String.valueOf(u.getLastPathSegment())).getName()); }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri u) { return String.valueOf(u.getLastPathSegment()).endsWith(".ics") ? "text/calendar" : "application/json"; }
    @Override public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException {
        return ParcelFileDescriptor.open(file(u), ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Cursor query(Uri u, String[] cols, String s, String[] a, String o) {
        String[] want = cols != null ? cols : new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
        MatrixCursor m = new MatrixCursor(want);
        MatrixCursor.RowBuilder r = m.newRow();
        for (String k : want) r.add(OpenableColumns.DISPLAY_NAME.equals(k) ? file(u).getName() : OpenableColumns.SIZE.equals(k) ? file(u).length() : null);
        return m;
    }
    @Override public Uri insert(Uri u, ContentValues v) { return null; }
    @Override public int delete(Uri u, String s, String[] a) { return 0; }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
