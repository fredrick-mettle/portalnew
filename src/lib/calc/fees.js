// Pure fee calculations: structure totals, balances, arrears, debtors.
// All money amounts are integers in pesewas (GHS 1.00 = 100).
import { round2 } from './grading.js';

function pesewas(n) {
  const v = Math.round(Number(n) || 0);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/** Sum of a fee structure's items. structure: { items: [{ name, amount }] } */
export function structureTotal(structure) {
  if (!structure || !Array.isArray(structure.items)) return 0;
  return structure.items.reduce((acc, item) => acc + pesewas(item?.amount), 0);
}

/** Amount due for one student (fee structure total minus any discount). */
export function amountDue(structure, discount = 0) {
  return Math.max(0, structureTotal(structure) - pesewas(discount));
}

/** Sum of non-deleted payments, optionally limited to one term. */
export function totalPaid(payments, { termId } = {}) {
  return (payments || [])
    .filter((p) => p && !p.deleted_at && (!termId || p.term_id === termId))
    .reduce((acc, p) => acc + pesewas(p.amount), 0);
}

/** Balance = due - paid. Positive means the student owes (arrears). */
export function balance(due, paid) {
  return pesewas(due) - pesewas(paid);
}

/** Arrears for one student in a term. */
export function arrearsFor({ structure, discount = 0, payments = [], termId }) {
  const due = amountDue(structure, discount);
  const paid = totalPaid(payments, { termId });
  return { due, paid, balance: balance(due, paid) };
}

/**
 * Debtors list: students with balance > 0, largest debt first.
 * rows: [{ student_id, name, class_name, due, paid }]
 */
export function debtors(rows) {
  return (rows || [])
    .map((r) => ({ ...r, balance: balance(r.due, r.paid) }))
    .filter((r) => r.balance > 0)
    .sort((a, b) => b.balance - a.balance || String(a.name || '').localeCompare(String(b.name || '')));
}

/** Collection summary for analytics. rows: [{ due, paid }] */
export function collectionSummary(rows) {
  const list = rows || [];
  const expected = list.reduce((a, r) => a + pesewas(r.due), 0);
  const collected = list.reduce((a, r) => a + pesewas(r.paid), 0);
  const outstanding = Math.max(0, expected - collected);
  const rate = expected > 0 ? round2((collected / expected) * 100) : 0;
  const fullyPaid = list.filter((r) => pesewas(r.due) > 0 && balance(r.due, r.paid) <= 0).length;
  return { expected, collected, outstanding, rate, fullyPaid, total: list.length };
}

export function formatMoney(pesewasValue, { currency = 'GHS', compact = false } = {}) {
  const amount = (Number(pesewasValue) || 0) / 100;
  const fractions = compact && amount % 1 === 0 ? 0 : 2;
  try {
    const formatted = new Intl.NumberFormat('en-GH', { minimumFractionDigits: fractions, maximumFractionDigits: 2 }).format(amount);
    return currency === 'GHS' ? `GH₵${formatted}` : `${currency} ${formatted}`;
  } catch {
    return `GH₵${amount.toFixed(2)}`;
  }
}

export function parseMoneyToPesewas(text) {
  const cleaned = String(text ?? '').replace(/[^0-9.]/g, '');
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

/** Next receipt number: e.g. RCT-000015 */
export function nextReceiptNumber(existingNumbers, prefix = 'RCT') {
  let max = 0;
  for (const no of existingNumbers || []) {
    const m = String(no || '').match(/(\d+)$/);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}-${String(max + 1).padStart(6, '0')}`;
}
