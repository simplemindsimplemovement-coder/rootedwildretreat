import { getUser, login, logout, handleAuthCallback, acceptInvite, updateUser, requestPasswordRecovery } from '@netlify/identity';
const $ = id => document.getElementById(id);
const views = ['loading', 'login', 'setup', 'forgot', 'board'];
const show = v => views.forEach(x => { $(x).hidden = x !== v; });
const say = (id, t) => { $(id).textContent = t; };
const make = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
let inviteToken = null;

async function api(method, body) {
  const r = await fetch('/api/community', { method, ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || 'Something went wrong. Please try again.'), { status: r.status });
  return d;
}
function onSubmit(form, status, fn) {
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const b = form.querySelector('button[type=submit]'); b.disabled = true; status.textContent = 'One moment...';
    try { const out = await fn(); if (out || status.textContent === 'One moment...') status.textContent = out || ''; } // keep a message fn already showed
    catch (err) { status.textContent = err.message; }
    b.disabled = false;
  });
}
const when = t => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
function entry(p, ids) {
  const box = make('div', 'entry'), head = make('p', 'who');
  head.append(make('strong', '', p.name));
  if (p.teacher) head.append(make('span', 'tag', 'Teacher'));
  head.append(make('time', '', when(p.at)));
  box.append(head, make('p', 'text', p.text));
  if (p.canDelete) {
    const d = make('button', 'link', 'Delete'); d.type = 'button';
    d.onclick = async () => {
      if (!confirm('Delete this? It cannot be undone.')) return;
      try { await api('DELETE', ids); await load(); } catch (e) { say('board-status', e.message); }
    };
    box.append(d);
  }
  return box;
}
function video(v, teacher) {
  const box = make('article', 'post video'), f = make('iframe');
  f.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.youtube)}?rel=0`;
  f.title = v.title; f.loading = 'lazy'; f.allowFullscreen = true;
  f.allow = 'encrypted-media; picture-in-picture; fullscreen'; f.referrerPolicy = 'strict-origin-when-cross-origin';
  box.append(make('h3', '', v.title), f);
  if (teacher) {
    const d = make('button', 'link', 'Remove video'); d.type = 'button';
    d.onclick = async () => {
      if (!confirm('Remove this video from the page? It stays on YouTube.')) return;
      try { await api('DELETE', { video: v.id }); await load(); } catch (e) { say('video-status', e.message); }
    };
    box.append(d);
  }
  return box;
}
let shown = '';
function showVideos({ videos, me }) {
  $('videos').hidden = !me.teacher && !videos.length; $('video-form').hidden = !me.teacher;
  const now = JSON.stringify([videos, me.teacher]);
  if (now === shown) return; // leave a playing video alone when only the posts changed
  shown = now;
  $('video-list').replaceChildren(...videos.map(v => video(v, me.teacher)));
  if (!videos.length) $('video-list').append(make('p', 'muted', 'No videos yet.'));
}
async function load(justSignedIn, openId) {
  let d;
  try { d = await api('GET'); }
  catch (e) { if (e.status === 401) { show('login'); say('login-status', justSignedIn === true ? 'Your password was accepted, but the community could not open. Please tell your teacher.' : 'Please log in.'); return; } show('board'); say('board-status', e.message); return; }
  show('board'); say('me', `Signed in as ${d.me.name}`); say('board-status', '');
  showVideos(d);
  const open = new Set([...$('posts').querySelectorAll('details[open]')].map(n => n.dataset.id)); // keep open topics open
  const last = p => p.replies.at(-1)?.at || p.at;
  const topics = d.posts.sort((a, b) => last(b).localeCompare(last(a)));
  $('posts').replaceChildren(...topics.map(p => {
    const art = make('details', 'post'), sum = make('summary'), n = p.replies.length;
    art.dataset.id = p.id; art.open = open.has(p.id) || p.id === openId;
    sum.append(make('span', 'topic', p.title || p.text.slice(0, 80)),
      make('span', 'meta', `${p.name} · ${n === 1 ? '1 reply' : `${n} replies`} · ${when(last(p))}`));
    art.append(sum, entry(p, { postId: p.id }));
    const rs = make('div', 'replies');
    p.replies.forEach(r => rs.append(entry(r, { postId: p.id, replyId: r.id })));
    const f = make('form', 'reply'), ta = make('textarea'), s = make('p', 'status'), b = make('button', 'btn small', 'Reply');
    ta.rows = 2; ta.required = true; ta.maxLength = 4000; ta.setAttribute('aria-label', `Reply to ${p.name}`);
    b.type = 'submit'; s.setAttribute('role', 'status'); f.append(ta, b, s);
    onSubmit(f, s, async () => { await api('POST', { postId: p.id, text: ta.value }); await load(); });
    art.append(rs, f);
    return art;
  }));
  if (!d.posts.length) $('posts').append(make('p', 'muted', 'No topics yet. Say hello and start the first conversation.'));
}
onSubmit($('login-form'), $('login-status'), async () => { 
  try { await login($('email').value.trim(), $('password').value); }
  catch (e) { throw new Error(e.status === 404 ? 'Student login is not open yet. Please check back soon.' : 'That email and password did not match.'); }
  $('password').value = ''; await load(true);
});
onSubmit($('setup-form'), $('setup-status'), async () => {
  const pw = $('new-password').value, name = $('display-name').value.trim();
  let user;
  if (inviteToken) { user = await acceptInvite(inviteToken, pw); inviteToken = null; }
  else user = await updateUser({ password: pw });
  // The library does not set the session cookie after an invite, so log in explicitly.
  await login(user.email, pw);
  await updateUser({ data: { full_name: name } });
  $('new-password').value = ''; await load(true);
});
onSubmit($('forgot-form'), $('forgot-status'), async () => {
  try { await requestPasswordRecovery($('forgot-email').value.trim()); }
  catch (e) { if (e.status === 429) throw new Error('An email was sent recently. Check your inbox, or try again in 15 minutes.'); }
  return 'If that email belongs to a student, a reset link is on its way.';
});
onSubmit($('post-form'), $('board-status'), async () => { const { id } = await api('POST', { title: $('new-title').value, text: $('new-post').value }); $('post-form').reset(); $('new-topic').open = false; await load(false, id); });
onSubmit($('video-form'), $('video-status'), async () => {
  await api('POST', { video: { title: $('video-title').value, link: $('video-link').value } });
  $('video-form').reset(); await load(); return 'Your video was added.';
});
$('to-forgot').onclick = () => show('forgot');
$('to-login').onclick = () => show('login');
$('refresh').onclick = () => load();
$('logout').onclick = async () => { try { await logout(); } catch {} $('posts').replaceChildren(); $('video-list').replaceChildren(); shown = ''; show('login'); };

try {
  const r = await handleAuthCallback();
  if (r) history.replaceState(null, '', location.pathname);
  if (r?.type === 'invite') { inviteToken = r.token; show('setup'); }
  else if (r?.type === 'recovery') { $('display-name').value = r.user?.name || ''; show('setup'); }
  else if (await getUser()) await load();
  else show('login');
} catch (e) {
  show('login');
  if (/_token=/.test(location.hash)) say('login-status', 'That link has expired or was already used. Ask your teacher for a new invite, or reset your password.');
}
