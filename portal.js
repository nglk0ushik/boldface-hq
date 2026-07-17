// Boldface HQ — portal pages (client view; admin sees the same pages scoped to ?client=)
const { db } = require('../lib/db');
const { esc, statusChip, fmtDate, fmtMoney, daysUntil } = require('../lib/render');

const STAGE_ORDER = ['sent', 'opened', 'replied', 'interested', 'call_booked', 'closed'];
const STAGE_LABELS = { sent: 'Sent', opened: 'Opened', replied: 'Replied', interested: 'Interested', call_booked: 'Call booked', closed: 'Closed won' };

function getClient(clientId) {
  return db.prepare('SELECT * FROM clients WHERE id = ?').get(clientId);
}

function adminBar(user, client, qs) {
  if (user.role !== 'admin') return '';
  return `<div class="notice fade-up" style="margin-bottom:18px">You're viewing <b>${esc(client.company)}</b> exactly as they see it. <a href="/admin/clients/${client.id}" style="color:var(--accent)">Manage this client</a> &middot; <a href="/admin" style="color:var(--accent)">Back to overview</a></div>`;
}

// ---------- overview ----------
function overview(user, clientId, qs) {
  const c = getClient(clientId);
  if (!c) return `<p>Account not found.</p>`;
  const posts = db.prepare('SELECT * FROM posts WHERE client_id = ?').all(clientId);
  const live = posts.filter(p => p.status === 'live').length;
  const inReview = posts.filter(p => p.status === 'review').length;
  const daysLeft = Math.max(0, daysUntil(c.end_date) ?? 0);
  const totalDays = Math.max(1, Math.round((new Date(c.end_date) - new Date(c.start_date)) / 864e5));
  const elapsedPct = Math.min(100, Math.round((1 - daysLeft / totalDays) * 100));

  const outreachTotal = db.prepare('SELECT COUNT(*) c FROM outreach WHERE client_id = ?').get(clientId).c;
  const today = new Date().toISOString().slice(0, 10);
  const outreachToday = db.prepare('SELECT COUNT(*) c FROM outreach WHERE client_id = ? AND date = ?').get(clientId, today).c;
  const callsBooked = db.prepare("SELECT COUNT(*) c FROM outreach WHERE client_id = ? AND stage IN ('call_booked','closed')").get(clientId).c;

  const nextPay = db.prepare("SELECT * FROM payments WHERE client_id = ? AND status != 'paid' ORDER BY due_date LIMIT 1").get(clientId);
  const paysLeft = db.prepare("SELECT COUNT(*) c FROM payments WHERE client_id = ? AND status != 'paid'").get(clientId).c;

  const activity = db.prepare('SELECT * FROM activity WHERE client_id = ? ORDER BY id DESC LIMIT 6').all(clientId);
  const goals = db.prepare('SELECT * FROM goals WHERE client_id = ?').all(clientId);

  return `
${adminBar(user, c, qs)}
<div class="mobile-clock" id="mclock"></div>
<div class="page-head fade-up">
  <div>
    <h1>Welcome back, ${esc(user.role === 'admin' ? c.name.split(' ')[0] : user.display_name.split(' ')[0])}</h1>
    <p class="sub">Here's where everything stands for ${esc(c.company)} right now.</p>
  </div>
  ${statusChip(c.status)}
</div>

<div class="grid cols-4" style="margin-bottom:16px">
  <div class="card stat hoverable fade-up"><div class="stat-label">Posts live so far</div><div class="stat-value">${live}<span class="unit">of ${c.posts_quota} this cycle</span></div><div class="stat-note">${inReview ? `${inReview} waiting on your review` : 'Nothing waiting on you'}</div></div>
  <div class="card stat hoverable fade-up"><div class="stat-label">Engagement days left</div><div class="stat-value">${daysLeft}<span class="unit">days</span></div><div class="progress"><i data-w="${elapsedPct}"></i></div><div class="stat-note">Engagement runs until ${fmtDate(c.end_date)}</div></div>
  <div class="card stat hoverable fade-up"><div class="stat-label">Total reachouts</div><div class="stat-value">${outreachTotal}</div><div class="stat-note">${outreachToday} sent today &middot; ${callsBooked} calls booked</div></div>
  <div class="card stat hoverable stat-accent fade-up"><div class="stat-label">Next payment</div><div class="stat-value">${nextPay ? fmtMoney(nextPay.amount) : '—'}</div><div class="stat-note">${nextPay ? `due ${fmtDate(nextPay.due_date)} &middot; <span class="countdown" data-deadline="${nextPay.due_date}"></span>` : 'All settled'} &middot; ${paysLeft} left</div></div>
</div>

<div class="grid cols-2">
  <div class="card reveal">
    <h2>What we're working toward <a class="more" href="/strategy${qs}">strategy →</a></h2>
    ${goals.map(g => {
      const pct = Math.min(100, Math.round((g.current / g.target) * 100));
      return `<div class="progress-row"><div class="pr-top"><b>${esc(g.metric)}</b><span>${g.current}${esc(g.unit === '%' ? '%' : ' ' + g.unit)} / ${g.target}${esc(g.unit === '%' ? '%' : '')}</span></div><div class="pr-sub">${esc(g.period)}</div><div class="progress"><i data-w="${pct}"></i></div></div>`;
    }).join('') || '<p style="color:var(--muted);font-size:14px">Goals get set together on your strategy call.</p>'}
  </div>
  <div class="card reveal">
    <h2>Latest on your account <a class="more" href="/messages${qs}">messages →</a></h2>
    <ul class="feed">
      ${activity.map(a => `<li><span class="dot"></span><div>${esc(a.action)}<div class="when">${esc(a.actor)} &middot; ${fmtDate(a.created_at.slice(0, 10))}</div></div></li>`).join('') || '<li>Things will show up here as they happen.</li>'}
    </ul>
  </div>
</div>`;
}

