// Onboarding guide: a short, plain-language walk through everything in SchoolPortal,
// with links straight to each page. Works for every role; steps note who they are for.
import { Link } from 'react-router-dom';
import {
  Compass, School, GraduationCap, ClipboardList, FileText, CalendarCheck, Wallet,
  MessageSquareText, CalendarClock, ChartNoAxesColumn, RefreshCw, Users, WifiOff, ArrowRight, CheckCircle2,
} from 'lucide-react';
import { PageHeader, Card, Chip } from '../ui/kit.jsx';

const STEPS = [
  {
    to: '/settings', icon: School, title: '1. Set up your school', who: 'School admin · Headteacher',
    body: 'Add the school profile (name, logo, phone, headteacher), the academic year with its three terms, your classes, subjects, and staff.',
    points: [
      'Settings → School profile: name, motto, logo, phone.',
      'Settings → Years, terms & classes: one year with 3 terms, then your classes (KG 1 – JHS 3).',
      'Settings → Staff: create a login for every teacher and the accountant.',
      'Settings → Grading & weights: class/exam split (default 50/50) and the grade scale.',
    ],
  },
  {
    to: '/setup', icon: Compass, title: '2. Or use the setup wizard', who: 'School admin · Headteacher',
    body: 'A new school can be set up in about 3 minutes with the guided wizard: profile → year & terms → classes → subjects → teachers → grading. Everything can be changed later in Settings.',
    points: ['The wizard opens on first sign-in and is always available at School Setup.'],
  },
  {
    to: '/students', icon: GraduationCap, title: '3. Add your students', who: 'School admin · Headteacher · Class teacher',
    body: 'Register each student with name, class, guardian name and phone. You can import a list from CSV and add a photo for report cards.',
    points: [
      'Students → Add student: name, class, gender, guardian phone, photo.',
      'Use Import CSV to bring in a class list in one go.',
      'Enrollments are kept per year, so promotion (Settings) carries the class forward.',
    ],
  },
  {
    to: '/results', icon: ClipboardList, title: '4. Enter scores', who: 'School admin · Headteacher · Class teacher · Subject teacher',
    body: 'Pick a class, term and subject, type the class score and exam score — totals, grades and positions are calculated for you. The broadsheet shows the whole class, and Comments & conduct fills report-card remarks.',
    points: [
      'Results → Score entry: scores save as you type; only 0–100 (or your max) is accepted.',
      'Results → Broadsheet: totals, averages, positions and grades for the class.',
      'Results → Comments & conduct: conduct rating and comments for each report card.',
      'Lock a term when marking is finished — scores can no longer change.',
    ],
  },
  {
    to: '/reports', icon: FileText, title: '5. Print report cards', who: 'School admin · Headteacher · Class teacher',
    body: 'Preview each report card, edit the template once for the whole school, then print one card or the whole class and choose “Save as PDF” in the print dialog.',
    points: [
      'Reports → Report cards: pick class, term and student, then Print.',
      'Reports → Template: turn sections on/off and edit the labels.',
      'Reports → Broadsheet / End-of-year report: printable class summary and annual averages.',
    ],
  },
  {
    to: '/attendance', icon: CalendarCheck, title: '6. Take daily attendance', who: 'School admin · Headteacher · Class teacher',
    body: 'Open Attendance, pick the class and date, and tap Present for everyone, then change the few who are absent or late. Term totals feed the report card.',
    points: ['Mark the whole class present in one tap, then fix individual students.'],
  },
  {
    to: '/fees', icon: Wallet, title: '7. Fees, payments and receipts', who: 'School admin · Headteacher · Accountant',
    body: 'Create the term’s fee structure, record payments (MoMo, cash or bank) and the app keeps every balance, receipt number and debtor list up to date.',
    points: [
      'Fees → Fee structure: items like Tuition, Examination, PTA.',
      'Fees → Payments & balances: record a payment per student; receipts print with a receipt number.',
      'Fees → Debtors: every student with an outstanding balance.',
    ],
  },
  {
    to: '/messages', icon: MessageSquareText, title: '8. Message parents', who: 'School admin · Headteacher · Class teacher · Accountant',
    body: 'Use ready-made templates (fee reminder, payment received, results ready) with the student and guardian details filled in, then open WhatsApp or copy the message.',
    points: ['Messages → Templates: edit the wording once; placeholders like {{student}} and {{balance}} are filled automatically.'],
  },
  {
    to: '/timetable', icon: CalendarClock, title: '9. Build the timetable', who: 'School admin · Headteacher · Class teacher · Subject teacher',
    body: 'Add lessons per class, day and period. The timetable warns you when a class or a teacher is booked twice in the same period.',
    points: ['Timetable → Add lesson: class, day, period, subject and teacher. The clash check runs as you choose.'],
  },
  {
    to: '/analytics', icon: ChartNoAxesColumn, title: '10. See how the class is doing', who: 'School admin · Headteacher · Accountant',
    body: 'Class average, highest and lowest, pass rate, and the top and bottom students for the selected term.',
  },
  {
    to: '/sync', icon: RefreshCw, title: '11. Sync and back up', who: 'Everyone',
    body: 'Everything is saved on this device first and works with no internet. When you are online, changes sync to your other devices; the encrypted backup keeps a copy you can restore anywhere.',
    points: [
      'Sync & Backup → Status: what is waiting to sync, and the conflict log.',
      'Sync & Backup → Backup & restore: download an encrypted backup with a passphrase of your choice.',
      'Sync & Backup → Subscription: pay the monthly MoMo fee and see the paid-until date.',
      'Staff only see their own classes and subjects when they sync.',
    ],
  },
  {
    to: '/settings', icon: Users, title: '12. Add staff and set roles', who: 'School admin',
    body: 'Give each teacher, the headteacher and the accountant their own login. Class teachers only see their class; subject teachers only the subjects they are assigned.',
    points: ['Settings → Staff: add staff, set a password, choose the role, deactivate when they leave.'],
  },
  {
    to: '/settings?tab=preferences', icon: WifiOff, title: '13. Use it on a phone, offline', who: 'Everyone',
    body: 'Open the site in your phone browser and use “Add to Home screen” so it opens like an app. It keeps working with no network — read and write as usual; changes sync as soon as internet returns.',
    points: ['Settings → Language & appearance: English, Twi, Ga, Ewe; light or dark mode.'],
  },
];

export default function Guide() {
  return (
    <div>
      <PageHeader title="Onboarding guide" icon={Compass}
        subtitle="A quick walk through SchoolPortal, from setting up your school to printing report cards." />

      <Card className="mb-5 p-5">
        <div className="flex flex-wrap items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"><CheckCircle2 className="size-5" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">The one rule to remember</h2>
            <p className="mt-1 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
              Every change is saved on this device first. Nothing is lost if the internet drops — changes wait in the outbox and
              sync by themselves when you are back online. Different roles see different pages: teachers only see their own classes and subjects.
            </p>
          </div>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {STEPS.map((s) => (
          <Card key={s.title} className="flex flex-col p-5">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-cream-200 text-brand-800 dark:bg-zinc-800 dark:text-brand-300"><s.icon className="size-5" /></span>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">{s.title}</h3>
                <Chip tone="zinc" className="mt-1">{s.who}</Chip>
              </div>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">{s.body}</p>
            {s.points?.length ? (
              <ul className="mt-3 space-y-1.5 text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-300">
                {s.points.map((p) => (
                  <li key={p} className="flex gap-2">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-gold-500" />
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="mt-auto pt-4">
              <Link to={s.to} className="btn-secondary btn-sm">Open <ArrowRight className="size-3.5" /></Link>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
