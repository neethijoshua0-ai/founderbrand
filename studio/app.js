import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);
const $app = document.getElementById('app');

/* ---------- constants ---------- */
const STATUSES = ['idea', 'draft', 'review', 'changes', 'approved', 'scheduled', 'posted'];
const STATUS_LABEL = { idea: 'Idea', draft: 'Draft', review: 'In review', changes: 'Changes asked', approved: 'Approved', scheduled: 'Scheduled', posted: 'Posted' };
const TAGS = {
  format: ['text', 'image', 'carousel', 'video', 'poll', 'document'],
  hook_type: ['contrarian', 'story', 'number', 'question', 'how to', 'list', 'before and after', 'confession', 'prediction', 'curiosity gap', 'timeline', 'data study'],
  pillar: ['tactical', 'aspirational', 'insightful', 'personal'],
  cta_type: ['question', 'comment keyword', 'soft ask', 'link in comments', 'none'],
  media_type: ['none', 'photo', 'screenshot', 'graphic', 'carousel', 'video'],
};
const TAG_LABEL = { format: 'Format', hook_type: 'Hook', pillar: 'Pillar', cta_type: 'CTA', media_type: 'Media', topic: 'Topic' };
const METRIC_FIELDS = [
  ['impressions', 'Impressions'], ['reactions', 'Reactions'], ['comments', 'Comments'], ['reposts', 'Reposts'],
  ['saves', 'Saves'], ['sends', 'Sends'], ['profile_views', 'Profile views'], ['followers_gained', 'Followers gained'],
];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/* ---------- state ---------- */
const S = { session: null, profile: null, workspaces: [], roles: {}, recovery: false };

/* ---------- helpers ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 0) => (n === null || n === undefined || isNaN(n) ? '·' : Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }));
const firstLine = (p) => (p.title && p.title.trim()) || (p.body || '').split('\n').find((l) => l.trim()) || (p.post_url ? 'Imported post' : 'Untitled');
const fmtDate = (d, opts = { month: 'short', day: 'numeric' }) => (d ? new Date(d).toLocaleDateString('en-US', opts) : '');
const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const toLocalInput = (d) => { if (!d) return ''; const x = new Date(d); const p = (n) => String(n).padStart(2, '0'); return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}T${p(x.getHours())}:${p(x.getMinutes())}`; };
const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);
const intOrNull = (v) => (v === '' || v === null || v === undefined ? null : Math.max(0, parseInt(String(v).replace(/[^\d]/g, ''), 10) || 0));
const ws = (id) => S.workspaces.find((w) => w.id === id);
const role = (id) => (S.profile?.is_owner ? 'owner' : S.roles[id]);
const canEdit = (id) => ['owner', 'writer'].includes(role(id));
const isOwner = () => !!S.profile?.is_owner;
const activityId = (url) => { const m = String(url || '').match(/(\d{19})/); return m ? m[1] : null; };
const lengthBand = (n) => (n == null ? null : n < 600 ? 'short (under 600)' : n <= 1300 ? 'medium (600 to 1300)' : 'long (over 1300)');
const localParts = (d, tz) => {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined, weekday: 'short', hour: 'numeric', hour12: false });
  const parts = Object.fromEntries(f.formatToParts(new Date(d)).map((p) => [p.type, p.value]));
  const h = parseInt(parts.hour, 10) % 24;
  return { day: parts.weekday, hour: h };
};

function toast(msg, err = false) {
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : '');
  t.textContent = msg;
  document.getElementById('toasts').appendChild(t);
  setTimeout(() => t.remove(), err ? 6000 : 3200);
}
function fail(e) { console.error(e); toast(e?.message || String(e), true); }
async function q(promise) { const { data, error } = await promise; if (error) throw error; return data; }
function modal(html, onMount) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal">${html}</div>`;
  bg.addEventListener('click', (e) => { if (e.target === bg) bg.remove(); });
  document.body.appendChild(bg);
  onMount?.(bg.querySelector('.modal'), () => bg.remove());
  return bg;
}
const logo = `<svg width="30" height="30" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#1B1B18"/><path d="M32 8 L46 30 L32 56 L18 30 Z" fill="#F2EBDD"/><circle cx="32" cy="30" r="4" fill="#C8F560"/><path d="M32 34 L32 56" stroke="#1B1B18" stroke-width="2"/></svg>`;

/* ---------- auth & boot ---------- */
sb.auth.onAuthStateChange((event, session) => {
  if (event === 'PASSWORD_RECOVERY') { S.recovery = true; S.session = session; renderRecovery(); return; }
  const had = !!S.session;
  S.session = session;
  if (event === 'SIGNED_OUT') { S.profile = null; S.workspaces = []; location.hash = '#/login'; route(); }
  else if (event === 'SIGNED_IN' && !had) { boot(); }
});

async function loadContext() {
  const uid = S.session.user.id;
  S.profile = await q(sb.from('profiles').select('*').eq('id', uid).maybeSingle());
  S.workspaces = await q(sb.from('workspaces').select('*').order('created_at'));
  const mems = await q(sb.from('memberships').select('workspace_id, role').eq('user_id', uid));
  S.roles = Object.fromEntries(mems.map((m) => [m.workspace_id, m.role]));
}

async function boot() {
  const { data } = await sb.auth.getSession();
  S.session = data.session;
  if (S.recovery) return;
  if (!S.session) { if (!location.hash.startsWith('#/login')) location.hash = '#/login'; return route(); }
  try { await loadContext(); } catch (e) { fail(e); }
  route();
}
window.addEventListener('hashchange', route);
boot();

function renderLogin(mode = 'in') {
  $app.innerHTML = `
  <div class="auth"><div class="card stack">
    <div class="brand">${logo}<div>Founder Pen Studio<small>LinkedIn content system</small></div></div>
    <h2>${mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create your account' : 'Reset your password'}</h2>
    <form class="stack" id="f">
      ${mode === 'up' ? '<label>Your name<input name="name" required autocomplete="name"></label><label>Invite code<input name="code" required autocomplete="off" style="text-transform:uppercase;letter-spacing:.1em"></label>' : ''}
      <label>Email<input name="email" type="email" required autocomplete="email"></label>
      ${mode !== 'reset' ? `<label>Password<input name="password" type="password" minlength="8" required autocomplete="${mode === 'up' ? 'new-password' : 'current-password'}"></label>` : ''}
      <button class="btn primary">${mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create account' : 'Send reset link'}</button>
    </form>
    <div class="small muted stack" style="gap:4px">
      ${mode !== 'in' ? '<a href="#" data-m="in">Back to sign in</a>' : '<a href="#" data-m="up">Invited? Create your account</a><a href="#" data-m="reset">Forgot password</a>'}
    </div>
    ${mode === 'up' ? '<p class="small faint">Use the email and code from your invite. Access is by invite only.</p>' : ''}
  </div></div>`;
  $app.querySelectorAll('[data-m]').forEach((a) => a.onclick = (e) => { e.preventDefault(); renderLogin(a.dataset.m); });
  $app.querySelector('#f').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const btn = e.target.querySelector('button'); btn.disabled = true;
    try {
      const redirect = location.origin + location.pathname;
      if (mode === 'in') {
        await q(sb.auth.signInWithPassword({ email: f.email, password: f.password }));
        location.hash = '#/';
      } else if (mode === 'up') {
        const res = await q(sb.auth.signUp({ email: f.email, password: f.password, options: { data: { full_name: f.name, invite_code: (f.code || '').trim().toUpperCase() }, emailRedirectTo: redirect } }));
        if (!res.session) { toast('Account created. Confirm your email if asked, then sign in.'); renderLogin('in'); }
        else location.hash = '#/';
      } else {
        await q(sb.auth.resetPasswordForEmail(f.email, { redirectTo: redirect }));
        toast('Reset link sent. Check your inbox.');
        renderLogin('in');
      }
    } catch (err) { fail(err); } finally { btn.disabled = false; }
  };
}

function renderRecovery() {
  $app.innerHTML = `<div class="auth"><div class="card stack">
    <div class="brand">${logo}<div>Founder Pen Studio</div></div>
    <h2>Set a new password</h2>
    <form class="stack" id="f"><label>New password<input name="p" type="password" minlength="8" required autocomplete="new-password"></label>
    <button class="btn primary">Save password</button></form></div></div>`;
  $app.querySelector('#f').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await q(sb.auth.updateUser({ password: new FormData(e.target).get('p') }));
      S.recovery = false; toast('Password updated.'); history.replaceState(null, '', location.pathname); location.hash = '#/'; boot();
    } catch (err) { fail(err); }
  };
}

