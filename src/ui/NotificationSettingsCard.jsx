import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, MessageCircle, ShieldCheck } from 'lucide-react';
import { getSetting, saveSetting } from '../db/repo.js';
import { Banner, Card, Chip, Spinner, Switch, toast } from './kit.jsx';

/** School-level switches. Individual guardian consent is recorded on each student. */
export default function NotificationSettingsCard({ school, canEdit }) {
  const [settings, setSettings] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    getSetting(school.id, 'notifications', { result_ready: false, payment_receipts: false })
      .then((value) => { if (alive) setSettings({ result_ready: value?.result_ready === true, payment_receipts: value?.payment_receipts === true }); })
      .catch(() => { if (alive) setSettings({ result_ready: false, payment_receipts: false }); });
    return () => { alive = false; };
  }, [school.id]);

  async function update(key, value) {
    if (!canEdit) return;
    setBusy(true);
    const next = { ...(settings || {}), [key]: value };
    setSettings(next);
    try {
      await saveSetting(school.id, 'notifications', next);
      toast('Notification settings saved. They will sync to the server.');
    } catch (err) { toast(err?.message || 'Could not save notification settings.', 'error'); }
    finally { setBusy(false); }
  }

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="flex items-center gap-2 text-base font-semibold"><BellRing className="size-5 text-brand-700" />Automated guardian notifications</h2><p className="mt-1 text-sm text-zinc-500">Queue result-ready and payment-receipt alerts for guardians who have explicitly consented.</p></div>
        {busy ? <Spinner /> : <Chip tone="zinc">Server queue</Chip>}
      </div>
      <div className="mt-4 space-y-3">
        <div className="flex items-center justify-between rounded-xl bg-cream-100 p-3 dark:bg-zinc-800/60"><div><p className="text-sm font-medium">Result-ready alerts</p><p className="text-xs text-zinc-500">Queue when a term is locked/published and scores are stored.</p></div><Switch checked={settings?.result_ready === true} onChange={(value) => update('result_ready', value)} disabled={!canEdit || busy} label="Result-ready alerts" /></div>
        <div className="flex items-center justify-between rounded-xl bg-cream-100 p-3 dark:bg-zinc-800/60"><div><p className="text-sm font-medium">Payment receipt alerts</p><p className="text-xs text-zinc-500">Queue after a payment is stored by sync.</p></div><Switch checked={settings?.payment_receipts === true} onChange={(value) => update('payment_receipts', value)} disabled={!canEdit || busy} label="Payment receipt alerts" /></div>
      </div>
      <Banner tone="info" className="mt-4"><span className="flex items-start gap-2"><ShieldCheck className="size-4 shrink-0" /><span>Consent is recorded separately for each student in <strong>Students → Edit → Guardian permissions</strong>. A school switch does not override a guardian’s choice.</span></span></Banner>
      <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
        <Link to="/parent" className="font-semibold text-brand-800 hover:underline dark:text-brand-300">Open parent portal</Link>
        <Link to="/messages" className="flex items-center gap-1 font-semibold text-brand-800 hover:underline dark:text-brand-300"><MessageCircle className="size-4" />Existing manual sharing</Link>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-zinc-500">Messaging providers are configured by the server operator, not in this browser. No message is marked sent until the provider accepts it; queued or sent status is not a read receipt.</p>
    </Card>
  );
}
