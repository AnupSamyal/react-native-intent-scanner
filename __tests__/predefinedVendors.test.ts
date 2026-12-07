import fs from 'node:fs';
import path from 'node:path';

jest.mock('react-native', () => ({ Platform: { OS: 'android' }, NativeModules: {}, NativeEventEmitter: class {} }), {
    virtual: true,
});

import predefinedVendors from '../src/predefined-vendors.json';
import { isValidVendorEntry, resolveVendor } from '../src/vendors';

const vendors = predefinedVendors as unknown as { [id: string]: any };
const ids = Object.keys(vendors);
const SCAN_ACTION = 'com.intentscanner.SCAN';

const commandsOf = (value: unknown): any[] => (Array.isArray(value) ? value : value ? [value] : []);

const resolved = (id: string, wedge: boolean): any => resolveVendor(id, { ...vendors[id], wedge });

const claimOf = (id: string, wedge: boolean): any[] => commandsOf(resolved(id, wedge).claim);

const zebraPlugin = (commands: any[], name: string): any =>
    commands
        .map((c: any) => c.extras['com.symbol.datawedge.api.SET_CONFIG'].PLUGIN_CONFIG)
        .find((p: any) => p.PLUGIN_NAME === name);

const urovoSettings = (commands: any[]): { [key: number]: number } => {
    const settings: { [key: number]: number } = {};
    commands.forEach((c: any) => {
        expect(c.action).toBe('com.android.broadcast.uscanner.settings');
        expect(Number.isInteger(c.extras.keyInt)).toBe(true);
        expect(Number.isInteger(c.extras.valueInt)).toBe(true);
        settings[c.extras.keyInt] = c.extras.valueInt;
    });
    return settings;
};

const readQueries = (file: string): string[] => {
    const xml = fs.readFileSync(path.join(__dirname, '..', 'android', 'src', 'main', file), 'utf8');
    const out: string[] = [];
    const re = /<package android:name="([^"]+)"/g;
    let m = re.exec(xml);
    while (m) {
        out.push(m[1]);
        m = re.exec(xml);
    }
    return out;
};

