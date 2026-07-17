// Boldface HQ — server
const express = require('express');
const path = require('node:path');
const { db, hashPassword, logActivity } = require('./lib/db');
const { createSession, destroySession, login, getSessionUser, requireAuth, requireAdmin } = require('./lib/auth');
const { layout, loginPage } = require('./lib/render');
const portal = require('./pages/portal');
const admin = require('./pages/admin');

const app = express();
app.disable('x-powered-by');
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));

// ---------- auth ----------
app.get('/login', (req, res) => {
  if (getSessionUser(req)) return res.redirect('/');
  res.send(loginPage());
});
app.post('/login', (req, res) => {
  const user = login(req.body.username, req.body.password);
  if (!user) return res.status(401).send(loginPage('That username and password combination did not match. Try again.'));
  const token = createSession(user.id);
  res.setHeader('Set-Cookie', `bfhq_session=${token}; HttpOnly; Path=/; Max-Age=${7 * 86400}; SameSite=Lax`);
  res.redirect(user.role === 'admin' ? '/admin' : '/');
});
app.get('/logout', (req, res) => {
  const cookies = Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')));
  destroySession(cookies['bfhq_session']);
  res.setHeader('Set-Cookie', 'bfhq_session=; HttpOnly; Path=/; Max-Age=0');
  res.redirect('/login');
});

// everything below needs a session
app.use(requireAuth);

// resolve the client whose data this request touches.
// Clients are ALWAYS locked to their own account; admin picks with ?client=
function scope(req, res) {
  if (req.user.role === 'client') return { clientId: req.user.client_id, qs: '' };
  const id = parseInt(req.query.client || req.body.client_id, 10);
  if (!Number.isFinite(id)) return null;
  if (!db.prepare('SELECT id FROM clients WHERE id = ?').get(id)) return null;
  return { clientId: id, qs: `?client=${id}` };
}
function portalPage(active, renderer) {
  return (req, res) => {
    const s = scope(req, res);
    if (!s) return res.redirect('/admin'); // admin with no client selected
    const body = renderer(req.user, s.clientId, s.qs);
    res.send(layout({ user: req.user, title: active[0].toUpperCase() + active.slice(1), active, body, clientQS: s.qs }));
  };
}

// ---------- portal (client + admin-viewing-as) ----------
app.get('/', (req, res, next) => {
  if (req.user.role === 'admin' && !req.query.client) return res.redirect('/admin');
  next();
}, portalPage('overview', portal.overview));
app.get('/content', portalPage('content', portal.content));
app.get('/outreach', portalPage('outreach', portal.outreach));
app.get('/financials', portalPage('financials', portal.financials));
app.get('/messages', portalPage('messages', portal.messages));
app.get('/strategy', portalPage('strategy', portal.strategy));

app.get('/financials/invoice/:id', (req, res) => {
  const s = scope(req, res);
  if (!s) return res.redirect('/admin');
  const html = portal.invoice(req.user, s.clientId, parseInt(req.params.id, 10));
  if (!html) return res.status(404).send('Invoice not found.');
  res.send(html);
});

// client approves / sends back a draft — only for their own account
app.post('/content/:id/decide', (req, res) => {
  const s = scope(req, res);
  if (!s) return res.redirect('/admin');
  const post = db.prepare('SELECT * FROM posts WHERE id = ? AND client_id = ?').get(parseInt(req.params.id, 10), s.clientId);
  if (!post || post.status !== 'review') return res.redirect('/content' + s.qs);
  const approve = req.body.decision === 'approve';
  const comment = String(req.body.comment || '').slice(0, 1000);
  db.prepare("UPDATE posts SET status = ?, client_comment = ?, updated_at = datetime('now') WHERE id = ?")
    .run(approve ? 'approved' : 'rejected', comment, post.id);
  logActivity(s.clientId, req.user.display_name, approve ? `Approved "${post.title}"` : `Sent "${post.title}" back with notes`);
  res.redirect('/content' + s.qs);
});

app.post('/messages/send', (req, res) => {
  const s = scope(req, res);
  if (!s) return res.redirect('/admin');
  const body = String(req.body.body || '').trim().slice(0, 4000);
  if (body) {
    db.prepare('INSERT INTO messages (client_id, sender_user_id, body) VALUES (?,?,?)').run(s.clientId, req.user.id, body);
    logActivity(s.clientId, req.user.display_name, 'Sent a message');
  }
  res.redirect('/messages' + s.qs);
});

// ---------- admin only ----------
app.use('/admin', requireAdmin);

app.get('/admin', (req, res) => res.send(layout({ user: req.user, title: 'Overview', active: 'overview', body: admin.overview() })));
app.get('/admin/clients', (req, res) => res.send(layout({ user: req.user, title: 'Clients', active: 'clients', body: admin.clientsList() })));
app.get('/admin/clients/new', (req, res) => res.send(layout({ user: req.user, title: 'New client', active: 'clients', body: admin.newClientForm() })));
app.get('/admin/clients/:id', (req, res) => res.send(layout({ user: req.user, title: 'Manage client', active: 'clients', body: admin.manageClient(parseInt(req.params.id, 10), req.query.saved) })));

