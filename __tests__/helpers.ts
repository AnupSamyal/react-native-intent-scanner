type Device = { manufacturer: string; brand: string; model?: string };

export type NativeMock = {
    getDeviceInfo: jest.Mock;
    hasPackages: jest.Mock;
    applyConfig: jest.Mock;
    getStatus: jest.Mock;
    emitWedgeScan: jest.Mock;
    addListener: jest.Mock;
    removeListeners: jest.Mock;
};

export const createNativeMock = (device: Device, installed: string[] = []): NativeMock => ({
    getDeviceInfo: jest.fn(async () => ({
        manufacturer: device.manufacturer,
        brand: device.brand,
        model: device.model || 'X',
        sdkInt: 33,
        packageName: 'com.example.app',
    })),
    hasPackages: jest.fn(async (packages: string[]) => packages.map((p) => installed.indexOf(p) >= 0)),
    applyConfig: jest.fn(async () => true),
    getStatus: jest.fn(async () => ({ configured: false, wedge: false })),
    emitWedgeScan: jest.fn(),
    addListener: jest.fn(),
    removeListeners: jest.fn(),
});

export const mockReactNative = (nativeModule: NativeMock | undefined, os: string = 'android') => {
    const listeners: { [event: string]: Array<(payload: unknown) => void> } = {};
    jest.doMock(
        'react-native',
        () => ({
            Platform: { OS: os },
            NativeModules: nativeModule ? { RNIntentScanner: nativeModule } : {},
            NativeEventEmitter: class {
                addListener(event: string, fn: (payload: unknown) => void) {
                    listeners[event] = listeners[event] || [];
                    listeners[event].push(fn);
                    return {
                        remove: () => {
                            listeners[event] = listeners[event].filter((l) => l !== fn);
                        },
                    };
                }
            },
        }),
        { virtual: true },
    );
    return {
        emit: (event: string, payload: unknown) => {
            (listeners[event] || []).slice().forEach((fn) => {
                fn(payload);
            });
        },
        listenerCount: (event: string) => (listeners[event] || []).length,
    };
};
