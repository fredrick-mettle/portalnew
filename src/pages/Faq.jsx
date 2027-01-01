// Public frequently asked questions and support contact (/faq).
import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ChevronDown, HelpCircle, MessageCircle, Phone } from 'lucide-react';
import { METPORTAL_PHONE, SUPPORT_WHATSAPP_URL } from '../lib/contact.js';

const FAQS = [
  {
    question: 'How do I set up my school?',
    answer: 'Choose “Register your school” on the homepage or login page. You get a 14-day free trial. Then add your classes, subjects and students, or import the student list.',
  },
  {
    question: 'Can I import students from Excel?',
    answer: 'Open Students → Import. Download the Excel template, fill in the columns, and upload the .xlsx file. CSV and pasted rows are also supported. Duplicate names or index numbers are skipped, and missing classes can be created.',
  },
  {
    question: 'Does METPORTAL work without internet?',
    answer: 'Yes. Records are saved first on your phone or computer and queued for sync. When internet returns, the app syncs them. Offline sign-in works for an account already used on that device.',
  },
  {
    question: 'How do I pay the monthly MoMo subscription?',
    answer: `The subscription is GH₵100 per school per month after the 14-day trial. Pay by Mobile Money to ${METPORTAL_PHONE} (FREDRICK OFORI METTLE). Never share your MoMo PIN.`,
  },
  {
    question: 'What happens if my subscription payment is late?',
    answer: 'After the payment grace period, the app becomes read-only so no new edits can be made. Your records are not deleted. Contact support with your MoMo transaction ID if you need help.',
  },
  {
    question: 'How do backups and data recovery work?',
    answer: 'Schools can create encrypted backups on their own devices and restore them from Sync & Backup. The server also takes a weekly snapshot. If you need help recovering data, contact support.',
  },
  {
    question: 'Can parents check results without an account?',
    answer: 'A school must switch on the public results checker. The parent then enters the school, the student’s index number and date of birth. Only that one result is shown.',
  },
  {
    question: 'Which languages can I use?',
    answer: 'METPORTAL supports English, Twi, Ga and Ewe. It works in a phone or computer browser and can be installed as an app.',
  },
];

function FaqItem({ item, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  const answerId = useId();
  return (
    <div className="card overflow-hidden">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left cursor-pointer"
        aria-expanded={open}
        aria-controls={answerId}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="font-semibold text-zinc-900 dark:text-zinc-50">{item.question}</span>
        <ChevronDown className={`size-5 shrink-0 text-brand-700 transition-transform dark:text-brand-300 ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open ? (
        <div id={answerId} className="border-t border-cream-300/80 px-5 py-4 text-sm leading-relaxed text-zinc-600 dark:border-zinc-800 dark:text-zinc-300">
          {item.answer}
        </div>
      ) : null}
    </div>
  );
}

export default function Faq() {
  return (
    <div className="public-page min-h-dvh bg-cream-100 text-zinc-800 dark:bg-zinc-950 dark:text-zinc-100">
      <header className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-5 sm:px-6">
        <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold text-brand-800 hover:underline dark:text-brand-300">
          <ArrowLeft className="size-4" />Back to METPORTAL
        </Link>
        <nav className="flex flex-wrap gap-4 text-sm" aria-label="Help and legal">
          <Link to="/faq" className="font-bold text-brand-900 dark:text-brand-100">FAQ</Link>
          <Link to="/privacy" className="text-zinc-500 hover:underline dark:text-zinc-400">Privacy</Link>
          <Link to="/terms" className="text-zinc-500 hover:underline dark:text-zinc-400">Terms</Link>
          <Link to="/cookies" className="text-zinc-500 hover:underline dark:text-zinc-400">Cookies</Link>
        </nav>
      </header>

      <main id="faq" className="mx-auto max-w-3xl px-4 pb-16 sm:px-6">
        <div className="mb-7 text-center">
          <span className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-brand-700 text-white shadow-sm dark:bg-brand-500 dark:text-brand-950">
            <HelpCircle className="size-6" />
          </span>
          <h1 className="font-display text-3xl font-bold text-brand-900 dark:text-brand-100">Frequently asked questions</h1>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
            Everything you need to know about setup, offline use, payments, backups and support.
          </p>
        </div>

        <div className="space-y-3">
          {FAQS.map((item, index) => <FaqItem key={item.question} item={item} defaultOpen={index === 0} />)}
        </div>

        <section className="card mt-6 p-6 sm:p-8" aria-labelledby="support-heading">
          <h2 id="support-heading" className="font-display text-xl font-bold text-brand-900 dark:text-brand-100">Still need help?</h2>
          <p className="mt-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
            Chat with METPORTAL support on WhatsApp. Include your school name and a short description of the problem.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <a href={SUPPORT_WHATSAPP_URL} target="_blank" rel="noreferrer" className="btn-primary">
              <MessageCircle className="size-4" />WhatsApp support
            </a>
            <a href={`tel:${METPORTAL_PHONE}`} className="btn-secondary">
              <Phone className="size-4" />{METPORTAL_PHONE}
            </a>
          </div>
          <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">Support phone and WhatsApp: {METPORTAL_PHONE}</p>
        </section>

        <div className="mt-6 flex flex-wrap justify-center gap-4 text-sm">
          <Link to="/check" className="font-semibold text-brand-800 hover:underline dark:text-brand-300">Check exam results</Link>
          <Link to="/login?mode=register" className="font-semibold text-brand-800 hover:underline dark:text-brand-300">Register your school</Link>
        </div>
      </main>
    </div>
  );
}
