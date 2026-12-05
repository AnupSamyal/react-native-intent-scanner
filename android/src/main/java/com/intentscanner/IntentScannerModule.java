package com.intentscanner;

import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.common.LifecycleState;
import com.facebook.react.modules.core.DeviceEventManagerModule;

import java.nio.charset.Charset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class IntentScannerModule extends ReactContextBaseJavaModule implements LifecycleEventListener {

    static final String NAME = "RNIntentScanner";
    static final String TAG = "RNIntentScanner";
    static final String EVENT_SCAN = "RNIntentScannerScan";
    static final String DEFAULT_SCAN_ACTION = "com.intentscanner.SCAN";

    private static final String CHANNEL_MANIFEST = "manifest";
    private static final String CHANNEL_DYNAMIC = "dynamic";
    private static final String CHANNEL_WEDGE = "wedge";
    private static final int RECEIVER_EXPORTED = 0x2;
    private static final long ECHO_WINDOW_MS = 400;

    private static volatile IntentScannerModule instance;

    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            handleBroadcast(intent, CHANNEL_DYNAMIC);
        }
    };

    private boolean receiverRegistered = false;
    private volatile boolean listening = false;
    private boolean destroyed = false;
    private String lastEmitData;
    private String lastEmitChannel;
    private long lastEmitAt;
    private volatile VendorConfig config = VendorConfig.defaults();
    private volatile boolean configured = false;

    public IntentScannerModule(ReactApplicationContext reactContext) {
        super(reactContext);
        instance = this;
        reactContext.addLifecycleEventListener(this);
    }

    static boolean dispatchIntent(Intent intent) {
        IntentScannerModule module = instance;
        if (module == null) {
            return false;
        }
        module.handleBroadcast(intent, CHANNEL_MANIFEST);
        return true;
    }

    @Override
    public String getName() {
        return NAME;
    }

    @Override
    public Map<String, Object> getConstants() {
        Map<String, Object> constants = new HashMap<>();
        constants.put("manufacturer", safe(Build.MANUFACTURER));
        constants.put("brand", safe(Build.BRAND));
        constants.put("model", safe(Build.MODEL));
        constants.put("scanEvent", EVENT_SCAN);
        constants.put("defaultScanAction", DEFAULT_SCAN_ACTION);
        return constants;
    }

    @ReactMethod
    public void getDeviceInfo(Promise promise) {
        WritableMap info = Arguments.createMap();
        info.putString("manufacturer", safe(Build.MANUFACTURER));
        info.putString("brand", safe(Build.BRAND));
        info.putString("model", safe(Build.MODEL));
        info.putInt("sdkInt", Build.VERSION.SDK_INT);
        info.putString("packageName", getReactApplicationContext().getPackageName());
        promise.resolve(info);
    }

    @ReactMethod
    public void hasPackages(ReadableArray packages, Promise promise) {
        WritableArray result = Arguments.createArray();
        PackageManager pm = getReactApplicationContext().getPackageManager();
        int size = packages != null ? packages.size() : 0;
        for (int i = 0; i < size; i++) {
            String packageName = packages.getString(i);
            boolean installed = false;
            if (packageName != null && !packageName.isEmpty()) {
                try {
                    pm.getPackageInfo(packageName, 0);
                    installed = true;
                } catch (PackageManager.NameNotFoundException ignored) {
                    installed = false;
                }
            }
            result.pushBoolean(installed);
        }
        promise.resolve(result);
    }

    @ReactMethod
    public void applyConfig(ReadableMap map, Promise promise) {
        try {
            if (map == null) {
                promise.reject("APPLY_FAILED", "config is null");
                return;
            }
            VendorConfig next = VendorConfig.fromMap(map, getReactApplicationContext().getPackageName());
            synchronized (this) {
                config = next;
                configured = true;
                Log.i(TAG, "applyConfig vendor=" + next.id
                        + " actions=" + next.listenActions
                        + " category=" + next.listenCategory
                        + " targetPackage=" + next.targetPackage
                        + " setup=" + IntentCommands.describe(next.setupIntents)
                        + " claim=" + IntentCommands.describe(next.claimIntents)
                        + " release=" + IntentCommands.describe(next.releaseIntents));
                sendCommands(next.setupIntents, next.targetPackage, "setup");
                if (listening) {
                    unregisterReceiverIfNeeded();
                    registerReceiverIfNeeded();
                    sendCommands(next.claimIntents, next.targetPackage, "claim");
                } else if (!destroyed && getReactApplicationContext().getLifecycleState() == LifecycleState.RESUMED) {
                    activate();
                }
            }
            promise.resolve(true);
        } catch (Exception e) {
            synchronized (this) {
                listening = false;
                safeUnregister();
            }
            Log.e(TAG, "applyConfig failed", e);
            promise.reject("APPLY_FAILED", e.getMessage(), e);
        }
    }

    @ReactMethod
    public void getStatus(Promise promise) {
        WritableMap status = Arguments.createMap();
        status.putBoolean("configured", configured);
        status.putBoolean("wedge", configured && config.wedge);
        promise.resolve(status);
    }

    @ReactMethod
    public void emitWedgeScan(String data) {
        if (data == null) {
            return;
        }
        String trimmed = data.replaceAll("[\\r\\n\\t]+", "").trim();
        if (trimmed.isEmpty()) {
            return;
        }
        WritableMap map = Arguments.createMap();
        map.putString("data", trimmed);
        map.putString("source", config.id);
        emitScan(map, CHANNEL_WEDGE, false);
    }

    @ReactMethod
    public void addListener(String eventName) {
    }

    @ReactMethod
    public void removeListeners(double count) {
    }

    @Override
    public void onHostResume() {
        synchronized (this) {
            if (!configured || listening || destroyed) {
                return;
            }
            try {
                activate();
                Log.i(TAG, "onHostResume claimed");
            } catch (Exception e) {
                listening = false;
                safeUnregister();
                Log.e(TAG, "onHostResume reclaim failed", e);
            }
        }
    }

    @Override
    public void onHostPause() {
        synchronized (this) {
            if (!listening) {
                return;
            }
            deactivate();
            Log.i(TAG, "onHostPause released");
        }
    }

    @Override
    public void onHostDestroy() {
        synchronized (this) {
            deactivate();
        }
    }

    public void invalidate() {
        cleanup();
    }

    public void onCatalystInstanceDestroy() {
        cleanup();
    }

    private void cleanup() {
        synchronized (this) {
            if (destroyed) {
                return;
            }
            destroyed = true;
            deactivate();
        }
        getReactApplicationContext().removeLifecycleEventListener(this);
        if (instance == this) {
            instance = null;
        }
    }

    private void activate() {
        listening = true;
        registerReceiverIfNeeded();
        VendorConfig current = config;
        sendCommands(current.claimIntents, current.targetPackage, "claim");
    }

    private void deactivate() {
        boolean wasListening = listening;
        listening = false;
        if (wasListening) {
            VendorConfig current = config;
            try {
                sendCommands(current.releaseIntents, current.targetPackage, "release");
            } catch (Exception e) {
                Log.w(TAG, "release failed", e);
            }
        }
        safeUnregister();
    }

    private void sendCommands(List<Intent> intents, String targetPackage, String step) {
        if (intents.isEmpty()) {
            return;
        }
        for (int i = 0; i < intents.size(); i++) {
            Intent intent = new Intent(intents.get(i));
            Log.i(TAG, step + " action=" + intent.getAction() + " extras=" + extraKeys(intent));
            sendConfiguredBroadcast(intent, targetPackage);
        }
    }

    private void sendConfiguredBroadcast(Intent intent, String targetPackage) {
        intent.addFlags(Intent.FLAG_INCLUDE_STOPPED_PACKAGES);
        ReactApplicationContext context = getReactApplicationContext();

        if (targetPackage != null && !targetPackage.isEmpty()) {
            Intent packaged = new Intent(intent);
            packaged.setPackage(targetPackage);
            context.sendBroadcast(packaged);
            return;
        }

        Intent queryIntent = new Intent(intent);
        queryIntent.setPackage(null);
        queryIntent.setComponent(null);
        List<ResolveInfo> matches = context.getPackageManager().queryBroadcastReceivers(queryIntent, 0);
        int sent = 0;
        if (matches != null) {
            for (int i = 0; i < matches.size(); i++) {
                ResolveInfo resolveInfo = matches.get(i);
                if (resolveInfo.activityInfo == null) {
                    continue;
                }
                Intent explicit = new Intent(intent);
                explicit.setPackage(null);
                explicit.setComponent(new ComponentName(
                        resolveInfo.activityInfo.applicationInfo.packageName,
                        resolveInfo.activityInfo.name));
                context.sendBroadcast(explicit);
                sent++;
            }
        }
        if (sent == 0) {
            context.sendBroadcast(intent);
        }
    }

    private void registerReceiverIfNeeded() {
        if (receiverRegistered) {
            return;
        }
        VendorConfig current = config;
        IntentFilter filter = new IntentFilter();
        for (int i = 0; i < current.listenActions.size(); i++) {
            filter.addAction(current.listenActions.get(i));
        }
        if (current.listenCategory != null && !current.listenCategory.isEmpty()) {
            filter.addCategory(current.listenCategory);
        }
        registerExportedReceiver(getReactApplicationContext(), receiver, filter);
        receiverRegistered = true;
        Log.i(TAG, "registerReceiver actions=" + current.listenActions + " category=" + current.listenCategory);
    }

    private void unregisterReceiverIfNeeded() {
        if (!receiverRegistered) {
            return;
        }
        receiverRegistered = false;
        getReactApplicationContext().unregisterReceiver(receiver);
        Log.i(TAG, "unregisterReceiver");
    }

    private void safeUnregister() {
        try {
            unregisterReceiverIfNeeded();
        } catch (Exception e) {
            receiverRegistered = false;
            Log.w(TAG, "unregisterReceiver failed", e);
        }
    }

    private static void registerExportedReceiver(Context context, BroadcastReceiver receiver, IntentFilter filter) {
        if (Build.VERSION.SDK_INT >= 33) {
            try {
                Context.class
                        .getMethod("registerReceiver", BroadcastReceiver.class, IntentFilter.class, int.class)
                        .invoke(context, receiver, filter, RECEIVER_EXPORTED);
                return;
            } catch (Exception e) {
                Log.w(TAG, "exported registerReceiver failed, falling back", e);
            }
        }
        context.registerReceiver(receiver, filter);
    }

    private void handleBroadcast(Intent intent, String receiverChannel) {
        if (intent == null || !listening) {
            return;
        }
        String action = intent.getAction();
        VendorConfig current = config;
        WritableMap scan = parseScanIntent(intent, current);
        if (scan != null) {
            emitScan(scan, receiverChannel + ":" + action, true);
        } else if (action != null && current.listenActions.contains(action)) {
            Log.w(TAG, "scan intent had no barcode extra action=" + action + " extras=" + extraKeys(intent));
        }
    }

    private static WritableMap parseScanIntent(Intent intent, VendorConfig current) {
        String data = firstExtraAsString(intent, current.dataExtras);
        if (data == null) {
            data = firstBytesAsString(intent, current.byteExtras);
        }
        if (data == null) {
            return null;
        }
        WritableMap map = Arguments.createMap();
        map.putString("data", data);
        String type = firstExtraAsString(intent, current.typeExtras);
        if (type != null) {
            map.putString("type", type);
        }
        map.putString("source", current.id);
        return map;
    }

    private static String firstExtraAsString(Intent intent, List<String> keys) {
        for (int i = 0; i < keys.size(); i++) {
            String value = extraAsString(intent, keys.get(i));
            if (value != null) {
                return value;
            }
        }
        return null;
    }

    private static String firstBytesAsString(Intent intent, List<String> keys) {
        for (int i = 0; i < keys.size(); i++) {
            String value = bytesExtraAsString(intent, keys.get(i));
            if (value != null) {
                return value;
            }
        }
        return null;
    }

    private static String extraAsString(Intent intent, String key) {
        Bundle extras = intent.getExtras();
        if (extras == null || key == null || !extras.containsKey(key)) {
            return null;
        }
        Object value = extras.get(key);
        if (value instanceof CharSequence) {
            String text = value.toString();
            return text.isEmpty() ? null : text;
        }
        if (value instanceof Number) {
            return String.valueOf(value);
        }
        return null;
    }

    private static String bytesExtraAsString(Intent intent, String key) {
        Bundle extras = intent.getExtras();
        if (extras == null || key == null) {
            return null;
        }
        Object value = extras.get(key);
        if (!(value instanceof byte[])) {
            return null;
        }
        byte[] bytes = (byte[]) value;
        if (bytes.length == 0) {
            return null;
        }
        String charsetName = intent.getStringExtra("charset");
        if (charsetName != null && !charsetName.isEmpty()) {
            try {
                return new String(bytes, Charset.forName(charsetName));
            } catch (Exception ignored) {
                return new String(bytes);
            }
        }
        return new String(bytes);
    }

    private static String extraKeys(Intent intent) {
        Bundle extras = intent.getExtras();
        return extras == null ? "(none)" : extras.keySet().toString();
    }

    private synchronized void emitScan(WritableMap payload, String channel, boolean dedupe) {
        String data = payload.getString("data");
        long now = SystemClock.uptimeMillis();
        if (dedupe
                && data != null
                && data.equals(lastEmitData)
                && lastEmitChannel != null
                && !channel.equals(lastEmitChannel)
                && now - lastEmitAt < ECHO_WINDOW_MS) {
            return;
        }
        lastEmitData = data;
        lastEmitChannel = channel;
        lastEmitAt = now;
        try {
            getReactApplicationContext()
                    .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
                    .emit(EVENT_SCAN, payload);
        } catch (Exception e) {
            Log.w(TAG, "emit scan failed channel=" + channel, e);
        }
    }

    private static String safe(String value) {
        return value != null ? value : "";
    }
}
