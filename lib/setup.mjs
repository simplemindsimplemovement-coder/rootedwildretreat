import { getStore } from '@netlify/blobs';
import { KEYS, paypalClient, zoomClient } from './services.mjs';
export const storeName = context => `signups-${Netlify.env.get('PAYPAL_ENV') === 'live' ? 'live' : 'sandbox'}${context.deploy?.context === 'production' ? '' : '-preview'}`;
/** Returns null until every key is set in Netlify. */
export function deps(context) {
  const env = Object.fromEntries(KEYS.map(k => [k, Netlify.env.get(k)]));
  const missing = KEYS.filter(k => !env[k]);
  if (missing.length) { console.warn('Sign-up not set up. Missing: ' + missing.join(', ')); return null; }
  return { paypal: paypalClient(env), zoom: zoomClient(env), store: getStore({ name: storeName(context), consistency: 'strong' }) };
}
