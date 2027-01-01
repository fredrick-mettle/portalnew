// Consent-checked WhatsApp/SMS notification queue.
// Delivery is server-side and provider-neutral: configure a webhook in the hosting
// environment. No message is marked sent until that provider accepts it.
import crypto from 'node:crypto';
import { getRecord, getStore, listRecords } from './db.js';
import { normalizePhone } from '../src/lib/calc/csv.js';
import { formatMoney } from '../src/lib/calc/fees.js';
import { isValidWeights } from '../src/lib/calc/grading.js';
import { recordAudit } from './audit.js';

const live = (row) => row && !row.deleted_at;
const CHANNELS = ['whatsapp', 'sms'];

export function guardianConsent(student, channel) {
  const consent = student?.notification_consent || {};
  return consent[channel] === true || student?.[`guardian_${channel}_consent`] === true;
}

export function parentHistoryConsent(student) {
  return student?.parent_history_opt_in === true || student?.guardian_consent?.parent_history === true;
}

async function schoolSetting(schoolId, key, fallback = null) {
  const rows = await listRecords('settings', { schoolId });
  return rows.find((row) => live(row) && row.key === key && row.school_id === schoolId)?.value ?? fallback;
}

export async function notificationsEnabled(schoolId, eventType) {
  const settings = await schoolSetting(schoolId, 'notifications', {});
  const key = eventType === 'result_ready' ? 'result_ready' : 'payment_receipts';
  return settings?.[key] === true;
}

function eventId({ eventType, sourceId, studentId, channel }) {
  const raw = `${eventType}:${sourceId}:${studentId}:${channel}`;
  return `evt_${crypto.createHash('sha256').update(raw).digest('hex').slice(0, 32)}`;
}

async function averageForTerm(schoolId, termId, studentId) {
  const [entries, settings] = await Promise.all([
    listRecords('scoreEntries', { schoolId }),
    listRecords('settings', { schoolId }),
  ]);
  const weightsRow = settings.find((row) => live(row) && row.school_id === schoolId && row.key === 'weights');
  const weights = isValidWeights(weightsRow?.value) ? weightsRow.value : { class: 50, exam: 50 };
  const rows = entries.filter((row) => live(row) && row.term_id === termId && row.student_id === studentId);
  if (!rows.length) return null;
  const totals = rows.map((row) => {
    const classMax = Math.max(1, Number(row.class_max) || 100);
    const examMax = Math.max(1, Number(row.exam_max) || 100);
    const classScore = row.class_score == null ? 0 : (Number(row.class_score) / classMax) * 100;
    const examScore = row.exam_score == null ? 0 : (Number(row.exam_score) / examMax) * 100;
    return (classScore * (Number(weights.class) || 0) + examScore * (Number(weights.exam) || 0)) / 100;
  });
  return Math.round((totals.reduce((a, b) => a + b, 0) / totals.length) * 10) / 10;
}