// ---------- content ----------
function content(user, clientId, qs) {
  const c = getClient(clientId);
  const posts = db.prepare(`SELECT * FROM posts WHERE client_id = ? ORDER BY CASE status WHEN 'review' THEN 0 WHEN 'scheduled' THEN 1 WHEN 'approved' THEN 2 WHEN 'draft' THEN 3 WHEN 'idea' THEN 4 WHEN 'rejected' THEN 5 ELSE 6 END, scheduled_for IS NULL, scheduled_for`).all(clientId);
  const eng = db.prepare('SELECT * FROM engagement WHERE client_id = ? ORDER BY date DESC LIMIT 14').all(clientId);
  const live = posts.filter(p => p.status === 'live').length;
  const totComments = db.prepare('SELECT COALESCE(SUM(comments_made),0) s FROM engagement WHERE client_id = ?').get(clientId).s;
  const totAccounts = db.prepare('SELECT COALESCE(SUM(accounts_touched),0) s FROM engagement WHERE client_id = ?').get(clientId).s;
  const daysLeft = Math.max(0, daysUntil(c.end_date) ?? 0);

  const reviewCards = posts.filter(p => p.status === 'review').map(p => `
    <div class="card reveal" style="border-color:rgba(232,177,74,.45)">
      <h2>${esc(p.title)} ${statusChip(p.status)}</h2>
      <p style="font-size:14.5px;color:#c9c6d0;line-height:1.6;margin-bottom:14px">${esc(p.body)}</p>
      <p style="font-size:13px;color:var(--muted);margin-bottom:14px">${esc(p.platform)}${p.scheduled_for ? ' &middot; planned for ' + fmtDate(p.scheduled_for) : ''}</p>
      <form method="post" action="/content/${p.id}/decide${qs}">
        <label class="full">Any notes for us? (optional)<textarea name="comment" placeholder="Change the opening line, soften the second paragraph…"></textarea></label>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <button class="btn btn-ok" name="decision" value="approve">Approve — good to go</button>
          <button class="btn btn-bad" name="decision" value="reject">Send back with notes</button>
        </div>
      </form>
    </div>`).join('');

  return `
${adminBar(user, c, qs)}
<div class="page-head fade-up"><div><h1>Content &amp; engagement</h1><p class="sub">Every post we're writing for you and every day of engagement we've done, in one place.</p></div></div>

<div class="grid cols-4" style="margin-bottom:16px">
  <div class="card stat hoverable fade-up"><div class="stat-label">Posts live</div><div class="stat-value">${live}<span class="unit">of ${c.posts_quota}</span></div></div>
  <div class="card stat hoverable fade-up"><div class="stat-label">Engagement days left</div><div class="stat-value">${daysLeft}</div></div>
  <div class="card stat hoverable fade-up"><div class="stat-label">Comments made as you</div><div class="stat-value">${totComments}</div></div>
  <div class="card stat hoverable fade-up"><div class="stat-label">Accounts engaged</div><div class="stat-value">${totAccounts}</div></div>
</div>

${reviewCards ? `<h2 style="font-size:18px;margin:8px 0 14px">Waiting on you</h2>${reviewCards}` : ''}

<div class="card reveal" style="margin-top:16px">
  <h2>Content calendar</h2>
  <div class="table-wrap"><table>
    <thead><tr><th>Post</th><th>Platform</th><th>Planned for</th><th>Status</th><th>Your notes</th></tr></thead>
    <tbody>${posts.map(p => `<tr>
      <td><div class="td-main">${esc(p.title)}</div><div class="td-sub">${esc((p.body || '').slice(0, 90))}${(p.body || '').length > 90 ? '…' : ''}</div></td>
      <td>${esc(p.platform)}</td><td>${fmtDate(p.scheduled_for)}</td><td>${statusChip(p.status)}</td>
      <td style="max-width:180px">${esc(p.client_comment || '—')}</td>
    </tr>`).join('')}</tbody>
  </table></div>
</div>

<div class="card reveal" style="margin-top:16px">
  <h2>Daily engagement log</h2>
  <div class="table-wrap"><table>
    <thead><tr><th>Date</th><th>Comments</th><th>Accounts touched</th><th>What we did</th></tr></thead>
    <tbody>${eng.map(e => `<tr><td>${fmtDate(e.date)}</td><td>${e.comments_made}</td><td>${e.accounts_touched}</td><td style="max-width:420px;color:#c9c6d0">${esc(e.summary)}</td></tr>`).join('') || '<tr><td colspan="4">Engagement starts alongside your first live post.</td></tr>'}</tbody>
  </table></div>
</div>`;
}

