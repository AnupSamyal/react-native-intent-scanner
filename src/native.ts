import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

import type { ScanResult, ScannerDeviceInfo, ScannerStatus, ScannerVendorConfig } from './types';

type NativeIntentScanner = {
    getDeviceInfo: () => Promise<ScannerDeviceInfo>;
    hasPackages: (packages: string[]) => Promise<boolean[]>;
    applyConfig: (config: ScannerVendorConfig) => Promise<boolean>;
    getStatus: () => Promise<ScannerStatus>;
    emitWedgeScan: (data: string) => void;
    addListener: (eventName: string) => void;
    removeListeners: (count: number) => void;
};

export const SCAN_EVENT = 'RNIntentScannerScan';

const nativeModule: NativeIntentScanner | undefined =
    Platform.OS === 'android' ? NativeModules.RNIntentScanner : undefined;

let emitter: NativeEventEmitter | null = null;

export const isIntentScannerAvailable = (): boolean => !!nativeModule;

export const getNativeScanner = (): NativeIntentScanner => {
    if (!nativeModule) {
        throw new Error('RNIntentScanner native module is not linked.');
    }
    return nativeModule;
};

export const getDeviceInfo = (): Promise<ScannerDeviceInfo> => getNativeScanner().getDeviceInfo();

export const getScannerStatus = async (): Promise<ScannerStatus> => {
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

export const addScanListener = (listener: (scan: ScanResult) => void): (() => void) => {
    if (!nativeModule) {
        return () => undefined;
    }
    if (!emitter) {
        emitter = new NativeEventEmitter(nativeModule as any);
    }
    const subscription = emitter.addListener(SCAN_EVENT, listener);
    return () => subscription.remove();
};
