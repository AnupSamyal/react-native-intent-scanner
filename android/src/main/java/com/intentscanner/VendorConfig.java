package com.intentscanner;

import android.content.Intent;

import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.ReadableType;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

final class VendorConfig {

    final String id;
    final String listenCategory;
    final String targetPackage;
    final boolean wedge;
    final List<String> listenActions;
    final List<String> dataExtras;
    final List<String> typeExtras;
    final List<String> byteExtras;
    final List<Intent> setupIntents;
    final List<Intent> claimIntents;
    final List<Intent> releaseIntents;

    private VendorConfig(String id, String listenCategory, String targetPackage, boolean wedge,
            List<String> listenActions, List<String> dataExtras, List<String> typeExtras,
            List<String> byteExtras, List<Intent> setupIntents, List<Intent> claimIntents,
            List<Intent> releaseIntents) {
        this.id = id;
        this.listenCategory = listenCategory;
        this.targetPackage = targetPackage;
        this.wedge = wedge;
        this.listenActions = listenActions;
        this.dataExtras = dataExtras;
        this.typeExtras = typeExtras;
        this.byteExtras = byteExtras;
        this.setupIntents = setupIntents;
        this.claimIntents = claimIntents;
        this.releaseIntents = releaseIntents;
    }

    static VendorConfig defaults() {
        return new VendorConfig(
                "unknown",
                Intent.CATEGORY_DEFAULT,
                null,
                false,
                Collections.singletonList(IntentScannerModule.DEFAULT_SCAN_ACTION),
                Collections.singletonList("data"),
                Collections.<String>emptyList(),
                Collections.singletonList("dataBytes"),
                Collections.<Intent>emptyList(),
                Collections.<Intent>emptyList(),
                Collections.<Intent>emptyList());
    }

    static VendorConfig fromMap(ReadableMap map, String packageName) {
        List<String> actions = stringList(map, "listenActions", packageName);
        if (actions.isEmpty()) {
            actions = Collections.singletonList(IntentScannerModule.DEFAULT_SCAN_ACTION);
        }
        return new VendorConfig(
                stringOr(map, "id", "unknown", packageName),
                stringOr(map, "listenCategory", Intent.CATEGORY_DEFAULT, packageName),
                stringOr(map, "targetPackage", null, packageName),
                booleanOr(map, "wedge", false),
                actions,
                stringList(map, "dataExtras", packageName),
                stringList(map, "typeExtras", packageName),
                stringList(map, "byteExtras", packageName),
                IntentCommands.fromConfig(map, "setup", packageName),
                IntentCommands.fromConfig(map, "claim", packageName),
                IntentCommands.fromConfig(map, "release", packageName));
    }

    private static List<String> stringList(ReadableMap map, String key, String packageName) {
        List<String> out = new ArrayList<String>();
        if (map == null || !map.hasKey(key) || map.getType(key) != ReadableType.Array) {
            return Collections.unmodifiableList(out);
        }
        ReadableArray array = map.getArray(key);
        for (int i = 0; i < array.size(); i++) {
            if (array.getType(i) != ReadableType.String) {
                continue;
            }
            String value = IntentCommands.resolve(array.getString(i), packageName);
            if (value != null && !value.isEmpty()) {
                out.add(value);
            }
        }
        return Collections.unmodifiableList(out);
    }

    private static boolean booleanOr(ReadableMap map, String key, boolean fallback) {
        if (map == null || !map.hasKey(key) || map.getType(key) != ReadableType.Boolean) {
            return fallback;
        }
        return map.getBoolean(key);
    }

    private static String stringOr(ReadableMap map, String key, String fallback, String packageName) {
        if (map == null || !map.hasKey(key) || map.isNull(key) || map.getType(key) != ReadableType.String) {
            return fallback;
        }
        String value = map.getString(key);
        return value != null ? IntentCommands.resolve(value, packageName) : fallback;
    }
}
