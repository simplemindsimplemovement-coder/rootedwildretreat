// Community rules. Kept apart from Netlify so they can be tested directly.
const json = (data, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
const ID = /^\d{13}-[0-9a-f-]{36}$/;
const newId = () => `${Date.now()}-${crypto.randomUUID()}`;
// The email comes from Netlify's verified login, and accounts are by invitation, so it identifies the teacher.
const TEACHER_EMAIL = 'simplemindsimplemovement@gmail.com';
export const isTeacher = u => !!u.roles?.includes('teacher') || u.email?.toLowerCase() === TEACHER_EMAIL;
const nameOf = u => String(u.name || 'Student').trim().slice(0, 60) || 'Student';

/** The video's ID from any usual YouTube link, or null. Only the ID is ever stored or shown. */
export function youtubeId(link) {
  let u; try { u = new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, ''), [, a, b] = u.pathname.split('/');
  const id = host === 'youtu.be' ? a
    : host === 'youtube.com' || host === 'youtube-nocookie.com' ? (a === 'watch' ? u.searchParams.get('v') : ['embed', 'shorts', 'live'].includes(a) ? b : null)
    : null;
  return /^[\w-]{11}$/.test(id || '') ? id : null;
}

/** user: verified user or null. inviteOnly: false when anyone could create an account. */
export async function handle(req, { user, inviteOnly, store }) {
  if (!user) return json({ error: 'Please log in.' }, 401);
  // No confirmedAt check: Netlify leaves it out for some valid logins, and it never signs in an unconfirmed account.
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
    const vids = (await store.list({ prefix: 'videos/' })).blobs.map(b => b.key).sort().reverse().slice(0, 100);
    const videos = (await Promise.all(vids.map(k => store.get(k, { type: 'json' })))).filter(Boolean);
    return json({ me: { name: nameOf(user), teacher }, videos, posts: posts.map(view) });
  }

  let body;
  try { body = await req.json(); } catch { return json({ error: 'Bad request.' }, 400); }
  if (body?.video !== undefined) { // Class videos: the teacher adds and removes them, students only watch
    if (!teacher) return json({ error: 'Only the teacher can change class videos.' }, 403);
    if (req.method === 'DELETE') {
      if (!ID.test(body.video)) return json({ error: 'Bad request.' }, 400);
      await store.delete(`videos/${body.video}`);
      return json({ ok: true });
    }
    if (req.method !== 'POST') return json({ error: 'Not allowed.' }, 405);
    const title = typeof body.video?.title === 'string' ? body.video.title.trim() : '';
    const youtube = typeof body.video?.link === 'string' ? youtubeId(body.video.link.trim()) : null;
    if (!title || title.length > 120) return json({ error: 'Please add a title, up to 120 characters.' }, 400);
    if (!youtube) return json({ error: 'That is not a YouTube video link. In YouTube, click Share, then Copy, and paste it here.' }, 400);
    const id = newId();
    await store.setJSON(`videos/${id}`, { id, title, youtube, at: new Date().toISOString() });
    return json({ ok: true, id }, 201);
  }
  const postId = body?.postId;
  if (postId !== undefined && !ID.test(postId)) return json({ error: 'Bad request.' }, 400);

  if (req.method === 'POST') {
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    if (!text) return json({ error: 'Write something first.' }, 400);
    if (text.length > 4000) return json({ error: 'Please keep it under 4,000 characters.' }, 400);
    const title = typeof body?.title === 'string' ? body.title.replace(/\s+/g, ' ').trim() : '';
    if (!postId && (!title || title.length > 120)) return json({ error: 'Please give your topic a title, up to 120 characters.' }, 400);
    if (postId && !(await store.get(`posts/${postId}`))) return json({ error: 'That post was deleted.' }, 404);
    const id = newId();
    const entry = { id, authorId: user.id, name: nameOf(user), teacher, ...(!postId && { title }), text, at: new Date().toISOString() };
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
