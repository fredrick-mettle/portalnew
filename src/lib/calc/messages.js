// Pure message template helpers for WhatsApp / SMS links.
import { normalizePhone } from './csv.js';
import { formatMoney } from './fees.js';
import { ordinal } from './grading.js';

export const TEMPLATE_VARIABLES = [
  'student', 'first_name', 'class', 'guardian', 'school', 'term', 'year',
  'balance', 'due', 'paid', 'average', 'position', 'date', 'teacher', 'headteacher',
];

/** Replace {{var}} placeholders. Unknown variables become ''. */
export function renderTemplate(template, vars = {}) {
  return String(template || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key) => {
    const v = vars[key];
    if (v === undefined || v === null) return '';
    return String(v);
  });
}

/** Build the variables object for a message about a student. */
export function studentVars({ student, class_name, school, term, year, balance, due, paid, average, position, teacher, headteacher, date } = {}) {
  const fullName = student?.name || '';
  return {
    student: fullName,
    first_name: fullName.split(' ')[0] || '',
    class: class_name || '',
    guardian: student?.guardian_name || '',
    school: school?.name || '',
    term: term || '',
    year: year || '',
    balance: balance !== undefined ? formatMoney(balance) : '',
    due: due !== undefined ? formatMoney(due) : '',
    paid: paid !== undefined ? formatMoney(paid) : '',
    average: average !== undefined && average !== null ? `${average}%` : '',
    position: position ? ordinal(position) : '',
    date: date || new Date().toLocaleDateString('en-GB'),
    teacher: teacher || '',
    headteacher: headteacher || '',
  };
}

/** wa.me link. Works on phones with WhatsApp installed and on the web. */
export function whatsappLink(phone, message) {
  const digits = normalizePhone(phone).replace(/[^\d]/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(message || '')}`;
}

/** sms: link. Multiple phones can be separated by commas on most phones. */
export function smsLink(phone, message) {
  const phones = Array.isArray(phone) ? phone : String(phone || '').split(/[,;]/);
  const cleaned = phones.map((p) => normalizePhone(p).replace(/^\+/, '')).filter(Boolean).join(',');
  return `sms:${cleaned}?body=${encodeURIComponent(message || '')}`;
}

export function telLink(phone) {
  return `tel:${normalizePhone(phone)}`;
}

/** Default message templates seeded for each school. */
export const DEFAULT_MESSAGE_TEMPLATES = [
  {
    key: 'fees_reminder',
    name: 'Fee reminder',
    body: 'Dear {{guardian}}, this is a reminder that {{student}} ({{class}}) has an outstanding balance of {{balance}} for {{term}} {{year}} at {{school}}. Kindly settle it at the office. Thank you.',
  },
  {
    key: 'fees_receipt',
    name: 'Payment received',
    body: 'Dear {{guardian}}, we have received {{paid}} from {{student}} ({{class}}) towards {{term}} {{year}} fees. Outstanding balance: {{balance}}. Thank you. - {{school}}',
  },
  {
    key: 'results_ready',
    name: 'Results ready',
    body: 'Dear {{guardian}}, {{student}}\'s report for {{term}} {{year}} is ready. Average: {{average}}, Position: {{position}}. Please collect the report card at {{school}}.',
  },
  {
    key: 'absence',
    name: 'Absence notice',
    body: 'Dear {{guardian}}, {{student}} ({{class}}) was absent from school today, {{date}}. Please contact the class teacher, {{teacher}}, if there is any difficulty.',
  },
  {
    key: 'welcome',
    name: 'Welcome / introduction',
    body: 'Dear {{guardian}}, welcome to {{school}}. We look forward to working with you and {{student}} this {{term}}. You can reach the class teacher, {{teacher}}, on this number.',
  },
];
