package com.telefonum.yardimci;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;

/** Açılıştan sonra Wi-Fi bağlanınca çalışır; ayar tutmazsa artan aralıklarla yeniden dener. */
public final class AdbIsi extends JobService {
    private static final int KIMLIK = 1;
    private final Handler handler = new Handler(Looper.getMainLooper());

    static void planla(Context c) {
        c.getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(KIMLIK, new ComponentName(c, AdbIsi.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setBackoffCriteria(15_000, JobInfo.BACKOFF_POLICY_LINEAR)
                .build());
    }

    @Override
    public boolean onStartJob(JobParameters p) {
        Adb.ac(this);
        // Android, güvenilmeyen ağda ayarı hemen geri kapatır; sonucu biraz sonra okuyoruz.
        handler.postDelayed(() -> jobFinished(p, !Adb.ac(this)), 3000);
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters p) {
        handler.removeCallbacksAndMessages(null);
        return true;
    }
}
