// Share helpers: pre-filled WhatsApp (wa.me) messages for report results, the checker link
// and the "results are ready" announcement. Pure functions — the pages open the links.
import { whatsappLink } from './calc/messages.js';

/** The public results-checker link parents use. */
export function checkerUrl(origin = (typeof window !== 'undefined' ? window.location.origin : '')) {
  return `${origin}/check`;
}

const ord = (n) => {
  if (n == null) return '';
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

/** Result summary for one student, as a WhatsApp message to their guardian. */
export function reportShareMessage({ schoolName, studentName, termName, yearName, average, position, classSize, grade, url }) {
  const lines = [
    `${schoolName || 'School'} — ${termName || 'Term'} ${yearName || ''} results`.replace(/\s+/g, ' ').trim(),
    `Student: ${studentName}`,
  ];
  if (average !== null && average !== undefined) lines.push(`Average: ${Number(average).toFixed(1)}%${grade ? ` (Grade ${grade})` : ''}`);
  if (position) lines.push(`Position: ${ord(position)} of ${classSize}`);
  if (url) {
    lines.push('');
    lines.push(`See the full result sheet online: ${url}`);
    lines.push('(School, then index number + date of birth)');
  }
  return lines.join('\n');
}

/** Invite parents to use the online results checker. */
export function checkerInviteMessage({ schoolName, url }) {
  return `${schoolName || 'Our school'} results can now be checked online on any phone:\n${url}\n\nPick the school, enter the student's index number and date of birth. No app or password needed.`;
}

/** "Results are ready" announcement for a whole term. */
export function resultsReadyMessage({ schoolName, termName, url }) {
  return `${schoolName || 'School'}: ${termName || 'Term'} results are ready! 🎉\nParents can check them here: ${url}\n\nPick the school, then enter the student's index number and date of birth.`;
}

/** Open WhatsApp with a pre-filled message. No phone = WhatsApp asks which chat/group. */
export function shareOnWhatsApp(phone, message) {
  const url = whatsappLink(phone || '', message);
  window.open(url, '_blank', 'noopener');
  return url;
}