// ---------- outreach ----------
function outreach(user, clientId, qs) {
  const c = getClient(clientId);
  const rows = db.prepare('SELECT * FROM outreach WHERE client_id = ? ORDER BY date DESC, id DESC').all(clientId);
  const total = rows.length;
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  const week = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
  const todayCount = rows.filter(r => r.date === today).length;
  const yCount = rows.filter(r => r.date === yesterday).length;
  const weekCount = rows.filter(r => r.date >= week).length;
  const replied = rows.filter(r => ['replied', 'interested', 'call_booked', 'closed'].includes(r.stage)).length;
  const replyRate = total ? (replied / total * 100).toFixed(1) : '0.0';

  const stageCounts = {};
  STAGE_ORDER.forEach(s => stageCounts[s] = 0);
  rows.forEach(r => {
    const idx = STAGE_ORDER.indexOf(r.stage === 'lost' ? 'replied' : r.stage);
    for (let i = 0; i <= idx; i++) stageCounts[STAGE_ORDER[i]]++;
  });
  const maxStage = Math.max(1, stageCounts.sent);

  const industries = {};
  rows.forEach(r => { if (r.industry) industries[r.industry] = (industries[r.industry] || 0) + 1; });

  const domains = db.prepare('SELECT * FROM domains WHERE client_id = ?').all(clientId);

  return `
${adminBar(user, c, qs)}
<div class="page-head fade-up"><div><h1>Outreach</h1><p class="sub">Who we're reaching out to on your behalf, how it's going, and the health of the domains doing the sending.</p></div></div>

<div class="grid cols-4" style="margin-bottom:16px">
  <div class="card stat hoverable fade-up"><div class="stat-label">Total reachouts</div><div class="stat-value">${total}</div></div>
  <div class="card stat hoverable fade-up"><div class="stat-label">Today</div><div class="stat-value">${todayCount}</div><div class="stat-note">${yCount} yesterday &middot; ${weekCount} this week</div></div>
  <div class="card stat hoverable fade-up"><div class="stat-label">Reply rate</div><div class="stat-value">${replyRate}<span class="unit">%</span></div></div>
  <div class="card stat hoverable fade-up"><div class="stat-label">Calls booked</div><div class="stat-value">${stageCounts.call_booked}</div></div>
</div>

<div class="grid cols-2" style="margin-bottom:16px">
  <div class="card reveal">
    <h2>Where people are in the funnel</h2>
    <div class="funnel">
      ${STAGE_ORDER.map(s => `<div class="frow"><span>${STAGE_LABELS[s]}</span><div><div class="fbar" data-w="${Math.round(stageCounts[s] / maxStage * 100)}"></div></div><span class="fnum">${stageCounts[s]}</span></div>`).join('')}
    </div>
  </div>
  <div class="card reveal">
    <h2>Who we're targeting</h2>
    <p style="font-size:13.5px;color:var(--muted);margin-bottom:12px">Every contact is checked against the ideal-customer profile we agreed on before anything goes out.</p>
    <div class="pill-row">${Object.entries(industries).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<span class="pill">${esc(k)} <b>${v}</b></span>`).join('') || '<span class="pill">Targeting kicks in with the first send</span>'}</div>
    <div class="divider"></div>
    <h2 style="margin-bottom:10px">Sending domain health</h2>
    ${domains.map(d => `<div class="progress-row"><div class="pr-top"><b>${esc(d.domain)}</b>${statusChip(d.warmup_status)}</div><div class="pr-sub">Health ${d.health_score}/100 &middot; up to ${d.daily_limit}/day &middot; bounce ${d.bounce_rate}% &middot; spam ${d.spam_rate}%</div><div class="progress"><i data-w="${d.health_score}"></i></div></div>`).join('') || '<p style="color:var(--muted);font-size:14px">Domains are purchased and warmed during onboarding.</p>'}
  </div>
