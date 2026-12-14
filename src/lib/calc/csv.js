// Small CSV parser / serializer for student import and exports.

/** Split CSV text into rows of cells, handling quotes and newlines inside quotes. */
export function parseCSV(text) {
  const input = String(text ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') { cell += '"'; i++; } else { inQuotes = false; }
      } else cell += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell); cell = '';
    } else if (ch === '\t' && !input.includes(',')) {
      row.push(cell); cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

/** Parse CSV with a header row into { headers, rows: [{header: value}] }. */
export function parseCSVObjects(text) {
  return sheetGridToObjects(parseCSV(text));
}

/**
 * Convert a 2D grid (an Excel sheet or parsed CSV) into { headers, rows: [{header: value}] }.
 * Spreadsheet date cells become 'YYYY-MM-DD' strings (formatted in UTC — how spreadsheet
 * readers interpret date serials, so a date never shifts a day in any timezone); numbers and
 * booleans become strings; fully empty rows are skipped.
 */
export function sheetGridToObjects(grid) {
  const fmt = (v) => {
    if (v === null || v === undefined) return '';
    if (v instanceof Date) {
      return `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, '0')}-${String(v.getUTCDate()).padStart(2, '0')}`;
    }
    return String(v).trim();
  };
  const rows = (grid || [])
    .map((r) => (Array.isArray(r) ? r.map(fmt) : []))
    .filter((r) => r.some((c) => c !== ''));
  if (rows.length === 0) return { headers: [], rows: [] };
  const headers = rows[0].map((h) => h.trim());
  const objects = rows.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = r[i] ?? ''; });
    return obj;
  });
  return { headers, rows: objects };
}

const STUDENT_HEADER_KEYS = () => new Set(Object.values(FIELD_ALIASES).flat());

/**
 * Pick the sheet that looks most like a student list from an .xlsx workbook
 * (array of { sheet, data } as read-excel-file returns). Falls back to the first
 * non-empty sheet, so a one-sheet workbook always works.
 */
export function pickStudentSheet(sheets) {
  const studentKeys = STUDENT_HEADER_KEYS();
  let best = null;
  let bestScore = 0;
  for (const entry of sheets || []) {
    const grid = entry?.data || [];
    if (!grid.length) continue;
    const headers = grid[0].map((h) => normalizeHeader(h));
    const score = headers.filter((h) => studentKeys.has(h)).length;
    if (score > bestScore) { best = grid; bestScore = score; }
  }
  return best || (sheets || []).find((e) => (e?.data || []).length)?.data || [];
}

export function toCSV(rows, headers) {
  const escape = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [];
  if (headers) lines.push(headers.map(escape).join(','));
  for (const row of rows || []) lines.push((Array.isArray(row) ? row : headers.map((h) => row[h])).map(escape).join(','));
  return lines.join('\n');
}

/** Normalize a header name for fuzzy matching: lowercase, strip non-alphanumerics. */
export function normalizeHeader(h) {
  return String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

const FIELD_ALIASES = {
  name: ['name', 'fullname', 'studentname', 'student', 'pupilname', 'pupil', 'names'],
  first_name: ['firstname', 'firstnames', 'givenname', 'givennames'],
  last_name: ['surname', 'lastname', 'familyname'],
  index_number: ['indexnumber', 'indexno', 'index', 'id', 'idnumber', 'studentid', 'studentnumber', 'admissionnumber', 'admissionno', 'rollnumber'],
  gender: ['gender', 'sex'],
  date_of_birth: ['dateofbirth', 'dob', 'birthdate', 'birthday'],
  guardian_name: ['guardianname', 'guardian', 'parentname', 'parent', 'parentguardian'],
  guardian_phone: ['guardianphone', 'phone', 'phonenumber', 'parentphone', 'contact', 'telephone', 'guardiancontact', 'mobilenumber', 'mobile', 'guardianmobile'],
  class_name: ['class', 'classname', 'level', 'grade', 'form'],
};

export function normalizePhone(phone) {
  const raw = String(phone || '').trim();
  if (!raw) return '';
  const digits = raw.replace(/[^\d+]/g, '').replace(/^\+/, '');
  if (!digits) return '';
  if (/^0\d{9}$/.test(digits)) return `+233${digits.slice(1)}`;      // 0244123456
  if (/^233\d{9}$/.test(digits)) return `+${digits}`;                // 233244123456
  if (/^\d{9}$/.test(digits)) return `+233${digits}`;                // 244123456
  return `+${digits}`;
}

export function normalizeDate(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) {
    const a = Number(m[1]); const b = Number(m[2]);
    // Ghana writes DD/MM/YYYY, so treat the first number as the day unless it can only be a month
    const month = b > 12 ? a : b;
    const day = b > 12 ? b : a;
    return `${m[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  return '';
}

/**
 * Map parsed CSV objects to importable student rows with snake_case fields.
 * Returns { students: [{ name, index_number, gender, date_of_birth, guardian_name, guardian_phone, class_name }], errors }
 */
export function mapStudentRows(csvRows, headers) {
  const lookup = new Map();
  for (const h of headers || []) lookup.set(normalizeHeader(h), h);
  const pick = (row, field) => {
    for (const alias of FIELD_ALIASES[field]) {
      const h = lookup.get(alias);
      if (h && row[h] !== undefined && row[h] !== '') return String(row[h]).trim();
    }
    return '';
  };
  const students = [];
  const errors = [];
  (csvRows || []).forEach((row, i) => {
    const first = pick(row, 'first_name');
    const last = pick(row, 'last_name');
    const name = pick(row, 'name') || [first, last].filter(Boolean).join(' ').trim();
    if (!name) {
      errors.push(`Row ${i + 2}: missing student name, skipped.`);
      return;
    }
    const genderRaw = pick(row, 'gender').toLowerCase();
    const gender = genderRaw.startsWith('f') ? 'F' : genderRaw.startsWith('m') ? 'M' : '';
    students.push({
      name: name.replace(/\s+/g, ' ').trim(),
      index_number: pick(row, 'index_number'),
      gender,
      date_of_birth: normalizeDate(pick(row, 'date_of_birth')),
      guardian_name: pick(row, 'guardian_name'),
      guardian_phone: normalizePhone(pick(row, 'guardian_phone')),
      class_name: pick(row, 'class_name'),
    });
  });
  return { students, errors };
}
