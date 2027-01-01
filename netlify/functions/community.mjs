import { getUser, getSettings, verifyRequestOrigin } from '@netlify/identity';
import { getStore } from '@netlify/blobs';
import { handle } from '../../lib/board.mjs';

export default async (req, context) => {
  try { if (req.method !== 'GET') verifyRequestOrigin(req); }
  catch { return Response.json({ error: 'Request refused.' }, { status: 403 }); }
  try {
    const user = await getUser();
    // Fails closed: if settings cannot be read, nobody gets in.
    const inviteOnly = user ? (await getSettings()).disableSignup === true : false;
    // Previews use their own store so tests never touch real posts.
    const live = context.deploy?.context === 'production';
    const store = getStore({ name: live ? 'community' : 'community-preview', consistency: 'strong' });
    return await handle(req, { user, inviteOnly, store });
  } catch (e) {
    console.error(e);
    return Response.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
};
export const config = {
  path: '/api/community',
  rateLimit: { action: 'rate_limit', aggregateBy: ['ip', 'domain'], windowSize: 60, windowLimit: 60 }
};
