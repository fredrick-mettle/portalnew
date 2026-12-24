// Public landing page shown at "/" when nobody is signed in. Sells METPORTAL to school
// owners and links to the parent results checker and the login screen.
import { Link } from 'react-router-dom';
import {
  BookOpen, WifiOff, FileText, Wallet, ClipboardCheck, BarChart3, SearchCheck,
  LogIn, UserPlus, Smartphone, Check, Phone,
} from 'lucide-react';

const FEATURES = [
  {
    icon: WifiOff,
    title: 'Works offline',
    text: 'Enter scores, mark attendance and record payments with no internet. Everything syncs by itself when you are back online.',
  },
  {
    icon: FileText,
    title: 'Report cards that impress',
    text: 'Beautiful terminal report cards with grades, positions and remarks — printed one per A4 sheet, ready to sign.',
  },
  {
    icon: BarChart3,
    title: 'Results & broadsheets',
    text: 'Enter class scores and exams once. Totals, averages, grades and class positions compute themselves.',
  },
  {
    icon: Wallet,
    title: 'Fees & receipts',
    text: 'Fee structures per class and term, MoMo and cash payments, numbered printable receipts, arrears and debtors lists.',
  },
  {
    icon: ClipboardCheck,
    title: 'Attendance',
    text: 'Daily class registers on the phone. Totals and percentages print straight onto the report card.',
  },
  {
    icon: SearchCheck,
    title: 'Parent results checker',
    text: 'Parents check their ward\u2019s results online with the index number — no account needed. You stay in control with an on/off switch.',
  },
];

const STEPS = [
  { title: 'Register the school', text: 'Create the school account in two minutes and start the 14-day free trial.' },
  { title: 'Set up classes & subjects', text: 'Add your classes, subjects, terms and students — or import the students from Excel.' },
  { title: 'Teach, enter, print', text: 'Enter scores and attendance as the term goes, then print report cards for every class.' },
];

