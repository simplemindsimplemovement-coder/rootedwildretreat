import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../lib/board.mjs';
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
test('visitors and unconfirmed accounts get nothing', async () => {
  const s = mem(); await call(s, ann, 'POST', { text: 'secret' });
  for (const u of [null, { ...bo, confirmedAt: undefined }]) for (const m of ['GET', 'POST', 'DELETE']) {
    const r = await call(s, u, m, m === 'GET' ? undefined : { text: 'x' });
    assert.equal(r.status, u ? 403 : 401); assert.ok(!JSON.stringify(r.d).includes('secret'));
  }
});
test('closed while open signup is on', async () => assert.equal((await call(mem(), ann, 'GET', undefined, false)).status, 503));
test('post, reply, and no private details returned', async () => {
  const s = mem(); const { d } = await call(s, ann, 'POST', { text: ' hi <b> ' });
  assert.equal((await call(s, t, 'POST', { postId: d.id, text: 'welcome' })).status, 201);
  const g = (await call(s, bo)).d; assert.equal(g.posts[0].text, 'hi <b>'); assert.equal(g.posts[0].replies[0].teacher, true);
  assert.equal(g.posts[0].canDelete, false); assert.ok(!/authorId|example\.com/.test(JSON.stringify(g)));
});
test('only the author or teacher can delete; replies go too', async () => {
  const s = mem(); const { d } = await call(s, ann, 'POST', { text: 'a' }); await call(s, bo, 'POST', { postId: d.id, text: 'r' });
  assert.equal((await call(s, bo, 'DELETE', { postId: d.id })).status, 403); assert.equal(s.m.size, 2);
  assert.equal((await call(s, t, 'DELETE', { postId: d.id })).status, 200); assert.equal(s.m.size, 0);
});
test('bad input is refused', async () => {
  const s = mem();
  for (const b of [{ text: '' }, { text: 5 }, { text: 'x'.repeat(4001) }, { text: 'x', postId: '../posts' }]) assert.equal((await call(s, ann, 'POST', b)).status, 400);
  assert.equal((await call(s, ann, 'POST', { text: 'x', postId: `${Date.now()}-${crypto.randomUUID()}` })).status, 404);
  assert.equal(s.m.size, 0);
});