app.post('/admin/clients/new', (req, res) => {
  const b = req.body;
  const r = db.prepare(`INSERT INTO clients (name, company, industry, contact_email, start_date, end_date, contract_value, posts_quota, account_manager) VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(b.name, b.company, b.industry || '', b.contact_email || '', b.start_date, b.end_date, +b.contract_value || 0, +b.posts_quota || 0, req.user.display_name);
  const clientId = r.lastInsertRowid;
  try {
    db.prepare('INSERT INTO users (username, password_hash, display_name, role, client_id) VALUES (?,?,?,?,?)')
      .run(String(b.username).trim().toLowerCase(), hashPassword(b.password), b.name, 'client', clientId);
  } catch (e) { /* duplicate username — client created, login can be added on manage page */ }
  logActivity(clientId, req.user.display_name, 'Account created — welcome aboard');
  res.redirect(`/admin/clients/${clientId}?saved=1`);
});

function adminClientAction(insertFn, activityFn) {
  return (req, res) => {
    const clientId = parseInt(req.params.id, 10);
    if (!db.prepare('SELECT id FROM clients WHERE id = ?').get(clientId)) return res.redirect('/admin');
    insertFn(clientId, req.body, req);
    const note = activityFn && activityFn(req.body);
    if (note) logActivity(clientId, 'Boldface', note);
    res.redirect(`/admin/clients/${clientId}?saved=1`);
  };
}

app.post('/admin/clients/:id/posts', adminClientAction(
  (cid, b) => db.prepare('INSERT INTO posts (client_id, title, body, platform, scheduled_for, status) VALUES (?,?,?,?,?,?)')
    .run(cid, b.title, b.body || '', b.platform || 'LinkedIn', b.scheduled_for || null, b.status || 'draft'),
  b => b.status === 'review' ? `Sent draft "${b.title}" for your review` : `Added "${b.title}" to the content plan`));

app.post('/admin/clients/:id/outreach', adminClientAction(
  (cid, b) => db.prepare('INSERT INTO outreach (client_id, date, contact_name, company, title, industry, company_size, channel, source, stage) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(cid, b.date, b.contact_name, b.company || '', b.title || '', b.industry || '', b.company_size || '', b.channel || 'Email', b.source || '', b.stage || 'sent'),
  () => null));

app.post('/admin/clients/:id/engagement', adminClientAction(
  (cid, b) => db.prepare('INSERT INTO engagement (client_id, date, comments_made, accounts_touched, summary) VALUES (?,?,?,?,?)')
    .run(cid, b.date, +b.comments_made || 0, +b.accounts_touched || 0, b.summary || ''),
  () => null));

app.post('/admin/clients/:id/payments', adminClientAction(
  (cid, b) => db.prepare('INSERT INTO payments (client_id, label, amount, due_date, invoice_no) VALUES (?,?,?,?,?)')
    .run(cid, b.label, +b.amount || 0, b.due_date, b.invoice_no || ''),
  b => `Added "${b.label}" to your payment schedule`));

app.post('/admin/clients/:id/goals', adminClientAction(
  (cid, b) => db.prepare('INSERT INTO goals (client_id, metric, target, current, unit, period) VALUES (?,?,?,?,?,?)')
    .run(cid, b.metric, +b.target || 0, +b.current || 0, b.unit || '', b.period || ''),
  () => null));

app.post('/admin/clients/:id/reviews', adminClientAction(
  (cid, b) => db.prepare('INSERT INTO reviews (client_id, date, summary, changes) VALUES (?,?,?,?)')
    .run(cid, b.date, b.summary, b.changes || ''),
  () => 'New strategy review notes are up'));

app.post('/admin/clients/:id/domains', adminClientAction(
  (cid, b) => db.prepare('INSERT INTO domains (client_id, domain, warmup_status, health_score, daily_limit) VALUES (?,?,?,?,?)')
    .run(cid, b.domain, b.warmup_status || 'warming', +b.health_score || 90, +b.daily_limit || 30),
  () => null));

app.post('/admin/clients/:id/users', adminClientAction(
  (cid, b) => db.prepare('INSERT INTO users (username, password_hash, display_name, role, client_id) VALUES (?,?,?,?,?)')
    .run(String(b.username).trim().toLowerCase(), hashPassword(b.password), b.display_name, 'client', cid),
  () => null));

app.post('/admin/posts/:postId/status', (req, res) => {
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(parseInt(req.params.postId, 10));
  if (!post) return res.redirect('/admin');
  db.prepare("UPDATE posts SET status = ?, updated_at = datetime('now') WHERE id = ?").run(req.body.status, post.id);
  if (req.body.status === 'live') logActivity(post.client_id, 'Boldface', `Post "${post.title}" went live`);
  if (req.body.status === 'review') logActivity(post.client_id, 'Boldface', `Sent draft "${post.title}" for your review`);
  res.redirect(`/admin/clients/${post.client_id}?saved=1`);
});

app.post('/admin/payments/:payId/paid', (req, res) => {
  const p = db.prepare('SELECT * FROM payments WHERE id = ?').get(parseInt(req.params.payId, 10));
  if (!p) return res.redirect('/admin');
  db.prepare("UPDATE payments SET status = 'paid', paid_date = date('now') WHERE id = ?").run(p.id);
  logActivity(p.client_id, 'Boldface', `Payment "${p.label}" received — thank you`);
  res.redirect(`/admin/clients/${p.client_id}?saved=1`);
});

// mark overdue payments on the fly
setInterval(() => {
  try { db.prepare("UPDATE payments SET status='overdue' WHERE status='pending' AND due_date < date('now')").run(); } catch {}
}, 60000);
db.prepare("UPDATE payments SET status='overdue' WHERE status='pending' AND due_date < date('now')").run();

app.use((req, res) => res.status(404).send(layout({ user: req.user, title: 'Not found', active: '', body: '<div class="card"><h2>That page does not exist</h2><p style="color:var(--muted)">Use the menu above to get back on track.</p></div>' })));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Boldface HQ running on http://localhost:${PORT}`));