/* ---------- router ---------- */
async function route() {
  if (S.recovery) return;
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (!S.session) return renderLogin();
  if (parts[0] === 'login') { location.hash = '#/'; return; }
  if (!S.profile) { try { await loadContext(); } catch (e) { return fail(e); } }
  if (!S.workspaces.length && parts[0] !== 'settings') return renderNoAccess();
  if (parts[0] === 'settings') return shell(null, 'settings', viewSettings);
  let wsId = parts[0] === 'w' ? parts[1] : null;
  if (!wsId || !ws(wsId)) {
    wsId = localStorage.getItem('fps_ws');
    if (!ws(wsId)) wsId = S.workspaces[0].id;
    location.hash = `#/w/${wsId}/${role(wsId) === 'client' ? 'approvals' : 'dashboard'}`;
    return;
  }
  try { localStorage.setItem('fps_ws', wsId); } catch {}
  const view = parts[2] || 'dashboard';
  const param = parts[3];
  const views = { dashboard: viewDashboard, posts: viewPosts, post: viewPost, calendar: viewCalendar, leaderboard: viewLeaderboard, metrics: viewMetrics, approvals: viewApprovals, voice: viewVoice };
  const fn = views[view] || viewDashboard;
  shell(wsId, view, (el) => fn(el, wsId, param));
}

function renderNoAccess() {
  $app.innerHTML = `<div class="auth"><div class="card stack">
    <div class="brand">${logo}<div>Founder Pen Studio</div></div>
    <h2>Your account is ready</h2>
    <p class="muted">You don't have access to a workspace yet. Enter the invite code Founder Pen sent you.</p>
    <form class="row" id="rc"><input name="code" placeholder="Invite code" required class="grow" style="width:auto;text-transform:uppercase;letter-spacing:.1em"><button class="btn primary">Unlock</button></form>
    <div class="row"><button class="btn" id="r">Refresh</button><button class="btn ghost" id="o">Sign out</button></div>
  </div></div>`;
  $app.querySelector('#r').onclick = async () => { S.profile = null; await loadContext().catch(fail); route(); };
  $app.querySelector('#o').onclick = () => sb.auth.signOut();
  $app.querySelector('#rc').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const n = await q(sb.rpc('redeem_invite', { p_code: new FormData(e.target).get('code') }));
      if (!n) return toast('That code does not match an open invite for this email.', true);
      S.profile = null; await loadContext(); location.hash = '#/'; route();
    } catch (err) { fail(err); }
  };
}

async function shell(wsId, view, render) {
  const r = wsId ? role(wsId) : null;
  const nav = wsId ? [
    ['dashboard', 'Dashboard', true],
    ['posts', 'Posts', r !== 'client'],
    ['calendar', 'Calendar', true],
    ['approvals', 'Approvals', true],
    ['leaderboard', 'Leaderboard', true],
    ['metrics', 'Metrics', r !== 'client'],
    ['voice', 'Voice library', r !== 'client'],
  ].filter((n) => n[2]) : [];
  $app.innerHTML = `
  <div class="shell">
    <aside class="side">
      <div class="brand">${logo}<div>Founder Pen Studio<small>LinkedIn content system</small></div></div>
      <div class="wsbox"><select class="ws-switch" id="wsSel">
        ${S.workspaces.map((w) => `<option value="${w.id}" ${w.id === wsId ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}
        ${!wsId ? '<option selected disabled>Settings</option>' : ''}
      </select></div>
      <nav class="nav">
        ${nav.map(([k, label]) => `<a href="#/w/${wsId}/${k}" class="${view === k || (view === 'post' && k === 'posts') ? 'on' : ''}"><span class="dot"></span>${label}${k === 'approvals' ? '<span class="count" id="apprCount" hidden></span>' : ''}</a>`).join('')}
        ${isOwner() ? `<a href="#/settings" class="${view === 'settings' ? 'on' : ''}"><span class="dot"></span>Settings</a>` : ''}
      </nav>
      <div class="foot"><span>${esc(S.profile?.full_name || S.session.user.email)}</span><span class="faint">${esc(r ? (r === 'owner' ? 'Founder Pen' : r) : 'Founder Pen')}</span><a href="#" id="out">Sign out</a></div>
    </aside>
    <main class="main" id="main"><div class="muted">Loading</div></main>
  </div>`;
  $app.querySelector('#wsSel').onchange = (e) => { location.hash = `#/w/${e.target.value}/${role(e.target.value) === 'client' ? 'approvals' : 'dashboard'}`; };
  $app.querySelector('#out').onclick = (e) => { e.preventDefault(); sb.auth.signOut(); };
  if (wsId) {
    sb.from('posts').select('id', { count: 'exact', head: true }).eq('workspace_id', wsId).in('status', ['review', 'changes']).then(({ count }) => {
      const c = document.getElementById('apprCount'); if (c && count) { c.hidden = false; c.textContent = count; }
    });
  }
  try { await render(document.getElementById('main')); } catch (e) { fail(e); }
}

/* ---------- data ---------- */
const getPosts = (wsId) => q(sb.from('posts').select('*').eq('workspace_id', wsId).order('created_at', { ascending: false }));
const getScores = (wsId) => q(sb.from('post_scores_v2').select('*').eq('workspace_id', wsId).order('posted_at', { ascending: false }));
async function newPost(wsId, extra = {}) {
  const p = await q(sb.from('posts').insert({ workspace_id: wsId, status: 'draft', ...extra }).select().single());
  location.hash = `#/w/${wsId}/post/${p.id}`;
}

/* ---------- dashboard ---------- */
async function viewDashboard(el, wsId) {
  const W = ws(wsId);
  const [posts, scores] = await Promise.all([getPosts(wsId), getScores(wsId)]);
  const now = Date.now(), d30 = now - 30 * 864e5, d60 = now - 60 * 864e5;
  const cur = scores.filter((s) => new Date(s.posted_at) >= d30);
  const prev = scores.filter((s) => new Date(s.posted_at) < d30 && new Date(s.posted_at) >= d60);
  const avg = (a, k) => { const v = a.map((x) => x[k]).filter((x) => x != null); return v.length ? v.reduce((s, x) => s + Number(x), 0) / v.length : null; };
  const delta = (a, b) => (a == null || b == null || b === 0 ? '' : `<div class="delta ${a >= b ? 'up' : 'down'}">${a >= b ? '▲' : '▼'} ${fmt(Math.abs((a - b) / b) * 100)}% vs previous 30 days</div>`);
  const postedCount = posts.filter((p) => p.status === 'posted' && p.posted_at && new Date(p.posted_at) >= d30).length;
  const best = [...cur].filter((s) => s.score != null).sort((a, b) => b.score - a.score)[0];
  const upNext = posts.filter((p) => ['approved', 'scheduled'].includes(p.status)).sort((a, b) => new Date(a.scheduled_at || 8.64e15) - new Date(b.scheduled_at || 8.64e15)).slice(0, 6);
  const scored = new Set(scores.map((s) => s.post_id));
  const needNums = posts.filter((p) => p.status === 'posted' && p.posted_at && now - new Date(p.posted_at) > 864e5 && !scored.has(p.id)).slice(0, 6);
  const waiting = posts.filter((p) => ['review', 'changes'].includes(p.status));
  const last = scores.slice(0, 20).reverse();
  const maxImp = Math.max(1, ...last.map((s) => s.impressions || 0));
  const item = (p, right) => `<div class="item" data-id="${p.id || p.post_id}"><span class="t grow">${esc(firstLine(p))}</span>${right}</div>`;

  el.innerHTML = `
  <div class="head spread"><div><h1>${esc(W.name)}</h1><div class="muted">Last 30 days at a glance</div></div>
    ${canEdit(wsId) ? '<button class="btn primary" id="np">New post</button>' : ''}</div>
  <div class="grid g4">
    <div class="card kpi"><div class="label">Posts published</div><div class="value">${postedCount}</div><div class="delta muted">last 30 days</div></div>
    <div class="card kpi"><div class="label">Avg impressions per post</div><div class="value">${fmt(avg(cur, 'impressions'))}</div>${delta(avg(cur, 'impressions'), avg(prev, 'impressions'))}</div>
    <div class="card kpi"><div class="label">Engagement per 1,000 views</div><div class="value">${fmt(avg(cur, 'eng_per_1k'), 1)}</div>${delta(avg(cur, 'eng_per_1k'), avg(prev, 'eng_per_1k'))}</div>
    <div class="card kpi"><div class="label">Best post score</div><div class="value">${best ? best.score : '·'}</div><div class="delta muted t">${best ? esc(firstLine(best)) : 'No scored posts yet'}</div></div>
  </div>
  <div class="card" style="margin-top:14px"><div class="spread"><h3>Impressions, last 20 posts</h3><span class="small muted">lime bars beat this profile's median</span></div>
    ${last.length ? `<div class="spark" style="margin-top:12px">${last.map((s) => `<i class="${s.impressions_index >= 1 ? 'hi' : ''}" style="height:${Math.max(3, (s.impressions || 0) / maxImp * 100)}%" title="${esc(firstLine(s))}: ${fmt(s.impressions)}"></i>`).join('')}</div>` : '<div class="empty">Add numbers to posted posts and this fills in.</div>'}
  </div>
  <div class="grid g3" style="margin-top:14px">
    <div class="card"><h3>Up next</h3><div class="list">${upNext.map((p) => item(p, `<span class="small muted">${p.scheduled_at ? fmtDateTime(p.scheduled_at) : 'no date'}</span>`)).join('') || '<div class="empty">Nothing approved or scheduled.</div>'}</div></div>
    <div class="card"><h3>Needs numbers</h3><div class="list">${needNums.map((p) => item(p, `<span class="small muted">${fmtDate(p.posted_at)}</span>`)).join('') || '<div class="empty">All posted posts have numbers.</div>'}</div></div>
    <div class="card"><h3>Waiting on approval</h3><div class="list">${waiting.map((p) => item(p, `<span class="status st-${p.status}">${STATUS_LABEL[p.status]}</span>`)).join('') || '<div class="empty">Nothing waiting.</div>'}</div></div>
  </div>`;
  el.querySelector('#np')?.addEventListener('click', () => newPost(wsId).catch(fail));
  el.querySelectorAll('.item[data-id]').forEach((i) => i.onclick = () => location.hash = `#/w/${wsId}/post/${i.dataset.id}`);
}

