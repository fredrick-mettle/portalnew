// The printable report card. One component renders both the on-screen preview
// and the print/PDF output. All sizes in pt/mm so print is predictable.
import { useEffect } from 'react';
import { ordinal } from '../lib/calc/grading.js';
import { formatMoney } from '../lib/calc/fees.js';
import { niceDate } from './reportTemplate.js';
import { gradeTone } from './Results.jsx';
import { fitReportCardsToOneSheet, clearReportCardFit } from '../lib/printFit.js';

const toneColors = {
  green: '#166534', gold: '#92660a', blue: '#075985', red: '#b91c1c', zinc: '#3f3f46',
};

export function ReportCard({ card, school, year, term, template, config, gradeScale, printedAt }) {
  const t = template;
  const c = t.colors;
  const L = t.labels;
  const S = t.sections;
  const fs = Number(t.fontScale) || 1;
  const { student, klass, subjects, attendance, fees, comment } = card;

  // Keep every printed card on exactly one A4 sheet: just before printing (from any
  // print path — the app's button, Ctrl+P or the browser menu) a card taller than the
  // sheet is scaled down to fit; afterwards the on-screen preview is restored.
  useEffect(() => {
    const before = () => fitReportCardsToOneSheet();
    const after = () => clearReportCardFit();
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);

  return (
    <div className="report-sheet">
      <div className="report-card bg-white text-black" style={{
        color: c.text, fontFamily: "'Inter', Arial, sans-serif", fontSize: `${9.5 * fs}pt`, lineHeight: 1.35,
        width: '210mm', minHeight: '296mm', margin: '0 auto', padding: '10mm 11mm', boxSizing: 'border-box',
        display: 'flex', flexDirection: 'column', position: 'relative', overflow: 'hidden',
      }}>
      {/* Print rules live in index.css (@media print); this only adds the screen preview shadow. */}
      <style>{`
        @media screen {
          .print-preview .report-card { box-shadow: 0 10px 30px -12px rgba(8, 36, 24, 0.35); }
        }
      `}</style>

      {/* watermark logo */}
      {S.header && school.logo ? (
        <img src={school.logo} alt="" aria-hidden style={{ position: 'absolute', inset: 0, margin: 'auto', width: '95mm', height: '95mm', objectFit: 'contain', opacity: 0.045, pointerEvents: 'none' }} />
      ) : null}

      {/* Header */}
      {S.header ? (
        <header style={{ borderBottom: `2.5pt solid ${c.primary}`, paddingBottom: '2.5mm', marginBottom: '3mm', display: 'flex', alignItems: 'center', gap: '4mm', justifyContent: t.headerLayout === 'center' ? 'center' : 'flex-start', textAlign: t.headerLayout === 'center' ? 'center' : 'left' }}>
          {school.logo ? <img src={school.logo} alt="" style={{ width: '17mm', height: '17mm', objectFit: 'contain', flexShrink: 0 }} /> : null}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: `${17 * fs}pt`, fontWeight: 800, color: c.primary, letterSpacing: '0.2px', lineHeight: 1.15 }}>{school.name}</div>
            {school.motto ? <div style={{ fontSize: `${8.5 * fs}pt`, fontStyle: 'italic', color: '#555' }}>{school.motto}</div> : null}
            <div style={{ fontSize: `${8 * fs}pt`, color: '#444', marginTop: '0.6mm' }}>
              {[school.address, school.phone ? `Tel: ${school.phone}` : '', school.email].filter(Boolean).join('  ·  ')}
            </div>
          </div>
          {school.logo && t.headerLayout === 'center' ? <div style={{ width: '17mm', flexShrink: 0 }} /> : null}
        </header>
      ) : null}

      {/* Title band */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: c.primary, color: '#fff', borderRadius: '1.5mm', padding: '1.6mm 3mm', marginBottom: '3mm' }}>
        <span style={{ fontWeight: 800, letterSpacing: '1.5px', fontSize: `${11 * fs}pt` }}>{L.reportTitle}</span>
        <span style={{ fontWeight: 600, fontSize: `${9 * fs}pt` }}>{term?.name} · {year?.name}</span>
      </div>

      {/* Student info */}
      {S.studentInfo ? (
        <section style={{ display: 'flex', gap: '4mm', alignItems: 'flex-start', marginBottom: '3mm' }}>
          <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.2mm 3mm' }}>
            <InfoRow label="Name" value={student.name} strong />
            <InfoRow label="Class" value={klass?.name || ''} />
            <InfoRow label="Index No." value={student.index_number || '—'} />
            <InfoRow label="Gender" value={student.gender === 'F' ? 'Female' : student.gender === 'M' ? 'Male' : '—'} />
            <InfoRow label="Guardian" value={student.guardian_name || '—'} />
            <InfoRow label="Phone" value={student.guardian_phone || '—'} />
            <InfoRow label="Attendance" value={attendance.total ? `${attendance.present + attendance.late} / ${attendance.total} days (${attendance.presentRate}%)` : '—'} />
            <InfoRow label={L.position} value={card.position ? `${ordinal(card.position)} of ${card.classSize}` : '—'} strong />
          </div>
          {S.photos ? (
            <div style={{ width: '25mm', height: '30mm', border: `1.2pt solid ${c.primary}`, borderRadius: '2mm', overflow: 'hidden', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f7f5ef' }}>
              {student.photo
                ? <img src={student.photo} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                : <span style={{ fontSize: `${7 * fs}pt`, color: '#999' }}>PHOTO</span>}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Subjects table */}
      {S.subjects ? (
        <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '3mm', fontSize: `${9 * fs}pt` }}>
          <thead>
            <tr style={{ background: c.primary, color: '#fff' }}>
              <th style={th('left', t.showSubjectPositions ? 25 : 30)}>Subject</th>
              <th style={th('center', 13)}>{L.classScore}</th>
              <th style={th('center', 13)}>{L.examScore}</th>
              <th style={th('center', 12)}>{L.total}</th>
              <th style={th('center', 10)}>{L.grade}</th>
              {t.showSubjectPositions ? <th style={th('center', 11)}>{L.position}</th> : null}
              {t.showSubjectRemarks ? <th style={th('left', 16)}>{L.remark}</th> : null}
            </tr>
          </thead>
          <tbody>
            {(subjects || []).map((s, i) => (
              <tr key={s.subject_id || i} style={{ background: i % 2 ? '#faf8f2' : '#fff' }}>
                <td style={td('left', true)}>{s.name}</td>
                <td style={td('center')}>{Number(s.class_score ?? 0).toFixed(0)}</td>
                <td style={td('center')}>{Number(s.exam_score ?? 0).toFixed(0)}</td>
                <td style={{ ...td('center'), fontWeight: 700 }}>{Number(s.total).toFixed(1)}</td>
                <td style={{ ...td('center'), fontWeight: 700, color: toneColors[gradeTone(s.grade)] }}>{s.grade}</td>
                {t.showSubjectPositions ? <td style={td('center')}>{s.position ? ordinal(s.position) : '—'}</td> : null}
                {t.showSubjectRemarks ? <td style={td('left')}>{s.remark || ''}</td> : null}
              </tr>
            ))}
            {(!subjects || subjects.length === 0) ? (
              <tr><td colSpan={5 + (t.showSubjectPositions ? 1 : 0) + (t.showSubjectRemarks ? 1 : 0)} style={{ ...td('center'), color: '#999', padding: '6mm' }}>No scores recorded</td></tr>
            ) : null}
          </tbody>
        </table>
      ) : null}

      {/* Summary strip */}
      {S.summary ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '2mm', marginBottom: '3mm' }}>
          <Stat label="Total Score" value={card.average !== null ? Number(card.total).toFixed(1) : '—'} primary={c.primary} />
          <Stat label="Average" value={card.average !== null ? `${Number(card.average).toFixed(1)}%` : '—'} primary={c.primary} highlight />
          {t.showPosition ? <Stat label={L.position} value={card.position ? ordinal(card.position) : '—'} primary={c.primary} /> : null}
          {t.showClassAverage ? <Stat label={L.classAvg} value={card.classAverage !== null && card.classAverage !== undefined ? `${Number(card.classAverage).toFixed(1)}%` : '—'} primary={c.primary} /> : null}
        </div>
      ) : null}

      {/* Grade key */}
      {S.gradeKey && Array.isArray(gradeScale) && gradeScale.length > 0 ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.5mm 3mm', fontSize: `${7.5 * fs}pt`, color: '#444', marginBottom: '3mm', alignItems: 'center' }}>
          <span style={{ fontWeight: 700, color: c.primary, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Grading:</span>
          {[...gradeScale].sort((a, b) => Number(b.min) - Number(a.min)).map((b) => (
            <span key={`${b.grade}-${b.min}`}><strong>{b.grade}</strong> = {b.min}–{b.max}% {b.remark ? `(${b.remark})` : ''}</span>
          ))}
          <span style={{ marginLeft: 'auto' }}>Class work {config?.weights?.class ?? 50}% · Exam {config?.weights?.exam ?? 50}%</span>
        </div>
      ) : null}

      {/* Conduct + comments */}
      {S.conduct ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '2mm', marginBottom: S.comments ? '2.5mm' : '3mm' }}>
          <ConductBox label={L.conduct} value={comment?.conduct} primary={c.primary} />
          <ConductBox label={L.attitude} value={comment?.attitude} primary={c.primary} />
          <ConductBox label={L.interest} value={comment?.interest} primary={c.primary} wide />
        </div>
      ) : null}

      {S.comments ? (
        <div style={{ display: 'grid', gap: '2.5mm', marginBottom: '3mm' }}>
          <CommentBox title={L.teacherComment} text={comment?.teacher_comment} primary={c.primary} signature={t.showTeacherName ? card.classTeacherName || card.klass?.class_teacher_name : ''} />
          <CommentBox title={L.headComment} text={comment?.headteacher_comment} primary={c.primary} signature={t.showTeacherName ? school.headteacher_name || school.headmaster_name || '' : ''} />
        </div>
      ) : null}

      {/* Fees */}
      {S.fees && fees && fees.due > 0 ? (
        <div style={{ display: 'flex', gap: '2mm', marginBottom: '3mm', fontSize: `${8.5 * fs}pt` }}>
          <div style={{ flex: 1, borderRadius: '1.5mm', border: '0.75pt solid #d4d4d8', padding: '1.6mm 2.5mm', display: 'flex', justifyContent: 'space-between', gap: '2mm', flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 700, color: c.primary, textTransform: 'uppercase', letterSpacing: '0.5px', fontSize: `${7.5 * fs}pt` }}>{L.fees} · {term?.name}</span>
            <span>Billed: <strong>{formatMoney(fees.due)}</strong></span>
            <span>Paid: <strong>{formatMoney(fees.paid)}</strong></span>
            <span>Balance: <strong style={{ color: fees.balance > 0 ? '#b91c1c' : '#166534' }}>{formatMoney(Math.max(0, fees.balance))}</strong></span>
          </div>
        </div>
      ) : null}

      {/* Next term + signatures */}
      <div style={{ marginTop: 'auto', paddingTop: '3mm' }}>
        {(card.nextTerm?.start || card.nextTerm?.closing) ? (
          <div style={{ display: 'flex', gap: '6mm', fontSize: `${8.5 * fs}pt`, marginBottom: '3mm', justifyContent: 'flex-end' }}>
            {card.nextTerm?.closing ? <span><strong style={{ color: c.primary }}>{L.closingDate}:</strong> {niceDate(card.nextTerm.closing)}</span> : null}
            {card.nextTerm?.start ? <span><strong style={{ color: c.primary }}>{L.nextTerm}:</strong> {niceDate(card.nextTerm.start)}</span> : null}
          </div>
        ) : null}
        {S.signatures ? (
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10mm', fontSize: `${8.5 * fs}pt`, marginTop: '4mm' }}>
            <div style={{ flex: 1, textAlign: 'center' }}>
              <div style={{ borderTop: '0.8pt solid #444', paddingTop: '1.2mm', fontWeight: 600 }}>{L.teacherComment}</div>
              <div style={{ fontSize: `${7.5 * fs}pt`, color: '#555' }}>{t.showTeacherName && card.classTeacherName ? card.classTeacherName : 'Class Teacher'}</div>
            </div>
            <div style={{ flex: 1, textAlign: 'center' }}>
              <div style={{ borderTop: '0.8pt solid #444', paddingTop: '1.2mm', fontWeight: 600 }}>Headteacher&apos;s Signature</div>
              <div style={{ fontSize: `${7.5 * fs}pt`, color: '#555' }}>{school.headteacher_name || school.headmaster_name || ''}</div>
            </div>
          </div>
        ) : null}
        <div style={{ marginTop: '3mm', paddingTop: '1.5mm', borderTop: `0.75pt solid ${c.accent}`, display: 'flex', justifyContent: 'space-between', fontSize: `${7 * fs}pt`, color: '#666' }}>
          <span>Issued {printedAt || new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
          <span>{school.name}</span>
        </div>
      </div>
      </div>
    </div>
  );
}

