import { describe, it, expect } from 'vitest';
import {
  structureTotal, amountDue, totalPaid, balance, arrearsFor, debtors, collectionSummary,
  formatMoney, parseMoneyToPesewas, nextReceiptNumber,
} from '../src/lib/calc/fees.js';

const structure = {
  items: [
    { name: 'Tuition', amount: 45000 },
    { name: 'Examination', amount: 3000 },
    { name: 'PTA', amount: 1500 },
  ],
};

describe('fee structure totals', () => {
  it('sums fee items in pesewas', () => {
    expect(structureTotal(structure)).toBe(49500);
  });
  it('handles missing or malformed structures', () => {
    expect(structureTotal(null)).toBe(0);
    expect(structureTotal({})).toBe(0);
    expect(structureTotal({ items: [] })).toBe(0);
    expect(structureTotal({ items: [{ amount: 'not a number' }, { amount: 2000 }] })).toBe(2000);
    expect(structureTotal({ items: [{ amount: -500 }, { amount: 2000 }] })).toBe(2000);
  });
  it('subtracts a discount from the amount due', () => {
    expect(amountDue(structure)).toBe(49500);
    expect(amountDue(structure, 5000)).toBe(44500);
    expect(amountDue(structure, 100000)).toBe(0); // never negative
  });
});

describe('payments and balances', () => {
  const payments = [
    { id: 'p1', term_id: 't1', amount: 20000 },
    { id: 'p2', term_id: 't1', amount: 15000 },
    { id: 'p3', term_id: 't2', amount: 10000 },
    { id: 'p4', term_id: 't1', amount: 5000, deleted_at: '2026-02-01' },
  ];

  it('totals live payments', () => {
    expect(totalPaid(payments)).toBe(45000);
  });
  it('filters payments by term and ignores deleted ones', () => {
    expect(totalPaid(payments, { termId: 't1' })).toBe(35000);
    expect(totalPaid(payments, { termId: 't2' })).toBe(10000);
    expect(totalPaid(payments, { termId: 't3' })).toBe(0);
  });
  it('computes balance as due minus paid', () => {
    expect(balance(49500, 35000)).toBe(14500);
    expect(balance(49500, 49500)).toBe(0);
  });
  it('reports a negative balance when the student has overpaid', () => {
    expect(balance(49500, 50000)).toBe(-500);
  });
  it('computes arrears for a student in a term', () => {
    expect(arrearsFor({ structure, payments, termId: 't1' })).toEqual({ due: 49500, paid: 35000, balance: 14500 });
    expect(arrearsFor({ structure, payments, termId: 't1', discount: 4500 })).toEqual({ due: 45000, paid: 35000, balance: 10000 });
    expect(arrearsFor({ structure, payments, termId: 't2' })).toEqual({ due: 49500, paid: 10000, balance: 39500 });
  });
  it('treats a student with no payments as owing the full amount', () => {
    expect(arrearsFor({ structure, payments: [], termId: 't1' }).balance).toBe(49500);
  });
});

describe('debtors', () => {
  const rows = [
    { student_id: 'a', name: 'Ama', due: 49500, paid: 49500 },       // paid up
    { student_id: 'b', name: 'Kofi', due: 49500, paid: 20000 },      // 29500 owing
    { student_id: 'c', name: 'Yaw', due: 49500, paid: 0 },           // 49500 owing
    { student_id: 'd', name: 'Efua', due: 49500, paid: 50000 },      // overpaid
    { student_id: 'e', name: 'Kojo', due: 49500, paid: 40000 },      // 9500 owing
  ];
  it('lists only students with money owing, largest first', () => {
    const list = debtors(rows);
    expect(list.map((d) => d.student_id)).toEqual(['c', 'b', 'e']);
    expect(list.map((d) => d.balance)).toEqual([49500, 29500, 9500]);
  });
  it('returns an empty list when everyone has paid', () => {
    expect(debtors([{ student_id: 'a', due: 1000, paid: 1000 }])).toEqual([]);
    expect(debtors([])).toEqual([]);
  });
  it('breaks ties by name', () => {
    const list = debtors([
      { student_id: '1', name: 'Zoe', due: 1000, paid: 0 },
      { student_id: '2', name: 'Adwoa', due: 1000, paid: 0 },
    ]);
    expect(list.map((d) => d.name)).toEqual(['Adwoa', 'Zoe']);
  });
});

describe('collectionSummary', () => {
  it('summarises expected, collected, outstanding and rate', () => {
    const summary = collectionSummary([
      { due: 49500, paid: 49500 },
      { due: 49500, paid: 20000 },
      { due: 49500, paid: 0 },
      { due: 50000, paid: 60000 },
    ]);
    expect(summary.expected).toBe(198500);
    expect(summary.collected).toBe(129500);
    expect(summary.outstanding).toBe(69000);
    expect(summary.rate).toBe(65.24);
    expect(summary.fullyPaid).toBe(2);
    expect(summary.total).toBe(4);
  });
  it('handles an empty term', () => {
    expect(collectionSummary([])).toEqual({ expected: 0, collected: 0, outstanding: 0, rate: 0, fullyPaid: 0, total: 0 });
  });
});

describe('money formatting and parsing', () => {
  it('formats pesewas as Ghana cedis', () => {
    expect(formatMoney(49500)).toBe('GH₵495.00');
    expect(formatMoney(0)).toBe('GH₵0.00');
    expect(formatMoney(123456)).toBe('GH₵1,234.56');
    expect(formatMoney(50000, { compact: true })).toBe('GH₵500');
    expect(formatMoney(1000, { currency: 'USD' })).toBe('USD 10.00');
  });
  it('parses typed amounts into pesewas', () => {
    expect(parseMoneyToPesewas('495')).toBe(49500);
    expect(parseMoneyToPesewas('495.5')).toBe(49550);
    expect(parseMoneyToPesewas('GH₵1,234.56')).toBe(123456);
    expect(parseMoneyToPesewas('')).toBe(0);
    expect(parseMoneyToPesewas('abc')).toBe(0);
  });
  it('generates the next receipt number', () => {
    expect(nextReceiptNumber([])).toBe('RCT-000001');
    expect(nextReceiptNumber(['RCT-000001', 'RCT-000014', 'RCT-000009'])).toBe('RCT-000015');
    expect(nextReceiptNumber(null, 'SCH')).toBe('SCH-000001');
  });
});
