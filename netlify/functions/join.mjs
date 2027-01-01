import { verifyRequestOrigin } from '@netlify/identity';
import { deps } from '../../lib/setup.mjs';
import { join } from '../../lib/signup.mjs';
const reply = (d, status) => Response.json(d, { status, headers: { 'Cache-Control': 'no-store' } });
export default async (req, context) => {
  try { verifyRequestOrigin(req); } catch { return reply({ error: 'Request refused.' }, 403); }
  const d = deps(context);
  if (!d) return reply({ error: 'Online sign-up is not open yet.' }, 503);
  let body; try { body = await req.json(); } catch { return reply({ error: 'Bad request.' }, 400); }
  if (body?.website) return reply({ error: 'Request refused.' }, 400);
  try { const r = await join(body, { ...d, site: new URL(req.url).origin }); return reply(r.error ? { error: r.error } : { url: r.url }, r.status); }
  catch (e) { console.error(e.message); return reply({ error: 'We could not reach PayPal. Please try again.' }, 502); }
};
export const config = { path: '/api/join', method: 'POST', rateLimit: { action: 'rate_limit', aggregateBy: ['ip', 'domain'], windowSize: 60, windowLimit: 8 } };
