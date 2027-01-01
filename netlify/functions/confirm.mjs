// Called by the thank-you page, so a student does not have to wait for PayPal's notice.
// The ID alone proves nothing: enrol() asks PayPal whether that subscription is paid.
import { verifyRequestOrigin } from '@netlify/identity';
import { deps } from '../../lib/setup.mjs';
import { enrol } from '../../lib/signup.mjs';
const reply = (d, status) => Response.json(d, { status, headers: { 'Cache-Control': 'no-store' } });
export default async (req, context) => {
  try { verifyRequestOrigin(req); } catch { return reply({ error: 'Request refused.' }, 403); }
  const d = deps(context);
  if (!d) return reply({ error: 'Online sign-up is not open yet.' }, 503);
  let body; try { body = await req.json(); } catch { return reply({ error: 'Bad request.' }, 400); }
  try { return reply({ state: await enrol(typeof body?.id === 'string' ? body.id : '', d) }, 200); }
  catch (e) {
    console.error(e.message);
    return reply({ state: 'retry', ...(context.deploy?.context !== 'production' && { reason: e.message }) }, 502); // reason: test pages only
  }
};
export const config = { path: '/api/confirm', method: 'POST', rateLimit: { action: 'rate_limit', aggregateBy: ['ip', 'domain'], windowSize: 60, windowLimit: 20 } };
