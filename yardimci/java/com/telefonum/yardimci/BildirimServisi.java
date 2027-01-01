package com.telefonum.yardimci;

import android.app.Notification;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.LocalServerSocket;
import android.net.LocalSocket;
import android.os.Bundle;
import android.os.Process;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

/** Yeni bildirimleri, yalnızca adb'nin bağlanabildiği yerel bir sokete satır satır JSON olarak yazar. */
public final class BildirimServisi extends NotificationListenerService {
    static final String SOKET = "telefonum_yardimci";

    private volatile LocalServerSocket sunucu;
    /** Bağlı bilgisayarın kuyruğu; kimse bağlı değilse null ve bildirimler hiçbir yerde tutulmaz. */
    private volatile LinkedBlockingQueue<String> kuyruk;
    private ConnectivityManager.NetworkCallback ag;

    @Override
    public void onListenerConnected() {
        if (sunucu == null) {
            try {
                LocalServerSocket s = new LocalServerSocket(SOKET);
                sunucu = s;
                new Thread(() -> dinle(s), "telefonum-soket").start();
            } catch (IOException e) {
                Log.e(Adb.ETIKET, "Soket acilamadi", e);
            }
        }
        if (ag == null) {
            ag = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network n) {
                    AdbIsi.planla(BildirimServisi.this);
                }
            };
            getSystemService(ConnectivityManager.class).registerNetworkCallback(
                    new NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(), ag);
        }
    }

    @Override
    public void onDestroy() {
        LocalServerSocket s = sunucu;
        sunucu = null;
        if (s != null) {
            try {
                // close() bekleyen accept()'i uyandırmaz; önce kendimiz bağlanıyoruz.
                try (LocalSocket uyandir = new LocalSocket()) {
                    uyandir.connect(s.getLocalSocketAddress());
                }
                s.close();
            } catch (IOException ignored) {
            }
        }
        if (ag != null) getSystemService(ConnectivityManager.class).unregisterNetworkCallback(ag);
        super.onDestroy();
    }

    private void dinle(LocalServerSocket s) {
        while (sunucu == s) {
            try {
                LocalSocket istemci = s.accept();
                int uid = istemci.getPeerCredentials().getUid();
                // Telefondaki başka uygulamalar bildirimleri okuyamasın: yalnızca adb (shell) ve root.
                if (uid != Process.SHELL_UID && uid != 0) {
                    istemci.close();
                    continue;
                }
                new Thread(() -> yaz(istemci), "telefonum-istemci").start();
            } catch (IOException e) {
                if (sunucu == s) Log.w(Adb.ETIKET, "Baglanti alinamadi", e);
            }
        }
    }

    private void yaz(LocalSocket istemci) {
        LinkedBlockingQueue<String> q = new LinkedBlockingQueue<>(100);
        kuyruk = q;
        try (LocalSocket s = istemci) {
            s.getOutputStream().write("{\"merhaba\":1}\n".getBytes(StandardCharsets.UTF_8));
            while (kuyruk == q && sunucu != null) {
                String satir = q.poll(20, TimeUnit.SECONDS);
                // Boş satır, kopan bağlantıyı iki tarafın da fark etmesini sağlar.
                s.getOutputStream().write(((satir == null ? "" : satir) + "\n").getBytes(StandardCharsets.UTF_8));
            }
        } catch (IOException | InterruptedException ignored) {
        } finally {
            if (kuyruk == q) kuyruk = null;
        }
    }

    @Override
    public void onNotificationPosted(StatusBarNotification b) {
        LinkedBlockingQueue<String> q = kuyruk;
        if (q == null || getPackageName().equals(b.getPackageName()) || b.isOngoing()) return;
        Notification n = b.getNotification();
        if ((n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
        Bundle ek = n.extras;
        if (ek.containsKey(Notification.EXTRA_PROGRESS_MAX) && ek.getInt(Notification.EXTRA_PROGRESS_MAX) > 0) return;
        Ranking sira = new Ranking();
        if (getCurrentRanking().getRanking(b.getKey(), sira) && sira.getImportance() < android.app.NotificationManager.IMPORTANCE_DEFAULT) return;
        String baslik = metin(ek.getCharSequence(Notification.EXTRA_TITLE));
        String yazi = metin(ek.getCharSequence(Notification.EXTRA_TEXT));
        if (baslik.isEmpty() && yazi.isEmpty()) return;
        try {
            q.offer(new JSONObject().put("anahtar", b.getKey()).put("paket", b.getPackageName()).put("uygulama", ad(b.getPackageName()))
                    .put("baslik", baslik).put("yazi", yazi).toString());
        } catch (JSONException ignored) {
        }
    }

    private static String metin(CharSequence s) {
        if (s == null) return "";
        String t = s.toString();
        return t.length() > 500 ? t.substring(0, 500) : t;
    }

    private String ad(String paket) {
        PackageManager pm = getPackageManager();
        try {
            return pm.getApplicationLabel(pm.getApplicationInfo(paket, 0)).toString();
        } catch (PackageManager.NameNotFoundException e) {
            return paket;
        }
    }
}
