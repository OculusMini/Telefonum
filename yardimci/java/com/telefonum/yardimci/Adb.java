package com.telefonum.yardimci;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.provider.Settings;
import android.util.Log;

/** Kablosuz hata ayıklamayı geri açar. Yetki bilgisayardan "pm grant" ile bir kez verilir. */
final class Adb {
    static final String ETIKET = "Telefonum";
    private static final String AYAR = "adb_wifi_enabled";

    private Adb() {}

    // Telefon ilk kez kilidi açılmadan da okunabilsin diye cihaz korumalı alanda durur.
    static SharedPreferences tercih(Context c) {
        return c.createDeviceProtectedStorageContext().getSharedPreferences("ayar", Context.MODE_PRIVATE);
    }

    static boolean istekli(Context c) {
        return tercih(c).getBoolean("yenidenAc", true);
    }

    static boolean yetkili(Context c) {
        return c.checkSelfPermission(android.Manifest.permission.WRITE_SECURE_SETTINGS) == PackageManager.PERMISSION_GRANTED;
    }

    static boolean acik(Context c) {
        return Settings.Global.getInt(c.getContentResolver(), AYAR, 0) == 1;
    }

    private static boolean wifiVar(Context c) {
        ConnectivityManager cm = c.getSystemService(ConnectivityManager.class);
        NetworkCapabilities n = cm.getNetworkCapabilities(cm.getActiveNetwork());
        return n != null && n.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);
    }

    /** @return iş bitti mi (açık, istenmiyor ya da yetki yok); false ise sonra tekrar denenmeli. */
    static boolean ac(Context c) {
        if (!istekli(c) || !yetkili(c) || acik(c)) return true;
        if (!wifiVar(c)) return false;
        try {
            // Ağ daha önce "her zaman izin ver" ile onaylandıysa Android sormadan açar.
            Settings.Global.putInt(c.getContentResolver(), AYAR, 1);
        } catch (RuntimeException e) {
            Log.w(ETIKET, "Kablosuz hata ayiklama acilamadi", e);
        }
        return acik(c);
    }
}
