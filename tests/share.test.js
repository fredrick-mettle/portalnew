// WhatsApp share helpers: message text for report results, the checker invite and the
// "results are ready" announcement.
import { describe, it, expect } from 'vitest';
import { checkerUrl, reportShareMessage, checkerInviteMessage, resultsReadyMessage } from '../src/lib/share.js';
import { whatsappLink } from '../src/lib/calc/messages.js';

describe('share helpers', () => {
  it('builds the checker URL from the origin', () => {
    expect(checkerUrl('https://metportal.vercel.app')).toBe('https://metportal.vercel.app/check');
  });

  it('writes a result summary with average, ordinal position and the checker link', () => {
    const msg = reportShareMessage({
      schoolName: 'Freda Educational Complex', studentName: 'Kofi Mensah', termName: 'Term 1', yearName: '2026/2027',
      average: 47.5, position: 3, classSize: 10, grade: '5', url: 'https://x.test/check',
    });
    expect(msg).toMatch(/Freda Educational Complex — Term 1 2026\/2027 results/);
    expect(msg).toMatch(/Student: Kofi Mensah/);
    expect(msg).toMatch(/Average: 47\.5% \(Grade 5\)/);
    expect(msg).toMatch(/Position: 3rd of 10/);
    expect(msg).toMatch(/https:\/\/x\.test\/check/);
  });

  it('skips missing pieces instead of printing blanks', () => {
    const msg = reportShareMessage({ schoolName: 'S', studentName: 'Ama', termName: 'Term 2', yearName: '', average: null, position: null, url: '' });
    expect(msg).toMatch(/Student: Ama/);
    expect(msg).not.toMatch(/Average/);
    expect(msg).not.toMatch(/Position/);
    expect(msg).not.toMatch(/undefined|null/);
  });

  it('writes the invite and the results-ready announcement', () => {
    expect(checkerInviteMessage({ schoolName: 'Freda', url: 'https://x.test/check' })).toMatch(/index number and date of birth/);
    const ready = resultsReadyMessage({ schoolName: 'Freda', termName: 'Term 1', url: 'https://x.test/check' });
    expect(ready).toMatch(/Term 1 results are ready/);
    expect(ready).toMatch(/https:\/\/x\.test\/check/);
  });

  it('wa.me links normalize Ghanaian numbers and allow an empty phone', () => {
    expect(whatsappLink('0541122652', 'hi')).toBe('https://wa.me/233541122652?text=hi');
    expect(whatsappLink('', 'hi')).toBe('https://wa.me/?text=hi');
  });
});
