import { getStore } from '@netlify/blobs';
import { keyOk, receive } from '../../lib/waiver.mjs';
import { storeName } from '../../lib/setup.mjs';
export default async (req, context) => {
  if (!keyOk(new URL(req.url).searchParams.get('key'))) return new Response('Not allowed', { status: 403 });
  let form; try { form = await req.formData(); } catch { return new Response('Bad request', { status: 400 }); }
  const result = await receive(form, getStore({ name: storeName(context), consistency: 'strong' }));
  if (result !== 'saved') console.warn('Waiver not accepted: ' + result);
  return new Response(result);
};
export const config = { path: '/api/waiver', method: 'POST' };
