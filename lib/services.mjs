// Thin PayPal and Zoom clients. Keys come from Netlify environment variables, never from code.
async function call(f, url, opts, what) {
  const r = await f(url, { ...opts, signal: AbortSignal.timeout(15000) });
  const text = await r.text();
  if (!r.ok) {
    let why = ''; try { const j = JSON.parse(text); why = [j.code ?? j.name, j.message].filter(Boolean).join(' ').replace(/[^\s@]+@[^\s@]+/g, '[email]').slice(0, 300); } catch {}
    throw Object.assign(new Error(`${what} failed (${r.status}) ${why}`.trim()), { status: r.status });
  }
  return text ? JSON.parse(text) : {};
}
const basic = (id, secret) => 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64');

export function paypalClient(env, f = fetch) {
  const base = env.PAYPAL_ENV === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
  const api = async (method, path, body, what) => {
    const t = await call(f, `${base}/v1/oauth2/token`, { method: 'POST', body: 'grant_type=client_credentials',
      headers: { Authorization: basic(env.PAYPAL_CLIENT_ID, env.PAYPAL_CLIENT_SECRET), 'Content-Type': 'application/x-www-form-urlencoded' } }, 'PayPal login');
    return call(f, base + path, { method, headers: { Authorization: `Bearer ${t.access_token}`, 'Content-Type': 'application/json' }, ...(body && { body: JSON.stringify(body) }) }, what);
  };
  return {
    planId: env.PAYPAL_PLAN_ID,
    create: (p, site) => api('POST', '/v1/billing/subscriptions', {
      plan_id: env.PAYPAL_PLAN_ID,
      subscriber: { name: { given_name: p.first, surname: p.last || p.first }, email_address: p.email },
      application_context: { brand_name: 'Rooted Movement', shipping_preference: 'NO_SHIPPING', user_action: 'SUBSCRIBE_NOW',
        return_url: `${site}/online-classes/welcome/`, cancel_url: `${site}/online-classes/#rm-join` }
    }, 'PayPal subscription'),
    get: id => api('GET', `/v1/billing/subscriptions/${encodeURIComponent(id)}`, null, 'PayPal lookup'),
    verify: async (headers, event) => (await api('POST', '/v1/notifications/verify-webhook-signature', {
      auth_algo: headers.get('paypal-auth-algo'), cert_url: headers.get('paypal-cert-url'), transmission_id: headers.get('paypal-transmission-id'),
      transmission_sig: headers.get('paypal-transmission-sig'), transmission_time: headers.get('paypal-transmission-time'),
      webhook_id: env.PAYPAL_WEBHOOK_ID, webhook_event: event
    }, 'PayPal verification')).verification_status === 'SUCCESS'
  };
}

export function zoomClient(env, f = fetch) {
  const api = async (method, path, body, what) => {
    const t = await call(f, `https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(env.ZOOM_ACCOUNT_ID)}`,
      { method: 'POST', headers: { Authorization: basic(env.ZOOM_CLIENT_ID, env.ZOOM_CLIENT_SECRET) } }, 'Zoom login');
    return call(f, `https://api.zoom.us/v2/meetings/${String(env.ZOOM_MEETING_ID).replace(/\D/g, '')}${path}`,
      { method, headers: { Authorization: `Bearer ${t.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, what);
  };
  const status = (action, r) => api('PUT', '/registrants/status', { action, registrants: [{ id: r.registrantId, email: r.email }] }, `Zoom ${action}`);
  return {
    add: async p => (await api('POST', '/registrants', { email: p.email, first_name: p.first, last_name: p.last, phone: p.phone }, 'Zoom registration')).registrant_id,
    approve: r => status('approve', r), // Zoom emails the personal join link at this point
    cancel: r => status('cancel', r)
  };
}
export const KEYS = ['PAYPAL_ENV', 'PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET', 'PAYPAL_PLAN_ID', 'PAYPAL_WEBHOOK_ID', 'ZOOM_ACCOUNT_ID', 'ZOOM_CLIENT_ID', 'ZOOM_CLIENT_SECRET', 'ZOOM_MEETING_ID'];
