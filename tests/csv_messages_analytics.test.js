import { describe, it, expect } from 'vitest';
import { parseCSV, parseCSVObjects, sheetGridToObjects, pickStudentSheet, toCSV, normalizeHeader, normalizePhone, normalizeDate, mapStudentRows } from '../src/lib/calc/csv.js';
import { renderTemplate, studentVars, whatsappLink, smsLink, telLink, TEMPLATE_VARIABLES } from '../src/lib/calc/messages.js';
import { classStats, averageTrend, trendDirection, mostImproved } from '../src/lib/calc/analytics.js';

describe('CSV parsing', () => {
  it('parses plain rows', () => {
    expect(parseCSV('a,b,c\n1,2,3')).toEqual([['a', 'b', 'c'], ['1', '2', '3']]);
  });
  it('handles quoted cells, embedded commas, quotes and newlines', () => {
    const csv = 'name,note\n"Mensah, Kofi","He said ""hi"""\n"Ama\nOwusu",ok\n';
    const rows = parseCSV(csv);
    expect(rows[1]).toEqual(['Mensah, Kofi', 'He said "hi"']);
    expect(rows[2]).toEqual(['Ama\nOwusu', 'ok']);
  });
  it('handles CRLF line endings and a BOM', () => {
    const rows = parseCSV('\uFEFFname,age\r\nKofi,12\r\n');
    expect(rows).toEqual([['name', 'age'], ['Kofi', '12']]);
  });
  it('skips blank lines', () => {
    expect(parseCSV('a,b\n\n1,2\n\n')).toEqual([['a', 'b'], ['1', '2']]);
  });
  it('treats tab-separated text as cells', () => {
    expect(parseCSV('name\tclass\nKofi\tJHS 1')).toEqual([['name', 'class'], ['Kofi', 'JHS 1']]);
  });
  it('builds objects from a header row', () => {
    const { headers, rows } = parseCSVObjects('Name,Class\nKofi,JHS 1\nAma,JHS 2\n');
    expect(headers).toEqual(['Name', 'Class']);
    expect(rows[0]).toEqual({ Name: 'Kofi', Class: 'JHS 1' });
  });
  it('serialises CSV with quoting', () => {
    expect(toCSV([{ a: 'x,y', b: 'say "hi"' }, { a: 'plain', b: '' }], ['a', 'b'])).toBe('a,b\n"x,y","say ""hi"""\nplain,');
  });
  it('round-trips through parse and serialise', () => {
    const rows = [{ name: 'Mensah, Kofi', phone: '+233244123456' }];
    const back = parseCSVObjects(toCSV(rows, ['name', 'phone'])).rows;
    expect(back).toEqual(rows);
  });
});

describe('student import mapping', () => {
  it('normalizes headers', () => {
    expect(normalizeHeader('Guardian Phone')).toBe('guardianphone');
    expect(normalizeHeader('Index No.')).toBe('indexno');
  });
  it('normalizes Ghana phone numbers', () => {
    expect(normalizePhone('0244123456')).toBe('+233244123456');
    expect(normalizePhone('233244123456')).toBe('+233244123456');
    expect(normalizePhone('+233 24 412 3456')).toBe('+233244123456');
    expect(normalizePhone('244123456')).toBe('+233244123456');
    expect(normalizePhone('')).toBe('');
    expect(normalizePhone('abc')).toBe('');
  });
  it('normalizes dates', () => {
    expect(normalizeDate('2015-03-04')).toBe('2015-03-04');
    expect(normalizeDate('4/3/2015')).toBe('2015-03-04');
    expect(normalizeDate('04-03-2015')).toBe('2015-03-04');
    expect(normalizeDate('25/12/2014')).toBe('2014-12-25');
    expect(normalizeDate('')).toBe('');
    expect(normalizeDate('soon')).toBe('');
  });
  it('maps common Excel column names to student fields', () => {
    const csv = [
      'Full Name,Index Number,Sex,Date of Birth,Parent Name,Parent Phone,Class',
      'Kofi Mensah,STU001,Male,4/3/2015,Mr. Mensah,0244123456,JHS 1',
      'Ama Owusu,STU002,F,12/05/2014,Mrs. Owusu,0201234567,JHS 1',
    ].join('\n');
    const { headers, rows } = parseCSVObjects(csv);
    const { students, errors } = mapStudentRows(rows, headers);
    expect(errors).toEqual([]);
    expect(students).toEqual([
      { name: 'Kofi Mensah', index_number: 'STU001', gender: 'M', date_of_birth: '2015-03-04', guardian_name: 'Mr. Mensah', guardian_phone: '+233244123456', class_name: 'JHS 1' },
      { name: 'Ama Owusu', index_number: 'STU002', gender: 'F', date_of_birth: '2014-05-12', guardian_name: 'Mrs. Owusu', guardian_phone: '+233201234567', class_name: 'JHS 1' },
    ]);
  });
  it('joins first and last name columns', () => {
    const csv = 'First Name,Surname,Class\nEfua,Asante,Basic 3';
    const { headers, rows } = parseCSVObjects(csv);
    const { students } = mapStudentRows(rows, headers);
    expect(students[0].name).toBe('Efua Asante');
    expect(students[0].class_name).toBe('Basic 3');
  });
  it('reports rows without a name instead of crashing', () => {
    const csv = 'Name,Class\n,JHS 1\nKofi,JHS 2';
    const { headers, rows } = parseCSVObjects(csv);
    const { students, errors } = mapStudentRows(rows, headers);
    expect(students).toHaveLength(1);
    expect(errors[0]).toMatch(/Row 2/);
  });
});

