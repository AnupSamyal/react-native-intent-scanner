import { createNativeMock, mockReactNative, type NativeMock } from './helpers';

type VendorsModule = typeof import('../src/vendors');

const load = (native: NativeMock | undefined, os: string = 'android'): VendorsModule => {
    let mod: VendorsModule | undefined;
    jest.isolateModules(() => {
        mockReactNative(native, os);
        mod = require('../src/vendors');
    });
    return mod as VendorsModule;
};

const entry = (match: object, listenActions: string[] = ['A']) => ({ match, listenActions });

beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    (global as any).__DEV__ = false;
});

afterEach(() => {
    jest.restoreAllMocks();
    jest.resetModules();
});

describe('getActiveVendors', () => {
    it('returns the predefined vendors when no remote list is given', () => {
        const { getActiveVendors } = load(undefined);
        const keys = Object.keys(getActiveVendors());
        expect(keys[0]).toBe('zebra');
        expect(keys).toHaveLength(10);
        expect(console.warn).not.toHaveBeenCalled();
    });

    it('replaces a predefined vendor in place and appends new ones', () => {
        const { getActiveVendors } = load(undefined);
        const remote = {
            newpda: entry({ manufacturerContains: ['newpda'] }),
            honeywell: entry({ manufacturerContains: ['hw'] }, ['X']),
        };
        const result = getActiveVendors(remote);
        const keys = Object.keys(result);
        expect(keys.indexOf('honeywell')).toBe(1);
        expect(keys[keys.length - 1]).toBe('newpda');
        expect(result.honeywell.listenActions).toEqual(['X']);
        expect(result.zebra.listenActions).toContain('com.intentscanner.SCAN');
    });

    it('skips invalid remote entries with a warning', () => {
        const { getActiveVendors } = load(undefined);
        const result = getActiveVendors({ bad1: { match: {} }, bad2: 'x', good: entry({ brandContains: ['good'] }) });
        expect(result.bad1).toBeUndefined();
        expect(result.bad2).toBeUndefined();
        expect(result.good).toBeDefined();
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('invalid scanner vendor entries skipped: 2'));
    });

    it('ignores a remote list that is not an object, with a warning', () => {
        const { getActiveVendors } = load(undefined);
        const result = getActiveVendors([entry({ brandContains: ['x'] })]);
        expect(Object.keys(result)).toHaveLength(10);
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('expected an object keyed by vendor id'));
    });

    it('does not warn for null', () => {
        const { getActiveVendors } = load(undefined);
        getActiveVendors(null);
        expect(console.warn).not.toHaveBeenCalled();
    });
});

describe('isValidVendorEntry', () => {
    it('needs a match object and a listenActions array', () => {
        const { isValidVendorEntry } = load(undefined);
        expect(isValidVendorEntry(entry({}))).toBe(true);
        expect(isValidVendorEntry({ match: {} })).toBe(false);
        expect(isValidVendorEntry({ listenActions: [] })).toBe(false);
        expect(isValidVendorEntry([])).toBe(false);
        expect(isValidVendorEntry(null)).toBe(false);
    });
});

describe('resolveVendor', () => {
    const base = {
        ...entry({ brandContains: ['x'] }),
        setup: { action: 'SETUP' },
        release: { action: 'RELEASE' },
        modes: {
            intent: { claim: { action: 'INTENT_ON' } },
            wedge: { claim: { action: 'KEYS_ON' } },
        },
    };

    it('uses the intent mode when wedge is not set', () => {
        const { resolveVendor } = load(undefined);
        expect(resolveVendor('v', base)).toEqual({
            id: 'v',
            match: { brandContains: ['x'] },
            listenActions: ['A'],
            setup: { action: 'SETUP' },
            release: { action: 'RELEASE' },
            claim: { action: 'INTENT_ON' },
        });
    });

    it('uses the wedge mode when wedge is true', () => {
        const { resolveVendor } = load(undefined);
        const resolved = resolveVendor('v', { ...base, wedge: true });
        expect(resolved.claim).toEqual({ action: 'KEYS_ON' });
        expect(resolved.wedge).toBe(true);
    });

    it('lets a mode replace setup, claim or release', () => {
        const { resolveVendor } = load(undefined);
        const resolved = resolveVendor('v', {
            ...base,
            modes: { intent: { setup: { action: 'MODE_SETUP' }, release: { action: 'MODE_RELEASE' } } },
        });
        expect(resolved.setup).toEqual({ action: 'MODE_SETUP' });
        expect(resolved.release).toEqual({ action: 'MODE_RELEASE' });
    });

    it('keeps the entry as is when it has no modes or no matching mode', () => {
        const { resolveVendor } = load(undefined);
        const plain = { ...entry({ brandContains: ['x'] }), claim: { action: 'CLAIM' } };
        expect(resolveVendor('v', plain).claim).toEqual({ action: 'CLAIM' });
        expect(resolveVendor('v', { ...plain, wedge: true, modes: { intent: {} } }).claim).toEqual({ action: 'CLAIM' });
    });
});

