export type ScanResult = {
    data: string;
    type?: string;
    source?: string;
};

export type ScannerDeviceInfo = {
    manufacturer: string;
    brand: string;
    model: string;
    sdkInt: number;
    packageName: string;
};

export type ScannerExtraValue =
    | string
    | number
    | boolean
    | string[]
    | number[]
    | boolean[]
    | ScannerExtras
    | ScannerExtras[];

export type ScannerExtras = {
    [key: string]: ScannerExtraValue;
};

export type ScannerCommand = {
    action: string;
    extras?: ScannerExtras;
    bundleExtras?: Record<string, ScannerExtras>;
};

export type ScannerVendorMatch = {
    manufacturerContains?: string[];
    brandContains?: string[];
    packages?: string[];
};

export type ScannerVendorConfig = {
    id: string;
    match: ScannerVendorMatch;
    listenActions: string[];
    listenCategory?: string;
    dataExtras?: string[];
    typeExtras?: string[];
    byteExtras?: string[];
    targetPackage?: string;
    wedge?: boolean;
    setup?: ScannerCommand | ScannerCommand[];
    claim?: ScannerCommand | ScannerCommand[];
    release?: ScannerCommand | ScannerCommand[];
};

export type ScannerVendorMode = Pick<ScannerVendorConfig, 'setup' | 'claim' | 'release'>;

export type ScannerVendorEntry = Omit<ScannerVendorConfig, 'id'> & {
    modes?: {
        intent?: ScannerVendorMode;
        wedge?: ScannerVendorMode;
    };
};

export type ScannerVendorMap = {
    [id: string]: ScannerVendorEntry;
};

export type ScannerStatus = {
    configured: boolean;
    wedge: boolean;
};

export type ScannerLogLevel = 'debug' | 'info' | 'warn' | 'error';

export type ConfigureResult = {
    hasScanner: boolean;
    vendor: string | null;
    matchedBy: 'device' | 'package' | null;
};