describe('spreadsheet grids (Excel .xlsx import)', () => {
  it('converts a sheet grid to objects: date cells to YYYY-MM-DD, numbers to strings, empty rows dropped', () => {
    // Dates arrive as UTC-midnight Date objects (how spreadsheet readers interpret serials).
    const grid = [
      ['Full Name', 'Date of Birth', 'Guardian Phone', 'Index Number'],
      ['Kofi Mensah', new Date(Date.UTC(2014, 4, 12)), 244123456, 7],
      [null, null, null, null], // blank separator row in the sheet — skipped
      ['Ama Owusu', '2014-08-03', '0201234567', 'STU002'],
    ];
    const { headers, rows } = sheetGridToObjects(grid);
    expect(headers).toEqual(['Full Name', 'Date of Birth', 'Guardian Phone', 'Index Number']);
    expect(rows).toEqual([
      { 'Full Name': 'Kofi Mensah', 'Date of Birth': '2014-05-12', 'Guardian Phone': '244123456', 'Index Number': '7' },
      { 'Full Name': 'Ama Owusu', 'Date of Birth': '2014-08-03', 'Guardian Phone': '0201234567', 'Index Number': 'STU002' },
    ]);
  });

  it('formats date cells in UTC so no timezone can shift the day back', () => {
    const { rows } = sheetGridToObjects([['Name', 'Date of Birth'], ['Kofi', new Date(Date.UTC(2014, 4, 12))]]);
    expect(rows[0]['Date of Birth']).toBe('2014-05-12');
  });

  it('a UTC-midnight date cell flows through mapStudentRows correctly', () => {
    const grid = [
      ['Full Name', 'Gender', 'Date of Birth', 'Guardian Phone', 'Class'],
      ['Kofi Mensah', 'M', new Date(Date.UTC(2014, 4, 12)), '0244123456', 'Basic 1'],
    ];
    const { headers, rows } = sheetGridToObjects(grid);
    const { students } = mapStudentRows(rows, headers);
    expect(students[0]).toMatchObject({ name: 'Kofi Mensah', gender: 'M', date_of_birth: '2014-05-12', guardian_phone: '+233244123456', class_name: 'Basic 1' });
  });

  it('picks the student-list sheet even when another sheet comes first', () => {
    const sheets = [
      { sheet: 'How to fill', data: [['How to fill this template'], ['1. Replace the examples']] },
      { sheet: 'Students', data: [['Full Name', 'Class'], ['Kofi Mensah', 'Basic 1']] },
    ];
    expect(pickStudentSheet(sheets)).toEqual([['Full Name', 'Class'], ['Kofi Mensah', 'Basic 1']]);
  });

  it('falls back to the first non-empty sheet when nothing matches student columns', () => {
    const sheets = [
      { sheet: 'Empty', data: [] },
      { sheet: 'Other', data: [['Col A'], ['1']] },
    ];
    expect(pickStudentSheet(sheets)).toEqual([['Col A'], ['1']]);
    expect(pickStudentSheet([])).toEqual([]);
    expect(pickStudentSheet(undefined)).toEqual([]);
  });
});