/* ---------- posts board ---------- */
async function viewPosts(el, wsId) {
  let posts = await getPosts(wsId);
  const editable = canEdit(wsId);
  const draw = (filter = '') => {
    const f = filter.toLowerCase();
    const list = posts.filter((p) => !f || (p.title || '').toLowerCase().includes(f) || (p.body || '').toLowerCase().includes(f) || [p.hook_type, p.pillar, p.format, p.topic].join(' ').toLowerCase().includes(f));
    el.querySelector('.board').innerHTML = STATUSES.map((st) => {
      let col = list.filter((p) => p.status === st);
      col.sort((a, b) => st === 'posted' ? new Date(b.posted_at || 0) - new Date(a.posted_at || 0) : new Date(a.scheduled_at || 8.64e15) - new Date(b.scheduled_at || 8.64e15));
      const more = st === 'posted' && col.length > 25 ? col.length - 25 : 0;
      if (more) col = col.slice(0, 25);
      return `<div class="col" data-st="${st}"><h3><span>${STATUS_LABEL[st]}</span><span class="muted">${list.filter((p) => p.status === st).length}</span></h3>
        ${col.map((p) => `<div class="pcard" draggable="${editable}" data-id="${p.id}">
          <div class="t2">${esc(firstLine(p))}</div>
          <div class="row small muted" style="gap:6px">${p.scheduled_at && st !== 'posted' ? `<span>${fmtDateTime(p.scheduled_at)}</span>` : ''}${st === 'posted' && p.posted_at ? `<span>${fmtDate(p.posted_at)}</span>` : ''}
          ${[p.hook_type, p.format].filter(Boolean).map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</div></div>`).join('')}
        ${more ? `<div class="small faint">+${more} more in the leaderboard</div>` : ''}
        ${editable && st !== 'posted' ? `<button class="btn ghost sm add" data-st="${st}">+ Add</button>` : ''}</div>`;
    }).join('');
    el.querySelectorAll('.pcard').forEach((c) => {
      c.onclick = () => location.hash = `#/w/${wsId}/post/${c.dataset.id}`;
      c.ondragstart = (e) => e.dataTransfer.setData('text/plain', c.dataset.id);
    });
    el.querySelectorAll('.add').forEach((b) => b.onclick = () => newPost(wsId, { status: b.dataset.st }).catch(fail));
    if (editable) el.querySelectorAll('.col').forEach((col) => {
      col.ondragover = (e) => { e.preventDefault(); col.classList.add('drop'); };
      col.ondragleave = () => col.classList.remove('drop');
      col.ondrop = async (e) => {
        e.preventDefault(); col.classList.remove('drop');
        const id = e.dataTransfer.getData('text/plain'); const st = col.dataset.st;
        const p = posts.find((x) => x.id === id); if (!p || p.status === st) return;
        const patch = { status: st };
        if (st === 'posted' && !p.posted_at) patch.posted_at = new Date().toISOString();
        try { await q(sb.from('posts').update(patch).eq('id', id)); Object.assign(p, patch); draw(el.querySelector('#flt').value); } catch (err) { fail(err); }
      };
    });
  };
  el.innerHTML = `<div class="head spread"><div><h1>Posts</h1><div class="muted">Drag cards between columns to move them along</div></div>
    <div class="row"><input id="flt" placeholder="Search posts or tags" style="width:220px">${editable ? '<button class="btn primary" id="np">New post</button>' : ''}</div></div>
    <div class="board"></div>`;
  el.querySelector('#flt').oninput = (e) => draw(e.target.value);
  el.querySelector('#np')?.addEventListener('click', () => newPost(wsId).catch(fail));
  draw();
}

/* ---------- post editor ---------- */
async function viewPost(el, wsId, id) {
  const W = ws(wsId);
  const editable = canEdit(wsId);
  const [p, metrics, reviews, tests, scoreRow] = await Promise.all([
    q(sb.from('posts').select('*').eq('id', id).single()),
    q(sb.from('post_metrics').select('*').eq('post_id', id).order('captured_at', { ascending: false })),
    q(sb.from('post_reviews').select('*, profiles(full_name, email)').eq('post_id', id).order('created_at')),
    q(sb.from('tests').select('id, name').eq('workspace_id', wsId).order('created_at', { ascending: false })),
    q(sb.from('post_scores_v2').select('*').eq('post_id', id).maybeSingle()),
  ]);
  const ro = editable ? '' : 'disabled';
  const tagField = (k) => `<label>${TAG_LABEL[k]}<input list="dl_${k}" name="${k}" value="${esc(p[k] || '')}" ${ro}><datalist id="dl_${k}">${(TAGS[k] || []).map((v) => `<option value="${esc(v)}">`).join('')}</datalist></label>`;

  el.innerHTML = `
  <div class="head spread">
    <div class="row"><a href="#/w/${wsId}/posts" class="btn ghost sm">Back</a><span class="status st-${p.status}">${STATUS_LABEL[p.status]}</span>${scoreRow?.score != null ? `<span class="chip lime">Score ${scoreRow.score}</span>` : ''}</div>
    <div class="row">
      <button class="btn" id="copy">Copy text</button>
      ${editable ? `<button class="btn" id="claude">Write with Claude</button>
      ${['idea', 'draft', 'changes'].includes(p.status) ? '<button class="btn" id="toReview">Send for review</button>' : ''}
      ${p.status !== 'posted' ? '<button class="btn" id="markPosted">Mark posted</button>' : ''}
      <button class="btn primary" id="save">Save</button>` : ''}
    </div>
  </div>
  <div class="editor">
    <div class="stack">
      <input name="title" placeholder="Working title (only you see this)" value="${esc(p.title || '')}" ${ro} style="font-family:var(--display);font-size:18px;font-weight:600">
      <textarea class="body" name="body" placeholder="Write the post. The first 2 lines are the hook, they decide whether anyone clicks see more." ${ro}>${esc(p.body)}</textarea>
      <div class="spread small muted"><span id="cc"></span><span id="hookInfo"></span></div>
      <div class="meter"><i id="ccbar"></i></div>
      <div class="card stack">
        <h3>Details</h3>
        <div class="field-grid">
          <label>Status<select name="status" ${ro}>${STATUSES.map((s) => `<option value="${s}" ${p.status === s ? 'selected' : ''}>${STATUS_LABEL[s]}</option>`).join('')}</select></label>
          <label>Scheduled for<input type="datetime-local" name="scheduled_at" value="${toLocalInput(p.scheduled_at)}" ${ro}></label>
          <label>Posted at<input type="datetime-local" name="posted_at" value="${toLocalInput(p.posted_at)}" ${ro}></label>
          <label style="grid-column:span 2">LinkedIn post link<input name="post_url" placeholder="https://www.linkedin.com/posts/..." value="${esc(p.post_url || '')}" ${ro}></label>
        </div>
        <div class="field-grid">${['hook_type', 'format', 'pillar', 'cta_type', 'media_type'].map(tagField).join('')}
          <label>Topic<input name="topic" value="${esc(p.topic || '')}" ${ro}></label>
          <label>Test<select name="test_id" ${ro}><option value="">None</option>${tests.map((t) => `<option value="${t.id}" ${p.test_id === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
          <label>Variant<input name="test_variant" value="${esc(p.test_variant || '')}" placeholder="A or B" ${ro}></label>
        </div>
        <label>Notes and brief<textarea name="notes" rows="3" ${ro}>${esc(p.notes || '')}</textarea></label>
        ${editable ? '<div class="row"><button class="btn danger sm" id="del">Delete post</button></div>' : ''}
      </div>
    </div>
    <div class="stack">
      <div class="card stack"><div class="spread"><h3>Feed preview</h3><span class="small muted">fold at about 210 characters</span></div>
        <div class="preview"><div class="who"><div class="av">${esc((W.name || '?')[0])}</div><div><b>${esc(W.name)}</b><div style="font-size:12px;color:#666">now</div></div></div><div class="txt" id="pv"></div></div>
      </div>
      <div class="card stack" id="metricsCard"></div>
      <div class="card stack"><h3>Review</h3>
        <div class="thread">${reviews.map((r) => `<div class="msg"><div class="spread small"><b>${esc(r.profiles?.full_name || r.profiles?.email || 'Someone')}</b><span class="muted">${fmtDateTime(r.created_at)}</span></div>
          ${r.kind !== 'comment' ? `<span class="chip ${r.kind === 'approved' ? 'lime' : 'red'}">${r.kind === 'approved' ? 'Approved' : 'Changes asked'}</span>` : ''}
          ${r.body ? `<div style="white-space:pre-wrap;margin-top:4px">${esc(r.body)}</div>` : ''}</div>`).join('') || '<div class="empty">No comments yet.</div>'}</div>
        <textarea id="rv" rows="2" placeholder="Leave a comment or the change you want"></textarea>
        <div class="row"><button class="btn sm" data-k="comment">Comment</button><button class="btn sm" data-k="changes">Ask for changes</button><button class="btn primary sm" data-k="approved">Approve</button></div>
      </div>
    </div>
  </div>`;

  const body = el.querySelector('[name=body]');
  const upd = () => {
    const t = body.value; const n = t.length;
    el.querySelector('#cc').textContent = `${n.toLocaleString()} / 3,000 characters`;
    el.querySelector('#ccbar').style.width = Math.min(100, n / 30) + '%';
    const lines = t.split('\n'); let fold = t.slice(0, 210);
    if (lines.length > 3) { const three = lines.slice(0, 3).join('\n'); if (three.length < fold.length) fold = three; }
    el.querySelector('#pv').innerHTML = esc(fold) + (t.length > fold.length ? '<span class="more">…see more</span>' : '') || '<span class="more">Your post shows here</span>';
    const hook = (lines.find((l) => l.trim()) || '');
    el.querySelector('#hookInfo').textContent = hook ? `Hook line: ${hook.length} characters${hook.length > 70 ? ', consider shorter' : ''}` : '';
  };
  body.addEventListener('input', upd); upd();

  const collect = () => {
    const g = (n) => el.querySelector(`[name=${n}]`).value;
    return {
      title: g('title') || null, body: g('body'), status: g('status'),
      scheduled_at: fromLocalInput(g('scheduled_at')), posted_at: fromLocalInput(g('posted_at')), post_url: g('post_url').trim() || null,
      hook_type: g('hook_type') || null, format: g('format') || null, pillar: g('pillar') || null, cta_type: g('cta_type') || null,
      media_type: g('media_type') || null, topic: g('topic') || null, test_id: g('test_id') || null, test_variant: g('test_variant') || null, notes: g('notes') || null,
    };
  };
  const save = async (extra = {}, quiet = false) => {
    const patch = { ...collect(), ...extra };
    if (patch.status === 'posted' && !patch.posted_at) patch.posted_at = new Date().toISOString();
    if (patch.status === 'scheduled' && !patch.scheduled_at) { toast('Pick a date for a scheduled post.', true); return false; }
    await q(sb.from('posts').update(patch).eq('id', id));
    if (!quiet) toast('Saved');
    return true;
  };
  if (editable) {
    el.querySelector('#save').onclick = () => save().catch(fail);
    document.onkeydown = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's' && location.hash.includes('/post/')) { e.preventDefault(); save().catch(fail); } };
    el.querySelector('#toReview')?.addEventListener('click', async () => { try { if (await save({ status: 'review' }, true)) { toast('Sent for review'); route(); } } catch (e) { fail(e); } });
    el.querySelector('#markPosted')?.addEventListener('click', () => {
      modal(`<h2>Mark as posted</h2><p class="muted">Paste the link so the numbers can be matched to this post later.</p>
        <div class="stack"><label>LinkedIn post link<input id="u" value="${esc(p.post_url || '')}" placeholder="https://www.linkedin.com/posts/..."></label>
        <label>Posted at<input id="d" type="datetime-local" value="${toLocalInput(p.posted_at || new Date())}"></label>
        <div class="row"><button class="btn primary" id="ok">Mark posted</button></div></div>`, (m, close) => {
        m.querySelector('#ok').onclick = async () => {
          try { await save({ status: 'posted', post_url: m.querySelector('#u').value.trim() || null, posted_at: fromLocalInput(m.querySelector('#d').value) || new Date().toISOString() }, true); close(); toast('Marked as posted'); route(); } catch (e) { fail(e); }
        };
      });
    });
    el.querySelector('#del').onclick = async () => {
      if (!confirm('Delete this post and its numbers? This cannot be undone.')) return;
      try { await q(sb.from('posts').delete().eq('id', id)); location.hash = `#/w/${wsId}/posts`; } catch (e) { fail(e); }
    };
    el.querySelector('#claude').onclick = async () => { try { await save({}, true); await openClaude(wsId, { ...p, ...collect() }); } catch (e) { fail(e); } };
  }
  el.querySelector('#copy').onclick = async () => { await navigator.clipboard.writeText(body.value); toast('Post copied, ready to paste on LinkedIn'); };
  el.querySelectorAll('[data-k]').forEach((b) => b.onclick = async () => {
    const txt = el.querySelector('#rv').value.trim();
    if (b.dataset.k === 'comment' && !txt) return toast('Write a comment first.', true);
    try { if (editable) await save({}, true); await q(sb.rpc('review_post', { p_post: id, p_kind: b.dataset.k, p_body: txt || null })); toast(b.dataset.k === 'approved' ? 'Approved' : b.dataset.k === 'changes' ? 'Changes requested' : 'Comment added'); route(); } catch (e) { fail(e); }
  });
  drawMetricsCard(el.querySelector('#metricsCard'), p, metrics, scoreRow, editable);
}

