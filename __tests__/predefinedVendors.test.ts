import fs from 'node:fs';
import path from 'node:path';

jest.mock('react-native', () => ({ Platform: { OS: 'android' }, NativeModules: {}, NativeEventEmitter: class {} }), {
    virtual: true,
});

import predefinedVendors from '../src/predefined-vendors.json';
import { isValidVendorEntry } from '../src/vendors';

const vendors = predefinedVendors as unknown as { [id: string]: any };
const ids = Object.keys(vendors);
const SCAN_ACTION = 'com.intentscanner.SCAN';

const commandsOf = (value: unknown): any[] => (Array.isArray(value) ? value : value ? [value] : []);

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
            'sunmi',
            'm3mobile',
            'seuic',
            'newland',
            'unitech',
            'cipherlab',
            'chainway',
            'idata',
            'pointmobile',
            'bluebird',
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
        ['setup', 'claim', 'release'].forEach((key) => {
            commandsOf(vendors[id][key]).forEach((command) => {
                expect(typeof command.action).toBe('string');
                expect(command.action.length).toBeGreaterThan(0);
            });
        });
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

    it('zebra sends scans to the library action and listens for it', () => {
        const intentPlugin = vendors.zebra.setup
            .map((c: any) => c.extras['com.symbol.datawedge.api.SET_CONFIG'].PLUGIN_CONFIG)
            .find((p: any) => p.PLUGIN_NAME === 'INTENT');
        expect(intentPlugin.PARAM_LIST.intent_action).toBe(SCAN_ACTION);
        expect(intentPlugin.PARAM_LIST.intent_delivery).toBe('2');
        expect(vendors.zebra.listenActions).toContain(SCAN_ACTION);
    });

    it('zebra decoder values are strings, as DataWedge requires', () => {
        const barcode = vendors.zebra.setup
            .map((c: any) => c.extras['com.symbol.datawedge.api.SET_CONFIG'].PLUGIN_CONFIG)
            .find((p: any) => p.PLUGIN_NAME === 'BARCODE');
        Object.keys(barcode.PARAM_LIST).forEach((key) => {
            expect(typeof barcode.PARAM_LIST[key]).toBe('string');
        });
        expect(barcode.PARAM_LIST.decoder_code93).toBe('true');
    });

    it('zebra turns keystroke output off', () => {
        const keystroke = vendors.zebra.setup
            .map((c: any) => c.extras['com.symbol.datawedge.api.SET_CONFIG'].PLUGIN_CONFIG)
            .find((p: any) => p.PLUGIN_NAME === 'KEYSTROKE');
        expect(keystroke.PARAM_LIST.keystroke_output_enabled).toBe('false');
    });

    it('honeywell claim sends boolean properties to the library action', () => {
        const props = vendors.honeywell.claim.extras['com.honeywell.aidc.extra.EXTRA_PROPERTIES'];
        expect(props.DPR_DATA_INTENT_ACTION).toBe(SCAN_ACTION);
        expect(vendors.honeywell.listenActions).toContain(SCAN_ACTION);
        Object.keys(props)
            .filter((key) => key.indexOf('DEC_') === 0)
            .forEach((key) => {
                expect(props[key]).toBe(true);
            });
        expect(props.DEC_UPCA_ENABLE).toBe(true);
        expect(props.DEC_CODE93_ENABLED).toBe(true);
        expect(vendors.honeywell.targetPackage).toBe('com.intermec.datacollectionservice');
        expect(vendors.honeywell.release.action).toBe('com.honeywell.aidc.action.ACTION_RELEASE_SCANNER');
    });

    it('urovo setup enables the symbologies and turns keyboard output off', () => {
        const settings: { [key: number]: number } = {};
        vendors.urovo.setup.forEach((c: any) => {
            expect(c.action).toBe('com.android.broadcast.uscanner.settings');
            expect(Number.isInteger(c.extras.keyInt)).toBe(true);
            expect(Number.isInteger(c.extras.valueInt)).toBe(true);
            settings[c.extras.keyInt] = c.extras.valueInt;
        });
        [1032, 256, 1024, 1296, 1304, 1280, 1288, 528, 2832, 2816, 2560, 1302, 1305, 1282, 1289].forEach((id) => {
            expect(settings[id]).toBe(1);
        });
        expect(settings[70000]).toBe(0);
    });

    it('datalogic setup sends one CHANGED_MAP string', () => {
        const map: string =
            vendors.datalogic.setup.extras['com.datalogic.device.intent.extra.configuration.CHANGED_MAP'];
        expect(vendors.datalogic.setup.action).toBe('com.datalogic.device.intent.action.configuration.COMMIT');
        expect(map.split(',')).toContain('CODE93_ENABLE=true');
        map.split(',').forEach((pair) => {
            expect(pair).toMatch(/^[A-Z0-9_]+=true$/);
        });
    });

    it('newland setup sends one string setting per command', () => {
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

    it('no predefined vendor turns on keyboard wedge', () => {
        ids.forEach((id) => {
            expect(vendors[id].wedge).toBeFalsy();
        });
    });
});
