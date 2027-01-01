import { signed } from './waiver.mjs';
// Sign-up rules: a student gets a Zoom link only after PayPal confirms a payment.
const DAY = 864e5;
const key = id => `subs/${id}`;
const SUB = /^I-[A-Z0-9]{6,30}$/;
const clean = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n + 1) : '');

export function readPerson(b) {
  const name = clean(b?.name, 100), phone = clean(b?.phone, 30), email = clean(b?.email, 200).toLowerCase();
  const digits = phone.replace(/\D/g, '').length;
  if (!name || name.length > 100) return { error: 'Please enter your full name.' };
  if (!/^[\d\s()+.\-]+$/.test(phone) || digits < 7 || digits > 15) return { error: 'Please enter a valid phone number.' };
  if (email.length > 200 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return { error: 'Please enter a valid email address.' };
  const [first, ...rest] = name.split(' ');
  return { person: { first: first.slice(0, 64), last: rest.join(' ').slice(0, 64), phone, email } };
}

export async function join(body, { paypal, store, site }) {
  const { person, error } = readPerson(body);
  if (error) return { status: 400, error };
  if (body.waiver !== 'yes') return { status: 400, error: 'Please sign the digital waiver and check the box.' };
  const waiver = await signed(person.email, store);
  if (!waiver) return { status: 400, error: 'We do not have your signed waiver yet. Sign it with this same email, wait a few seconds, then try again.' };
  const sub = await paypal.create(person, site);
  const url = sub.links?.find(l => l.rel === 'approve')?.href;
  if (!SUB.test(sub.id) || !url) throw new Error('PayPal gave no approval link');
  await store.setJSON(key(sub.id), { ...person, waiverSignedAt: waiver.signedAt, createdAt: Date.now() });
  return { status: 200, url };
}

const monthAfter = t => { const d = new Date(t), day = d.getUTCDate(); d.setUTCMonth(d.getUTCMonth() + 1); if (d.getUTCDate() !== day) d.setUTCDate(0); return d.getTime(); };

/** Checks the subscription with PayPal and, if paid, registers the student in Zoom. Safe to repeat. */
export async function enrol(id, { paypal, zoom, store }) {
  if (!SUB.test(id || '')) return 'ignored';
  const rec = await store.get(key(id), { type: 'json' });
  if (!rec) return 'unknown';
  const sub = await paypal.get(id);
  const paidAt = Date.parse(sub.billing_info?.last_payment?.time);
  if (sub.plan_id !== paypal.planId) return 'other-plan';
  if (!paidAt) return 'unpaid';
  rec.paidThrough = monthAfter(paidAt);
  if (rec.paidThrough < Date.now() && sub.status !== 'ACTIVE') return 'expired';
  if (!rec.registrantId) { rec.registrantId = await zoom.add(rec); delete rec.approved; await store.setJSON(key(id), rec); }
  if (!rec.approved) { await zoom.approve(rec); rec.approved = true; }
  await store.setJSON(key(id), rec);
  return 'enrolled';
}

export async function webhook(event, deps) {
  if (event.event_type !== 'PAYMENT.SALE.COMPLETED') return 'ignored';
  return enrol(event.resource?.billing_agreement_id, deps);
}

/** Daily: removes students whose paid month ended without renewal, finishes missed sign-ups, clears abandoned ones. */
export async function sweep(deps, now = Date.now()) {
  const { paypal, zoom, store } = deps, out = { removed: 0, enrolled: 0, cleared: 0, failed: 0 };
  const all = [];
  for (const b of (await store.list({ prefix: 'subs/' })).blobs) all.push([b.key, await store.get(b.key, { type: 'json' })]);
  for (const [k, rec] of all) try {
    if (!rec) continue;
    const id = k.slice(5);
    if (!rec.approved) {
      if (await enrol(id, deps) === 'enrolled') out.enrolled++;
      else if (now - rec.createdAt > 7 * DAY) { await store.delete(k); out.cleared++; }
    } else if (now > rec.paidThrough) {
      const sub = await paypal.get(id);
      if (sub.status === 'ACTIVE') { await enrol(id, deps); continue; }
      // The same person may have signed up again under a newer subscription.
      const again = all.some(([k2, r]) => k2 !== k && r?.approved && r.email === rec.email && r.paidThrough > now);
      if (!again) await zoom.cancel(rec);
      await store.delete(k); out.removed++;
    }
  } catch (e) { out.failed++; console.error(`Sweep: ${e.message}`); }
  return out;
}
