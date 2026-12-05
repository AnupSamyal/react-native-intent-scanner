package com.intentscanner;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

public class IntentScannerReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent != null ? intent.getAction() : null;
        if (!IntentScannerModule.dispatchIntent(intent)) {
            Log.w(IntentScannerModule.TAG, "manifest receiver dropped action=" + action + " module=null");
            return;
        }
        Log.d(IntentScannerModule.TAG, "manifest receiver forwarded action=" + action);
    }
}