function InfoRow({ label, value, strong }) {
  return (
    <div style={{ display: 'flex', gap: '1.5mm', alignItems: 'baseline', borderBottom: '0.5pt dotted #bbb', paddingBottom: '0.6mm', minWidth: 0 }}>
      <span style={{ fontSize: '0.78em', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.4px', color: '#666', flexShrink: 0 }}>{label}:</span>
      <span style={{ fontWeight: strong ? 700 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value}</span>
    </div>
  );
}

function Stat({ label, value, primary, highlight }) {
  return (
    <div style={{ borderRadius: '1.5mm', padding: '1.6mm 2mm', textAlign: 'center', background: highlight ? primary : '#faf8f2', color: highlight ? '#fff' : 'inherit', border: highlight ? 'none' : '0.75pt solid #e3ddcf' }}>
      <div style={{ fontSize: '0.72em', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.6px', opacity: highlight ? 0.9 : 0.65 }}>{label}</div>
      <div style={{ fontSize: '1.5em', fontWeight: 800, lineHeight: 1.15 }}>{value}</div>
    </div>
  );
}

function ConductBox({ label, value, primary, wide }) {
  return (
    <div style={{ borderRadius: '1.5mm', border: '0.75pt solid #e3ddcf', padding: '1.5mm 2.5mm', gridColumn: wide ? 'span 1' : undefined }}>
      <div style={{ fontSize: '0.72em', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.6px', color: primary }}>{label}</div>
      <div style={{ fontWeight: 600 }}>{value || '—'}</div>
    </div>
  );
}

function CommentBox({ title, text, primary, signature }) {
  return (
    <div style={{ borderRadius: '1.5mm', border: '0.75pt solid #e3ddcf', padding: '1.8mm 2.5mm', minHeight: '13mm', background: '#fffdf8' }}>
      <div style={{ fontSize: '0.72em', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.6px', color: primary, marginBottom: '0.8mm' }}>{title}</div>
      <div style={{ fontStyle: text ? 'normal' : 'italic', color: text ? 'inherit' : '#999' }}>{text || 'No comment entered'}</div>
      {signature ? <div style={{ marginTop: '1.5mm', textAlign: 'right', fontSize: '0.85em', color: '#555' }}>— {signature}</div> : null}
    </div>
  );
}

function th(align, widthPct) {
  return { textAlign: align, padding: '1.4mm 2mm', width: `${widthPct}%`, fontWeight: 700, fontSize: '0.84em', textTransform: 'uppercase', letterSpacing: '0.4px' };
}
function td(align, strong) {
  return { textAlign: align, padding: '1.1mm 2mm', borderBottom: '0.5pt solid #e3ddcf', fontWeight: strong ? 600 : 400 };
}
