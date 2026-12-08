# react-native-intent-scanner

A barcode scanner library for React Native on Android. It works with the built-in scanners on Zebra, Honeywell, Urovo, Datalogic, Newland, Unitech, M3 Mobile, Seuic, Chainway and iData devices.

> **Android only.** There is no iOS implementation. On iOS the library does nothing and does not crash: `initIntentScanner` returns `hasScanner: false`, `getScannerStatus` returns `configured: false`, and scan listeners never fire.

It receives scans from the vendor's own scanner service through Android broadcasts (intents), so no vendor SDK is bundled. Everything vendor-specific (how to detect the device, what to listen to, which settings to send) is in JSON, so a new device model needs a JSON entry, not a new release.

Supports React Native 0.63 up to the latest release, on both the old architecture and the New Architecture (bridgeless) through the legacy module interop. Android only.

## Install

```sh
yarn add react-native-intent-scanner
```

Autolinking handles the Android setup. The native module is `RNIntentScanner` and the Java package is `com.intentscanner`.

The library manifest registers an exported receiver for `com.intentscanner.SCAN`. If your devices are already set up to send a different action, add it in the app manifest. The manifest merger will combine it with the library's filter:

```xml
<manifest xmlns:tools="http://schemas.android.com/tools">
  <application>
    <receiver
        android:name="com.intentscanner.IntentScannerReceiver"
        android:exported="true"
        tools:node="merge">
        <intent-filter>
            <action android:name="com.yourapp.SCAN" />
            <category android:name="android.intent.category.DEFAULT" />
        </intent-filter>
    </receiver>
  </application>
</manifest>
```

## How it works

1. **App start:** the app calls `initIntentScanner`, optionally with a vendor list it fetched itself.
2. **Detect:** the library matches the device against the vendor list by manufacturer, brand or installed packages. On a phone nothing matches and the library does nothing else.
3. **Configure:** the library sends the vendor's `setup` commands (barcode formats, and on Zebra the app's DataWedge profile).
4. **Foreground:** the library registers its scan receiver and sends the vendor's `claim` commands, which set the output mode chosen by the vendor's `wedge` flag.
5. **Scan:** each scan goes only to the screen that is in focus and uses the scanner.
6. **Background:** the library sends `release` and unregisters the receiver. Screens never claim or release anything themselves.

### No manual setup on the device

Nothing has to be set by hand on the device. The library applies the settings from the vendor JSON and keeps them applied:

| Vendor                                                  | What the library does                                                                                                                                                                         |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Zebra                                                   | Creates a DataWedge profile named after the app and tied to it on the first run (DataWedge 6.4+). It updates the barcode formats at every start and the output mode at every foreground start |
| Honeywell                                               | No profile to create. The barcode formats and the output mode go with every claim                                                                                                             |
| Urovo                                                   | Updates the device's active scanner profile (`Default`)                                                                                                                                       |
| Datalogic, Newland, Unitech, M3, Seuic, Chainway, iData | No profile. The settings are applied to the device directly                                                                                                                                   |

The output mode is sent again on every foreground start. If a user changes it on the device, or the device misses a command, it is set again the next time the app comes to the front. A change to the vendor JSON (formats or `wedge`) takes effect the next time the app starts.