</div>

<div class="card reveal">
  <h2>The full outreach log</h2>
  <div class="table-wrap"><table>
    <thead><tr><th>Date</th><th>Contact</th><th>Company</th><th>Why them</th><th>Channel</th><th>Stage</th></tr></thead>
    <tbody>${rows.map(r => `<tr>
      <td style="white-space:nowrap">${fmtDate(r.date)}</td>
      <td><div class="td-main">${esc(r.contact_name)}</div><div class="td-sub">${esc(r.title)}</div></td>
      <td>${esc(r.company)}</td>
      <td><div class="td-sub" style="margin:0">${esc(r.industry)}${r.company_size ? ' &middot; ' + esc(r.company_size) + ' people' : ''}${r.source ? '<br>' + esc(r.source) : ''}</div></td>
      <td>${esc(r.channel)}</td>
      <td>${statusChip(r.stage)}${r.notes ? `<div class="td-sub">${esc(r.notes)}</div>` : ''}</td>
    </tr>`).join('') || '<tr><td colspan="6">Outreach begins once your domains are warm — usually week two.</td></tr>'}</tbody>
  </table></div>
</div>`;
}

// ---------- financials ----------
function financials(user, clientId, qs) {
  const c = getClient(clientId);
  const pays = db.prepare('SELECT * FROM payments WHERE client_id = ? ORDER BY due_date').all(clientId);
  const paid = pays.filter(p => p.status === 'paid');
  const collected = paid.reduce((s, p) => s + p.amount, 0);
  const next = pays.find(p => p.status !== 'paid');
  const left = pays.length - paid.length;

  return `
${adminBar(user, c, qs)}
<div class="page-head fade-up"><div><h1>Financials</h1><p class="sub">Your full payment schedule — what's been paid, what's coming, and when.</p></div></div>

