// "Results are ready" nudge for admins: when a term's score grid is mostly filled in,
// offer to tell parents (WhatsApp message with the checker link) and remember the
// dismissal per term in the school's settings so it only shows once.
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Megaphone, MessageCircle, X } from 'lucide-react';
import { db } from '../db/db.js';
import { getSetting, saveSetting } from '../db/repo.js';
import { currentYear, yearClasses, yearTerms } from '../db/useLive.js';
import { termResultsCoverage, readyTerm } from '../lib/calc/readiness.js';
import { checkerUrl, resultsReadyMessage, shareOnWhatsApp } from '../lib/share.js';
import { Banner, toast } from './kit.jsx';

const CAN_SEE = ['school_admin', 'headteacher'];

export default function ResultsReadyBanner({ school, role, className = '' }) {
  const data = useLiveQuery(async () => {
    if (!school?.id || !CAN_SEE.includes(role)) return null;
    const schoolId = school.id;
    const [years, terms, classes, enrollments, classSubjects] = await Promise.all([
      db.academicYears.where('school_id').equals(schoolId).toArray(),
      db.terms.toArray(),
      db.classes.where('school_id').equals(schoolId).toArray(),
      db.enrollments.where('school_id').equals(schoolId).toArray(),
      db.classSubjects.toArray(),
    ]);
    const live = (rows) => rows.filter((r) => !r.deleted_at);
    const year = currentYear(live(years));
    if (!year) return null;
    const tList = yearTerms(live(terms), year.id);
    const cList = yearClasses(live(classes), year.id);
    const eList = live(enrollments).filter((e) => e.year_id === year.id);
    const coverageByTerm = {};
    for (const t of tList) {
      const entries = (await db.scoreEntries.where('term_id').equals(t.id).toArray()).filter((r) => !r.deleted_at);
      coverageByTerm[t.id] = termResultsCoverage({ classes: cList, enrollments: eList, classSubjects: live(classSubjects), scoreEntries: entries });
    }
    const ready = readyTerm({ terms: tList, coverageByTerm });
    if (!ready) return null;
    const checker = await getSetting(schoolId, 'results_checker', { enabled: false });
    const announced = (await getSetting(schoolId, 'results_announced', {})) || {};
    return { ready, checkerOn: Boolean(checker?.enabled), announced };
  }, [school?.id, role]);

  if (!data) return null;
  const { ready, checkerOn, announced } = data;
  if (announced[ready.term.id]) return null;
  const percent = Math.round(ready.coverage.pct * 100);

  async function dismiss(markShared) {
    const next = { ...(announced || {}), [ready.term.id]: { at: new Date().toISOString(), shared: Boolean(markShared) } };
    await saveSetting(school.id, 'results_announced', next);
    if (markShared) toast('Marked as announced to parents');
  }

  function share() {
    shareOnWhatsApp('', resultsReadyMessage({ schoolName: school.name, termName: ready.term.name, url: checkerUrl() }));
    dismiss(true);
  }

  return (
    <Banner tone="success" className={className} icon={Megaphone}
      title={`${ready.term.name} results look ready (${percent}% of scores entered)`}
      action={(
        <div className="flex flex-wrap items-center gap-2">
          {checkerOn ? (
            <button type="button" className="btn-primary btn-sm" onClick={share}><MessageCircle className="size-4" />Tell parents on WhatsApp</button>
          ) : (
            <Link to="/settings?tab=profile" className="btn-primary btn-sm">Turn on the parent checker</Link>
          )}
          <button type="button" className="btn-ghost btn-sm" onClick={() => dismiss(false)} aria-label="Dismiss"><X className="size-4" /></button>
        </div>
      )}>
      {checkerOn
        ? 'Send the parents the checker link so they can see their ward\u2019s result.'
        : 'Scores are in — switch on the public results checker so parents can see results online.'}
    </Banner>
  );
}
