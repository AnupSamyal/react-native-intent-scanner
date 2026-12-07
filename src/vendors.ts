import predefinedVendors from './predefined-vendors.json';
import { getNativeScanner, isIntentScannerAvailable } from './native';
import type {
    ConfigureResult,
    ScannerLogLevel,
    ScannerVendorConfig,
    ScannerVendorEntry,
    ScannerVendorMap,
} from './types';

const NO_SCANNER: ConfigureResult = { hasScanner: false, vendor: null, matchedBy: null };

const configureOnce = async (activeVendors: ScannerVendorMap): Promise<ConfigureResult> => {
    const info = await getNativeScanner().getDeviceInfo();
    log('info', `device manufacturer=${info.manufacturer} brand=${info.brand} model=${info.model}`);
    const byDevice = matchByDevice(info, activeVendors);
    const byPackage = byDevice ? undefined : await matchByPackages(activeVendors);
    const id = byDevice || byPackage;
    if (!id) {
        log('info', 'no hardware scanner detected');
        return NO_SCANNER;
    }
    const matchedBy: ConfigureResult['matchedBy'] = byDevice ? 'device' : 'package';
    const vendor = resolveVendor(id, activeVendors[id]);
    await getNativeScanner().applyConfig(vendor);
    log('info', `vendor=${id} by ${matchedBy}`);
    return { hasScanner: true, vendor: id, matchedBy };
};

export const resolveVendor = (id: string, entry: ScannerVendorEntry): ScannerVendorConfig => {
    const { modes, ...base } = entry;
    const mode = modes ? modes[base.wedge ? 'wedge' : 'intent'] : undefined;
    return { ...base, ...mode, id };
};

const containsAny = (value: string | undefined, needles?: string[]): boolean => {
    if (!value || !needles || needles.length === 0) {
        return false;
    }
    const lower = value.toLowerCase();
    return needles.some((needle) => lower.indexOf(needle.toLowerCase()) >= 0);
};

const isPlainObject = (value: unknown): value is { [key: string]: unknown } =>
    !!value && typeof value === 'object' && !Array.isArray(value);

const matchByDevice = (
    info: { manufacturer?: string; brand?: string },
    activeVendors: ScannerVendorMap,
): string | undefined =>
    Object.keys(activeVendors).find((id) => {
        const { match } = activeVendors[id];
        return (
            containsAny(info.manufacturer, match.manufacturerContains) || containsAny(info.brand, match.brandContains)
        );
    });

const matchByPackages = async (activeVendors: ScannerVendorMap): Promise<string | undefined> => {
    const ids = Object.keys(activeVendors);
    for (let i = 0; i < ids.length; i++) {
        const packages = activeVendors[ids[i]].match.packages;
        if (!packages || packages.length === 0) {
            continue;
        }
        const installed = await getNativeScanner().hasPackages(packages);
        if (installed.some(Boolean)) {
            return ids[i];
        }
    }
    return undefined;
};

const validVendorMap = (value: unknown): { vendors: ScannerVendorMap; skipped: number } => {
    const vendors: ScannerVendorMap = {};
    let skipped = 0;
    if (!isPlainObject(value)) {
        return { vendors, skipped };
    }
    Object.keys(value).forEach((id) => {
        const entry = value[id];
        if (isValidVendorEntry(entry)) {
            vendors[id] = entry;
        } else {
            skipped += 1;
        }
    });
    return { vendors, skipped };
};

export const getActiveVendors = (remoteVendors?: unknown): ScannerVendorMap => {
    if (remoteVendors !== undefined && remoteVendors !== null && !isPlainObject(remoteVendors)) {
        log('warn', 'remote scanner vendors ignored: expected an object keyed by vendor id');
    }
    const { vendors, skipped } = validVendorMap(remoteVendors);
    if (skipped > 0) {
        log('warn', `invalid scanner vendor entries skipped: ${skipped}`);
    }
    return { ...(predefinedVendors as unknown as ScannerVendorMap), ...vendors };
};

export const initIntentScanner = async (remoteVendors?: ScannerVendorMap | null): Promise<ConfigureResult> => {
    const activeVendors = getActiveVendors(remoteVendors);
    log('info', `vendors: ${Object.keys(activeVendors).join(', ')}`);
    if (!isIntentScannerAvailable()) {
        return NO_SCANNER;
    }
    return await configureOnce(activeVendors);
};

export const isValidVendorEntry = (entry: any): entry is ScannerVendorEntry =>
    !!entry &&
    typeof entry === 'object' &&
    !Array.isArray(entry) &&
    !!entry.match &&
    typeof entry.match === 'object' &&
    Array.isArray(entry.listenActions);

export const log = (level: ScannerLogLevel, message: string): void => {
    if (level === 'error' || level === 'warn') {
        console.warn(`IntentScanner: ${message}`);
    } else if (__DEV__) {
        console.log(`IntentScanner: ${message}`);
    }
};