The one exception is M3. Its "Intent Output" switch has no documented broadcast, so it must be on in the ScanEmul profile (see [Output mode](#output-mode)).

## Usage

### 1. Initialize at startup

Fetch the remote vendor list in the app and pass it to `initIntentScanner`. If the fetch fails, call it with no list:

```ts
import { initIntentScanner } from 'react-native-intent-scanner';

try {
    const { data } = await axios.get(SCANNER_VENDORS_URL, { timeout: 30000 });
    const result = await initIntentScanner(data);
} catch (error) {
    const result = await initIntentScanner();
}
```

`result` is `{ hasScanner, vendor, matchedBy }`, for example `{ hasScanner: true, vendor: 'honeywell', matchedBy: 'device' }` on a PDA and `{ hasScanner: false, vendor: null, matchedBy: null }` on a phone.

The library does not fetch anything. It merges the vendors it is given into its predefined vendors by key:

- Same key in both: the remote entry replaces the predefined one in its place.
- A key only in the predefined vendors: kept.
- A key only in the remote vendors: appended.
- Invalid remote entries are skipped with a warning.

```
predefined : { a, b, c }
remote     : { b*, e, f, g }
result     : { a, b*, c, e, f, g }
```

The scanner is never claimed before `initIntentScanner` is called, so the first scan always uses the merged list. Before init, no receiver is registered and `getScannerStatus()` returns `configured: false`, so scans before init are not delivered. There is no timeout in the library, so the app must call `initIntentScanner` on both the success and the failure path, and should set a timeout on its own request. Calling it again merges the new list and re-applies the config.

### 2. Scan from a screen

```ts
import { useIntentScanner } from 'react-native-intent-scanner';

const isFocused = useIsFocused();
useIntentScanner((scan) => {
    setBarcode(scan.data);
}, isFocused);
```

Each scan goes only to the most recently activated handler. Handlers that are not active get nothing, and a scan with no active handler is dropped.

#### Focus

The library does not track navigation focus. It only knows which handler was activated last, so the app must pass a focus flag as `active`. Without it, scans go to the wrong screen in two cases:

- **Focused screen has no scanner:** with a stack A → B → C → D, where C uses the scanner and D does not, C stays mounted and active while D is shown, so C receives the scan.
- **Tabs and drawers:** screens are not unmounted when switching, so the tab that mounted last receives every scan, whichever tab is shown.

To avoid passing the flag on every screen, define one wrapper in the app and use it everywhere:

```ts
import { useIsFocused } from '@react-navigation/native';
import { TScanResult, useIntentScanner } from 'react-native-intent-scanner';

export const useScreenScanner = (onScan: (scan: TScanResult) => void, enabled: boolean = true) =>
    useIntentScanner(onScan, useIsFocused() && enabled);
```

```ts
useScreenScanner(onScan);
useScreenScanner(onScan, !modalVisible);
```

The second form is only for the modal case below where scans must be blocked.

#### Cases

With a stack A → B → C → D and D focused:

| Case                               | Scan goes to                    |
| ---------------------------------- | ------------------------------- |
| D uses the scanner                 | D only                          |
| D does not use the scanner         | Nobody, the scan is dropped     |
| D is closed and C uses the scanner | C only                          |
| App in the background              | Nobody, the scanner is released |

A React Native `Modal` does not blur the screen below it. With D using the scanner and a modal open on D:

| Modal                               | `enabled` on D  | Scan goes to                             |
| ----------------------------------- | --------------- | ---------------------------------------- |
| Uses the scanner                    | Not needed      | The modal; D again once the modal closes |
| No scanner, D should keep scanning  | Not needed      | D                                        |
| No scanner, scans should be blocked | `!modalVisible` | Nobody                                   |

### 3. Keyboard wedge mode (optional)

By default (`wedge: false`), scans arrive through `onScan` and nothing is typed into inputs. If a vendor entry sets `wedge: true`, the device types each scan instead. `getScannerStatus()` then returns `wedge: true`. The app should render a hidden input and pass its text to `emitWedgeScan`, which delivers it to the same handlers as an intent scan. See [Output mode](#output-mode).

### Lower-level API

| Export                | Purpose                                                                                                                                                             |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `addScanHandler(fn)`  | Same delivery as the hook, outside React. Returns a remove function.                                                                                                |
| `addScanListener(fn)` | Raw subscription that receives every scan, regardless of the active handler. Returns an unsubscribe function.                                                       |
| `getScannerStatus()`  | `{ configured, wedge }`. `configured` is `true` once `initIntentScanner` has matched a vendor and applied its config; `wedge` is the matched vendor's `wedge` flag. |
| `getActiveVendors()`  | The vendors currently used for matching: predefined merged with the latest remote list.                                                                             |
| `emitWedgeScan(data)` | Feed keyboard-wedge input into the same scan event.                                                                                                                 |
| `getDeviceInfo()`     | Returns `manufacturer`, `brand`, `model`, `sdkInt` and `packageName`.                                                                                               |

## Scanner detection

Android has no standard flag for a built-in barcode scanner, so detection is driven entirely by the vendor list, with no vendor-specific code:

1. `Build.MANUFACTURER` or `Build.BRAND` contains one of a vendor's `match.manufacturerContains` / `match.brandContains` values, or
2. one of a vendor's `match.packages` is installed.

A match means `hasScanner: true`. No match means `hasScanner: false`, and the library then claims nothing and registers no receiver. A new PDA model is supported by adding an entry to the remote list.

## Supported vendors

The predefined vendors are in [src/predefined-vendors.json](src/predefined-vendors.json). Their values come from vendor documentation. Honeywell (EDA52) and Urovo (DT50) were also checked on devices; the other vendors have not been tested on a device yet.

| Vendor    | Scan intent                                                                                  | `setup` (once)                                                                                             |
| --------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Zebra     | Own action, `com.symbol.datawedge.data_string`                                               | Creates a DataWedge profile tied to the app and enables the symbologies (DataWedge 6.4+)                   |
| Honeywell | Own action, `data`                                                                           | None. Symbologies and output go in the claim's `EXTRA_PROPERTIES`; `release` uses `ACTION_RELEASE_SCANNER` |
| Urovo     | `android.intent.ACTION_DECODE_DATA`, `barcode_string`                                        | Enables the symbologies (device-wide)                                                                      |
| Datalogic | `com.datalogic.decodewedge.decode_action`, `com.datalogic.decode.intentwedge.barcode_string` | Enables the symbologies (Datalogic SDK 1.32+ on the device)                                                |
| M3 Mobile | `com.android.server.scannerservice.broadcast`, `m3scannerdata`                               | None                                                                                                       |
| Seuic     | `com.android.server.scannerservice.broadcast`, `scannerdata`                                 | None                                                                                                       |
| Newland   | `nlscan.action.SCANNER_RESULT`, `SCAN_BARCODE1`                                              | Enables the symbologies                                                                                    |
| Unitech   | `unitech.scanservice.data`, `text`                                                           | None                                                                                                       |
| Chainway  | `com.scanner.broadcast`, `data`                                                              | None. Output commands are sent to `com.rscja.scanner`                                                      |
| iData     | `android.intent.action.SCANRESULT`, `value`                                                  | None                                                                                                       |

## Output mode

A built-in scanner can hand a scan to the app in three ways:

| Mode                           | What the device does                                                    | Used by the library                    |
| ------------------------------ | ----------------------------------------------------------------------- | -------------------------------------- |
| **Intent**                     | Sends the barcode in a broadcast intent. Nothing is typed on screen     | Yes, when `wedge` is `false` (default) |
| **Keystroke** (keyboard wedge) | Types the barcode into the focused input, as if it came from a keyboard | Yes, when `wedge` is `true`            |
| **Keystroke and intent**       | Does both, so one scan arrives twice                                    | Never                                  |

- **Intent:** the library receives the scan and passes it to the focused screen's `onScan`. Text inputs are never touched, so the app decides what to do with every scan. Use this for apps built around scan handlers.
- **Keystroke:** the scan behaves like typed text, so it only works where an input has focus. The app has to render a hidden input and pass its text to `emitWedgeScan`. Use it only for a device that cannot send intents.

Every predefined vendor has an `intent` mode and a `wedge` mode. The vendor's `wedge` flag picks one, and its commands are sent on every foreground start.

| `wedge`           | Device output            | How the app gets the scan                                       |
| ----------------- | ------------------------ | --------------------------------------------------------------- |
| `false` (default) | Intent on, keystroke off | `onScan`; nothing is typed into the focused input               |
| `true`            | Keystroke on, intent off | The device types the scan; the app passes it to `emitWedgeScan` |

The combined "keystroke and intent" output is never used, because one scan would then reach the app twice: typed into the focused input and delivered to `onScan`.

| Vendor    | Key                                                                                                                  | Intent mode                                     | Wedge mode               |
| --------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------ |
| Zebra     | `intent_output_enabled` (INTENT plug-in)                                                                             | `"true"`                                        | `"false"`                |
| Zebra     | `keystroke_output_enabled` (KEYSTROKE plug-in)                                                                       | `"false"`                                       | `"true"`                 |
| Honeywell | `DPR_DATA_INTENT` (claim `EXTRA_PROPERTIES`)                                                                         | `true`                                          | `false`                  |
| Honeywell | `DPR_WEDGE` (claim `EXTRA_PROPERTIES`)                                                                               | `false`                                         | `true`                   |
| Urovo     | `WEDGE_KEYBOARD_ENABLE` (`keyInt` 70000)                                                                             | `0`                                             | `1`                      |
| Urovo     | `WEDGE_INTENT_ENABLE` (`keyInt` 70002)                                                                               | `1`                                             | `0`                      |
| Urovo     | `WEDGE_INTENT_DELIVERY_MODE` (`keyInt` 199990)                                                                       | `2` (broadcast)                                 | Not sent                 |
| Datalogic | `WEDGE_KEYBOARD_ENABLE`, `WEDGE_INTENT_ENABLE` (`CHANGED_MAP`)                                                       | `false`, `true`                                 | `true`, `false`          |
| Newland   | `EXTRA_SCAN_MODE` (`ACTION_BAR_SCANCFG`)                                                                             | `3` (broadcast)                                 | `2` (keystroke)          |
| Unitech   | `scan2key` (`unitech.scanservice.scan2key_setting`)                                                                  | `false`                                         | `true`                   |
| M3 Mobile | `output_mode_value` (`scannerservice.settingchange`, `setting` = `output_mode`)                                      | `3` (no keyboard; also copies to the clipboard) | `2` (keyboard emulation) |
| Seuic     | `barcode_send_mode` (`com.android.scanner.service_settings`)                                                         | `"BROADCAST"`                                   | `"EMUKEY"`               |
| iData     | `barcode_send_mode` (`com.android.scanner.service_settings`)                                                         | `"BROADCAST"`                                   | `"EMUKEY"`               |
| iData     | `android.intent.action.BARCODEOUTPUT`                                                                                | `1` (broadcast)                                 | `2` (keystroke)          |
| Chainway  | `mode` (`com.rscja.scanner.action.OUTPUT_BARCODE_RFID`; `android.intent.action.OUTPUT_BARCODE_RFID` below Android 9) | `2` (broadcast)                                 | `3` (HID keyboard)       |

On Urovo, the DataWedge settings screen shows these values as "Output Mode": Intent output (keyboard 0, intent 1), Keystroke output (1, 0), or Keystroke and Intent output (1, 1). A screen that was already open does not refresh after a change.

On M3, intent mode can only turn keyboard output off. "Intent Output" itself has no documented broadcast and must be on in the ScanEmul profile.

Sources for the output keys:

- **Official vendor docs:** Zebra, Datalogic, Newland, Unitech (Android Programming Manual) and M3 (SDK manual).
- **Urovo:** checked on a DT50 (see below).
- **Seuic:** a Seuic-branded interface document that is not hosted on seuic.com.
- **Chainway:** the broadcast format is read from Chainway's own SDK library. Chainway documents only the SDK call `setOutputMode`.
- **iData:** community projects only; iData publishes no documentation for it.
- **Honeywell:** `DPR_WEDGE` comes from a Data Collection Service property dump. It is not in the public SDK documentation, and its effect when sent with `ACTION_CLAIM_SCANNER` has not yet been checked on a device.

## Barcode formats

Every value below is set in [src/predefined-vendors.json](src/predefined-vendors.json). A remote vendor list can override any of them per vendor.

### Formats

✅ means the library turns the format on. The cell shows the key it sends. Formats not in this table are left at the vendor default.

| Format                   | What it is                                                 | Zebra (`decoder_*`, `"true"`) | Honeywell (`EXTRA_PROPERTIES`, `true`) | Datalogic (`CHANGED_MAP`, `=true`) | Newland (`CODE_ID` + `Enable`, `"1"`) | Urovo (`keyInt`, `valueInt` 1) |
| ------------------------ | ---------------------------------------------------------- | ----------------------------- | -------------------------------------- | ---------------------------------- | ------------------------------------- | ------------------------------ |
| Code 128                 | 1D, letters and digits; most shipping and warehouse labels | ✅ `decoder_code128`          | ✅ `DEC_CODE128_ENABLED`               | ✅ `CODE128_ENABLE`                | ✅ `CODE128`                          | ✅ `1032`                      |
| Code 39                  | 1D, older alphanumeric labels                              | ✅ `decoder_code39`           | ✅ `DEC_CODE39_ENABLED`                | ✅ `CODE39_ENABLE`                 | ✅ `CODE39`                           | ✅ `256`                       |
| Code 93                  | 1D, denser Code 39; off by default on several vendors      | ✅ `decoder_code93`           | ✅ `DEC_CODE93_ENABLED`                | ✅ `CODE93_ENABLE`                 | ✅ `CODE93`                           | ✅ `1024`                      |
| EAN-13                   | 1D, 13-digit retail product code                           | ✅ `decoder_ean13`            | ✅ `DEC_EAN13_ENABLED`                 | ✅ `EAN13_ENABLE`                  | ✅ `EAN13`                            | ✅ `1296`                      |
| EAN-8                    | 1D, 8-digit retail code for small packs                    | ✅ `decoder_ean8`             | ✅ `DEC_EAN8_ENABLED`                  | ✅ `EAN8_ENABLE`                   | ✅ `EAN8`                             | ✅ `1304`                      |
| UPC-A                    | 1D, 12-digit US retail code                                | ✅ `decoder_upca`             | ✅ `DEC_UPCA_ENABLE`                   | ✅ `UPCA_ENABLE`                   | ✅ `UPCA`                             | ✅ `1280`                      |
| UPC-E                    | 1D, compressed UPC-A                                       | ✅ `decoder_upce0`            | ✅ `DEC_UPCE0_ENABLED`                 | ✅ `UPCE_ENABLE`                   | ✅ `UPCE`                             | ✅ `1288`                      |
| Interleaved 2 of 5 (ITF) | 1D, digits only; cartons (ITF-14)                          | ✅ `decoder_i2of5`            | ✅ `DEC_I25_ENABLED`                   | ✅ `I25_ENABLE`                    | ✅ `ITF`                              | ✅ `528`                       |
| QR Code                  | 2D, square; URLs and IDs                                   | ✅ `decoder_qrcode`           | ✅ `DEC_QR_ENABLED`                    | ✅ `QRCODE_ENABLE`                 | ✅ `QR`                               | ✅ `2832`                      |
| Data Matrix              | 2D, small square; parts and pharma                         | ✅ `decoder_datamatrix`       | ✅ `DEC_DATAMATRIX_ENABLED`            | ✅ `DATAMATRIX_ENABLE`             | ✅ `DM`                               | ✅ `2816`                      |
| PDF417                   | 2D, stacked rows; IDs and shipping documents               | ✅ `decoder_pdf417`           | ✅ `DEC_PDF417_ENABLED`                | ✅ `PDF417_ENABLE`                 | ✅ `PDF417`                           | ✅ `2560`                      |

### Check digit

The check digit is the last digit of EAN/UPC codes. "Transmit" means it is kept in `scan.data`; without it the value is one digit shorter.

| Check digit | Zebra                                 | Honeywell                           | Datalogic             | Newland (`TrsmtChkChar`, `"1"`) | Urovo     |
| ----------- | ------------------------------------- | ----------------------------------- | --------------------- | ------------------------------- | --------- |
| EAN-13      | Not configurable in DataWedge         | ✅ `DEC_EAN13_CHECK_DIGIT_TRANSMIT` | ✅ `EAN13_SEND_CHECK` | ✅ `EAN13`                      | ✅ `1302` |
| EAN-8       | Not configurable in DataWedge         | ✅ `DEC_EAN8_CHECK_DIGIT_TRANSMIT`  | ✅ `EAN8_SEND_CHECK`  | ✅ `EAN8`                       | ✅ `1305` |
| UPC-A       | ✅ `decoder_upca_report_check_digit`  | ✅ `DEC_UPCA_CHECK_DIGIT_TRANSMIT`  | ✅ `UPCA_SEND_CHECK`  | ✅ `UPCA`                       | ✅ `1282` |
| UPC-E       | ✅ `decoder_upce0_report_check_digit` | ✅ `DEC_UPCE_CHECK_DIGIT_TRANSMIT`  | ✅ `UPCE_SEND_CHECK`  | ✅ `UPCE`                       | ✅ `1289` |

## Vendor JSON reference

The predefined file and the remote file use the same format: one object, keyed by vendor id. Matching follows key order.

```json
{
    "zebra": {
        "match": {
            "manufacturerContains": ["zebra"],
            "brandContains": ["zebra"],
            "packages": ["com.symbol.datawedge"]
        },
        "listenActions": ["com.intentscanner.SCAN"],
        "listenCategory": "android.intent.category.DEFAULT",
        "dataExtras": ["com.symbol.datawedge.data_string"],
        "typeExtras": ["com.symbol.datawedge.label_type"],
        "byteExtras": [],
        "targetPackage": "com.symbol.datawedge",
        "setup": [{ "action": "...", "extras": {} }],
        "release": { "action": "..." },
        "modes": {
            "intent": { "claim": [{ "action": "...", "extras": {} }] },
            "wedge": { "claim": [{ "action": "...", "extras": {} }] }
        }
    },
    "acme": {
        "match": { "manufacturerContains": ["acme"], "packages": ["com.acme.scanner"] },
        "listenActions": ["com.acme.scanner.ACTION_SCAN"],
        "listenCategory": "",
        "dataExtras": ["data"]
    }
}
```

The fields work as follows:

- **Vendor matching:** a vendor is picked by `manufacturer` or `brand` first. If neither matches, it is picked by installed `packages`. If nothing matches, the device has no supported scanner.
- **Commands (`setup`, `claim`, `release`):** each can be one command or an array of commands.
    - `setup` is sent once, when the config is applied.
    - `claim` is sent on every foreground start.
    - `release` is sent on background, stop or destroy.
- **Extras typing:**
    - Nested objects become a `Bundle`.
    - Arrays of objects become a `Bundle[]`.
    - Arrays of strings, ints or booleans become typed arrays.
    - Whole numbers become `int`.
- **Package name:** `{packageName}` is replaced with the app's package name in any string value.
- **Keyboard wedge (`wedge`):** optional, defaults to `false`. It picks the output mode (see [Output mode](#output-mode)). When `true`, `getScannerStatus()` returns `wedge: true`, so the app can render a hidden input and pass its text to `emitWedgeScan`. No predefined vendor sets it.
- **Modes (`modes`):** optional. `modes.intent` is used when `wedge` is `false`, `modes.wedge` when it is `true`. Each can hold `setup`, `claim` and `release`, which replace the vendor's own fields of the same name. The predefined vendors put their output commands in each mode's `claim`, so the output mode is set again on every foreground start.

### Other settings

| Vendor    | Key                        | Value                                | Meaning                                                          |
| --------- | -------------------------- | ------------------------------------ | ---------------------------------------------------------------- |
| Zebra     | `PROFILE_NAME`             | `{packageName}`                      | DataWedge profile named after the app                            |
| Zebra     | `PROFILE_ENABLED`          | `"true"`                             | The profile is active                                            |
| Zebra     | `CONFIG_MODE`              | `CREATE_IF_NOT_EXIST`, then `UPDATE` | Create the profile on first run, then update it                  |
| Zebra     | `APP_LIST`                 | `{packageName}`, activities `*`      | The profile applies whenever any screen of the app is in front   |
| Zebra     | `RESET_CONFIG`             | `"true"`                             | Reset the plug-in to DataWedge defaults before applying the list |
| Zebra     | `scanner_selection`        | `"auto"`                             | Use the device's default scanner (built-in imager)               |
| Zebra     | `scanner_input_enabled`    | `"true"`                             | Barcode input is on in this profile                              |
| Zebra     | `intent_action`            | `com.intentscanner.SCAN`             | Action of that intent, which the library listens for             |
| Zebra     | `intent_category`          | `android.intent.category.DEFAULT`    | Category of that intent                                          |
| Zebra     | `intent_delivery`          | `"2"`                                | Deliver as a broadcast (0 = start activity, 1 = start service)   |
| Honeywell | `EXTRA_SCANNER`            | `dcs.scanner.imager`                 | Claim the built-in imager                                        |
| Honeywell | `EXTRA_PROFILE`            | `{packageName}`                      | Profile to use; if it does not exist, factory defaults are used  |
| Honeywell | `DPR_DATA_INTENT_ACTION`   | `com.intentscanner.SCAN`             | Action of that intent                                            |
| Honeywell | `DPR_DATA_INTENT_CATEGORY` | `android.intent.category.DEFAULT`    | Category of that intent                                          |
| Honeywell | `DPR_LAUNCH_BROWSER`       | `false`                              | Do not open a browser when a URL is scanned                      |

### Scope

| Vendor    | How it is sent                                                                                    | Where it applies                                                             |
| --------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Zebra     | DataWedge `SET_CONFIG`: profile at init, output plug-ins on every foreground start                | The app's own profile only                                                   |
| Honeywell | `EXTRA_PROPERTIES` on every claim                                                                 | Only while the app holds the scanner                                         |
| Datalogic | One `configuration.COMMIT` with `CHANGED_MAP` = `"CODE128_ENABLE=true,..."`                       | Whole device (Datalogic SDK 1.32+)                                           |
| Newland   | One `ACTION_BAR_SCANCFG` for the output mode, one `ACTION_BARCODE_CFG` per symbology setting      | Whole device                                                                 |
| Urovo     | One `com.android.broadcast.uscanner.settings` per setting; output again on every foreground start | Active DataWedge profile, usually `Default`, so effectively the whole device |

On Datalogic, Newland and Urovo the change stays after the app closes and affects other apps on the device. Symbology settings are only turned on. The output mode is set both ways, as described in [Output mode](#output-mode). Unitech, M3, Seuic, iData and Chainway output settings are device-wide as well.

## Checked on devices

Urovo DT50 (from `/system/etc/scanner_default_property.xml` and an exported profile):

| Setting         | Factory default | Exported `Default` profile          |
| --------------- | --------------- | ----------------------------------- |
| Code 128        | On              | On                                  |
| Code 93         | Off             | On (set by a manual broadcast test) |
| UPC-E           | On              | **Off**                             |
| QR Code         | On              | On                                  |
| Keyboard output | On              | On (before the keyboard test)       |
| Intent output   | On (broadcast)  | On (broadcast)                      |

The other formats in the table above are on in the factory file. The exported profile shows that a device can differ from the factory file, so the library sets every format explicitly.

Honeywell EDA52 (scan engine `S0703VE`), factory defaults logged by the Data Collection Service when the claimed profile does not exist:

| Setting                                                                           | Factory default |
| --------------------------------------------------------------------------------- | --------------- |
| Code 128, Code 39, EAN-13, EAN-8, UPC-A, UPC-E, ITF, QR Code, Data Matrix, PDF417 | On              |
| Code 93                                                                           | **Off**         |
| EAN-13, EAN-8, UPC-A, UPC-E check digit transmit                                  | **Off**         |
| Codabar, Aztec, GS1-128, GS1 DataBar Expanded                                     | On              |
| MaxiCode, Micro PDF417, UPC-E1, GS1 DataBar, MSI, Code 11                         | Off             |

Without the library's claim properties, an EAN-13 scan on this device returns 12 digits.

Newland documents Code 93 as off by default.

On the other vendors, no documented broadcast for symbologies was found, so set them on the device or through MDM:

- **Chainway:** SDK only, or the scanner settings app.
- **Unitech:** `unitech.scanservice.setting` exists but needs `byte` extras and engine-specific parameter numbers, which the vendor JSON cannot express.
- **iData, M3 Mobile, Seuic:** no public documentation of the keys.

Every Honeywell `DEC_*` name in the table was confirmed on an EDA52 (Android 13): the Data Collection Service logs its full property list on claim, and the claim's `EXTRA_PROPERTIES` were accepted without error.

The Urovo broadcast is not in Urovo's documentation. It is handled by the `BCSetScanService` in the system app `com.ubx.usdk.profile`, which passes `keyInt` / `valueInt` to `ScanManager.setParameterInts`. The PropertyID numbers come from the device's `/system/etc/scanner_default_property.xml`. It was checked on a DT50 (Android 13, `SQ53ST_WE_EX__DS__R01_U_260721_01`); other models and firmware may differ.

## Development

### Tests

```sh
npm install
npm test
npm run typecheck
```

The tests use Jest with `react-native` mocked, so no device or emulator is needed. `.npmrc` sets `legacy-peer-deps` so that npm does not install the latest `react-native` and React as peers.

| File                                                                         | What it checks                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`__tests__/vendors.test.ts`](__tests__/vendors.test.ts)                     | Merge of predefined and remote vendors, invalid entries, device and package matching, phones, iOS, native failures, intent or wedge mode selection                                                                                                                                           |
| [`__tests__/dispatcher.test.ts`](__tests__/dispatcher.test.ts)               | Scans go only to the top handler: screens, modals, focus order, native subscription lifecycle                                                                                                                                                                                                |
| [`__tests__/useIntentScanner.test.ts`](__tests__/useIntentScanner.test.ts)   | The hook registers only while `active`, and uses the latest `onScan` without re-registering                                                                                                                                                                                                  |
| [`__tests__/native.test.ts`](__tests__/native.test.ts)                       | Behaviour without the native module and on iOS, status, wedge input, scan event subscription                                                                                                                                                                                                 |
| [`__tests__/predefinedVendors.test.ts`](__tests__/predefinedVendors.test.ts) | Every predefined vendor is valid; every `match.packages` entry is in both manifests' `<queries>`; every vendor has an intent mode and a wedge mode with the right output keys; the vendor-specific values (DataWedge strings, Honeywell booleans, Urovo IDs, Datalogic and Newland commands) |

The Java code is not unit-tested. It compiles against React Native 0.63, 0.84 and 0.88, but has not yet run inside an app on a device; the vendor intents themselves were checked on a Honeywell EDA52 and a Urovo DT50.

### Format and lint

[Biome](https://biomejs.dev) formats and lints the TypeScript, JSON and Markdown files. The settings are in [`biome.json`](biome.json), and the `android/` folder is not checked.

| Script                 | What it does                                         |
| ---------------------- | ---------------------------------------------------- |
| `npm run format`       | Formats all files in place                           |
| `npm run format:check` | Reports files that are not formatted                 |
| `npm run lint`         | Reports lint errors                                  |
| `npm run check-code`   | Runs `format:check` and `lint`; this is the CI check |

### GitHub workflows

Three workflows in [`.github/workflows`](.github/workflows) run on every pull request and on every push to any branch. Each one uses Node 16 and installs dependencies with `npm ci`, so `package-lock.json` must be committed and up to date.

| Workflow                                       | Command              | Fails when                                           |
| ---------------------------------------------- | -------------------- | ---------------------------------------------------- |
| [Check Code](.github/workflows/check-code.yml) | `npm run check-code` | A file is not formatted, or Biome finds a lint error |
| [Test](.github/workflows/test.yml)             | `npm test`           | Any Jest test fails                                  |
| [Typecheck](.github/workflows/typecheck.yml)   | `npm run typecheck`  | `tsc` finds a type error                             |

The workflows run separately, so a pull request shows a separate result for each. Run the same three commands locally before pushing.

## Compatibility notes

- **Native code:** written in Java 8 so that it builds with AGP 4.x (RN 0.63) and AGP 8+ (current RN).
- **Namespace:** `namespace` is set only when AGP supports it. Older AGP uses the legacy manifest `package`.
- **Android 13+ receivers:** the dynamic receiver is registered with `RECEIVER_EXPORTED` through reflection, so the library still compiles against SDK 29.
- **Cleanup:** `invalidate()` and `onCatalystInstanceDestroy()` are both implemented, without `@Override`, for older and newer RN.
- **Package visibility:** the library manifest declares the known scanner packages in `<queries>`, so the package check works with `targetSdkVersion` 30+. This needs AGP 3.5.4, 3.6.4, 4.0.1 or newer. Packages that only appear in a remote vendor list must be added to the app's own `<queries>` for package matching on targetSdk 30+; manufacturer matching does not need it.
- **Builds checked:** the module compiles against RN 0.63.5, 0.84.1 and 0.88.1.
