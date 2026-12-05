import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

type Handler = (scan: { data: string }) => void;

const mockHandlers: Handler[] = [];
const mockAddScanHandler = jest.fn((handler: Handler) => {
    mockHandlers.push(handler);
    return () => {
        const index = mockHandlers.indexOf(handler);
        if (index >= 0) {
            mockHandlers.splice(index, 1);
        }
    };
});

jest.mock('../src/dispatcher', () => ({ addScanHandler: (h: Handler) => mockAddScanHandler(h) }));

import { useIntentScanner } from '../src/useIntentScanner';

const Screen = ({ onScan, active }: { onScan: Handler; active?: boolean }) => {
    useIntentScanner(onScan, active);
    return null;
};

const render = (props: { onScan: Handler; active?: boolean }) => {
    let renderer: TestRenderer.ReactTestRenderer | undefined;
    act(() => {
        renderer = TestRenderer.create(React.createElement(Screen, props));
    });
    return renderer as TestRenderer.ReactTestRenderer;
};

beforeEach(() => {
    mockHandlers.length = 0;
    mockAddScanHandler.mockClear();
});

describe('useIntentScanner', () => {
    it('registers a handler while active and removes it on unmount', () => {
        const onScan = jest.fn();
        const r = render({ onScan });
        expect(mockHandlers).toHaveLength(1);
        mockHandlers[0]({ data: 'X' });
        expect(onScan).toHaveBeenCalledWith({ data: 'X' });
        act(() => r.unmount());
        expect(mockHandlers).toHaveLength(0);
    });

    it('does not register while inactive', () => {
        render({ onScan: jest.fn(), active: false });
        expect(mockAddScanHandler).not.toHaveBeenCalled();
    });

    it('registers and removes when active toggles', () => {
        const onScan = jest.fn();
        const r = render({ onScan, active: false });
        act(() => r.update(React.createElement(Screen, { onScan, active: true })));
        expect(mockHandlers).toHaveLength(1);
        act(() => r.update(React.createElement(Screen, { onScan, active: false })));
        expect(mockHandlers).toHaveLength(0);
    });

    it('uses the latest onScan without registering again', () => {
        const first = jest.fn();
        const second = jest.fn();
        const r = render({ onScan: first });
        act(() => r.update(React.createElement(Screen, { onScan: second })));
        expect(mockAddScanHandler).toHaveBeenCalledTimes(1);
        mockHandlers[0]({ data: 'Y' });
        expect(second).toHaveBeenCalledWith({ data: 'Y' });
        expect(first).not.toHaveBeenCalled();
    });
});
