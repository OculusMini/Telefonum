package com.telefonum.yardimci;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public final class AcilisAlici extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        AdbIsi.planla(c);
    }
}
