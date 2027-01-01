// Public Privacy policy (/privacy), Terms of use (/terms), and Cookie policy (/cookies).
// Plain English, shown without signing in, linked from the landing page footer.
import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, FileText } from 'lucide-react';
import { METPORTAL_PHONE as PHONE } from '../lib/contact.js';

const UPDATED = 'December 2026';

function Section({ title, children }) {
  return (
    <section className="mt-6">
      <h2 className="font-display text-lg font-bold text-brand-900 dark:text-brand-100">{title}</h2>
      <div className="mt-1.5 space-y-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">{children}</div>
    </section>
  );
}

function Privacy() {
  return (
    <>
      <Section title="Who we are">
        <p>METPORTAL is a school records app for basic schools in Ghana, operated by Fredrick Ofori Mettle, Accra. You can reach us by phone or WhatsApp on <strong>{PHONE}</strong>.</p>
      </Section>
      <Section title="What the app stores">
        <p>When a school uses METPORTAL, it stores: the school&rsquo;s details; staff accounts (name, username, role and a scrambled password — never the password itself); and pupil records the school chooses to enter, such as names, index numbers, classes, dates of birth, guardian phone numbers, attendance, exam scores, report comments, fees and payments.</p>
      </Section>
      <Section title="Where the data lives">
        <p>Data is saved first on the school&rsquo;s own phones and computers — the app works with no internet. When a device is online it syncs to our secured server, and every school is backed up automatically every week.</p>
      </Section>
      <Section title="Children’s data">
        <p>The school decides what pupil data to enter and stays in charge of it — we only process it so the school can produce results, report cards, attendance records and fee records. Each member of staff sees only what their role allows: teachers see only their own classes and subjects, and only the school admin and headteacher see the whole school.</p>
      </Section>
      <Section title="The parent results checker">
        <p>The online results checker is <strong>off by default</strong>. A school may switch it on so parents can see a term&rsquo;s result. A parent must know the school, the pupil&rsquo;s index number and date of birth, and sees only that one result — nothing else. A school can switch the checker off at any time.</p>
      </Section>
      <Section title="What we never do">
        <p>We do not sell, rent or share school data with anyone. There are no advertisements and no trackers in the app.</p>
      </Section>
      <Section title="Backups and safety">
        <p>Schools can download an encrypted backup of their own data at any time from Sync &amp; Backup, and school admins can restore the school from a weekly server snapshot. Device backups are locked with AES-256 encryption and a passphrase only the school knows.</p>
      </Section>
      <Section title="Keeping and deleting data">
        <p>Data is kept while the school uses METPORTAL. A school can export all of its data at any time from Sync &amp; Backup. To ask for deletion of the school&rsquo;s server data, contact us on <strong>{PHONE}</strong> and we will confirm the request and the deletion process with you.</p>
      </Section>
      <Section title="Payments">
        <p>Subscription is GH₵100 per month per school, paid by Mobile Money. We never ask for or store MoMo PINs or card numbers — payment is confirmed by the school office or the platform admin.</p>
      </Section>
      <Section title="Your rights">
        <p>Under Ghana&rsquo;s Data Protection Act, 2012 (Act 843), schools, parents and guardians may ask what data is held and ask for corrections — start with the school office, or contact us directly on <strong>{PHONE}</strong>. We will announce any change to this policy inside the app.</p>
      </Section>
    </>
  );
}

function Terms() {
  return (
    <>
      <Section title="The service">
        <p>METPORTAL is a school records app provided for basic schools in Ghana. Every school starts with a free 14-day trial; after that the subscription is <strong>GH₵100 per month for the whole school</strong>, paid by MoMo to {PHONE} (FREDRICK OFORI METTLE). If a subscription is not paid, the app becomes read-only until payment — <strong>data is never deleted for non-payment</strong>.</p>
      </Section>
      <Section title="The school’s responsibilities">
        <p>Keep staff passwords safe and remove accounts for staff who leave. Enter information accurately, and make sure the school has the right to enter the pupil data it records. Use the parent results checker responsibly — switch it off if you do not want results public.</p>
      </Section>
      <Section title="Your data belongs to you">
        <p>The school owns all of its data and can export it at any time from Sync &amp; Backup, including after leaving METPORTAL.</p>
      </Section>
      <Section title="Availability and backups">
        <p>The app works even when the internet is down, and we work to keep the server running at all times, but we cannot promise it will never be unavailable. Every school is backed up weekly on the server; we also strongly recommend schools download their own encrypted device backups regularly.</p>
      </Section>
      <Section title="Fair use">
        <p>We may suspend accounts that are used to break the law or to harm the system or other schools. A school may stop using METPORTAL at any time and take its data with it.</p>
      </Section>
      <Section title="Liability">
        <p>We take great care to keep school data safe and correct, but METPORTAL is provided &ldquo;as is&rdquo;; our liability is limited to the fees paid for the service. Schools should keep their own device backups as a second safety copy.</p>
      </Section>
      <Section title="Governing law and contact">
        <p>These terms are governed by the laws of Ghana. Questions about these terms or the privacy policy: call or WhatsApp <strong>{PHONE}</strong>. Last updated {UPDATED}.</p>
      </Section>
    </>
  );
}