<div class="grid cols-4" style="margin-bottom:16px">
  <div class="card stat hoverable fade-up"><div class="stat-label">Contract value</div><div class="stat-value">${fmtMoney(c.contract_value)}</div></div>
  <div class="card stat hoverable fade-up"><div class="stat-label">Paid so far</div><div class="stat-value">${fmtMoney(collected)}</div><div class="progress"><i data-w="${Math.round(collected / Math.max(1, c.contract_value) * 100)}"></i></div></div>
  <div class="card stat hoverable fade-up"><div class="stat-label">Payments left</div><div class="stat-value">${left}</div></div>
  <div class="card stat hoverable stat-accent fade-up"><div class="stat-label">Next payment due in</div><div class="stat-value countdown" style="font-size:22px" ${next ? `data-deadline="${next.due_date}"` : ''}>${next ? '' : 'All settled'}</div><div class="stat-note">${next ? `${fmtMoney(next.amount)} on ${fmtDate(next.due_date)}` : 'Nothing outstanding'}</div></div>
</div>

<div class="card reveal">
  <h2>Payment schedule</h2>
  <div class="table-wrap"><table>
    <thead><tr><th>Payment</th><th>Amount</th><th>Due</th><th>Paid on</th><th>Method</th><th>Status</th><th>Invoice</th></tr></thead>
    <tbody>${pays.map(p => `<tr>
      <td class="td-main">${esc(p.label)}</td><td>${fmtMoney(p.amount)}</td><td>${fmtDate(p.due_date)}</td>
      <td>${fmtDate(p.paid_date)}</td><td>${esc(p.method || '—')}</td><td>${statusChip(p.status)}</td>
      <td>${p.invoice_no ? `<a href="/financials/invoice/${p.id}${qs}" style="color:var(--accent)">${esc(p.invoice_no)}</a>` : '—'}</td>
    </tr>`).join('')}</tbody>
  </table></div>
</div>`;
}

// ---------- invoice (printable) ----------
function invoice(user, clientId, payId) {
  const c = getClient(clientId);
  const p = db.prepare('SELECT * FROM payments WHERE id = ? AND client_id = ?').get(payId, clientId);
  if (!p) return null;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Invoice ${esc(p.invoice_no)} — Boldface</title>
<style>
body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;background:#fff;color:#1b1b1f;max-width:680px;margin:40px auto;padding:0 24px}
.top{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:36px}
h1{font-size:22px}.muted{color:#71717a;font-size:13.5px}
table{width:100%;border-collapse:collapse;margin:28px 0}
th{text-align:left;font-size:12px;text-transform:uppercase;color:#71717a;padding:10px 8px;border-bottom:2px solid #e4e4e7}
td{padding:14px 8px;border-bottom:1px solid #e4e4e7;font-size:15px}
.total{text-align:right;font-size:19px;font-weight:700}
.badge{display:inline-block;padding:4px 12px;border-radius:99px;font-size:12.5px;font-weight:700;background:${p.status === 'paid' ? '#dcf5e7;color:#177245' : '#fdf1d7;color:#8a6412'}}
.print{margin-top:28px}.print button{padding:10px 18px;border-radius:9px;border:1px solid #d4d4d8;background:#18181b;color:#fff;font-size:14px;cursor:pointer}
@media print{.print{display:none}}
</style></head><body>
<div class="top"><div><h1>Boldface</h1><div class="muted">Invoice ${esc(p.invoice_no)}<br>Issued ${fmtDate(p.paid_date || p.due_date)}</div></div>
<div style="text-align:right"><span class="badge">${p.status === 'paid' ? 'PAID' : 'DUE ' + fmtDate(p.due_date)}</span><div class="muted" style="margin-top:10px">Billed to<br><b style="color:#1b1b1f">${esc(c.company)}</b><br>${esc(c.name)}</div></div></div>
<table><thead><tr><th>Description</th><th style="text-align:right">Amount</th></tr></thead>
<tbody><tr><td>${esc(p.label)} — content, engagement and outreach retainer</td><td style="text-align:right">${fmtMoney(p.amount)}</td></tr></tbody></table>
<p class="total">Total ${fmtMoney(p.amount)}</p>
${p.paid_date ? `<p class="muted">Received on ${fmtDate(p.paid_date)} via ${esc(p.method)}. Thanks — this one's all settled.</p>` : `<p class="muted">Due by ${fmtDate(p.due_date)}. Payment details are in your onboarding email, or just message us from the portal.</p>`}
<div class="print"><button onclick="window.print()">Print or save as PDF</button></div>
</body></html>`;
}

// ---------- messages ----------
function messages(user, clientId, qs) {
  const c = getClient(clientId);
  const msgs = db.prepare(`SELECT m.*, u.display_name, u.role FROM messages m JOIN users u ON u.id = m.sender_user_id WHERE m.client_id = ? ORDER BY m.id`).all(clientId);
  const mineRole = user.role;
  return `