function drawMetricsCard(card, p, metrics, scoreRow, editable) {
  const latest = metrics[0];
  card.innerHTML = `<div class="spread"><h3>Numbers</h3>${scoreRow?.score != null ? `<span class="small muted">impressions ${scoreRow.impressions_index}x median, engagement ${scoreRow.engagement_index}x median</span>` : ''}</div>
    ${p.status !== 'posted' ? '<div class="empty">Numbers open up once the post is marked posted.</div>' : `
    ${latest ? `<div class="grid g4">${[['impressions', 'Impressions'], ['reactions', 'Reactions'], ['comments', 'Comments'], ['saves', 'Saves']].map(([k, l]) => `<div class="kpi"><div class="label">${l}</div><div class="value" style="font-size:20px">${fmt(latest[k])}</div></div>`).join('')}</div>
      <div class="small muted">${metrics.length} snapshot${metrics.length > 1 ? 's' : ''}, latest ${latest.checkpoint} on ${fmtDateTime(latest.captured_at)}${latest.engagements != null ? `, ${fmt(latest.engagements)} total engagements` : ''}</div>` : '<div class="empty">No numbers yet. Add them at 24 hours and again at 7 days.</div>'}
    ${editable ? `<form class="stack" id="mf"><div class="field-grid">
      <label>Snapshot<select name="checkpoint"><option value="24h">24 hours</option><option value="7d">7 days</option><option value="manual">Other</option></select></label>
      ${METRIC_FIELDS.map(([k, l]) => `<label>${l}<input name="${k}" inputmode="numeric" placeholder="${latest?.[k] ?? ''}"></label>`).join('')}
      </div><div class="row"><button class="btn primary sm">Save numbers</button></div></form>` : ''}`}`;
  card.querySelector('#mf')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const row = { post_id: p.id, workspace_id: p.workspace_id, checkpoint: f.checkpoint };
    METRIC_FIELDS.forEach(([k]) => row[k] = intOrNull(f[k]));
    if (row.impressions == null) return toast('Impressions are needed for the score.', true);
    try { await q(sb.from('post_metrics').insert(row)); toast('Numbers saved'); route(); } catch (err) { fail(err); }
  });
}

