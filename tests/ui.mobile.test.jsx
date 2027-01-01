// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import React from 'react';
import { ReportPreview } from '../src/pages/Reports.jsx';

const A4_WIDTH_PX = (210 / 25.4) * 96;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('phone report preview', () => {
  it('scales to the available width and restores when space returns', async () => {
    let resize;
    class ResizeObserverMock {
      constructor(callback) { resize = callback; }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);

    const { container } = render(<ReportPreview><div>Report paper</div></ReportPreview>);
    const frame = container.querySelector('.report-preview-frame');
    const scaler = container.querySelector('.report-preview-scaler');
    let width = 400;
    Object.defineProperty(frame, 'getBoundingClientRect', { value: () => ({ width }) });
    Object.defineProperty(scaler, 'offsetHeight', { value: 1200 });

    act(() => resize());
    const phoneScale = width / A4_WIDTH_PX;
    await waitFor(() => expect(scaler.style.transform).not.toBe('scale(1)'));
    // CSSOM serializes numbers with limited precision; the layout calculation is exact.
    expect(Number(scaler.style.transform.slice(6, -1))).toBeCloseTo(phoneScale, 5);
    expect(Number.parseFloat(frame.style.height)).toBeCloseTo(1200 * phoneScale, 3);
    expect(frame.classList.contains('min-w-0')).toBe(true);

    width = 1000;
    act(() => resize());
    await waitFor(() => expect(scaler.style.transform).toBe('scale(1)'));
    expect(Number.parseFloat(frame.style.height)).toBe(1200);
  });
});
