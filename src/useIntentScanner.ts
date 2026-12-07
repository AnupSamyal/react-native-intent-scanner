import { useEffect, useRef } from 'react';

import { addScanHandler } from './dispatcher';
import type { TScanResult } from './types';

export const useIntentScanner = (onScan: (scan: TScanResult) => void, active: boolean = true): void => {
    const onScanRef = useRef(onScan);
    onScanRef.current = onScan;

    useEffect(() => {
        if (!active) {
            return undefined;
        }
        return addScanHandler((scan) => onScanRef.current(scan));
    }, [active]);
};