/* ---------- Claude context pack ---------- */
async function openClaude(wsId, post) {
  const W = ws(wsId);
  const [voice, scores] = await Promise.all([
    q(sb.from('voice_docs').select('*').eq('workspace_id', wsId).order('kind')),
    getScores(wsId),
  ]);
  const withBody = scores.filter((s) => s.score != null && (s.body || '').trim().length > 40).sort((a, b) => b.score - a.score);
  const top = withBody.slice(0, 5), flops = withBody.slice(-3).filter((f) => !top.includes(f));
  const tagsOf = (s) => ['hook_type', 'format', 'pillar', 'cta_type'].map((k) => s[k]).filter(Boolean).join(', ');
  const pack = [
    `You are writing a LinkedIn post for ${W.name}. Write in their voice, following the voice library below. Give me 3 hook options first, then the full post.`,
    voice.length ? `\n## Voice library\n${voice.map((v) => `### ${v.title} (${v.kind})\n${v.body}`).join('\n\n')}` : '',
    top.length ? `\n## Best performing posts (score 100 is this profile's typical post)\n${top.map((s, i) => `### Winner ${i + 1}, score ${s.score}${tagsOf(s) ? `, ${tagsOf(s)}` : ''}\n${s.body}`).join('\n\n')}` : '',
    flops.length ? `\n## Posts that underperformed (avoid what these did)\n${flops.map((s) => `### Score ${s.score}${tagsOf(s) ? `, ${tagsOf(s)}` : ''}\n${s.body.slice(0, 600)}`).join('\n\n')}` : '',
    `\n## This post`,
    post.title ? `Working title: ${post.title}` : '',
    ['hook_type', 'format', 'pillar', 'cta_type', 'topic'].filter((k) => post[k]).map((k) => `${TAG_LABEL[k]}: ${post[k]}`).join('\n'),
    post.notes ? `Brief: ${post.notes}` : '',
    post.body ? `Current draft:\n${post.body}` : 'No draft yet, start from the brief.',
  ].filter(Boolean).join('\n');
  await navigator.clipboard.writeText(pack);
  const url = pack.length < 3500 ? `https://claude.ai/new?q=${encodeURIComponent(pack)}` : 'https://claude.ai/new';
  window.open(url, '_blank', 'noopener');
  toast(pack.length < 3500 ? 'Opened in Claude. The brief is also on your clipboard.' : 'Brief copied. Paste it into the new Claude chat.');
}

/* ---------- calendar ---------- */
async function viewCalendar(el, wsId, param) {
  const editable = canEdit(wsId);
  const base = param ? new Date(param + '-01T00:00:00') : new Date();
  const y = base.getFullYear(), m = base.getMonth();
  const start = new Date(y, m, 1); const offset = (start.getDay() + 6) % 7;
  const gridStart = new Date(y, m, 1 - offset);
  const gridEnd = new Date(gridStart); gridEnd.setDate(gridEnd.getDate() + 42);
  const posts = await q(sb.from('posts').select('id,title,body,status,scheduled_at,posted_at,post_url').eq('workspace_id', wsId)
    .or(`and(scheduled_at.gte.${gridStart.toISOString()},scheduled_at.lt.${gridEnd.toISOString()}),and(posted_at.gte.${gridStart.toISOString()},posted_at.lt.${gridEnd.toISOString()})`));
  const when = (p) => new Date(p.status === 'posted' ? (p.posted_at || p.scheduled_at) : (p.scheduled_at || p.posted_at));
  const key = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const byDay = {}; posts.forEach((p) => { const k = key(when(p)); (byDay[k] ||= []).push(p); });
  const ym = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const today = key(new Date());
  let cells = '';
  for (let i = 0; i < 42; i++) {
    const d = new Date(gridStart); d.setDate(d.getDate() + i);
    const evs = (byDay[key(d)] || []).sort((a, b) => when(a) - when(b));
    cells += `<div class="day ${d.getMonth() !== m ? 'out' : ''} ${key(d) === today ? 'today' : ''}" data-date="${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}">
      <div class="num">${d.getDate()}</div>
      ${evs.map((p) => `<div class="ev ${p.status}" draggable="${editable && p.status !== 'posted'}" data-id="${p.id}" title="${esc(firstLine(p))}">${esc(when(p).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }))} ${esc(firstLine(p))}</div>`).join('')}</div>`;
  }
  el.innerHTML = `<div class="head spread"><div><h1>${start.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h1><div class="muted">${editable ? 'Click a day to plan a post, drag posts to move them' : 'Planned and published posts'}</div></div>
    <div class="row"><a class="btn sm" href="#/w/${wsId}/calendar/${ym(new Date(y, m - 1, 1))}">Previous</a><a class="btn sm" href="#/w/${wsId}/calendar">Today</a><a class="btn sm" href="#/w/${wsId}/calendar/${ym(new Date(y, m + 1, 1))}">Next</a></div></div>
    <div class="row small muted" style="margin-bottom:10px;gap:14px"><span class="chip">Draft or idea</span><span class="chip amber">In review</span><span class="chip blue">Approved or scheduled</span><span class="chip lime">Posted</span></div>
    <div class="cal">${DAYS.map((d) => `<div class="dow">${d}</div>`).join('')}${cells}</div>`;
  el.querySelectorAll('.ev').forEach((ev) => {
    ev.onclick = (e) => { e.stopPropagation(); location.hash = `#/w/${wsId}/post/${ev.dataset.id}`; };
    ev.ondragstart = (e) => e.dataTransfer.setData('text/plain', ev.dataset.id);
  });
  if (editable) el.querySelectorAll('.day').forEach((day) => {
    const [yy, mm, dd] = day.dataset.date.split('-').map(Number);
    day.onclick = () => newPost(wsId, { status: 'draft', scheduled_at: new Date(yy, mm - 1, dd, 9, 0).toISOString() }).catch(fail);
    day.ondragover = (e) => { e.preventDefault(); day.classList.add('drop'); };
    day.ondragleave = () => day.classList.remove('drop');
    day.ondrop = async (e) => {
      e.preventDefault(); day.classList.remove('drop');
      const p = posts.find((x) => x.id === e.dataTransfer.getData('text/plain')); if (!p) return;
      const old = p.scheduled_at ? new Date(p.scheduled_at) : new Date(yy, mm - 1, dd, 9, 0);
      const nd = new Date(yy, mm - 1, dd, old.getHours(), old.getMinutes());
      try { await q(sb.from('posts').update({ scheduled_at: nd.toISOString() }).eq('id', p.id)); route(); } catch (err) { fail(err); }
    };
  });
}