describe('initIntentScanner', () => {
    it('returns no scanner when the native module is missing', async () => {
        const { initIntentScanner } = load(undefined);
        await expect(initIntentScanner()).resolves.toEqual({ hasScanner: false, vendor: null, matchedBy: null });
    });

    it('returns no scanner on iOS', async () => {
        const native = createNativeMock({ manufacturer: 'Honeywell', brand: 'Honeywell' });
        const { initIntentScanner } = load(native, 'ios');
        await expect(initIntentScanner()).resolves.toEqual({ hasScanner: false, vendor: null, matchedBy: null });
        expect(native.getDeviceInfo).not.toHaveBeenCalled();
    });

    it('matches Honeywell by manufacturer and applies its config with the id', async () => {
        const native = createNativeMock({ manufacturer: 'Honeywell', brand: 'Honeywell', model: 'EDA52' });
        const { initIntentScanner } = load(native);
        await expect(initIntentScanner({})).resolves.toEqual({
            hasScanner: true,
            vendor: 'honeywell',
            matchedBy: 'device',
        });
        expect(native.applyConfig).toHaveBeenCalledTimes(1);
        const applied = native.applyConfig.mock.calls[0][0];
        expect(applied.id).toBe('honeywell');
        expect(applied.claim.action).toBe('com.honeywell.aidc.action.ACTION_CLAIM_SCANNER');
        expect(applied.claim.extras['com.honeywell.aidc.extra.EXTRA_PROPERTIES'].DPR_DATA_INTENT).toBe(true);
        expect(applied.modes).toBeUndefined();
        expect(native.hasPackages).not.toHaveBeenCalled();
    });

    it('applies the wedge mode when the vendor sets wedge to true', async () => {
        const native = createNativeMock({ manufacturer: 'Honeywell', brand: 'Honeywell' });
        const { initIntentScanner, getActiveVendors } = load(native);
        const honeywell = getActiveVendors().honeywell;
        await initIntentScanner({ honeywell: { ...honeywell, wedge: true } });
        const applied = native.applyConfig.mock.calls[0][0];
        expect(applied.wedge).toBe(true);
        expect(applied.claim.extras['com.honeywell.aidc.extra.EXTRA_PROPERTIES'].DPR_WEDGE).toBe(true);
        expect(applied.claim.extras['com.honeywell.aidc.extra.EXTRA_PROPERTIES'].DPR_DATA_INTENT).toBe(false);
        expect(applied.modes).toBeUndefined();
    });

    it('matches case-insensitively by brand', async () => {
        const native = createNativeMock({ manufacturer: 'Foo', brand: 'UROVO' });
        const { initIntentScanner } = load(native);
        await expect(initIntentScanner()).resolves.toMatchObject({ vendor: 'urovo', matchedBy: 'device' });
    });

    it('falls back to installed packages when the device name does not match', async () => {
        const native = createNativeMock({ manufacturer: 'Foo', brand: 'Foo' }, ['com.ubx.datawedge']);
        const { initIntentScanner } = load(native);
        await expect(initIntentScanner()).resolves.toEqual({ hasScanner: true, vendor: 'urovo', matchedBy: 'package' });
        expect(native.applyConfig.mock.calls[0][0].id).toBe('urovo');
    });

    it('returns no scanner on a phone and applies nothing', async () => {
        const native = createNativeMock({ manufacturer: 'samsung', brand: 'samsung' });
        const { initIntentScanner } = load(native);
        await expect(initIntentScanner()).resolves.toEqual({ hasScanner: false, vendor: null, matchedBy: null });
        expect(native.applyConfig).not.toHaveBeenCalled();
    });

    it('uses a remote-only vendor', async () => {
        const native = createNativeMock({ manufacturer: 'NewPDA', brand: 'NewPDA' });
        const { initIntentScanner } = load(native);
        const result = await initIntentScanner({ newpda: entry({ manufacturerContains: ['newpda'] }, ['new.ACTION']) });
        expect(result).toEqual({ hasScanner: true, vendor: 'newpda', matchedBy: 'device' });
        expect(native.applyConfig.mock.calls[0][0]).toMatchObject({ id: 'newpda', listenActions: ['new.ACTION'] });
    });

    it('applies the remote override instead of the predefined config', async () => {
        const native = createNativeMock({ manufacturer: 'Honeywell', brand: 'Honeywell' });
        const { initIntentScanner } = load(native);
        await initIntentScanner({ honeywell: entry({ manufacturerContains: ['honeywell'] }, ['override.ACTION']) });
        const applied = native.applyConfig.mock.calls[0][0];
        expect(applied.listenActions).toEqual(['override.ACTION']);
        expect(applied.claim).toBeUndefined();
    });

    it('picks the first vendor in key order when several match', async () => {
        const native = createNativeMock({ manufacturer: 'Zebra Honeywell', brand: 'x' });
        const { initIntentScanner } = load(native);
        await expect(initIntentScanner()).resolves.toMatchObject({ vendor: 'zebra' });
    });

    it('rejects when the native config cannot be applied', async () => {
        const native = createNativeMock({ manufacturer: 'Honeywell', brand: 'Honeywell' });
        native.applyConfig.mockRejectedValueOnce(new Error('APPLY_FAILED'));
        const { initIntentScanner } = load(native);
        await expect(initIntentScanner()).rejects.toThrow('APPLY_FAILED');
    });

    it('can be called again with a new list', async () => {
        const native = createNativeMock({ manufacturer: 'NewPDA', brand: 'NewPDA' });
        const { initIntentScanner } = load(native);
        await expect(initIntentScanner()).resolves.toMatchObject({ hasScanner: false });
        await expect(initIntentScanner({ newpda: entry({ brandContains: ['newpda'] }) })).resolves.toMatchObject({
            hasScanner: true,
            vendor: 'newpda',
        });
    });
});
