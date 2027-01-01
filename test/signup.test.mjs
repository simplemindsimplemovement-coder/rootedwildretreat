import test from 'node:test';
import assert from 'node:assert/strict';
import { join, enrol, webhook, sweep, readPerson } from '../lib/signup.mjs';
import { receive, keyOk } from '../lib/waiver.mjs';
import { createHash } from 'node:crypto';
import { paypalClient, zoomClient } from '../lib/services.mjs';
const ID = 'I-ABC123DEF456', DAY = 864e5, me = { name: 'Sample Q Student', phone: '(719) 555-0100', email: 'Student@Example.com', waiver: 'yes' };
function rig() {
  const m = new Map(), log = [], sub = { id: ID, plan_id: 'P-1', status: 'ACTIVE', billing_info: {} };
  const store = { list: async () => ({ blobs: [...m.keys()].map(key => ({ key })) }), get: async k => m.has(k) ? JSON.parse(m.get(k)) : null, setJSON: async (k, v) => { m.set(k, JSON.stringify(v)); }, delete: async k => { m.delete(k); } };
  const paypal = { planId: 'P-1', create: async () => ({ id: ID, links: [{ rel: 'approve', href: 'https://paypal.test/x' }] }), get: async () => sub };
  const zoom = { add: async p => { log.push('add ' + p.email); return 'r1'; }, approve: async () => { if (zoom.down) throw new Error('down'); log.push('approve'); }, cancel: async r => log.push('cancel ' + r.email) };
  const w = 'waivers/' + createHash('sha256').update('student@example.com').digest('hex'); m.set(w, '{"signedAt":1}');
  return { m, w, log, sub, zoom, d: { paypal, zoom, store, site: 'https://s' } };
}
const paid = (r, ago = 0) => { r.sub.billing_info.last_payment = { time: new Date(Date.now() - ago).toISOString() }; };
const ev = { event_type: 'PAYMENT.SALE.COMPLETED', resource: { billing_agreement_id: ID } };

