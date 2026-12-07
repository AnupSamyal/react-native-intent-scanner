export type TScanResult = {
    data: string;
    type?: string;
    source?: string;
};

export type TScannerDeviceInfo = {
    manufacturer: string;
    brand: string;
    model: string;
    sdkInt: number;
    packageName: string;
};

export type TScannerExtraValue =
    | string
    | number
    | boolean
    | string[]
    | number[]
    | boolean[]
    | TScannerExtras
    | TScannerExtras[];

export type TScannerExtras = {
    [key: string]: TScannerExtraValue;
};

export type TScannerCommand = {
    action: string;
    extras?: TScannerExtras;
    bundleExtras?: Record<string, TScannerExtras>;
};

export type TScannerVendorMatch = {
    manufacturerContains?: string[];
    brandContains?: string[];
    packages?: string[];
};

export type TScannerVendorConfig = {
    id: string;
    match: TScannerVendorMatch;
    listenActions: string[];
    listenCategory?: string;
    dataExtras?: string[];
    typeExtras?: string[];
    byteExtras?: string[];
    targetPackage?: string;
    wedge?: boolean;
    setup?: TScannerCommand | TScannerCommand[];
    claim?: TScannerCommand | TScannerCommand[];
    release?: TScannerCommand | TScannerCommand[];
};

export type TScannerVendorMode = Pick<TScannerVendorConfig, 'setup' | 'claim' | 'release'>;

export type TScannerVendorEntry = Omit<TScannerVendorConfig, 'id'> & {
    modes?: {
        intent?: TScannerVendorMode;
        wedge?: TScannerVendorMode;
    };
};

export type TScannerVendorMap = {
    [id: string]: TScannerVendorEntry;
};

export type TScannerStatus = {
    configured: boolean;
    wedge: boolean;
};

export type TScannerLogLevel = 'debug' | 'info' | 'warn' | 'error';

export type TConfigureResult = {
    hasScanner: boolean;
    vendor: string | null;
    matchedBy: 'device' | 'package' | null;
};
