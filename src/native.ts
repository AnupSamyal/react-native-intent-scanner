import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

import type { TScanResult, TScannerDeviceInfo, TScannerStatus, TScannerVendorConfig } from './types';

type TNativeIntentScanner = {
    getDeviceInfo: () => Promise<TScannerDeviceInfo>;
    hasPackages: (packages: string[]) => Promise<boolean[]>;
    applyConfig: (config: TScannerVendorConfig) => Promise<boolean>;
    getStatus: () => Promise<TScannerStatus>;
    emitWedgeScan: (data: string) => void;
    addListener: (eventName: string) => void;
    removeListeners: (count: number) => void;
};

export const SCAN_EVENT = 'RNIntentScannerScan';

const nativeModule: TNativeIntentScanner | undefined =
    Platform.OS === 'android' ? NativeModules.RNIntentScanner : undefined;

let emitter: NativeEventEmitter | null = null;

export const isIntentScannerAvailable = (): boolean => !!nativeModule;

export const getNativeScanner = (): TNativeIntentScanner => {
    if (!nativeModule) {
        throw new Error('RNIntentScanner native module is not linked.');
    }
    return nativeModule;
};

export const getDeviceInfo = (): Promise<TScannerDeviceInfo> => getNativeScanner().getDeviceInfo();

export const getScannerStatus = async (): Promise<TScannerStatus> => {
    if (!nativeModule) {
        return { configured: false, wedge: false };
    }
    return nativeModule.getStatus();
};

export const emitWedgeScan = (data: string): void => {
    if (!nativeModule || !data) {
        return;
    }
    nativeModule.emitWedgeScan(data);
};

export const addScanListener = (listener: (scan: TScanResult) => void): (() => void) => {
    if (!nativeModule) {
        return () => undefined;
    }
    if (!emitter) {
        emitter = new NativeEventEmitter(nativeModule as any);
    }
    const subscription = emitter.addListener(SCAN_EVENT, (...args: readonly unknown[]) =>
        listener(args[0] as TScanResult),
    );
    return () => subscription.remove();
};
