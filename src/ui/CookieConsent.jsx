import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { readCookieConsent, writeCookieConsent } from '../lib/cookies.js';

export default function CookieConsent() {
  const [choice, setChoice] = useState(readCookieConsent);
  const descriptionId = useId();

  function choose(nextChoice) {
    writeCookieConsent(nextChoice);
    // Keep the banner dismissed for this visit even if a browser blocks cookies.
    setChoice(nextChoice);
  }

  if (choice) return null;

  return (
    <aside
      className="no-print fixed inset-x-0 bottom-0 z-[35] border-t border-cream-300 bg-white px-4 py-4 shadow-2xl dark:border-zinc-700 dark:bg-zinc-900"
      role="region"
      aria-label="Cookie consent"
      aria-describedby={descriptionId}
      style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="max-w-3xl text-sm text-zinc-600 dark:text-zinc-300">
          <p className="font-display font-bold text-zinc-900 dark:text-zinc-50">Cookies &amp; browser storage</p>
          <p id={descriptionId} className="mt-1 text-xs leading-relaxed">
            We use essential browser storage to keep you signed in, remember your settings and work offline. A necessary cookie remembers your choice; optional advertising or tracking cookies are currently off.{' '}
            <Link to="/cookies" className="font-semibold text-brand-800 underline hover:no-underline dark:text-brand-300">Read our cookie policy</Link>.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <button type="button" className="btn-secondary btn-sm" onClick={() => choose('declined')}>Decline optional</button>
          <button type="button" className="btn-primary btn-sm" onClick={() => choose('accepted')}>Accept essential</button>
        </div>
      </div>
    </aside>
  );
}
