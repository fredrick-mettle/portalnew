// Keeps every printed report card on exactly one A4 sheet.
// The card is designed at A4 size, but long comments, many subjects or a larger
// template font scale can make it taller than the sheet. Instead of letting it
// spill onto a second page, the card is scaled down just enough to fit the sheet.

// One A4 sheet is 297mm tall; the printed sheet box is 296mm so sub-pixel rounding
// at the exact page edge can never push a sliver onto a blank second page.
export const SHEET_HEIGHT_MM = 296;
export const SHEET_HEIGHT_PX = (SHEET_HEIGHT_MM * 96) / 25.4; // CSS px (1in = 96px)

/** Scale factor (<= 1) that makes content of naturalHeight fit inside one sheet. */
export function fitScale(naturalHeight, pageHeight = SHEET_HEIGHT_PX) {
  if (!Number.isFinite(naturalHeight) || naturalHeight <= 0) return 1;
  if (naturalHeight <= pageHeight) return 1;
  return pageHeight / naturalHeight;
}

/**
 * Measure every report card inside root and shrink (transform: scale) any card that is
 * taller than one sheet, so printing always produces one sheet per card. Returns the
 * number of cards that had to be scaled.
 */
export function fitReportCardsToOneSheet(root = typeof document !== 'undefined' ? document : null) {
  if (!root?.querySelectorAll) return 0;
  let fitted = 0;
  for (const sheet of root.querySelectorAll('.report-sheet')) {
    const card = sheet.querySelector('.report-card');
    if (!card) continue;
    card.style.transform = '';
    // The card grows with its content (min-height, not height), so its offsetHeight
    // is the natural content height — scrollHeight catches anything clipped inside it.
    const natural = Math.max(card.scrollHeight || 0, card.offsetHeight || 0);
    const k = fitScale(natural);
    if (k < 1) {
      card.style.transform = `scale(${k})`;
      card.style.transformOrigin = 'top center';
      fitted += 1;
    }
  }
  return fitted;
}

/** Remove any fitting transforms (after printing, so the on-screen preview is natural again). */
export function clearReportCardFit(root = typeof document !== 'undefined' ? document : null) {
  if (!root?.querySelectorAll) return;
  for (const card of root.querySelectorAll('.report-sheet .report-card')) {
    card.style.transform = '';
    card.style.transformOrigin = '';
  }
}
