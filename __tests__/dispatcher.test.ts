type ScanListener = (scan: { data: string; type?: string }) => void;

let mockNativeListener: ScanListener | null = null;
let mockSubscriptions = 0;

jest.mock('../src/native', () => ({
    addScanListener: (fn: ScanListener) => {
        mockNativeListener = fn;
        mockSubscriptions += 1;
        return () => {
            mockNativeListener = null;
            mockSubscriptions -= 1;
        };
    },
}));

type DispatcherModule = typeof import('../src/dispatcher');

let addScanHandler: DispatcherModule['addScanHandler'];

const scan = (data: string) => {
    if (mockNativeListener) {
        mockNativeListener({ data });
    }
};

beforeEach(() => {
    jest.isolateModules(() => {
        addScanHandler = require('../src/dispatcher').addScanHandler;
    });
    mockNativeListener = null;
    mockSubscriptions = 0;
});

describe('dispatcher', () => {
    it('does not subscribe until a handler is added', () => {
        expect(mockSubscriptions).toBe(0);
        const remove = addScanHandler(jest.fn());
        expect(mockSubscriptions).toBe(1);
        remove();
        expect(mockSubscriptions).toBe(0);
    });

    it('subscribes once for several handlers', () => {
        const r1 = addScanHandler(jest.fn());
        const r2 = addScanHandler(jest.fn());
        expect(mockSubscriptions).toBe(1);
        r1();
        expect(mockSubscriptions).toBe(1);
        r2();
        expect(mockSubscriptions).toBe(0);
    });

    it('delivers only to the most recently added handler', () => {
        const a = jest.fn();
        const d = jest.fn();
        addScanHandler(a);
        addScanHandler(d);
        scan('1');
        expect(d).toHaveBeenCalledWith({ data: '1' });
        expect(a).not.toHaveBeenCalled();
    });

    it('drops scans when the focused screen has no handler', () => {
        const a = jest.fn();
        const removeA = addScanHandler(a);
        removeA();
        scan('2');
        expect(a).not.toHaveBeenCalled();
    });

    it('returns scans to the screen after its modal closes', () => {
        const d = jest.fn();
        const modal = jest.fn();
        addScanHandler(d);
        const removeModal = addScanHandler(modal);
        scan('3');
        removeModal();
        scan('4');
        expect(modal.mock.calls).toEqual([[{ data: '3' }]]);
        expect(d.mock.calls).toEqual([[{ data: '4' }]]);
    });

    it('handles focus arriving before blur when going back', () => {
        const c = jest.fn();
        const d = jest.fn();
        const removeD = addScanHandler(d);
        addScanHandler(c);
        removeD();
        scan('5');
        expect(c).toHaveBeenCalledWith({ data: '5' });
        expect(d).not.toHaveBeenCalled();
    });

    it('removes by identity, not by position', () => {
        const a = jest.fn();
        const b = jest.fn();
        const removeA = addScanHandler(a);
        addScanHandler(b);
        removeA();
        scan('6');
        expect(b).toHaveBeenCalledWith({ data: '6' });
    });

    it('calling remove twice is harmless', () => {
        const a = jest.fn();
        const b = jest.fn();
        addScanHandler(a);
        const removeB = addScanHandler(b);
        removeB();
        removeB();
        scan('7');
        expect(a).toHaveBeenCalledWith({ data: '7' });
    });

    it('ignores scans without data', () => {
        const a = jest.fn();
        addScanHandler(a);
        if (mockNativeListener) {
            mockNativeListener({ data: '' });
            mockNativeListener(undefined as any);
        }
        expect(a).not.toHaveBeenCalled();
    });
});
