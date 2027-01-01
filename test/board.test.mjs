import test from 'node:test';
import assert from 'node:assert/strict';
import { handle, youtubeId } from '../lib/board.mjs';
const mem = () => { const m = new Map(); return { m,
  list: async ({ prefix }) => ({ blobs: [...m.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })) }),
  get: async (k, o) => m.has(k) ? (o?.type === 'json' ? JSON.parse(m.get(k)) : m.get(k)) : null,
  setJSON: async (k, v) => { m.set(k, JSON.stringify(v)); }, delete: async k => { m.delete(k); } }; };
const U = (id, roles = []) => ({ id, name: id, email: id + '@example.com', roles, confirmedAt: 'x' });
const ann = U('ann'), bo = U('bo'), t = U('teach', ['teacher']);
const call = async (store, user, method = 'GET', body, inviteOnly = true) => {
  const r = await handle(new Request('https://x/api', { method, ...(body && { body: JSON.stringify(body) }) }), { user, inviteOnly, store });
  return { status: r.status, d: await r.json() };
};
test('visitors get nothing; a valid login without a confirmed date gets in', async () => {
  const s = mem(); await call(s, ann, 'POST', { title: 'T', text: 'secret' });
  for (const m of ['GET', 'POST', 'DELETE']) {
    const r = await call(s, null, m, m === 'GET' ? undefined : { text: 'x' });
    assert.equal(r.status, 401); assert.ok(!JSON.stringify(r.d).includes('secret'));
  }
  assert.equal((await call(s, { ...t, confirmedAt: undefined })).d.me.teacher, true);
});
test('closed while open signup is on', async () => assert.equal((await call(mem(), ann, 'GET', undefined, false)).status, 503));
test('post, reply, and no private details returned', async () => {
  const s = mem(); const { d } = await call(s, ann, 'POST', { title: ' My  topic ', text: ' hi <b> ' });
  assert.equal((await call(s, t, 'POST', { postId: d.id, text: 'welcome' })).status, 201);
  const g = (await call(s, bo)).d; assert.equal(g.posts[0].text, 'hi <b>'); assert.equal(g.posts[0].title, 'My topic'); assert.equal(g.posts[0].replies[0].title, undefined); assert.equal(g.posts[0].replies[0].teacher, true);
  assert.equal(g.posts[0].canDelete, false); assert.ok(!/authorId|example\.com/.test(JSON.stringify(g)));
});
test('only the author or teacher can delete; replies go too', async () => {
  const s = mem(); const { d } = await call(s, ann, 'POST', { title: 'T', text: 'a' }); await call(s, bo, 'POST', { postId: d.id, text: 'r' });
  assert.equal((await call(s, bo, 'DELETE', { postId: d.id })).status, 403); assert.equal(s.m.size, 2);
  assert.equal((await call(s, t, 'DELETE', { postId: d.id })).status, 200); assert.equal(s.m.size, 0);
});
test('bad input is refused', async () => {
  const s = mem();
  for (const b of [{ text: 'no title' }, { title: 'x'.repeat(121), text: 'x' }, { title: 'T', text: '' }, { title: 'T', text: 5 }, { title: 'T', text: 'x'.repeat(4001) }, { text: 'x', postId: '../posts' }]) assert.equal((await call(s, ann, 'POST', b)).status, 400);
  assert.equal((await call(s, ann, 'POST', { text: 'x', postId: `${Date.now()}-${crypto.randomUUID()}` })).status, 404);
  assert.equal(s.m.size, 0);
});
test('only the teacher adds or removes videos; students can watch', async () => {
  const s = mem(), video = { title: ' Standing ', link: 'https://youtu.be/dQw4w9WgXcQ?si=abc' };
  assert.equal((await call(s, ann, 'POST', { video })).status, 403);
  const { status, d } = await call(s, t, 'POST', { video }); assert.equal(status, 201);
  const [v] = (await call(s, bo)).d.videos; assert.equal(v.title, 'Standing'); assert.equal(v.youtube, 'dQw4w9WgXcQ');
  assert.equal((await call(s, null)).status, 401);
  assert.equal((await call(s, bo, 'DELETE', { video: d.id })).status, 403);
  assert.equal((await call(s, t, 'DELETE', { video: '../posts' })).status, 400);
  assert.equal((await call(s, t, 'DELETE', { video: d.id })).status, 200); assert.equal(s.m.size, 0);
});
test('only real YouTube links are accepted', async () => {
  const id = 'dQw4w9WgXcQ';
  for (const l of [`https://www.youtube.com/watch?v=${id}&t=5`, `youtu.be/${id}`, `https://m.youtube.com/shorts/${id}`, `https://youtube.com/live/${id}?x=1`, `https://www.youtube.com/embed/${id}`]) assert.equal(youtubeId(l), id, l);
  for (const l of ['', 'hello', `https://evil.com/watch?v=${id}`, `https://youtube.com.evil.com/watch?v=${id}`, 'https://youtu.be/"><script>', 'javascript:alert(1)', 'https://studio.youtube.com/video/' + id]) assert.equal(youtubeId(l), null, l);
  for (const video of [{ title: '', link: 'youtu.be/' + id }, { title: 'x', link: 5 }, null, 'x']) assert.equal((await call(mem(), t, 'POST', { video })).status, 400);
});
test('the teacher is known by role or exact email, nobody else', async () => {
  const is = async u => (await call(mem(), { id: 'z', name: 'z', ...u })).d.me.teacher;
  assert.equal(await is({ email: 'SimpleMindSimpleMovement@gmail.com' }), true);
  for (const email of [undefined, '', 'simplemindsimplemovement@gmail.com.evil.com', 'xsimplemindsimplemovement@gmail.com']) assert.equal(await is({ email }), false);
});