describe('predefined-vendors.json', () => {
    it('lists the expected vendors in match order', () => {
        expect(ids).toEqual([
            'zebra',
            'honeywell',
            'urovo',
            'datalogic',
            'm3mobile',
            'seuic',
            'newland',
            'unitech',
            'chainway',
            'idata',
        ]);
    });

    it.each(ids)('%s is a valid vendor entry', (id) => {
        expect(isValidVendorEntry(vendors[id])).toBe(true);
    });

    it.each(ids)('%s has at least one match rule and one listen action', (id) => {
        const { match, listenActions } = vendors[id];
        const rules = [
            ...(match.manufacturerContains || []),
            ...(match.brandContains || []),
            ...(match.packages || []),
        ];
        expect(rules.length).toBeGreaterThan(0);
        expect(listenActions.length).toBeGreaterThan(0);
    });

    it.each(ids)('%s commands all have a non-empty action', (id) => {
        const sources = [vendors[id], vendors[id].modes.intent, vendors[id].modes.wedge];
        sources.forEach((source) => {
            ['setup', 'claim', 'release'].forEach((key) => {
                commandsOf(source[key]).forEach((command) => {
                    expect(typeof command.action).toBe('string');
                    expect(command.action.length).toBeGreaterThan(0);
                });
            });
        });
    });

    it.each(ids)('%s has an intent mode and a wedge mode that both send claim commands', (id) => {
        expect(claimOf(id, false).length).toBeGreaterThan(0);
        expect(claimOf(id, true).length).toBeGreaterThan(0);
        expect(claimOf(id, false)).not.toEqual(claimOf(id, true));
    });

    it.each(['AndroidManifest.xml', 'AndroidManifestNew.xml'])(
        'every match package is declared in %s <queries>',
        (file) => {
            const queries = readQueries(file);
            ids.forEach((id) => {
                (vendors[id].match.packages || []).forEach((pkg: string) => {
                    expect(queries).toContain(pkg);
                });
            });
        },
    );

    it('both manifests declare the same <queries>', () => {
        expect(readQueries('AndroidManifest.xml')).toEqual(readQueries('AndroidManifestNew.xml'));
    });

    it('zebra setup creates the profile with string decoder values', () => {
        const barcode = zebraPlugin(vendors.zebra.setup, 'BARCODE');
        Object.keys(barcode.PARAM_LIST).forEach((key) => {
            expect(typeof barcode.PARAM_LIST[key]).toBe('string');
        });
        expect(barcode.PARAM_LIST.decoder_code93).toBe('true');
        expect(vendors.zebra.setup).toHaveLength(1);
    });

    it('zebra intent mode sends scans to the library action with keystroke off', () => {
        const claim = claimOf('zebra', false);
        const intent = zebraPlugin(claim, 'INTENT');
        expect(intent.PARAM_LIST.intent_output_enabled).toBe('true');
        expect(intent.PARAM_LIST.intent_action).toBe(SCAN_ACTION);
        expect(intent.PARAM_LIST.intent_delivery).toBe('2');
        expect(zebraPlugin(claim, 'KEYSTROKE').PARAM_LIST.keystroke_output_enabled).toBe('false');
        expect(vendors.zebra.listenActions).toContain(SCAN_ACTION);
    });

    it('zebra wedge mode turns keystroke on and intent off', () => {
        const claim = claimOf('zebra', true);
        expect(zebraPlugin(claim, 'INTENT').PARAM_LIST.intent_output_enabled).toBe('false');
        expect(zebraPlugin(claim, 'KEYSTROKE').PARAM_LIST.keystroke_output_enabled).toBe('true');
    });

    it('honeywell intent claim sends boolean properties to the library action', () => {
        const [claim] = claimOf('honeywell', false);
        const props = claim.extras['com.honeywell.aidc.extra.EXTRA_PROPERTIES'];
        expect(props.DPR_DATA_INTENT_ACTION).toBe(SCAN_ACTION);
        expect(vendors.honeywell.listenActions).toContain(SCAN_ACTION);
        Object.keys(props)
            .filter((key) => key.indexOf('DEC_') === 0)
            .forEach((key) => {
                expect(props[key]).toBe(true);
            });
        expect(props.DEC_CODE93_ENABLED).toBe(true);
        expect(props.DPR_DATA_INTENT).toBe(true);
        expect(props.DPR_WEDGE).toBe(false);
        expect(vendors.honeywell.targetPackage).toBe('com.intermec.datacollectionservice');
        expect(vendors.honeywell.release.action).toBe('com.honeywell.aidc.action.ACTION_RELEASE_SCANNER');
    });

    it('honeywell wedge claim keeps the symbologies and swaps the output', () => {
        const [intentClaim] = claimOf('honeywell', false);
        const [wedgeClaim] = claimOf('honeywell', true);
        const intentProps = intentClaim.extras['com.honeywell.aidc.extra.EXTRA_PROPERTIES'];
        const wedgeProps = wedgeClaim.extras['com.honeywell.aidc.extra.EXTRA_PROPERTIES'];
        expect(wedgeProps.DPR_DATA_INTENT).toBe(false);
        expect(wedgeProps.DPR_WEDGE).toBe(true);
        expect({ ...wedgeProps, DPR_DATA_INTENT: true, DPR_WEDGE: false }).toEqual(intentProps);
        expect(resolved('honeywell', true).release).toEqual(vendors.honeywell.release);
    });

    it('urovo setup enables the symbologies only', () => {
        const settings = urovoSettings(vendors.urovo.setup);
        [1032, 256, 1024, 1296, 1304, 1280, 1288, 528, 2832, 2816, 2560, 1302, 1305, 1282, 1289].forEach((id) => {
            expect(settings[id]).toBe(1);
        });
        expect(settings[70000]).toBeUndefined();
        expect(settings[70002]).toBeUndefined();
    });

    it('urovo modes switch between intent and keyboard output', () => {
        expect(urovoSettings(claimOf('urovo', false))).toEqual({ 70000: 0, 70002: 1, 199990: 2 });
        expect(urovoSettings(claimOf('urovo', true))).toEqual({ 70000: 1, 70002: 0 });
    });

    it('datalogic setup sends one CHANGED_MAP string of symbologies', () => {
        const map: string =
            vendors.datalogic.setup.extras['com.datalogic.device.intent.extra.configuration.CHANGED_MAP'];
        expect(vendors.datalogic.setup.action).toBe('com.datalogic.device.intent.action.configuration.COMMIT');
        expect(map.split(',')).toContain('CODE93_ENABLE=true');
        map.split(',').forEach((pair) => {
            expect(pair).toMatch(/^[A-Z0-9_]+=true$/);
        });
    });

    it('datalogic modes switch the wedge outputs', () => {
        const key = 'com.datalogic.device.intent.extra.configuration.CHANGED_MAP';
        expect(claimOf('datalogic', false)[0].extras[key]).toBe('WEDGE_KEYBOARD_ENABLE=false,WEDGE_INTENT_ENABLE=true');
        expect(claimOf('datalogic', true)[0].extras[key]).toBe('WEDGE_KEYBOARD_ENABLE=true,WEDGE_INTENT_ENABLE=false');
    });

    it('newland setup sends one string symbology setting per command', () => {
        vendors.newland.setup.forEach((c: any) => {
            expect(c.action).toBe('ACTION_BARCODE_CFG');
            expect(typeof c.extras.CODE_ID).toBe('string');
            expect(typeof c.extras.PROPERTY).toBe('string');
            expect(c.extras.VALUE).toBe('1');
        });
        expect(vendors.newland.setup).toContainEqual({
            action: 'ACTION_BARCODE_CFG',
            extras: { CODE_ID: 'CODE93', PROPERTY: 'Enable', VALUE: '1' },
        });
    });

    it.each([
        ['newland', 'ACTION_BAR_SCANCFG', { EXTRA_SCAN_MODE: 3 }, { EXTRA_SCAN_MODE: 2 }],
        ['unitech', 'unitech.scanservice.scan2key_setting', { scan2key: false }, { scan2key: true }],
        [
            'm3mobile',
            'com.android.server.scannerservice.settingchange',
            { setting: 'output_mode', output_mode_value: 3 },
            { setting: 'output_mode', output_mode_value: 2 },
        ],
        [
            'seuic',
            'com.android.scanner.service_settings',
            { barcode_send_mode: 'BROADCAST' },
            { barcode_send_mode: 'EMUKEY' },
        ],
        [
            'idata',
            'com.android.scanner.service_settings',
            { barcode_send_mode: 'BROADCAST' },
            { barcode_send_mode: 'EMUKEY' },
        ],
        [
            'idata',
            'android.intent.action.BARCODEOUTPUT',
            { 'android.intent.action.BARCODEOUTPUT': 1 },
            { 'android.intent.action.BARCODEOUTPUT': 2 },
        ],
        ['chainway', 'com.rscja.scanner.action.OUTPUT_BARCODE_RFID', { mode: 2 }, { mode: 3 }],
        ['chainway', 'android.intent.action.OUTPUT_BARCODE_RFID', { mode: 2 }, { mode: 3 }],
    ])('%s %s switches output by mode', (id, action, intentExtras, wedgeExtras) => {
        expect(claimOf(id, false)).toContainEqual({ action, extras: intentExtras });
        expect(claimOf(id, true)).toContainEqual({ action, extras: wedgeExtras });
    });

    it('chainway output commands go to the scanner app', () => {
        expect(vendors.chainway.targetPackage).toBe('com.rscja.scanner');
    });

    it('no predefined vendor turns on keyboard wedge', () => {
        ids.forEach((id) => {
            expect(vendors[id].wedge).toBeFalsy();
        });
    });
});
