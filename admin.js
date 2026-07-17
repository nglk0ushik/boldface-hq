// Boldface HQ — admin pages
const { db } = require('../lib/db');
const { esc, statusChip, fmtDate, fmtMoney, daysUntil } = require('../lib/render');

function overview() {
  const clients = db.prepare('SELECT * FROM clients ORDER BY created_at DESC').all();
  const totals = {
    clients: clients.filter(c => c.status === 'active').length,
    mrrCollected: db.prepare("SELECT COALESCE(SUM(amount),0) s FROM payments WHERE status='paid'").get().s,
    outstanding: db.prepare("SELECT COALESCE(SUM(amount),0) s FROM payments WHERE status!='paid'").get().s,
    reviews: db.prepare("SELECT COUNT(*) c FROM posts WHERE status='review'").get().c,
    outreachToday: db.prepare('SELECT COUNT(*) c FROM outreach WHERE date = ?').get(new Date().toISOString().slice(0, 10)).c,
  };
  const overdue = db.prepare("SELECT p.*, c.company FROM payments p JOIN clients c ON c.id = p.client_id WHERE p.status != 'paid' AND p.due_date < date('now') ORDER BY p.due_date").all();
  const activity = db.prepare('SELECT a.*, c.company FROM activity a JOIN clients c ON c.id = a.client_id ORDER BY a.id DESC LIMIT 10').all();

  return `
<div class="mobile-clock" id="mclock"></div>
<div class="page-head fade-up"><div><h1>Agency overview</h1><p class="sub">Everything across every client, at a glance.</p></div>
<a class="btn btn-primary" href="/admin/clients/new">+ New client</a></div>

<div class="grid cols-4" style="margin-bottom:16px">
  <div class="card stat hoverable fade-up"><div class="stat-label">Active clients</div><div class="stat-value">${totals.clients}</div></div>
  <div class="card stat hoverable fade-up"><div class="stat-label">Collected to date</div><div class="stat-value">${fmtMoney(totals.mrrCollected)}</div><div class="stat-note">${fmtMoney(totals.outstanding)} still to invoice</div></div>
  <div class="card stat hoverable fade-up"><div class="stat-label">Drafts with clients</div><div class="stat-value">${totals.reviews}</div><div class="stat-note">waiting on client review</div></div>
  <div class="card stat hoverable fade-up"><div class="stat-label">Reachouts today</div><div class="stat-value">${totals.outreachToday}</div><div class="stat-note">across all accounts</div></div>
</div>

${overdue.length ? `<div class="alert fade-up">Heads up — ${overdue.length} overdue payment${overdue.length > 1 ? 's' : ''}: ${overdue.map(p => `${esc(p.company)} (${fmtMoney(p.amount)}, due ${fmtDate(p.due_date)})`).join('; ')}</div>` : ''}

<div class="grid cols-2">
  <div class="card reveal">
    <h2>Clients <a class="more" href="/admin/clients">manage →</a></h2>
    <div class="table-wrap"><table>
      <thead><tr><th>Client</th><th>Ends</th><th>Status</th><th></th></tr></thead>
      <tbody>${clients.map(c => {
        const d = daysUntil(c.end_date);
        return `<tr><td><div class="td-main">${esc(c.company)}</div><div class="td-sub">${esc(c.name)} &middot; ${esc(c.industry)}</div></td>
        <td>${fmtDate(c.end_date)}<div class="td-sub">${d >= 0 ? d + ' days left' : 'ended'}</div></td>
        <td>${statusChip(c.status)}</td>
        <td style="white-space:nowrap"><a class="btn btn-ghost btn-sm" href="/?client=${c.id}">View as client</a> <a class="btn btn-ghost btn-sm" href="/admin/clients/${c.id}">Manage</a></td></tr>`;
      }).join('')}</tbody>
    </table></div>
  </div>
  <div class="card reveal">
    <h2>Across all accounts</h2>
    <ul class="feed">${activity.map(a => `<li><span class="dot"></span><div>${esc(a.action)}<div class="when">${esc(a.company)} &middot; ${fmtDate(a.created_at.slice(0, 10))}</div></div></li>`).join('')}</ul>
  </div>
</div>`;
}

function clientsList() {
  const clients = db.prepare('SELECT * FROM clients ORDER BY created_at DESC').all();
  return `
<div class="page-head fade-up"><div><h1>Clients</h1><p class="sub">Every account, portal login, and contract in one place.</p></div>
<a class="btn btn-primary" href="/admin/clients/new">+ New client</a></div>
<div class="card reveal"><div class="table-wrap"><table>
  <thead><tr><th>Company</th><th>Contact</th><th>Contract</th><th>Runs</th><th>Status</th><th></th></tr></thead>
  <tbody>${clients.map(c => `<tr>
    <td class="td-main">${esc(c.company)}</td>
    <td>${esc(c.name)}<div class="td-sub">${esc(c.contact_email)}</div></td>
    <td>${fmtMoney(c.contract_value)}<div class="td-sub">${c.posts_quota} posts / cycle</div></td>
    <td>${fmtDate(c.start_date)} → ${fmtDate(c.end_date)}</td>
    <td>${statusChip(c.status)}</td>
    <td style="white-space:nowrap"><a class="btn btn-ghost btn-sm" href="/?client=${c.id}">View portal</a> <a class="btn btn-ghost btn-sm" href="/admin/clients/${c.id}">Manage</a></td>
  </tr>`).join('')}</tbody>
</table></div></div>`;
}