function Cookies() {
  return (
    <>
      <Section title="The cookie we use">
        <p>METPORTAL uses one necessary first-party cookie, <code className="rounded bg-cream-100 px-1 py-0.5 text-xs dark:bg-zinc-800">metportal_cookie_consent</code>, to remember whether you accepted or declined optional cookies. It contains only that choice, lasts for six months, and does not contain school, staff or pupil information.</p>
      </Section>
      <Section title="Essential browser storage">
        <p>The app also uses localStorage and IndexedDB to keep you signed in, remember language and theme preferences, and save school records for offline use. These are essential browser-storage technologies, not advertising cookies. Blocking them may prevent sign-in, saved preferences or offline records from working.</p>
      </Section>
      <Section title="Optional cookies">
        <p>There are currently no advertising, analytics or tracking cookies. If we add optional cookies in the future, we will ask for your choice and update this policy before they are used.</p>
      </Section>
      <Section title="Your choices">
        <p>You can accept or decline optional cookies using the consent banner. You can also block or delete cookies through your browser settings. Deleting the consent cookie simply asks the banner again on your next visit.</p>
      </Section>
      <Section title="Questions about cookies">
        <p>If you have a question about this policy, call or WhatsApp <strong>{PHONE}</strong>. Last updated {UPDATED}.</p>
      </Section>
    </>
  );
}

export default function Legal({ kind = 'privacy' }) {
  const isPrivacy = kind === 'privacy';
  const isTerms = kind === 'terms';
  const isCookies = kind === 'cookies';
  const title = isPrivacy ? 'Privacy policy' : isCookies ? 'Cookie policy' : 'Terms of use';
  const linkClass = (active) => active ? 'font-bold text-brand-900 dark:text-brand-100' : 'text-zinc-500 hover:underline dark:text-zinc-400';
  return (
    <div className="public-page min-h-dvh bg-cream-100 text-zinc-800 dark:bg-zinc-950 dark:text-zinc-100">
      <header className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-5 sm:px-6">
        <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold text-brand-800 hover:underline dark:text-brand-300"><ArrowLeft className="size-4" />Back to METPORTAL</Link>
        <nav className="flex flex-wrap justify-end gap-4 text-sm" aria-label="Legal policies">
          <Link to="/privacy" aria-current={isPrivacy ? 'page' : undefined} className={linkClass(isPrivacy)}>Privacy</Link>
          <Link to="/terms" aria-current={isTerms ? 'page' : undefined} className={linkClass(isTerms)}>Terms</Link>
          <Link to="/cookies" aria-current={isCookies ? 'page' : undefined} className={linkClass(isCookies)}>Cookies</Link>
        </nav>
      </header>
      <main className="mx-auto max-w-3xl px-4 pb-16 sm:px-6">
        <div className="card p-6 sm:p-8">
          <h1 className="flex items-center gap-2.5 font-display text-2xl font-bold text-zinc-900 dark:text-zinc-50">
            {isPrivacy ? <ShieldCheck className="size-6 text-brand-700 dark:text-brand-300" /> : <FileText className="size-6 text-brand-700 dark:text-brand-300" />}
            {title}
          </h1>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">METPORTAL · Last updated {UPDATED}</p>
          {isPrivacy ? <Privacy /> : isCookies ? <Cookies /> : <Terms />}
        </div>
        <p className="mt-6 text-center text-sm text-zinc-500 dark:text-zinc-400">
          Questions? Call or WhatsApp <a href={`tel:${PHONE}`} className="font-semibold text-brand-800 hover:underline dark:text-brand-300">{PHONE}</a>
        </p>
      </main>
    </div>
  );
}
