import { addScanListener } from './native';
import type { ScanResult } from './types';

type ScanHandler = (scan: ScanResult) => void;

const handlers: ScanHandler[] = [];

let removeNativeListener: (() => void) | null = null;

const dispatch = (scan: ScanResult): void => {
    const top = handlers[handlers.length - 1];
    if (top && scan?.data) {
        top(scan);
    }
};

export const addScanHandler = (handler: ScanHandler): (() => void) => {
    handlers.push(handler);
    if (!removeNativeListener) {
        removeNativeListener = addScanListener(dispatch);
    }
    return () => {
        const index = handlers.lastIndexOf(handler);
        if (index >= 0) {
            handlers.splice(index, 1);
        }
        if (handlers.length === 0 && removeNativeListener) {
            removeNativeListener();
            removeNativeListener = null;
        }
    };
};
