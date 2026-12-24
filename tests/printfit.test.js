// Report cards must print on a single A4 sheet: a card taller than the sheet is scaled
// to fit instead of spilling onto a second page.
import { describe, it, expect } from 'vitest';
import { fitScale, fitReportCardsToOneSheet, clearReportCardFit, SHEET_HEIGHT_MM, SHEET_HEIGHT_PX } from '../src/lib/printFit.js';

describe('report card fit to one A4 sheet', () => {
  it('exports a sheet height just under a full A4 page', () => {
    expect(SHEET_HEIGHT_MM).toBe(296); // 297mm A4 minus 1mm of rounding safety
    expect(SHEET_HEIGHT_PX).toBeGreaterThan(1100);
    expect(SHEET_HEIGHT_PX).toBeLessThan((297 * 96) / 25.4);
  });

  it('returns 1 when the card already fits (or the measurement is unusable)', () => {
    expect(fitScale(0)).toBe(1);
    expect(fitScale(-5)).toBe(1);
    expect(fitScale(Number.NaN)).toBe(1);
    expect(fitScale(500)).toBe(1);
    expect(fitScale(SHEET_HEIGHT_PX)).toBe(1);
  });

  it('scales down exactly enough when the card is taller than the sheet', () => {
    expect(fitScale(SHEET_HEIGHT_PX * 2)).toBeCloseTo(0.5, 5);
    expect(fitScale(2000) * 2000).toBeCloseTo(SHEET_HEIGHT_PX, 5);
    const k = fitScale(SHEET_HEIGHT_PX * 1.02);
    expect(k).toBeLessThan(1);
    expect(k).toBeGreaterThan(0.95); // barely overflowing cards shrink barely
  });

  it('is a safe no-op without a DOM', () => {
    expect(fitReportCardsToOneSheet(null)).toBe(0);
    expect(clearReportCardFit(null)).toBeUndefined();
  });
});
