import { deps } from '../../lib/setup.mjs';
import { webhook } from '../../lib/signup.mjs';
export default async (req, context) => {
  const d = deps(context);
  if (!d) return new Response('Not set up', { status: 503 });
  let event; try { event = await req.json(); } catch { return new Response('Bad request', { status: 400 }); }
  try {
    if (!(await d.paypal.verify(req.headers, event))) return new Response('Not verified', { status: 400 });
    const result = await webhook(event, d);
    // Paid, but PayPal's record has not caught up yet: ask PayPal to send the notice again.
    return new Response(result, { status: result === 'unpaid' ? 500 : 200 });
  } catch (e) { console.error(e.message); return new Response('Try again', { status: 500 }); } // PayPal retries
};
export const config = { path: '/api/paypal-webhook', method: 'POST' };
