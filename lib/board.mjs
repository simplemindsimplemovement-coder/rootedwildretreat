// Community rules. Kept apart from Netlify so they can be tested directly.
const json = (data, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
const ID = /^\d{13}-[0-9a-f-]{36}$/;
const newId = () => `${Date.now()}-${crypto.randomUUID()}`;
export const isTeacher = u => !!u.roles?.includes('teacher');
const nameOf = u => String(u.name || 'Student').trim().slice(0, 60) || 'Student';

/** user: verified user or null. inviteOnly: false when anyone could create an account. */
export async function handle(req, { user, inviteOnly, store }) {
  if (!user) return json({ error: 'Please log in.' }, 401);
  if (!user.confirmedAt) return json({ error: 'You are signed in, but your email is not confirmed yet.' }, 403);
  if (!inviteOnly) return json({ error: 'The community is closed until registration is set to Invite only in Netlify.' }, 503);
  const teacher = isTeacher(user);

  if (req.method === 'GET') {
    const keys = (await store.list({ prefix: 'posts/' })).blobs.map(b => b.key).sort().reverse().slice(0, 50);
    const posts = (await Promise.all(keys.map(k => store.get(k, { type: 'json' })))).filter(Boolean);
    await Promise.all(posts.map(async p => {
      const r = (await store.list({ prefix: `replies/${p.id}/` })).blobs.map(b => b.key).sort();
      p.replies = (await Promise.all(r.map(k => store.get(k, { type: 'json' })))).filter(Boolean);
    }));
    const view = ({ authorId, ...p }) => ({ ...p, canDelete: teacher || authorId === user.id, ...(p.replies && { replies: p.replies.map(view) }) });
    return json({ me: { name: nameOf(user), teacher }, posts: posts.map(view) });
  }

  let body;
  try { body = await req.json(); } catch { return json({ error: 'Bad request.' }, 400); }
  const postId = body?.postId;
  if (postId !== undefined && !ID.test(postId)) return json({ error: 'Bad request.' }, 400);

  if (req.method === 'POST') {
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    if (!text) return json({ error: 'Write something first.' }, 400);
    if (text.length > 4000) return json({ error: 'Please keep it under 4,000 characters.' }, 400);
    if (postId && !(await store.get(`posts/${postId}`))) return json({ error: 'That post was deleted.' }, 404);
    const id = newId();
    const entry = { id, authorId: user.id, name: nameOf(user), teacher, text, at: new Date().toISOString() };
    await store.setJSON(postId ? `replies/${postId}/${id}` : `posts/${id}`, entry);
    return json({ ok: true, id }, 201);
  }

  if (req.method === 'DELETE') {
    if (!postId) return json({ error: 'Bad request.' }, 400);
    const { replyId } = body;
    if (replyId !== undefined && !ID.test(replyId)) return json({ error: 'Bad request.' }, 400);
    const key = replyId ? `replies/${postId}/${replyId}` : `posts/${postId}`;
    const entry = await store.get(key, { type: 'json' });
    if (!entry) return json({ ok: true });
    if (!teacher && entry.authorId !== user.id) return json({ error: 'You can only delete your own posts.' }, 403);
    await store.delete(key);
    if (!replyId) for (const b of (await store.list({ prefix: `replies/${postId}/` })).blobs) await store.delete(b.key);
    return json({ ok: true });
  }
  return json({ error: 'Not allowed.' }, 405);
}