function parentPortalUrl() {
  const configured = String(process.env.PUBLIC_APP_URL || '').trim().replace(/\/$/, '');
  if (configured) return `${configured}/parent`;
  const vercelHost = String(process.env.VERCEL_URL || '').trim().replace(/^https?:\/\//, '').replace(/\/$/, '');
  return vercelHost ? `https://${vercelHost}/parent` : '';
}

async function messageFor({ school, student, term, year, payment, eventType, schoolId }) {
  const guardian = student.guardian_name || 'Parent/Guardian';
  if (eventType === 'payment_receipt' && payment) {
    return `Dear ${guardian}, we received ${formatMoney(payment.amount)} for ${student.name} (${term?.name || 'school fees'}${year?.name ? ` ${year.name}` : ''}) at ${school.name}. Receipt: ${payment.receipt_number || payment.id}. Thank you.`;
  }
  const average = await averageForTerm(schoolId, term?.id, student.id);
  const portal = parentPortalUrl();
  return `Dear ${guardian}, ${student.name}'s ${term?.name || 'term'}${year?.name ? ` ${year.name}` : ''} results are ready at ${school.name}.${average == null ? '' : ` Average: ${average}%.`} ${portal ? `View the report card in the parent portal: ${portal}` : 'Please contact the school office for the report card.'}`;
}

/** Queue one event. Returns queued/duplicate/skipped; it never claims delivery. */
export async function queueNotification({ schoolId, studentId, eventType, channel, sourceId, message = '', retry = false }) {
  if (!CHANNELS.includes(channel)) return { skipped: 'bad_channel' };
  if (!['result_ready', 'payment_receipt'].includes(eventType)) return { skipped: 'bad_event' };
  if (!await notificationsEnabled(schoolId, eventType)) return { skipped: 'school_disabled' };
  const [student, school] = await Promise.all([getRecord('students', studentId), getRecord('schools', schoolId)]);
  if (!live(student) || student.school_id !== schoolId || !live(school)) return { skipped: 'not_found' };
  if (!guardianConsent(student, channel)) return { skipped: 'no_consent' };
  const recipient = normalizePhone(student.guardian_phone);
  if (!recipient) return { skipped: 'no_phone' };

  let term = null;
  let year = null;
  let payment = null;
  if (eventType === 'result_ready') {
    term = await getRecord('terms', String(sourceId || '').replace(/^term:/, ''));
    year = term ? await getRecord('academicYears', term.year_id) : null;
  } else {
    payment = await getRecord('payments', String(sourceId || ''));
    term = payment ? await getRecord('terms', payment.term_id) : null;
    year = payment ? await getRecord('academicYears', payment.year_id) : null;
    if (!live(payment) || payment.student_id !== studentId) return { skipped: 'not_found' };
  }
  if (eventType === 'result_ready' && (!term || term.school_id !== schoolId)) return { skipped: 'not_found' };
  const body = message || await messageFor({ school, student, term, year, payment, eventType, schoolId });
  const id = eventId({ eventType, sourceId, studentId, channel });
  const store = await getStore();
  const existing = await store.getServerEvent(id);
  if (existing && !retry && ['queued', 'sending', 'sent', 'failed', 'blocked'].includes(existing.status)) {
    return { skipped: 'duplicate', id };
  }
  const ts = new Date().toISOString();
  const event = {
    id, kind: 'notification', school_id: schoolId, status: 'queued',
    student_id: studentId, event_type: eventType, source_id: String(sourceId || ''), channel,
    recipient, message: body, consent_at: student.notification_consent?.updated_at || student.guardian_consent?.updated_at || null,
    attempts: retry ? Number(existing?.attempts || 0) : 0, error: null, provider_id: null,
    created_at: existing?.created_at || ts, updated_at: ts,
  };
  if (existing) await store.updateServerEvent(id, event);
  else {
    const inserted = await store.insertServerEvent(event);
    if (!inserted) return { skipped: 'duplicate', id };
  }
  await recordAudit({ schoolId, action: 'notification.queued', details: { event_type: eventType, channel, source_id: String(sourceId || '') } });
  return { queued: 1, id };
}

/** Queue result alerts for a locked/published term. `force` is for an explicit admin publish action. */
export async function queueResultNotifications(schoolId, termId, { force = false } = {}) {
  const term = await getRecord('terms', termId);
  if (!live(term) || term.school_id !== schoolId) return { skipped: 'not_found' };
  if (!force && !term.locked) return { skipped: 'term_not_locked' };
  if (!await notificationsEnabled(schoolId, 'result_ready')) return { skipped: 'school_disabled' };
  const [entries, students] = await Promise.all([
    listRecords('scoreEntries', { schoolId }),
    listRecords('students', { schoolId }),
  ]);
  const ids = new Set(entries.filter((row) => live(row) && row.term_id === termId).map((row) => row.student_id));
  let queued = 0;
  let skipped = 0;
  for (const studentId of ids) {
    for (const channel of CHANNELS) {
      const result = await queueNotification({ schoolId, studentId, eventType: 'result_ready', channel, sourceId: `term:${termId}` });
      if (result.queued) queued += 1; else skipped += 1;
    }
  }
  return { queued, skipped, term_id: termId };
}

export async function queuePaymentNotification(schoolId, payment) {
  if (!live(payment) || payment.school_id !== schoolId) return { skipped: 'not_found' };
  let queued = 0;
  let skipped = 0;
  for (const channel of CHANNELS) {
    const result = await queueNotification({ schoolId, studentId: payment.student_id, eventType: 'payment_receipt', channel, sourceId: payment.id });
    if (result.queued) queued += 1; else skipped += 1;
  }
  return { queued, skipped, payment_id: payment.id };
}

/** Called after a sync has stored records. Queueing is best-effort and never rolls back a sync. */
export async function queueFromSyncChanges(schoolId, { terms = [], scoreEntries = [], payments = [], settings = [] } = {}) {
  const lockedTermIds = new Set(terms.filter((row) => live(row) && row.locked).map((row) => row.id));
  for (const row of scoreEntries) if (live(row) && lockedTermIds.has(row.term_id)) lockedTermIds.add(row.term_id);
  // Include already-locked terms when a score batch arrives for them.
  if (scoreEntries.length) {
    for (const row of scoreEntries) {
      if (!live(row)) continue;
      const term = await getRecord('terms', row.term_id);
      if (live(term) && term.locked) lockedTermIds.add(term.id);
    }
  }
  const results = [];
  for (const termId of lockedTermIds) results.push(await queueResultNotifications(schoolId, termId));
  for (const payment of payments) results.push(await queuePaymentNotification(schoolId, payment));
  // Enabling notifications in a later sync batch must not require another score/payment
  // edit. Re-evaluate existing locked terms and payments; event ids make this idempotent.
  if (settings.some((row) => live(row) && row.key === 'notifications')) {
    const [allTerms, allPayments] = await Promise.all([
      listRecords('terms', { schoolId }), listRecords('payments', { schoolId }),
    ]);
    for (const term of allTerms) {
      if (live(term) && term.locked) results.push(await queueResultNotifications(schoolId, term.id));
    }
    for (const payment of allPayments) if (live(payment)) results.push(await queuePaymentNotification(schoolId, payment));
  }
  return results;
}

function providerFor(channel) {
  const specific = channel === 'whatsapp' ? process.env.WHATSAPP_WEBHOOK_URL : process.env.SMS_WEBHOOK_URL;
  const url = specific || process.env.NOTIFICATION_WEBHOOK_URL || '';
  const token = channel === 'whatsapp'
    ? (process.env.WHATSAPP_WEBHOOK_TOKEN || process.env.NOTIFICATION_WEBHOOK_TOKEN || '')
    : (process.env.SMS_WEBHOOK_TOKEN || process.env.NOTIFICATION_WEBHOOK_TOKEN || '');
  return { url, token };
}

export function providerConfigured(channel = 'whatsapp') {
  return Boolean(providerFor(channel).url);
}

/** Deliver one queued event. A 2xx response means accepted by the provider, not a read receipt. */
export async function deliverNotification(eventOrId, { fetchImpl = globalThis.fetch } = {}) {
  const store = await getStore();
  const event = typeof eventOrId === 'string' ? await store.getServerEvent(eventOrId) : eventOrId;
  if (!event || event.kind !== 'notification') return { status: 'not_found' };
  if (event.status === 'sent') return { status: 'sent', id: event.id };
  const student = await getRecord('students', event.student_id);
  if (!live(student) || !guardianConsent(student, event.channel) || !await notificationsEnabled(event.school_id, event.event_type)) {
    const blocked = await store.updateServerEvent(event.id, { status: 'blocked', error: 'Consent or school notification setting is no longer enabled.' });
    return { status: 'blocked', event: blocked };
  }
  const { url, token } = providerFor(event.channel);
  if (!url) {
    const blocked = await store.updateServerEvent(event.id, { status: 'blocked', error: 'Messaging provider is not configured.' });
    return { status: 'blocked', event: blocked };
  }
  if (typeof fetchImpl !== 'function') {
    const blocked = await store.updateServerEvent(event.id, { status: 'blocked', error: 'No fetch implementation is available.' });
    return { status: 'blocked', event: blocked };
  }
  const attempts = Number(event.attempts || 0) + 1;
  await store.updateServerEvent(event.id, { status: 'sending', attempts, error: null });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        event: 'notification.send',
        notification: {
          id: event.id, school_id: event.school_id, student_id: event.student_id,
          event_type: event.event_type, source_id: event.source_id, channel: event.channel,
          recipient: event.recipient, message: event.message, consent_at: event.consent_at,
        },
      }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Provider returned HTTP ${response.status}`);
    let provider = {};
    try { provider = await response.json(); } catch { /* a plain 2xx is still an acceptance */ }
    if (provider?.status && ['failed', 'error'].includes(String(provider.status).toLowerCase())) throw new Error('Provider rejected the message');
    const sent = await store.updateServerEvent(event.id, {
      status: 'sent', provider_id: provider?.provider_id || provider?.id || null,
      provider_status: provider?.status || 'accepted', sent_at: new Date().toISOString(), error: null,
    });
    await recordAudit({ schoolId: event.school_id, action: 'notification.sent', details: { event_type: event.event_type, channel: event.channel, provider_id: sent.provider_id || null } });
    return { status: 'sent', event: sent };
  } catch (err) {
    const failed = await store.updateServerEvent(event.id, { status: 'failed', error: String(err?.message || err).slice(0, 300) });
    await recordAudit({ schoolId: event.school_id, action: 'notification.failed', status: 'failed', details: { event_type: event.event_type, channel: event.channel } });
    return { status: 'failed', event: failed };
  } finally {
    clearTimeout(timer);
  }
}

export async function processNotificationQueue(schoolId = null, { limit = 50, fetchImpl = globalThis.fetch } = {}) {
  const store = await getStore();
  const events = [...new Map([
    ...await store.listServerEvents({ kind: 'notification', schoolId, status: 'queued', limit }),
    ...await store.listServerEvents({ kind: 'notification', schoolId, status: 'failed', limit }),
    ...await store.listServerEvents({ kind: 'notification', schoolId, status: 'blocked', limit }),
  ].map((event) => [event.id, event])).values()]
    .filter((event) => !schoolId || event.school_id === schoolId)
    .slice(0, limit);
  const summary = { processed: 0, sent: 0, failed: 0, blocked: 0 };
  // Bound both concurrency and cron batch size: a provider timeout must not hold a
  // serverless invocation open while messages are sent one after another.
  for (let offset = 0; offset < events.length; offset += 4) {
    const results = await Promise.all(events.slice(offset, offset + 4).map((event) => deliverNotification(event, { fetchImpl })));
    for (const result of results) {
      summary.processed += 1;
      if (result.status === 'sent') summary.sent += 1;
      else if (result.status === 'failed') summary.failed += 1;
      else if (result.status === 'blocked') summary.blocked += 1;
    }
  }
  return summary;
}

export async function retryNotification(id) {
  const store = await getStore();
  const event = await store.getServerEvent(id);
  if (!event || event.kind !== 'notification') return { error: 'Notification not found.', status: 404 };
  if (!['failed', 'blocked'].includes(event.status)) return { error: 'Only failed or blocked notifications can be retried.', status: 400 };
  await store.updateServerEvent(id, { status: 'queued', error: null });
  return deliverNotification({ ...event, status: 'queued', error: null });
}