test('details are checked', () => {
  assert.deepEqual(readPerson(me).person, { first: 'Sample', last: 'Q Student', phone: '(719) 555-0100', email: 'student@example.com' });
  for (const bad of [{ name: '' }, { phone: '12' }, { phone: 'call me' }, { email: 'x' }]) assert.ok(readPerson({ ...me, ...bad }).error);
});
test('no Zoom link until paid, then exactly one', async () => {
  const r = rig(); assert.equal((await join(me, r.d)).url, 'https://paypal.test/x');
  assert.equal(await webhook(ev, r.d), 'unpaid'); assert.deepEqual(r.log, []);
  paid(r); assert.equal(await webhook(ev, r.d), 'enrolled'); await webhook(ev, r.d);
  assert.deepEqual(r.log, ['add student@example.com', 'approve']);
});
test('another product or unknown subscription gets nothing', async () => {
  const r = rig(); paid(r); assert.equal(await webhook(ev, r.d), 'unknown');
  await join(me, r.d); r.sub.plan_id = 'P-other'; assert.equal(await webhook(ev, r.d), 'other-plan'); assert.deepEqual(r.log, []);
});
test('a Zoom failure is retried without registering twice', async () => {
  const r = rig(); await join(me, r.d); paid(r); r.zoom.down = true; await assert.rejects(webhook(ev, r.d));
  r.zoom.down = false; assert.equal(await webhook(ev, r.d), 'enrolled'); assert.deepEqual(r.log, ['add student@example.com', 'approve']);
});
test('cancelled students keep the month they paid for, then lose access', async () => {
  const r = rig(); await join(me, r.d); paid(r); await webhook(ev, r.d); r.sub.status = 'CANCELLED';
  assert.equal((await sweep(r.d)).removed, 0);
  assert.equal((await sweep(r.d, Date.now() + 32 * DAY)).removed, 1); assert.equal(r.log.at(-1), 'cancel student@example.com');
});
test('renewed students stay; missed and abandoned sign-ups are handled', async () => {
  const r = rig(); await join(me, r.d); paid(r); assert.equal((await sweep(r.d)).enrolled, 1);
  assert.equal((await sweep(r.d, Date.now() + 32 * DAY)).removed, 0);
  const q = rig(); await join(me, q.d); assert.equal((await sweep(q.d, Date.now() + 8 * DAY)).cleared, 1); assert.ok(![...q.m.keys()].some(k => k.startsWith('subs/')));
});
test('the thank-you page check needs a real payment and never doubles up with the notice', async () => {
  const r = rig(); await join(me, r.d); assert.equal(await enrol(ID, r.d), 'unpaid'); assert.equal(await enrol('', r.d), 'ignored'); assert.deepEqual(r.log, []);
  paid(r); assert.equal(await enrol(ID, r.d), 'enrolled'); assert.equal(await webhook(ev, r.d), 'enrolled');
  assert.deepEqual(r.log, ['add student@example.com', 'approve']);
});
test('clients call the right addresses', async () => {
  const seen = []; const f = async (u, o) => { seen.push(`${o.method} ${u.split('?')[0]} ${o.body || ''}`); return new Response(JSON.stringify({ access_token: 't', registrant_id: 'r', verification_status: 'FAILURE' })); };
  const z = zoomClient({ ZOOM_ACCOUNT_ID: 'a', ZOOM_CLIENT_ID: 'b', ZOOM_CLIENT_SECRET: 'c', ZOOM_MEETING_ID: '123 4567 8901' }, f);
  assert.equal(await z.add({ email: 'e', first: 'f', last: 'l', phone: 'p' }), 'r'); await z.approve({ registrantId: 'r', email: 'e' });
  assert.ok(seen[3].startsWith('PUT https://api.zoom.us/v2/meetings/12345678901/registrants/status {"action":"approve"'));
  const p = paypalClient({ PAYPAL_ENV: 'sandbox' }, f); assert.equal(await p.verify(new Headers(), {}), false);
  assert.ok(seen.at(-1).includes('api-m.sandbox.paypal.com/v1/notifications/verify-webhook-signature'));
});
test('errors give the reason without the email address', async () => {
  const f = async u => u.includes('oauth') ? Response.json({ access_token: 't' }) : Response.json({ code: 429, message: 'Too many for a@b.co today' }, { status: 429 });
  await assert.rejects(zoomClient({ ZOOM_MEETING_ID: '1' }, f).add({}), { message: 'Zoom registration failed (429) 429 Too many for [email] today' });
});
const waiver = (o = {}, id = '261394985682171') => { const f = new FormData(); f.set('formID', id); f.set('submissionID', '77'); f.set('rawRequest', JSON.stringify({ q4_email: ' Student@Example.com', q8_participantSignature: 'data:image/png;base64,x', ...o })); return f; };
test('no PayPal step until the signed waiver has arrived', async () => {
  const r = rig(), subs = () => [...r.m.keys()].filter(k => k.startsWith('subs/')).length; r.m.delete(r.w);
  assert.equal((await join({ ...me, waiver: undefined }, r.d)).status, 400);
  assert.match((await join(me, r.d)).error, /signed waiver/); assert.equal(subs(), 0);
  assert.equal(await receive(waiver({ q8_participantSignature: '' }), r.d.store), 'unsigned');
  assert.equal(await receive(waiver({ q4_email: '' }), r.d.store), 'no-email');
  assert.equal(await receive(waiver({}, '1'), r.d.store), 'other-form');
  assert.equal(await receive(new FormData(), r.d.store), 'no-email'); assert.equal((await join(me, r.d)).status, 400);
  assert.equal(await receive(waiver(), r.d.store), 'saved'); assert.equal((await join(me, r.d)).status, 200); assert.equal(subs(), 1);
  assert.match((await join({ ...me, email: 'other@example.com' }, r.d)).error, /signed waiver/);
  assert.equal(keyOk('wrong'), false); assert.equal(keyOk(null), false);
});
