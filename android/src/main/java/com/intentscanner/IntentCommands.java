package com.intentscanner;

import android.content.Intent;
import android.os.Bundle;

import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.ReadableMapKeySetIterator;
import com.facebook.react.bridge.ReadableType;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

final class IntentCommands {

    static final String PACKAGE_NAME_TOKEN = "{packageName}";

    private IntentCommands() {
    }

    static List<Intent> fromConfig(ReadableMap config, String key, String packageName) {
        List<Intent> out = new ArrayList<Intent>();
        if (config == null || !config.hasKey(key) || config.isNull(key)) {
            return Collections.unmodifiableList(out);
        }
        ReadableType type = config.getType(key);
        if (type == ReadableType.Map) {
            Intent intent = toIntent(config.getMap(key), packageName);
            if (intent != null) {
                out.add(intent);
            }
        } else if (type == ReadableType.Array) {
            ReadableArray array = config.getArray(key);
            for (int i = 0; i < array.size(); i++) {
                if (array.getType(i) != ReadableType.Map) {
                    continue;
                }
                Intent intent = toIntent(array.getMap(i), packageName);
                if (intent != null) {
                    out.add(intent);
                }
            }
        }
        return Collections.unmodifiableList(out);
    }

    static String resolve(String value, String packageName) {
        if (value == null || packageName == null || !value.contains(PACKAGE_NAME_TOKEN)) {
            return value;
        }
        return value.replace(PACKAGE_NAME_TOKEN, packageName);
    }

    private static Intent toIntent(ReadableMap command, String packageName) {
        if (command == null || !command.hasKey("action") || command.getType("action") != ReadableType.String) {
            return null;
        }
        String action = resolve(command.getString("action"), packageName);
        if (action == null || action.isEmpty()) {
            return null;
        }
        Intent intent = new Intent(action);
        if (command.hasKey("extras") && command.getType("extras") == ReadableType.Map) {
            intent.putExtras(toBundle(command.getMap("extras"), packageName));
        }
        if (command.hasKey("bundleExtras") && command.getType("bundleExtras") == ReadableType.Map) {
            ReadableMap bundles = command.getMap("bundleExtras");
            ReadableMapKeySetIterator it = bundles.keySetIterator();
            while (it.hasNextKey()) {
                String key = it.nextKey();
                if (bundles.getType(key) == ReadableType.Map) {
                    intent.putExtra(key, toBundle(bundles.getMap(key), packageName));
                }
            }
        }
        return intent;
    }

    static Bundle toBundle(ReadableMap map, String packageName) {
        Bundle bundle = new Bundle();
        if (map == null) {
            return bundle;
        }
        ReadableMapKeySetIterator it = map.keySetIterator();
        while (it.hasNextKey()) {
            String key = it.nextKey();
            ReadableType type = map.getType(key);
            if (type == ReadableType.String) {
                bundle.putString(key, resolve(map.getString(key), packageName));
            } else if (type == ReadableType.Boolean) {
                bundle.putBoolean(key, map.getBoolean(key));
            } else if (type == ReadableType.Number) {
                double value = map.getDouble(key);
                if (value == (int) value) {
                    bundle.putInt(key, (int) value);
                } else {
                    bundle.putDouble(key, value);
                }
            } else if (type == ReadableType.Map) {
                bundle.putBundle(key, toBundle(map.getMap(key), packageName));
            } else if (type == ReadableType.Array) {
                putArray(bundle, key, map.getArray(key), packageName);
            }
        }
        return bundle;
    }

    private static void putArray(Bundle bundle, String key, ReadableArray array, String packageName) {
        int size = array.size();
        if (size == 0) {
            bundle.putStringArray(key, new String[0]);
            return;
        }
        ReadableType first = array.getType(0);
        if (first == ReadableType.Map) {
            List<Bundle> items = new ArrayList<Bundle>();
            for (int i = 0; i < size; i++) {
                if (array.getType(i) == ReadableType.Map) {
                    items.add(toBundle(array.getMap(i), packageName));
                }
            }
            bundle.putParcelableArray(key, items.toArray(new Bundle[0]));
        } else if (first == ReadableType.String) {
            List<String> items = new ArrayList<String>();
            for (int i = 0; i < size; i++) {
                if (array.getType(i) == ReadableType.String) {
                    items.add(resolve(array.getString(i), packageName));
                }
            }
            bundle.putStringArray(key, items.toArray(new String[0]));
        } else if (first == ReadableType.Number) {
            int[] items = new int[size];
            for (int i = 0; i < size; i++) {
                items[i] = array.getType(i) == ReadableType.Number ? (int) array.getDouble(i) : 0;
            }
            bundle.putIntArray(key, items);
        } else if (first == ReadableType.Boolean) {
            boolean[] items = new boolean[size];
            for (int i = 0; i < size; i++) {
                items[i] = array.getType(i) == ReadableType.Boolean && array.getBoolean(i);
            }
            bundle.putBooleanArray(key, items);
        }
    }

    static String describe(List<Intent> intents) {
        if (intents.isEmpty()) {
            return "none";
        }
        List<String> actions = new ArrayList<String>();
        for (int i = 0; i < intents.size(); i++) {
            actions.add(intents.get(i).getAction());
        }
        return actions.toString();
    }
}