function newClientForm() {
  return `
<div class="page-head fade-up"><div><h1>New client</h1><p class="sub">Set up the account and their portal login in one go.</p></div></div>
<div class="card reveal" style="max-width:760px">
  <form method="post" action="/admin/clients/new" class="form-grid">
    <label>Contact name<input name="name" required></label>
    <label>Company<input name="company" required></label>
    <label>Industry<input name="industry"></label>
    <label>Contact email<input type="email" name="contact_email"></label>
    <label>Start date<input type="date" name="start_date" required></label>
    <label>End date<input type="date" name="end_date" required></label>
    <label>Contract value ($)<input type="number" name="contract_value" min="0" step="1" required></label>
    <label>Posts per cycle<input type="number" name="posts_quota" min="0" step="1" required></label>
    <label>Portal username<input name="username" required placeholder="e.g. northwind"></label>
    <label>Portal password<input name="password" required minlength="8" placeholder="at least 8 characters"></label>
    <div class="full" style="margin-top:6px"><button class="btn btn-primary" type="submit">Create client &amp; login</button> <a class="btn btn-ghost" href="/admin/clients">Cancel</a></div>
  </form>
</div>`;
}

function manageClient(clientId, saved) {
  const c = db.prepare('SELECT * FROM clients WHERE id = ?').get(clientId);
  if (!c) return '<p>Client not found.</p>';
  const users = db.prepare("SELECT * FROM users WHERE client_id = ?").all(clientId);
  const posts = db.prepare('SELECT * FROM posts WHERE client_id = ? ORDER BY id DESC LIMIT 8').all(clientId);
  const pays = db.prepare('SELECT * FROM payments WHERE client_id = ? ORDER BY due_date').all(clientId);
  const qs = `?client=${clientId}`;

  return `
<div class="page-head fade-up"><div><h1>${esc(c.company)}</h1><p class="sub">${esc(c.name)} &middot; ${esc(c.industry)} &middot; managed by ${esc(c.account_manager)}</p></div>
<div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn btn-ghost" href="/${qs}">View as client</a><a class="btn btn-primary" href="/admin">Back to overview</a></div></div>

${saved ? '<div class="notice fade-up" style="margin-bottom:16px">Saved. The client sees this on their side already.</div>' : ''}

<div class="grid cols-2">
  <div class="card reveal">
    <h2>Add a post</h2>
    <form method="post" action="/admin/clients/${clientId}/posts" class="form-grid">
      <label class="full">Title<input name="title" required></label>
      <label class="full">Body / summary<textarea name="body"></textarea></label>
      <label>Platform<select name="platform"><option>LinkedIn</option><option>X (Twitter)</option><option>Instagram</option><option>Newsletter</option></select></label>
      <label>Planned date<input type="date" name="scheduled_for"></label>
      <label>Status<select name="status">${['idea','draft','review','approved','scheduled','live'].map(s => `<option>${s}</option>`).join('')}</select></label>
      <div class="full"><button class="btn btn-primary" type="submit">Add post</button></div>
    </form>
    <div class="divider"></div>
    <h2>Recent posts — update status</h2>
    ${posts.map(p => `<form method="post" action="/admin/posts/${p.id}/status" style="display:flex;gap:8px;align-items:center;margin-bottom:9px;flex-wrap:wrap">
      <span style="flex:1;min-width:180px;font-size:14px">${esc(p.title)}</span>
      <select name="status" style="width:auto;margin:0">${['idea','draft','review','approved','scheduled','live','rejected'].map(s => `<option${s === p.status ? ' selected' : ''}>${s}</option>`).join('')}</select>
      <button class="btn btn-ghost btn-sm" type="submit">Save</button>
    </form>`).join('')}
  </div>

  <div class="card reveal">
    <h2>Log outreach</h2>
    <form method="post" action="/admin/clients/${clientId}/outreach" class="form-grid">
      <label>Date<input type="date" name="date" required value="${new Date().toISOString().slice(0,10)}"></label>
      <label>Contact name<input name="contact_name" required></label>
      <label>Company<input name="company"></label>
      <label>Title / role<input name="title"></label>
      <label>Industry<input name="industry"></label>
      <label>Company size<select name="company_size"><option></option><option>1-10</option><option>11-50</option><option>51-200</option><option>201-500</option><option>501-1000</option><option>1000+</option></select></label>
      <label>Channel<select name="channel"><option>Email</option><option>LinkedIn</option><option>X (Twitter)</option><option>Phone</option></select></label>
      <label>Stage<select name="stage">${['sent','opened','replied','interested','call_booked','closed','lost'].map(s => `<option>${s}</option>`).join('')}</select></label>
      <label class="full">Source / why this person<input name="source" placeholder="e.g. Apollo list — ICP filter"></label>
      <div class="full"><button class="btn btn-primary" type="submit">Log reachout</button></div>
    </form>
    <div class="divider"></div>
    <h2>Log engagement day</h2>
    <form method="post" action="/admin/clients/${clientId}/engagement" class="form-grid">
      <label>Date<input type="date" name="date" required value="${new Date().toISOString().slice(0,10)}"></label>
      <label>Comments made<input type="number" name="comments_made" min="0" value="0"></label>
      <label>Accounts touched<input type="number" name="accounts_touched" min="0" value="0"></label>
      <label class="full">Summary<input name="summary" placeholder="What we did today, in a line"></label>
      <div class="full"><button class="btn btn-primary" type="submit">Log day</button></div>
    </form>
  </div>

  <div class="card reveal">
    <h2>Payments</h2>
    <div class="table-wrap"><table>
      <thead><tr><th>Label</th><th>Amount</th><th>Due</th><th>Status</th><th></th></tr></thead>
      <tbody>${pays.map(p => `<tr><td>${esc(p.label)}</td><td>${fmtMoney(p.amount)}</td><td>${fmtDate(p.due_date)}</td><td>${statusChip(p.status)}</td>
        <td>${p.status !== 'paid' ? `<form class="inline" method="post" action="/admin/payments/${p.id}/paid"><button class="btn btn-ok btn-sm">Mark paid</button></form>` : fmtDate(p.paid_date)}</td></tr>`).join('')}</tbody>
    </table></div>
    <div class="divider"></div>
    <form method="post" action="/admin/clients/${clientId}/payments" class="form-grid">
      <label>Label<input name="label" required placeholder="Month 3 retainer"></label>
      <label>Amount ($)<input type="number" name="amount" min="0" step="0.01" required></label>
      <label>Due date<input type="date" name="due_date" required></label>
      <label>Invoice no.<input name="invoice_no" placeholder="BF-2026-0xx"></label>
      <div class="full"><button class="btn btn-primary" type="submit">Add payment</button></div>
    </form>
  </div>

  <div class="card reveal">
    <h2>Goals &amp; reviews</h2>
    <form method="post" action="/admin/clients/${clientId}/goals" class="form-grid">
      <label>Metric<input name="metric" required placeholder="Qualified calls booked"></label>
      <label>Period<input name="period" placeholder="This quarter"></label>
      <label>Target<input type="number" name="target" step="0.1" required></label>
      <label>Current<input type="number" name="current" step="0.1" value="0"></label>
      <label>Unit<input name="unit" placeholder="calls / % / followers"></label>
      <div class="full"><button class="btn btn-primary" type="submit">Add goal</button></div>
    </form>
    <div class="divider"></div>
    <form method="post" action="/admin/clients/${clientId}/reviews" class="form-grid">
      <label>Date<input type="date" name="date" required value="${new Date().toISOString().slice(0,10)}"></label>
      <label class="full">What we saw<textarea name="summary" required></textarea></label>
      <label class="full">What we're changing<textarea name="changes"></textarea></label>
      <div class="full"><button class="btn btn-primary" type="submit">Add review note</button></div>
    </form>
    <div class="divider"></div>
    <h2>Sending domains</h2>
    <form method="post" action="/admin/clients/${clientId}/domains" class="form-grid">
      <label>Domain<input name="domain" required placeholder="try-company.com"></label>
      <label>Status<select name="warmup_status"><option>warming</option><option>warmed</option><option>paused</option></select></label>
      <label>Health (0-100)<input type="number" name="health_score" min="0" max="100" value="90"></label>
      <label>Daily limit<input type="number" name="daily_limit" min="1" value="30"></label>
      <div class="full"><button class="btn btn-primary" type="submit">Add domain</button></div>
    </form>
    <div class="divider"></div>
    <h2>Portal logins</h2>
    ${users.map(u => `<p style="font-size:14px;margin-bottom:8px"><b>${esc(u.display_name)}</b> — username <code style="color:var(--accent-2)">${esc(u.username)}</code></p>`).join('') || '<p style="font-size:14px;color:var(--muted)">No login yet.</p>'}
    <form method="post" action="/admin/clients/${clientId}/users" class="form-grid">
      <label>Display name<input name="display_name" required></label>
      <label>Username<input name="username" required></label>
      <label>Password<input name="password" required minlength="8"></label>
      <div class="full"><button class="btn btn-primary" type="submit">Create login</button></div>
    </form>
  </div>
</div>`;
}

module.exports = { overview, clientsList, newClientForm, manageClient };