${adminBar(user, c, qs)}
<div class="page-head fade-up"><div><h1>Messages</h1><p class="sub">A direct line to the team working on your account. We reply within one working day, usually much faster.</p></div></div>
<div class="card reveal">
  <div class="msg-thread">
    ${msgs.map(m => `<div class="msg ${m.role === mineRole ? 'mine' : 'theirs'}"><div>${esc(m.body)}</div><div class="msg-meta">${esc(m.display_name)} &middot; ${fmtDate(m.created_at.slice(0, 10))}</div></div>`).join('') || '<p style="color:var(--muted)">No messages yet — say hello.</p>'}
  </div>
  <div class="divider"></div>
  <form method="post" action="/messages/send${qs}" style="display:flex;gap:10px;align-items:flex-start">
    <textarea name="body" required placeholder="Type your message…" style="margin-top:0;flex:1"></textarea>
    <button class="btn btn-primary" type="submit">Send</button>
  </form>
</div>`;
}

// ---------- strategy ----------
function strategy(user, clientId, qs) {
  const c = getClient(clientId);
  const goals = db.prepare('SELECT * FROM goals WHERE client_id = ?').all(clientId);
  const reviews = db.prepare('SELECT * FROM reviews WHERE client_id = ? ORDER BY date DESC').all(clientId);
  const sops = db.prepare('SELECT * FROM sops ORDER BY sort').all();
  return `
${adminBar(user, c, qs)}
<div class="page-head fade-up"><div><h1>Strategy &amp; process</h1><p class="sub">The goals we're chasing, the reviews where we course-correct, and exactly how we work behind the scenes.</p></div></div>

<div class="grid cols-2" style="margin-bottom:16px">
  <div class="card reveal">
    <h2>Goals we've set together</h2>
    ${goals.map(g => {
      const pct = Math.min(100, Math.round((g.current / g.target) * 100));
      return `<div class="progress-row"><div class="pr-top"><b>${esc(g.metric)}</b><span>${g.current}${esc(g.unit === '%' ? '%' : ' ' + g.unit)} of ${g.target}${esc(g.unit === '%' ? '%' : '')}</span></div><div class="pr-sub">${esc(g.period)}</div><div class="progress"><i data-w="${pct}"></i></div></div>`;
    }).join('') || '<p style="color:var(--muted);font-size:14px">Goals get set on your first strategy call.</p>'}
  </div>
  <div class="card reveal">
    <h2>Strategy reviews</h2>
    ${reviews.map(r => `<div style="margin-bottom:16px"><div style="font-size:13px;color:var(--accent);font-weight:650">${fmtDate(r.date)}</div><p style="font-size:14.5px;line-height:1.6;margin:6px 0;color:#c9c6d0">${esc(r.summary)}</p>${r.changes ? `<p style="font-size:13.5px;color:var(--muted)"><b style="color:var(--text)">What we changed:</b> ${esc(r.changes)}</p>` : ''}</div>`).join('') || '<p style="color:var(--muted);font-size:14px">Your first review lands at the end of month one.</p>'}
  </div>
</div>

<h2 style="font-size:18px;margin:20px 0 12px" class="reveal">How we work</h2>
${sops.map(s => `<details class="expander reveal"><summary><span><span style="color:var(--accent);font-size:11.5px;text-transform:uppercase;letter-spacing:.8px;margin-right:10px">${esc(s.category)}</span>${esc(s.title)}</span></summary><div class="exp-body">${esc(s.body)}</div></details>`).join('')}`;
}

module.exports = { overview, content, outreach, financials, invoice, messages, strategy, getClient };