describe('message templates', () => {
  it('renders {{variables}} and drops unknown ones', () => {
    expect(renderTemplate('Hello {{guardian}}, {{student}} is here {{missing}}.', { guardian: 'Mr. Mensah', student: 'Kofi' })).toBe('Hello Mr. Mensah, Kofi is here .');
  });
  it('tolerates spaces inside placeholders', () => {
    expect(renderTemplate('Hi {{ student }}!', { student: 'Ama' })).toBe('Hi Ama!');
  });
  it('builds student variables with formatted money, average and position', () => {
    const vars = studentVars({
      student: { name: 'Kofi Mensah', guardian_name: 'Mr. Mensah' },
      class_name: 'JHS 1', school: { name: 'St. Mary' }, term: 'Term 1', year: 2026,
      balance: 14500, due: 49500, paid: 35000, average: 75, position: 2,
    });
    expect(vars.student).toBe('Kofi Mensah');
    expect(vars.first_name).toBe('Kofi');
    expect(vars.balance).toBe('GH₵145.00');
    expect(vars.average).toBe('75%');
    expect(vars.position).toBe('2nd');
    expect(vars.term).toBe('Term 1');
    expect(TEMPLATE_VARIABLES.every((v) => v in vars)).toBe(true);
  });
  it('builds a wa.me link with an encoded message', () => {
    expect(whatsappLink('0244123456', 'Hello there')).toBe('https://wa.me/233244123456?text=Hello%20there');
  });
  it('builds an sms link with the phone and body', () => {
    expect(smsLink('0244123456', 'Hi')).toBe('sms:233244123456?body=Hi');
    expect(smsLink(['0244123456', '0201234567'], 'Hi')).toBe('sms:233244123456,233201234567?body=Hi');
  });
  it('builds a tel link', () => {
    expect(telLink('0244123456')).toBe('tel:+233244123456');
  });
});

describe('analytics helpers', () => {
  const rows = [
    { student: { id: 'a', name: 'Ama' }, average: 90, position: 1, subjects: [] },
    { student: { id: 'b', name: 'Kofi' }, average: 75, position: 2, subjects: [] },
    { student: { id: 'c', name: 'Yaw' }, average: 60, position: 3, subjects: [] },
    { student: { id: 'd', name: 'Efua' }, average: 30, position: 4, subjects: [] },
    { student: { id: 'e', name: 'No Scores' }, average: null, position: null, subjects: [] },
  ];
  it('computes class stats, top and bottom students', () => {
    const stats = classStats(rows);
    expect(stats.count).toBe(5);
    expect(stats.scored).toBe(4);
    expect(stats.average).toBe(63.75);
    expect(stats.top.map((t) => t.name)).toEqual(['Ama', 'Kofi', 'Yaw']);
    expect(stats.bottom.map((t) => t.name)).toEqual(['Efua']);
    expect(stats.highest).toBe(90);
    expect(stats.lowest).toBe(30);
    expect(stats.passRate).toBe(75);
  });
  it('handles a class with no scores', () => {
    const stats = classStats([{ student: { id: 'x', name: 'X' }, average: null, position: null, subjects: [] }]);
    expect(stats.average).toBeNull();
    expect(stats.top).toEqual([]);
    expect(stats.passRate).toBeNull();
  });
  it('averages trends across terms', () => {
    expect(averageTrend([{ label: 'T1', values: [70, 80] }, { label: 'T2', values: [90] }, { label: 'T3', values: [] }])).toEqual([
      { label: 'T1', value: 75 }, { label: 'T2', value: 90 }, { label: 'T3', value: null },
    ]);
  });
  it('reports trend direction', () => {
    expect(trendDirection([60, 70, 80])).toBe('up');
    expect(trendDirection([80, 80.2, 79.8])).toBe('flat');
    expect(trendDirection([80, 60])).toBe('down');
    expect(trendDirection([50])).toBeNull();
  });
  it('ranks most improved students', () => {
    const improved = mostImproved([
      { id: 'a', name: 'Ama', from: 60, to: 80 },
      { id: 'b', name: 'Kofi', from: 70, to: 65 },
      { id: 'c', name: 'Yaw', from: 50, to: 75 },
      { id: 'd', name: 'No Data', from: null, to: 70 },
    ]);
    expect(improved.map((s) => s.name)).toEqual(['Yaw', 'Ama', 'Kofi']);
    expect(improved[0].change).toBe(25);
  });
});
