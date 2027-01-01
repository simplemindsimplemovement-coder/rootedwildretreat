import { getStore } from '@netlify/blobs';
import { KEYS, paypalClient, zoomClient } from './services.mjs';
/** Returns null until every key is set in Netlify. */
export function deps(context) {
  const env = Object.fromEntries(KEYS.map(k => [k, Netlify.env.get(k)]));
  const missing = KEYS.filter(k => !env[k]);
  if (missing.length) { console.warn('Sign-up not set up. Missing: ' + missing.join(', ')); return null; }
  const name = `signups-${env.PAYPAL_ENV === 'live' ? 'live' : 'sandbox'}${context.deploy?.context === 'production' ? '' : '-preview'}`;
  return { paypal: paypalClient(env), zoom: zoomClient(env), store: getStore({ name, consistency: 'strong' }) };
}
