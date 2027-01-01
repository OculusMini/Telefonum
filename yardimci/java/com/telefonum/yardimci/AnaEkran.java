package com.telefonum.yardimci;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.Switch;
import android.widget.TextView;

/** Yardımcının ne yaptığını gösteren ve kapatılmasını sağlayan tek ekran. */
public final class AnaEkran extends Activity {
    private TextView durum;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        int p = (int) (24 * getResources().getDisplayMetrics().density);
        LinearLayout kok = new LinearLayout(this);
        kok.setOrientation(LinearLayout.VERTICAL);
        kok.setPadding(p, p, p, p);

        TextView aciklama = new TextView(this);
        aciklama.setTextSize(16);
        aciklama.setText("Bu uygulama bilgisayardaki Telefonum için çalışır: yeni bildirimleri bilgisayara iletir ve telefon yeniden başlayınca kablosuz hata ayıklamayı açar. İnternete erişemez.");
        kok.addView(aciklama);

        Switch ac = new Switch(this);
        ac.setText("Kablosuz hata ayıklamayı açık tut");
        ac.setTextSize(16);
        ac.setPadding(0, p, 0, p);
        ac.setChecked(Adb.istekli(this));
        ac.setOnCheckedChangeListener((v, acik) -> {
            Adb.tercih(this).edit().putBoolean("yenidenAc", acik).apply();
            if (acik) AdbIsi.planla(this);
        });
        kok.addView(ac);

        durum = new TextView(this);
        durum.setTextSize(16);
        kok.addView(durum);

        Button izin = new Button(this);
        izin.setText("Bildirim erişimini yönet");
        izin.setOnClickListener((View v) -> startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)));
        kok.addView(izin);
        setContentView(kok);
    }

    @Override
    protected void onResume() {
        super.onResume();
        String izinliler = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
        boolean bildirim = izinliler != null && izinliler.contains(getPackageName());
        durum.setText("Bildirim erişimi: " + (bildirim ? "var" : "yok")
                + "\nAyar yetkisi: " + (Adb.yetkili(this) ? "var" : "yok, bilgisayardan yeniden kur")
                + "\nKablosuz hata ayıklama: " + (Adb.acik(this) ? "açık" : "kapalı"));
    }
}
