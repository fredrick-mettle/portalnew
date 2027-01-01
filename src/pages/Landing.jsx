// Public landing page shown at "/" when nobody is signed in. Sells METPORTAL to school
// owners and links to the parent results checker and the login screen.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen, WifiOff, FileText, Wallet, ClipboardCheck, BarChart3, SearchCheck,
  LogIn, UserPlus, Smartphone, Check, Phone, PlayCircle, X, MessageCircle, Sparkles,
} from 'lucide-react';
import { useApp } from '../ui/context.js';
import { Spinner } from '../ui/kit.jsx';
import { METPORTAL_PHONE, SUPPORT_WHATSAPP_URL } from '../lib/contact.js';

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
  const { enterDemo } = useApp();
  const [showVideo, setShowVideo] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoError, setDemoError] = useState('');

  async function onDemo() {
    setDemoBusy(true);
    setDemoError('');
    try {
      await enterDemo();
    } catch (err) {
      setDemoError(err.message || 'Could not open the demo. Please try again.');
    } finally {
      setDemoBusy(false);
    }
  }

  return (
    <div className="public-page relative isolate min-h-dvh bg-cream-100 text-slate-800 dark:bg-slate-950 dark:text-slate-100">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden print:hidden">
        <img src="/images/homepage-backdrop.jpg" alt="" className="h-full w-full object-cover opacity-35 dark:opacity-15" />
        <div className="absolute inset-0 bg-gradient-to-b from-brand-50/65 via-cream-100/75 to-cream-100 dark:from-slate-950/70 dark:via-slate-950/85 dark:to-slate-950" />
      </div>
      {/* Top bar */}
      <header className="mx-auto flex max-w-5xl flex-col items-start gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-center gap-2.5">
          <span className="flex size-10 items-center justify-center rounded-xl bg-brand-700 text-white dark:bg-brand-400 dark:text-brand-950">
            <BookOpen className="size-5" />
          </span>
          <div>
            <p className="font-display text-lg font-bold leading-tight text-brand-900 dark:text-brand-100">METPORTAL</p>
            <p className="text-[11px] leading-tight text-slate-500 dark:text-slate-400">Results &amp; report cards</p>
          </div>
        </div>
        <nav className="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
          <Link to="/faq" className="btn btn-sm text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-slate-800">FAQ</Link>
          <Link to="/check" className="btn btn-sm text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-slate-800">Check results</Link>
          <Link to="/login" className="btn btn-sm bg-brand-700 text-white shadow-sm hover:bg-brand-800 dark:bg-brand-400 dark:text-brand-950 dark:hover:bg-brand-300"><LogIn className="size-4" />Log in</Link>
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
        <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-slate-600 dark:text-slate-300 sm:text-lg">
          METPORTAL keeps students, results, report cards, fees and attendance for Ghanaian basic schools
          in one simple app. It works offline and syncs across all your school&rsquo;s devices.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Link to="/login?mode=register" className="btn bg-brand-600 px-5 py-2.5 text-base text-white shadow-sm hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-950 dark:hover:bg-brand-300"><UserPlus className="size-5" />Register your school</Link>
          <Link to="/check" className="btn border border-brand-200 bg-white px-5 py-2.5 text-base text-brand-700 shadow-sm hover:bg-brand-50 dark:border-brand-800 dark:bg-slate-900 dark:text-brand-200 dark:hover:bg-slate-800"><SearchCheck className="size-5" />Check exam results</Link>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          <button type="button" onClick={() => setShowVideo(true)} className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-brand-800 hover:underline dark:text-brand-300">
            <PlayCircle className="size-5" />Watch how it works (2 min)
          </button>
          <button
            type="button"
            onClick={onDemo}
            disabled={demoBusy}
            className="btn border border-brand-200 bg-white px-4 py-2 text-sm text-brand-800 shadow-sm hover:bg-brand-50 dark:border-brand-800 dark:bg-slate-900 dark:text-brand-200 dark:hover:bg-slate-800"
            title="Loads a sample school on this device only"
          >
            {demoBusy ? <Spinner /> : <Sparkles className="size-4" />}Try the demo school
          </button>
        </div>
        {demoError ? <p className="mt-3 text-sm text-red-600 dark:text-red-400" role="alert">{demoError}</p> : null}
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">14-day free trial · No card needed · GH₵100/month after · Demo data stays on this device</p>
      </section>

      {/* Features */}
      <section className="mx-auto max-w-5xl px-4 pb-12 sm:px-6">
        <h2 className="mb-6 text-center font-display text-2xl font-bold text-brand-900 dark:text-brand-100">Everything a school office needs</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="card border-brand-200 dark:border-slate-800 p-5">
              <span className="mb-3 flex size-10 items-center justify-center rounded-xl bg-brand-100 text-brand-800 dark:bg-brand-400/15 dark:text-brand-200">
                <f.icon className="size-5" />
              </span>
              <h3 className="mb-1 font-semibold text-slate-900 dark:text-slate-50">{f.title}</h3>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Product preview — drawn with plain markup so it stays sharp offline */}
      <section className="mx-auto max-w-5xl px-4 pb-12 sm:px-6">
        <h2 className="mb-2 text-center font-display text-2xl font-bold text-brand-900 dark:text-brand-100">See it in action</h2>
        <p className="mb-2 text-center text-sm text-slate-600 dark:text-slate-300">A terminal report card printed on one A4 sheet — and the same result on a parent&rsquo;s phone.</p>
        <p className="mb-6 text-center">
          <button type="button" onClick={() => setShowVideo(true)} className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-brand-800 hover:underline dark:text-brand-300">
            <PlayCircle className="size-5" />Watch the 2-minute walkthrough video
          </button>
        </p>
        <div className="grid items-start gap-6 lg:grid-cols-[1.4fr_1fr]">
          {/* Mini report card */}
          <div className="card border-brand-200 dark:border-slate-800 mx-auto w-full max-w-md overflow-hidden p-0" role="img" aria-label="Example terminal report card">
            <div className="bg-brand-800 px-5 py-3 text-center text-white dark:bg-brand-950">
              <p className="font-display text-base font-bold">SUNRISE BASIC SCHOOL</p>
              <p className="text-[11px] text-brand-100">Motto: Knowledge is light · TERMINAL REPORT</p>
            </div>
            <div className="p-4 text-xs">
              <div className="mb-3 flex flex-wrap justify-between gap-2">
                <div>
                  <p className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">Ama Serwaa Mensah</p>
                  <p className="text-slate-500 dark:text-slate-400">Basic 4 · Term 1, 2026/2027 · Position 3rd of 28</p>
                </div>
                <div className="flex gap-1.5">
                  <span className="rounded-lg bg-brand-50 px-2 py-1 font-semibold text-brand-900 dark:bg-slate-800 dark:text-brand-200">Avg 72.4%</span>
                  <span className="rounded-lg bg-gold-200 px-2 py-1 font-semibold text-brand-950 dark:bg-gold-500/20 dark:text-gold-300">Grade 2</span>
                </div>
              </div>
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-brand-50 text-[10px] uppercase tracking-wide text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    <th className="px-2 py-1.5 font-semibold">Subject</th><th className="px-1.5 py-1.5 text-center font-semibold">Class</th><th className="px-1.5 py-1.5 text-center font-semibold">Exam</th><th className="px-1.5 py-1.5 text-center font-semibold">Total</th><th className="px-1.5 py-1.5 text-center font-semibold">Grade</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-brand-200/60 dark:divide-slate-800">
                  {[['English Language', '38', '67', '52.5', '3'], ['Mathematics', '41', '70', '55.5', '3'], ['Integrated Science', '44', '78', '61.0', '2'], ['Social Studies', '40', '74', '57.0', '3']].map((r) => (
                    <tr key={r[0]}><td className="px-2 py-1.5 font-medium text-slate-800 dark:text-slate-100">{r[0]}</td><td className="px-1.5 py-1.5 text-center">{r[1]}</td><td className="px-1.5 py-1.5 text-center">{r[2]}</td><td className="px-1.5 py-1.5 text-center font-bold">{r[3]}</td><td className="px-1.5 py-1.5 text-center font-semibold">{r[4]}</td></tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-3 grid grid-cols-3 gap-1.5 text-center">
                <span className="rounded-lg bg-brand-50 px-1 py-1.5 dark:bg-slate-800"><span className="block text-[9px] uppercase tracking-wide text-slate-500">Attendance</span><span className="font-bold text-slate-800 dark:text-slate-100">58/61</span></span>
                <span className="rounded-lg bg-brand-50 px-1 py-1.5 dark:bg-slate-800"><span className="block text-[9px] uppercase tracking-wide text-slate-500">Conduct</span><span className="font-bold text-slate-800 dark:text-slate-100">Excellent</span></span>
                <span className="rounded-lg bg-brand-50 px-1 py-1.5 dark:bg-slate-800"><span className="block text-[9px] uppercase tracking-wide text-slate-500">Fees</span><span className="font-bold text-brand-700 dark:text-brand-300">Paid</span></span>
              </div>
              <p className="mt-2 text-[10px] italic text-slate-500 dark:text-slate-400">&ldquo;A very steady term. Keep reading every day.&rdquo; — Class Teacher</p>
            </div>
          </div>
          {/* Mini phone: parent checker */}
          <div className="mx-auto w-full max-w-[260px]" role="img" aria-label="Example of the parent results checker on a phone">
            <div className="rounded-[2rem] border-4 border-slate-800 bg-white p-3 shadow-pop dark:border-slate-700 dark:bg-slate-900">
              <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
              <p className="text-center font-display text-sm font-bold text-brand-900 dark:text-brand-100">Check exam results</p>
              <div className="mt-2 space-y-1.5 text-[10px]">
                <div className="rounded-lg border border-slate-200 px-2 py-1.5 text-slate-600 dark:border-slate-700 dark:text-slate-300">Sunrise Basic School ▾</div>
                <div className="rounded-lg border border-slate-200 px-2 py-1.5 text-slate-600 dark:border-slate-700 dark:text-slate-300">Index no.: SBS-014</div>
                <div className="rounded-lg border border-slate-200 px-2 py-1.5 text-slate-600 dark:border-slate-700 dark:text-slate-300">Date of birth: 12/05/2016</div>
                <div className="rounded-lg bg-brand-700 py-1.5 text-center font-semibold text-white">Check result</div>
                <div className="mt-2 rounded-xl bg-brand-50 p-2 dark:bg-slate-800">
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-50">Ama Serwaa Mensah</p>
                  <p className="text-[9px] text-slate-500 dark:text-slate-400">Basic 4 · Term 1, 2026/2027</p>
                  <div className="mt-1.5 flex justify-between text-center">
                    <span><span className="block text-[8px] uppercase text-slate-500">Average</span><span className="font-bold text-brand-900 dark:text-brand-100">72.4%</span></span>
                    <span><span className="block text-[8px] uppercase text-slate-500">Position</span><span className="font-bold text-brand-900 dark:text-brand-100">3rd</span></span>
                    <span><span className="block text-[8px] uppercase text-slate-500">Fees</span><span className="font-bold text-brand-700 dark:text-brand-300">Paid</span></span>
                  </div>
                </div>
              </div>
            </div>
            <p className="mt-2 text-center text-xs text-slate-500 dark:text-slate-400">Parents see the result on any phone — no account needed.</p>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="border-y border-brand-200/70 bg-white/60 py-12 dark:border-slate-800 dark:bg-slate-900/40">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <h2 className="mb-8 text-center font-display text-2xl font-bold text-brand-900 dark:text-brand-100">Up and running in an afternoon</h2>
          <div className="grid gap-6 sm:grid-cols-3">
            {STEPS.map((s, i) => (
              <div key={s.title} className="text-center">
                <span className="mx-auto mb-3 flex size-10 items-center justify-center rounded-full bg-brand-700 font-display text-lg font-bold text-white dark:bg-brand-400 dark:text-brand-950">{i + 1}</span>
                <h3 className="mb-1 font-semibold text-slate-900 dark:text-slate-50">{s.title}</h3>
                <p className="mx-auto max-w-xs text-sm leading-relaxed text-slate-600 dark:text-slate-300">{s.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Testimonials. SAMPLE quotes — replace with real feedback from schools before
          running ads; keep the same markup and length. */}
      <section className="mx-auto max-w-5xl px-4 pt-12 sm:px-6">
        <h2 className="mb-6 text-center font-display text-2xl font-bold text-brand-900 dark:text-brand-100">What schools are saying</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {[
            { quote: 'Report cards used to take us a whole week of the holidays. Now I print a whole class in one evening.', who: 'Headteacher', where: 'Private basic school, Kumasi' },
            { quote: 'When the network is down, we still enter scores and attendance. Everything syncs when it comes back.', who: 'School administrator', where: 'Private basic school, Accra' },
            { quote: 'Parents no longer queue in my office to ask for results — they check on their phones.', who: 'Headteacher', where: 'Private basic school, Central Region' },
          ].map((t) => (
            <figure key={t.who + t.where} className="card border-brand-200 dark:border-slate-800 flex flex-col p-5">
              <blockquote className="flex-1 text-sm leading-relaxed text-slate-700 dark:text-slate-200">&ldquo;{t.quote}&rdquo;</blockquote>
              <figcaption className="mt-3 text-xs text-slate-500 dark:text-slate-400"><span className="font-semibold text-slate-700 dark:text-slate-200">{t.who}</span> · {t.where}</figcaption>
            </figure>
          ))}
        </div>
      </section>

      {/* Pricing + parents */}
      <section className="mx-auto grid max-w-5xl gap-4 px-4 py-12 sm:px-6 lg:grid-cols-2">
        <div className="card border-brand-200 dark:border-slate-800 p-6">
          <h2 className="mb-1 font-display text-2xl font-bold text-brand-900 dark:text-brand-100">Simple pricing</h2>
          <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">One flat fee for the whole school — every class, every teacher, every device.</p>
          <p className="mb-4"><span className="font-display text-4xl font-bold text-brand-900 dark:text-brand-100">GH₵100</span><span className="text-sm text-slate-500 dark:text-slate-400"> / month per school</span></p>
          <ul className="mb-5 space-y-2 text-sm text-slate-700 dark:text-slate-200">
            {['14-day free trial — full features, no card needed', 'Pay easily with Mobile Money every month', 'Unlimited students, classes and devices', 'Free updates and support on WhatsApp'].map((item) => (
              <li key={item} className="flex items-start gap-2"><Check className="mt-0.5 size-4 shrink-0 text-brand-600 dark:text-brand-400" />{item}</li>
            ))}
          </ul>
          <p className="mb-4 rounded-xl bg-brand-100/70 px-3 py-2 text-sm dark:bg-slate-800/70">
            <span className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-100"><Phone className="size-4" />MoMo: {METPORTAL_PHONE}</span>
            <span className="text-xs text-slate-600 dark:text-slate-300">Account name: FREDRICK OFORI METTLE</span>
          </p>
          <Link to="/login?mode=register" className="btn w-full bg-brand-600 text-white shadow-sm hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-950 dark:hover:bg-brand-300"><UserPlus className="size-4" />Start the free trial</Link>
        </div>
        <div className="card border-brand-200 dark:border-slate-800 flex flex-col p-6">
          <h2 className="mb-1 font-display text-2xl font-bold text-brand-900 dark:text-brand-100">Parent or guardian?</h2>
          <p className="mb-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            Your school can publish terminal results on METPORTAL. Pick the school, enter your ward&rsquo;s index number
            and date of birth, and see the full result — subjects, grades, position, attendance and remarks — on your phone.
          </p>
          <ul className="mb-5 space-y-2 text-sm text-slate-700 dark:text-slate-200">
            {['No account or password needed', 'Works on any phone browser', 'Print or screenshot the result sheet'].map((item) => (
              <li key={item} className="flex items-start gap-2"><Check className="mt-0.5 size-4 shrink-0 text-brand-600 dark:text-brand-400" />{item}</li>
            ))}
          </ul>
          <div className="mt-auto">
            <Link to="/check" className="btn w-full bg-brand-700 text-white shadow-sm hover:bg-brand-800 dark:bg-brand-400 dark:text-brand-950 dark:hover:bg-brand-300"><SearchCheck className="size-4" />Check results now</Link>
            <p className="mt-2 text-center text-xs text-slate-500 dark:text-slate-400">Only schools that switched the checker on are listed.</p>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-brand-200/70 py-6 dark:border-slate-800">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-3 px-4 text-sm text-slate-500 dark:text-slate-400 sm:flex-row sm:px-6">
          <p><span className="font-display font-bold text-brand-900 dark:text-brand-100">METPORTAL</span> — results, report cards, fees &amp; attendance for basic schools in Ghana.</p>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            <Link to="/faq" className="font-medium text-brand-800 hover:underline dark:text-brand-300">FAQ</Link>
            <a href={SUPPORT_WHATSAPP_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-800 hover:underline dark:text-brand-300"><MessageCircle className="size-3.5" />WhatsApp support</a>
            <Link to="/check" className="font-medium text-brand-800 hover:underline dark:text-brand-300">Check results</Link>
            <Link to="/login" className="font-medium text-brand-800 hover:underline dark:text-brand-300">Log in</Link>
            <Link to="/privacy" className="font-medium text-brand-800 hover:underline dark:text-brand-300">Privacy</Link>
            <Link to="/terms" className="font-medium text-brand-800 hover:underline dark:text-brand-300">Terms</Link>
            <Link to="/cookies" className="font-medium text-brand-800 hover:underline dark:text-brand-300">Cookies</Link>
          </div>
        </div>
      </footer>

      {/* Walkthrough video modal */}
      {showVideo ? (
        <div className="public-video-modal fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/75 p-4" role="dialog" aria-label="METPORTAL walkthrough video" onClick={() => setShowVideo(false)}>
          <div className="w-full min-w-0 max-w-3xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-white">
              <p className="font-display text-sm font-bold">How METPORTAL works — 2 min 30 s</p>
              <button type="button" onClick={() => setShowVideo(false)} aria-label="Close video" className="cursor-pointer rounded-full p-1.5 hover:bg-white/20"><X className="size-5" /></button>
            </div>
            {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
            <video controls autoPlay playsInline className="w-full rounded-2xl shadow-2xl" src="/metportal-walkthrough.mp4">
              Sorry, your browser cannot play this video. <a href="/metportal-walkthrough.mp4" className="underline">Download it instead</a>.
            </video>
          </div>
        </div>
      ) : null}
    </div>
  );
}
