import { createNativeMock, mockReactNative, type NativeMock } from './helpers';

type NativeApi = typeof import('../src/native');

const load = (native: NativeMock | undefined, os: string = 'android') => {
    let mod: NativeApi | undefined;
    let rn: ReturnType<typeof mockReactNative> | undefined;
    jest.isolateModules(() => {
        rn = mockReactNative(native, os);
        mod = require('../src/native');
    });
    return { api: mod as NativeApi, rn: rn as ReturnType<typeof mockReactNative> };
};

afterEach(() => {
    jest.resetModules();
});

describe('native', () => {
    it('is unavailable when the module is not linked', async () => {
        const { api } = load(undefined);
        expect(api.isIntentScannerAvailable()).toBe(false);
        expect(() => api.getNativeScanner()).toThrow('RNIntentScanner native module is not linked.');
        await expect(api.getScannerStatus()).resolves.toEqual({ configured: false, wedge: false });
        expect(api.addScanListener(jest.fn())()).toBeUndefined();
    });

    it('is unavailable on iOS even if the module exists', () => {
        const { api } = load(createNativeMock({ manufacturer: 'x', brand: 'x' }), 'ios');
        expect(api.isIntentScannerAvailable()).toBe(false);
    });

    it('reads the status from the native module', async () => {
        const native = createNativeMock({ manufacturer: 'x', brand: 'x' });
        native.getStatus.mockResolvedValueOnce({ configured: true, wedge: true });
        const { api } = load(native);
        await expect(api.getScannerStatus()).resolves.toEqual({ configured: true, wedge: true });
    });

    it('forwards wedge scans but ignores empty data', () => {
        const native = createNativeMock({ manufacturer: 'x', brand: 'x' });
        const { api } = load(native);
        api.emitWedgeScan('');
        api.emitWedgeScan('123');
        expect(native.emitWedgeScan).toHaveBeenCalledTimes(1);
        expect(native.emitWedgeScan).toHaveBeenCalledWith('123');
    });

    it('subscribes to the scan event and unsubscribes', () => {
        const { api, rn } = load(createNativeMock({ manufacturer: 'x', brand: 'x' }));
        const listener = jest.fn();
        const remove = api.addScanListener(listener);
        rn.emit(api.SCAN_EVENT, { data: 'A1' });
        expect(listener).toHaveBeenCalledWith({ data: 'A1' });
        remove();
        rn.emit(api.SCAN_EVENT, { data: 'A2' });
        expect(listener).toHaveBeenCalledTimes(1);
        expect(api.SCAN_EVENT).toBe('RNIntentScannerScan');
    });
});