export default function Landing() {
  return (
    <div className="min-h-dvh bg-cream-100 text-zinc-800 dark:bg-zinc-950 dark:text-zinc-100">
      {/* Top bar */}
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
        <div className="flex items-center gap-2.5">
          <span className="flex size-10 items-center justify-center rounded-xl bg-brand-700 text-white dark:bg-brand-500 dark:text-brand-950">
            <BookOpen className="size-5" />
          </span>
          <div>
            <p className="font-display text-lg font-bold leading-tight text-brand-900 dark:text-brand-100">METPORTAL</p>
            <p className="text-[11px] leading-tight text-zinc-500 dark:text-zinc-400">Results &amp; report cards</p>
          </div>
        </div>
        <nav className="flex items-center gap-2">
          <Link to="/check" className="btn-ghost btn-sm">Check results</Link>
          <Link to="/login" className="btn-primary btn-sm"><LogIn className="size-4" />Log in</Link>
        </nav>
      </header>

      {/* Hero */}
      <section className="mx-auto max-w-5xl px-4 pb-10 pt-8 text-center sm:px-6 sm:pt-14">
        <p className="mx-auto mb-4 inline-flex items-center gap-1.5 rounded-full bg-gold-200 px-3 py-1 text-xs font-semibold text-brand-950 dark:bg-gold-500/20 dark:text-gold-300">
          <Smartphone className="size-3.5" />Installs on any phone · works offline
        </p>
        <h1 className="mx-auto max-w-3xl font-display text-4xl font-bold leading-tight tracking-tight text-brand-900 dark:text-brand-100 sm:text-5xl">
          Run your school — even when the internet doesn&rsquo;t.
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-zinc-600 dark:text-zinc-300 sm:text-lg">
          METPORTAL keeps students, results, report cards, fees and attendance for Ghanaian basic schools
          in one simple app. It works offline and syncs across all your school&rsquo;s devices.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Link to="/login?mode=register" className="btn-gold px-5 py-2.5 text-base"><UserPlus className="size-5" />Register your school</Link>
          <Link to="/check" className="btn-secondary px-5 py-2.5 text-base"><SearchCheck className="size-5" />Check exam results</Link>
        </div>
        <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">14-day free trial · No card needed · GH₵100/month after</p>
      </section>

      {/* Features */}
      <section className="mx-auto max-w-5xl px-4 pb-12 sm:px-6">
        <h2 className="mb-6 text-center font-display text-2xl font-bold text-brand-900 dark:text-brand-100">Everything a school office needs</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="card p-5">
              <span className="mb-3 flex size-10 items-center justify-center rounded-xl bg-brand-100 text-brand-800 dark:bg-brand-500/15 dark:text-brand-200">
                <f.icon className="size-5" />
              </span>
              <h3 className="mb-1 font-semibold text-zinc-900 dark:text-zinc-50">{f.title}</h3>
              <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section className="border-y border-cream-300/70 bg-white/60 py-12 dark:border-zinc-800 dark:bg-zinc-900/40">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <h2 className="mb-8 text-center font-display text-2xl font-bold text-brand-900 dark:text-brand-100">Up and running in an afternoon</h2>
          <div className="grid gap-6 sm:grid-cols-3">
            {STEPS.map((s, i) => (
              <div key={s.title} className="text-center">
                <span className="mx-auto mb-3 flex size-10 items-center justify-center rounded-full bg-brand-700 font-display text-lg font-bold text-white dark:bg-brand-500 dark:text-brand-950">{i + 1}</span>
                <h3 className="mb-1 font-semibold text-zinc-900 dark:text-zinc-50">{s.title}</h3>
                <p className="mx-auto max-w-xs text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">{s.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing + parents */}
      <section className="mx-auto grid max-w-5xl gap-4 px-4 py-12 sm:px-6 lg:grid-cols-2">
        <div className="card p-6">
          <h2 className="mb-1 font-display text-2xl font-bold text-brand-900 dark:text-brand-100">Simple pricing</h2>
          <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-300">One flat fee for the whole school — every class, every teacher, every device.</p>
          <p className="mb-4"><span className="font-display text-4xl font-bold text-brand-900 dark:text-brand-100">GH₵100</span><span className="text-sm text-zinc-500 dark:text-zinc-400"> / month per school</span></p>
          <ul className="mb-5 space-y-2 text-sm text-zinc-700 dark:text-zinc-200">
            {['14-day free trial — full features, no card needed', 'Pay easily with Mobile Money every month', 'Unlimited students, classes and devices', 'Free updates and support on WhatsApp'].map((item) => (
              <li key={item} className="flex items-start gap-2"><Check className="mt-0.5 size-4 shrink-0 text-brand-600 dark:text-brand-400" />{item}</li>
            ))}
          </ul>
          <p className="mb-4 rounded-xl bg-cream-200/70 px-3 py-2 text-sm dark:bg-zinc-800/70">
            <span className="flex items-center gap-2 font-semibold text-zinc-800 dark:text-zinc-100"><Phone className="size-4" />MoMo: 0541122652</span>
            <span className="text-xs text-zinc-600 dark:text-zinc-300">Account name: FREDRICK OFORI METTLE</span>
          </p>
          <Link to="/login?mode=register" className="btn-gold w-full"><UserPlus className="size-4" />Start the free trial</Link>
        </div>
        <div className="card flex flex-col p-6">
          <h2 className="mb-1 font-display text-2xl font-bold text-brand-900 dark:text-brand-100">Parent or guardian?</h2>
          <p className="mb-4 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
            Your school can publish terminal results on METPORTAL. Pick the school, enter your ward&rsquo;s index number
            and date of birth, and see the full result — subjects, grades, position, attendance and remarks — on your phone.
          </p>
          <ul className="mb-5 space-y-2 text-sm text-zinc-700 dark:text-zinc-200">
            {['No account or password needed', 'Works on any phone browser', 'Print or screenshot the result sheet'].map((item) => (
              <li key={item} className="flex items-start gap-2"><Check className="mt-0.5 size-4 shrink-0 text-brand-600 dark:text-brand-400" />{item}</li>
            ))}
          </ul>
          <div className="mt-auto">
            <Link to="/check" className="btn-primary w-full"><SearchCheck className="size-4" />Check results now</Link>
            <p className="mt-2 text-center text-xs text-zinc-500 dark:text-zinc-400">Only schools that switched the checker on are listed.</p>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-cream-300/70 py-6 dark:border-zinc-800">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-3 px-4 text-sm text-zinc-500 dark:text-zinc-400 sm:flex-row sm:px-6">
          <p><span className="font-display font-bold text-brand-900 dark:text-brand-100">METPORTAL</span> — results, report cards, fees &amp; attendance for basic schools in Ghana.</p>
          <div className="flex items-center gap-4">
            <Link to="/check" className="font-medium text-brand-800 hover:underline dark:text-brand-300">Check results</Link>
            <Link to="/login" className="font-medium text-brand-800 hover:underline dark:text-brand-300">Log in</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