/* ---------- leaderboard ---------- */
async function viewLeaderboard(el, wsId) {
  const W = ws(wsId);
  const all = (await getScores(wsId)).filter((s) => s.score != null);
  const editable = canEdit(wsId);
  let range = 90, sortKey = 'score', asc = false;
  const draw = () => {
    const cutoff = range ? Date.now() - range * 864e5 : 0;
    const rows = all.filter((s) => new Date(s.posted_at) >= cutoff);
    const sorted = [...rows].sort((a, b) => {
      const va = sortKey === 'posted_at' ? new Date(a.posted_at) : Number(a[sortKey] ?? -1);
      const vb = sortKey === 'posted_at' ? new Date(b.posted_at) : Number(b[sortKey] ?? -1);
      return asc ? va - vb : vb - va;
    });
    const byScore = [...rows].sort((a, b) => b.score - a.score);
    const n = rows.length, cut = Math.max(1, Math.round(n * 0.2));
    const winners = new Set(n >= 5 ? byScore.slice(0, cut).map((s) => s.post_id) : []);
    const flops = new Set(n >= 5 ? byScore.slice(-cut).map((s) => s.post_id) : []);
    const arrow = (k) => (sortKey === k ? (asc ? ' ↑' : ' ↓') : '');

    // what wins
    const dims = [
      ['hook_type', 'Hook', (s) => s.hook_type], ['format', 'Format', (s) => s.format], ['pillar', 'Pillar', (s) => s.pillar],
      ['cta_type', 'CTA', (s) => s.cta_type], ['media_type', 'Media', (s) => s.media_type], ['length', 'Length', (s) => lengthBand(s.char_count)],
      ['day', 'Day posted', (s) => localParts(s.posted_at, W.timezone).day],
      ['hour', 'Time posted', (s) => { const h = localParts(s.posted_at, W.timezone).hour; const b = Math.floor(h / 2) * 2; const f = (x) => `${(x % 12) || 12}${x < 12 || x === 24 ? 'am' : 'pm'}`; return `${f(b)} to ${f(b + 2)}`; }],
    ];
    const overall = n ? rows.reduce((a, s) => a + s.score, 0) / n : 0;
    const insights = [];
    const dimHtml = dims.map(([k, label, get]) => {
      const groups = {};
      rows.forEach((s) => { const v = get(s); if (v) (groups[v] ||= []).push(s.score); });
      const list = Object.entries(groups).map(([v, arr]) => ({ v, n: arr.length, avg: arr.reduce((a, b) => a + b, 0) / arr.length })).sort((a, b) => b.avg - a.avg);
      if (!list.length) return '';
      const top = list.find((x) => x.n >= 3);
      if (top && overall && top.avg > overall * 1.15) insights.push(`${label}: <b style="font-weight:600;color:var(--lime)">${esc(top.v)}</b> averages ${fmt(top.avg)} across ${top.n} posts, ${fmt((top.avg / overall - 1) * 100)}% above your average.`);
      const max = Math.max(...list.map((x) => x.avg), 1);
      return `<div class="card"><h3 style="margin-bottom:10px">${label}</h3><table class="table" style="font-size:13px"><tbody>
        ${list.map((x) => `<tr><td style="padding:6px 0" class="t">${esc(x.v)}</td><td style="padding:6px 8px;width:40%"><div class="bar ${x.n < 3 ? 'lowsample' : ''}"><i style="width:${x.avg / max * 100}%"></i></div></td><td class="num" style="padding:6px 0">${fmt(x.avg)}</td><td class="num faint small" style="padding:6px 0 6px 8px">${x.n} post${x.n > 1 ? 's' : ''}</td></tr>`).join('')}
      </tbody></table></div>`;
    }).join('');

    const repurpose = byScore.filter((s) => winners.has(s.post_id) && Date.now() - new Date(s.posted_at) > 60 * 864e5);
    el.innerHTML = `
    <div class="head spread"><div><h1>Leaderboard</h1><div class="muted">Score 100 is a typical post for this profile. 200 means twice as strong on reach and engagement combined.</div></div>
      <select id="rng" style="width:auto">${[[30, 'Last 30 days'], [90, 'Last 90 days'], [365, 'Last 12 months'], [0, 'All time']].map(([v, l]) => `<option value="${v}" ${v === range ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    ${insights.length ? `<div class="card stack" style="margin-bottom:14px;gap:6px"><h3>What's winning</h3>${insights.slice(0, 5).map((i) => `<div>${i}</div>`).join('')}<div class="small faint">Only patterns with 3 or more posts count. Treat anything under 10 posts as a lead to test, not a rule.</div></div>` : ''}
    <div class="card scroll"><table class="table">
      <thead><tr><th>#</th><th>Post</th><th data-s="posted_at">Posted${arrow('posted_at')}</th><th class="num" data-s="impressions">Impressions${arrow('impressions')}</th><th class="num" data-s="eng_per_1k">Eng per 1k${arrow('eng_per_1k')}</th><th class="num" data-s="impressions_index">Reach x${arrow('impressions_index')}</th><th class="num" data-s="engagement_index">Eng x${arrow('engagement_index')}</th><th class="num" data-s="score">Score${arrow('score')}</th><th></th></tr></thead>
      <tbody>${sorted.map((s, i) => `<tr class="click" data-id="${s.post_id}"><td class="faint">${i + 1}</td>
        <td style="max-width:380px"><div class="t">${esc(firstLine(s))}</div><div class="row small" style="gap:4px;margin-top:3px">${[s.hook_type, s.format, s.pillar].filter(Boolean).map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</div></td>
        <td class="small muted">${fmtDate(s.posted_at, { month: 'short', day: 'numeric', year: '2-digit' })}</td>
        <td class="num">${fmt(s.impressions)}</td><td class="num">${fmt(s.eng_per_1k, 1)}</td><td class="num">${s.impressions_index ?? '·'}</td><td class="num">${s.engagement_index ?? '·'}</td>
        <td class="num score">${s.score}</td>
        <td>${winners.has(s.post_id) ? '<span class="chip lime">Winner</span>' : flops.has(s.post_id) ? '<span class="chip red">Flop</span>' : ''}</td></tr>`).join('') || '<tr><td colspan="9" class="empty">No scored posts in this range yet. Add numbers in Metrics.</td></tr>'}</tbody>
    </table></div>
    ${dimHtml ? `<h2 style="margin:26px 0 12px">What wins, by tag</h2><div class="grid g2">${dimHtml}</div>` : ''}
    ${repurpose.length ? `<h2 style="margin:26px 0 12px">Ready to repurpose</h2><div class="card"><div class="list">${repurpose.map((s) => `<div class="item"><span class="t grow">${esc(firstLine(s))}</span><span class="score">${s.score}</span>${editable ? `<button class="btn sm rp" data-id="${s.post_id}">Repurpose</button>` : ''}</div>`).join('')}</div><div class="small faint" style="margin-top:8px">Winners older than 60 days. Give each a new hook and a fresh angle, keep the core idea.</div></div>` : ''}`;
    el.querySelector('#rng').onchange = (e) => { range = Number(e.target.value); draw(); };
    el.querySelectorAll('th[data-s]').forEach((th) => th.onclick = () => { if (sortKey === th.dataset.s) asc = !asc; else { sortKey = th.dataset.s; asc = false; } draw(); });
    el.querySelectorAll('tr.click').forEach((tr) => tr.onclick = () => location.hash = `#/w/${wsId}/post/${tr.dataset.id}`);
    el.querySelectorAll('.rp').forEach((b) => b.onclick = async (e) => {
      e.stopPropagation();
      const s = all.find((x) => x.post_id === b.dataset.id);
      try { await newPost(wsId, { status: 'idea', title: `Repurpose: ${firstLine(s).slice(0, 60)}`, body: s.body || '', repurposed_from: s.post_id, hook_type: s.hook_type, format: s.format, pillar: s.pillar, topic: s.topic, notes: `Repurposed from a winner (score ${s.score}). Write a new hook and a fresh angle.` }); } catch (err) { fail(err); }
    });
  };
  draw();
}

/* ---------- metrics ---------- */
async function viewMetrics(el, wsId) {
  const [posts, metrics] = await Promise.all([
    q(sb.from('posts').select('id,title,body,post_url,posted_at').eq('workspace_id', wsId).eq('status', 'posted').order('posted_at', { ascending: false }).limit(60)),
    q(sb.from('post_metrics').select('*').eq('workspace_id', wsId).order('captured_at', { ascending: false })),
  ]);
  const latest = {}; metrics.forEach((m) => { if (!latest[m.post_id]) latest[m.post_id] = m; });
  el.innerHTML = `
  <div class="head"><h1>Metrics</h1><div class="muted">Two ways in: upload LinkedIn's export, or type numbers in at 24 hours and 7 days.</div></div>
  <div class="card stack">
    <h3>Upload LinkedIn's analytics export</h3>
    <div class="small muted">On LinkedIn: your profile, Analytics, Post impressions, pick the date range, Export. Drop the .xlsx file here. Posts are matched by their link, and any post not in Studio yet can be added in one click.</div>
    <div class="row"><input type="file" id="file" accept=".xlsx,.xls,.csv" style="max-width:340px"></div>
    <div id="importBox"></div>
  </div>
  <div class="card" style="margin-top:14px">
    <div class="spread" style="margin-bottom:10px"><h3>Quick entry</h3><span class="small muted">Each save adds a snapshot. Comments, saves and sends are not in the export, so add them here.</span></div>
    <div class="scroll"><table class="table"><thead><tr><th>Post</th><th>Snapshot</th>${METRIC_FIELDS.map(([, l]) => `<th>${l}</th>`).join('')}<th></th></tr></thead>
    <tbody>${posts.map((p) => { const l = latest[p.id]; return `<tr data-id="${p.id}"><td style="min-width:200px;max-width:260px"><div class="t">${esc(firstLine(p))}</div><div class="small faint">${fmtDate(p.posted_at)}${l ? `, last ${l.checkpoint}` : ', no numbers yet'}</div></td>
      <td><select name="checkpoint" style="width:auto"><option value="24h">24h</option><option value="7d" ${l ? 'selected' : ''}>7d</option><option value="manual">Other</option></select></td>
      ${METRIC_FIELDS.map(([k]) => `<td><input name="${k}" inputmode="numeric" value="${l?.[k] ?? ''}"></td>`).join('')}
      <td><button class="btn sm primary sv">Save</button></td></tr>`; }).join('') || `<tr><td colspan="${METRIC_FIELDS.length + 3}" class="empty">No posted posts yet.</td></tr>`}</tbody></table></div>
  </div>`;
  el.querySelectorAll('.sv').forEach((b) => b.onclick = async () => {
    const tr = b.closest('tr'); const row = { post_id: tr.dataset.id, workspace_id: wsId, checkpoint: tr.querySelector('[name=checkpoint]').value };
    METRIC_FIELDS.forEach(([k]) => row[k] = intOrNull(tr.querySelector(`[name=${k}]`).value));
    if (row.impressions == null) return toast('Impressions are needed.', true);
    try { await q(sb.from('post_metrics').insert(row)); b.textContent = 'Saved'; b.disabled = true; } catch (e) { fail(e); }
  });
  el.querySelector('#file').onchange = (e) => e.target.files[0] && handleExport(e.target.files[0], wsId, el.querySelector('#importBox'));
}

async function handleExport(file, wsId, box) {
  box.innerHTML = '<div class="muted">Reading file</div>';
  try {
    const XLSX = await import('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm');
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
    const found = {};
    const toDate = (v) => { if (v instanceof Date) return v; if (typeof v === 'number') { const d = XLSX.SSF.parse_date_code(v); return d ? new Date(d.y, d.m - 1, d.d, 9) : null; } const d = new Date(v); return isNaN(d) ? null : d; };
    for (const name of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null });
      for (let r = 0; r < rows.length; r++) {
        const row = rows[r] || [];
        const urlCols = row.map((c, i) => (typeof c === 'string' && /post url/i.test(c) ? i : -1)).filter((i) => i >= 0);
        if (!urlCols.length) continue;
        for (const c of urlCols) {
          let dateCol = -1, metricCol = -1, metric = null;
          for (let j = c + 1; j <= c + 4 && j < row.length; j++) {
            const h = String(row[j] || '');
            if (dateCol < 0 && /date/i.test(h)) dateCol = j;
            if (metricCol < 0 && /impression/i.test(h)) { metricCol = j; metric = 'impressions'; }
            if (metricCol < 0 && /engagement/i.test(h)) { metricCol = j; metric = 'engagements'; }
          }
          if (metricCol < 0) continue;
          for (let k = r + 1; k < rows.length; k++) {
            const rr = rows[k] || []; const url = rr[c];
            if (typeof url === 'string' && /post url/i.test(url)) break;
            const id = activityId(url); if (!id) continue;
            const rec = (found[id] ||= { id, url: String(url).trim() });
            if (dateCol >= 0 && rr[dateCol] != null) rec.date = toDate(rr[dateCol]);
            const val = intOrNull(rr[metricCol]); if (val != null) rec[metric] = val;
          }
        }
      }
    }
    const items = Object.values(found);
    if (!items.length) { box.innerHTML = '<div class="empty">No post links found in this file. Make sure it is the post analytics export with the top posts tab.</div>'; return; }
    const posts = await q(sb.from('posts').select('id,title,body,post_url,posted_at,status').eq('workspace_id', wsId).not('post_url', 'is', null));
    const map = {}; posts.forEach((p) => { const id = activityId(p.post_url); if (id) map[id] = p; });
    items.forEach((it) => it.post = map[it.id]);
    const matched = items.filter((i) => i.post), fresh = items.filter((i) => !i.post);
    box.innerHTML = `<div class="stack">
      <div class="row"><span class="chip lime">${matched.length} matched</span><span class="chip">${fresh.length} not in Studio yet</span></div>
      <label class="row" style="flex-direction:row;color:var(--ink)"><input type="checkbox" id="mk" checked style="width:auto"> Add the ${fresh.length} missing posts as posted (you can paste their text later)</label>
      <div class="scroll" style="max-height:260px;overflow:auto"><table class="table small"><thead><tr><th>Post</th><th>Date</th><th class="num">Impressions</th><th class="num">Engagements</th></tr></thead><tbody>
      ${items.map((i) => `<tr><td class="t" style="max-width:300px">${i.post ? esc(firstLine(i.post)) : `<span class="faint">New: ${esc(i.url.slice(0, 60))}</span>`}</td><td>${i.date ? fmtDate(i.date) : ''}</td><td class="num">${fmt(i.impressions)}</td><td class="num">${fmt(i.engagements)}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="row"><button class="btn primary" id="imp">Import numbers</button></div></div>`;
    box.querySelector('#imp').onclick = async (ev) => {
      ev.target.disabled = true;
      try {
        if (box.querySelector('#mk').checked && fresh.length) {
          const created = await q(sb.from('posts').insert(fresh.map((i) => ({ workspace_id: wsId, status: 'posted', post_url: i.url, posted_at: (i.date || new Date()).toISOString(), title: null }))).select('id,post_url'));
          created.forEach((c) => { const it = fresh.find((f) => f.url === c.post_url); if (it) it.post = c; });
        }
        const rows = items.filter((i) => i.post && (i.impressions != null || i.engagements != null)).map((i) => ({ post_id: i.post.id, workspace_id: wsId, checkpoint: 'export', impressions: i.impressions ?? null, engagements: i.engagements ?? null }));
        if (rows.length) await q(sb.from('post_metrics').insert(rows));
        toast(`Imported numbers for ${rows.length} posts`);
        route();
      } catch (e) { ev.target.disabled = false; fail(e); }
    };
  } catch (e) { box.innerHTML = ''; fail(e); }
}

/* ---------- approvals ---------- */
async function viewApprovals(el, wsId) {
  const posts = await q(sb.from('posts').select('*').eq('workspace_id', wsId).in('status', ['review', 'changes', 'approved', 'scheduled']).order('scheduled_at', { ascending: true, nullsFirst: false }));
  const pending = posts.filter((p) => ['review', 'changes'].includes(p.status));
  const ok = posts.filter((p) => ['approved', 'scheduled'].includes(p.status));
  const card = (p) => `<div class="card stack" data-id="${p.id}">
    <div class="spread"><div class="row"><span class="status st-${p.status}">${STATUS_LABEL[p.status]}</span>${p.scheduled_at ? `<span class="small muted">goes out ${fmtDateTime(p.scheduled_at)}</span>` : ''}</div><a class="small muted" href="#/w/${wsId}/post/${p.id}">Open</a></div>
    <div style="white-space:pre-wrap;line-height:1.6">${esc(p.body) || '<span class="faint">No text yet</span>'}</div>
    ${['review', 'changes'].includes(p.status) ? `<textarea rows="2" placeholder="Any change you want? (optional when approving)"></textarea>
    <div class="row"><button class="btn primary sm" data-k="approved">Approve</button><button class="btn sm" data-k="changes">Ask for changes</button><button class="btn ghost sm" data-k="comment">Comment</button></div>` : ''}
  </div>`;
  el.innerHTML = `<div class="head"><h1>Approvals</h1><div class="muted">Read each post as it will go out. Approve it, or say what to change.</div></div>
    <div class="stack">${pending.map(card).join('') || '<div class="card empty">Nothing waiting for approval right now.</div>'}</div>
    ${ok.length ? `<h2 style="margin:26px 0 12px">Approved and coming up</h2><div class="stack">${ok.map(card).join('')}</div>` : ''}`;
  el.querySelectorAll('[data-k]').forEach((b) => b.onclick = async () => {
    const c = b.closest('[data-id]'); const txt = c.querySelector('textarea')?.value.trim();
    if (b.dataset.k !== 'approved' && !txt) return toast('Write what you want changed first.', true);
    try { await q(sb.rpc('review_post', { p_post: c.dataset.id, p_kind: b.dataset.k, p_body: txt || null })); toast(b.dataset.k === 'approved' ? 'Approved, thank you' : 'Sent to the team'); route(); } catch (e) { fail(e); }
  });
}

/* ---------- voice library ---------- */
async function viewVoice(el, wsId) {
  const docs = await q(sb.from('voice_docs').select('*').eq('workspace_id', wsId).order('kind').order('title'));
  const kinds = { guide: 'Style guide', story: 'Story bank', rule: 'Rule', example: 'Example post' };
  el.innerHTML = `<div class="head spread"><div><h1>Voice library</h1><div class="muted">Everything Claude needs to sound like ${esc(ws(wsId).name)}. It goes into every Write with Claude brief.</div></div><button class="btn primary" id="add">Add entry</button></div>
    <div class="stack">${docs.map((d) => `<div class="card" data-id="${d.id}" style="cursor:pointer"><div class="spread"><h3>${esc(d.title)}</h3><span class="chip">${kinds[d.kind]}</span></div><div class="muted small" style="margin-top:6px;white-space:pre-wrap;max-height:66px;overflow:hidden">${esc(d.body)}</div></div>`).join('') || '<div class="card empty">Add the style guide first, then stories, rules and banned words.</div>'}</div>`;
  const edit = (d = { kind: 'guide', title: '', body: '' }) => modal(`<h2>${d.id ? 'Edit entry' : 'New entry'}</h2><form class="stack" id="vf">
    <label>Type<select name="kind">${Object.entries(kinds).map(([k, l]) => `<option value="${k}" ${d.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label>Title<input name="title" required value="${esc(d.title)}"></label>
    <label>Content<textarea name="body" rows="14">${esc(d.body)}</textarea></label>
    <div class="row"><button class="btn primary">Save</button>${d.id ? '<button type="button" class="btn danger" id="dl">Delete</button>' : ''}</div></form>`, (m, close) => {
    m.querySelector('#vf').onsubmit = async (e) => {
      e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
      try { if (d.id) await q(sb.from('voice_docs').update(f).eq('id', d.id)); else await q(sb.from('voice_docs').insert({ ...f, workspace_id: wsId })); close(); route(); } catch (err) { fail(err); }
    };
    m.querySelector('#dl')?.addEventListener('click', async () => { if (!confirm('Delete this entry?')) return; try { await q(sb.from('voice_docs').delete().eq('id', d.id)); close(); route(); } catch (err) { fail(err); } });
  });
  el.querySelector('#add').onclick = () => edit();
  el.querySelectorAll('[data-id]').forEach((c) => c.onclick = () => edit(docs.find((d) => d.id === c.dataset.id)));
}

/* ---------- settings ---------- */
async function viewSettings(el) {
  if (!isOwner()) { el.innerHTML = '<div class="empty">Only Founder Pen can open settings.</div>'; return; }
  const [workspaces, invites, mems] = await Promise.all([
    q(sb.from('workspaces').select('*').order('created_at')),
    q(sb.from('invites').select('*').order('created_at', { ascending: false })),
    q(sb.from('memberships').select('*, profiles(full_name, email)')),
  ]);
  const tzs = Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : ['Asia/Bangkok', 'Asia/Kolkata', 'America/New_York', 'Europe/London'];
  el.innerHTML = `<div class="head"><h1>Settings</h1><div class="muted">Workspaces, people and access</div></div>
  <div class="grid g2">
    <div class="card stack"><h3>Workspaces</h3>
      ${workspaces.map((w) => `<form class="stack ws-form" data-id="${w.id}" style="border-top:1px solid var(--line);padding-top:12px">
        <div class="field-grid"><label>Name<input name="name" value="${esc(w.name)}"></label><label>Timezone<select name="timezone">${tzs.map((t) => `<option ${t === w.timezone ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
        <label>LinkedIn profile<input name="linkedin_url" value="${esc(w.linkedin_url || '')}"></label>
        <div class="small muted">${mems.filter((m) => m.workspace_id === w.id).map((m) => `${esc(m.profiles?.full_name || m.profiles?.email)} (${m.role}) <a href="#" class="rm" data-ws="${w.id}" data-u="${m.user_id}">remove</a>`).join(', ') || 'No members besides Founder Pen'}</div>
        <div class="row"><button class="btn sm">Save</button></div></form>`).join('')}
      <form class="row" id="newWs" style="border-top:1px solid var(--line);padding-top:12px"><input name="name" placeholder="New workspace, e.g. a client's name" required class="grow" style="width:auto"><button class="btn primary sm">Add workspace</button></form>
    </div>
    <div class="card stack"><h3>Invite someone</h3>
      <form class="stack" id="inv">
        <label>Email<input name="email" type="email" required></label>
        <div class="field-grid">
          <label>Access to<select name="workspace_id"><option value="">Everything (Founder Pen team)</option>${workspaces.map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join('')}</select></label>
          <label>Role<select name="role"><option value="client">Client (approves, sees reports)</option><option value="writer">Writer (drafts and numbers)</option><option value="owner">Owner</option></select></label>
        </div>
        <button class="btn primary">Send invite</button>
      </form>
      <div class="small muted">Copy the invite and send it to them. They open this page, choose Create your account, and use that email plus the code. Choosing Everything makes them a Founder Pen owner.</div>
      <h3 style="margin-top:10px">Invites</h3>
      <div class="list">${invites.map((i) => `<div class="item" style="cursor:default"><span class="t grow">${esc(i.email)}</span><span class="small muted">${i.workspace_id ? esc(workspaces.find((w) => w.id === i.workspace_id)?.name || '') : 'everything'}, ${i.role}</span><code class="small" style="letter-spacing:.08em">${esc(i.code)}</code><span class="chip ${i.accepted_at ? 'lime' : ''}">${i.accepted_at ? 'joined' : 'pending'}</span>${!i.accepted_at ? `<button class="btn sm ci" data-id="${i.id}">Copy invite</button>` : ''}<button class="btn ghost sm di" data-id="${i.id}">×</button></div>`).join('') || '<div class="empty">No invites yet.</div>'}</div>
    </div>
  </div>`;
  el.querySelectorAll('.ws-form').forEach((f) => f.onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(f));
    try { await q(sb.from('workspaces').update({ ...d, linkedin_url: d.linkedin_url || null }).eq('id', f.dataset.id)); await loadContext(); toast('Saved'); route(); } catch (err) { fail(err); }
  });
  el.querySelector('#newWs').onsubmit = async (e) => {
    e.preventDefault();
    try { await q(sb.from('workspaces').insert({ name: new FormData(e.target).get('name') })); await loadContext(); toast('Workspace added'); route(); } catch (err) { fail(err); }
  };
  el.querySelector('#inv').onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    const row = { email: d.email.trim().toLowerCase(), workspace_id: d.workspace_id || null, role: d.workspace_id ? d.role : 'owner' };
    try { const inv = await q(sb.from('invites').insert(row).select().single()); await copyInvite(inv, workspaces); route(); } catch (err) { fail(err); }
  };
  el.querySelectorAll('.ci').forEach((b) => b.onclick = () => copyInvite(invites.find((i) => i.id === b.dataset.id), workspaces));
  el.querySelectorAll('.di').forEach((b) => b.onclick = async () => { try { await q(sb.from('invites').delete().eq('id', b.dataset.id)); route(); } catch (err) { fail(err); } });
  el.querySelectorAll('.rm').forEach((a) => a.onclick = async (e) => {
    e.preventDefault(); if (!confirm('Remove this person from the workspace?')) return;
    try { await q(sb.from('memberships').delete().eq('workspace_id', a.dataset.ws).eq('user_id', a.dataset.u)); route(); } catch (err) { fail(err); }
  });
}

async function copyInvite(inv, workspaces) {
  const link = location.origin + location.pathname;
  const what = inv.workspace_id ? (workspaces.find((w) => w.id === inv.workspace_id)?.name || 'your') + ' workspace' : 'every workspace';
  const msg = `You're invited to Founder Pen Studio (${what}).\n\n1. Open ${link}\n2. Choose "Invited? Create your account"\n3. Use this email: ${inv.email}\n4. Invite code: ${inv.code}`;
  try { await navigator.clipboard.writeText(msg); toast('Invite copied. Paste it into a message to them.'); } catch { prompt('Copy this invite:', msg); }
}
