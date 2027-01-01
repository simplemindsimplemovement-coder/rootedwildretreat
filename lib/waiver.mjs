// Jotform tells us each time the waiver is submitted. Sign-up needs a signed one for the same email.
import { createHash, timingSafeEqual } from 'node:crypto';
const FORM = '261394985682171';
const KEY_HASH = 'b9bcf15ed5c926812c6edb0766c31b2ef1739ec9a4cabb66305ffb1e0183bd1b'; // SHA-256 of the key in the web address saved in Jotform; the key itself is not stored here
const sha = s => createHash('sha256').update(String(s ?? '')).digest();
const slot = email => `waivers/${sha(email.trim().toLowerCase()).toString('hex')}`;
export const keyOk = (key, hash = KEY_HASH) => timingSafeEqual(sha(key), Buffer.from(hash, 'hex'));

/** Saves only that this email signed, when, and Jotform's own record number. */
export async function receive(form, store, now = Date.now()) {
  const formId = form.get('formID');
  if (formId && formId !== FORM) return 'other-form';
  let a; try { a = JSON.parse(form.get('rawRequest')); } catch { return 'unreadable'; }
  const email = typeof a?.q4_email === 'string' ? a.q4_email.trim() : '', signature = a?.q8_participantSignature;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'no-email';
  if (typeof signature !== 'string' || !signature.trim()) return 'unsigned';
  await store.setJSON(slot(email), { signedAt: now, submission: String(form.get('submissionID') || '').slice(0, 40) });
  return 'saved';
}
export const signed = (email, store) => store.get(slot(email), { type: 'json' });
