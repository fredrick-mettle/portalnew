// @vitest-environment jsdom
// Report cards print on exactly one A4 sheet: each card is wrapped in a page-sized
// sheet box (print CSS confines it to one page) and the component listens for print
// events to fit tall cards before the dialog opens and restore the preview afterwards.
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import React from 'react';
import { ReportCard } from '../src/pages/ReportCard.jsx';
import { DEFAULT_TEMPLATE } from '../src/pages/Reports.jsx';
import { DEFAULT_GRADE_SCALE } from '../shared/constants.js';

const card = {
  student: { id: 's1', name: 'Kofi Mensah', index_number: 'STU001', gender: 'M', guardian_name: 'Mr. Mensah', guardian_phone: '+233244123456', photo: null },
  klass: { name: 'Basic 1' },
  subjects: [{ subject_id: 'm', name: 'Mathematics', class_score: 60, exam_score: 70, total: 65, grade: 'B', position: 1, remark: 'Very good' }],
  attendance: { total: 60, present: 55, late: 3, absent: 2, presentRate: 97 },
  fees: { due: 100, paid: 100, balance: 0 },
  comment: { conduct: 'Excellent', attitude: 'Respectful', interest: 'Football', teacher_comment: 'A fine term.', headteacher_comment: 'Keep it up.' },
  position: 1, classSize: 12, average: 78.5, total: 471, classAverage: 65,
  nextTerm: { start: '2027-01-05', closing: '2026-12-20' },
  classTeacherName: 'Mr. Owusu',
};
const school = { name: 'Grace Prep', motto: 'Knowledge is light', address: 'Accra', phone: '0244000000', email: '', logo: null, headteacher_name: 'Mrs. Mensah' };

function cardNode(overrides = {}) {
  return (
    <ReportCard
      card={{ ...card, ...overrides }} school={school} year={{ name: '2026/2027' }} term={{ name: 'Term 1' }}
      template={DEFAULT_TEMPLATE} config={{ weights: { class: 50, exam: 50 }, scale: DEFAULT_GRADE_SCALE }}
      gradeScale={DEFAULT_GRADE_SCALE} printedAt="15 December 2026"
    />
  );
}

afterEach(() => cleanup());

describe('single-sheet report card', () => {
  it('wraps every card in a page-sized sheet box', () => {
    const { container } = render(
      <>
        {cardNode()}
        {cardNode({ student: { ...card.student, id: 's2', name: 'Ama Owusu' } })}
      </>,
    );
    const sheets = container.querySelectorAll('.report-sheet');
    expect(sheets.length).toBe(2);
    for (const sheet of sheets) {
      expect(sheet.querySelector('.report-card')).toBeTruthy();
    }
    expect(document.body.textContent).toMatch(/Kofi Mensah/);
    expect(document.body.textContent).toMatch(/Ama Owusu/);
    expect(document.body.textContent).toMatch(/TERMINAL REPORT/);
  });

  it('fits cards before printing and restores them afterwards', () => {
    const { container } = render(cardNode());
    const el = container.querySelector('.report-card');
    // jsdom has no layout, so beforeprint changes nothing here — but the wiring must not crash.
    expect(() => window.dispatchEvent(new Event('beforeprint'))).not.toThrow();
    // A transform left over from a fit is cleared once printing ends.
    el.style.transform = 'scale(0.5)';
    window.dispatchEvent(new Event('afterprint'));
    expect(el.style.transform).toBe('');
    // Listeners are removed on unmount without errors.
    cleanup();
    expect(() => window.dispatchEvent(new Event('beforeprint'))).not.toThrow();
  });
});
