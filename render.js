// Boldface HQ — layout & shared rendering helpers
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const LOGO = `<svg class="logo-mark" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <rect x="2" y="2" width="36" height="36" rx="9" fill="var(--accent)"/>
  <path d="M13 10h9.2c3.8 0 6.3 1.9 6.3 5 0 2.1-1.1 3.6-2.9 4.3 2.4.6 3.9 2.4 3.9 4.9 0 3.5-2.7 5.8-6.9 5.8H13V10zm8.6 8.1c1.8 0 2.9-.9 2.9-2.4s-1.1-2.3-2.9-2.3h-4.4v4.7h4.4zm.5 8.5c2 0 3.2-1 3.2-2.6 0-1.6-1.2-2.6-3.2-2.6h-4.9v5.2h4.9z" fill="#0d0d0f"/>
</svg>`;

function statusChip(status) {
  const map = {
    idea: ['Idea', 'chip-idle'], draft: ['Draft', 'chip-idle'], review: ['Waiting on you', 'chip-warn'],
    approved: ['Approved', 'chip-ok'], scheduled: ['Scheduled', 'chip-info'], live: ['Live', 'chip-ok'], rejected: ['Needs changes', 'chip-bad'],
    sent: ['Sent', 'chip-idle'], opened: ['Opened', 'chip-info'], replied: ['Replied', 'chip-info'],
    interested: ['Interested', 'chip-warn'], call_booked: ['Call booked', 'chip-ok'], closed: ['Closed won', 'chip-ok'], lost: ['Not now', 'chip-bad'],
    paid: ['Paid', 'chip-ok'], pending: ['Upcoming', 'chip-info'], overdue: ['Overdue', 'chip-bad'],
    warmed: ['Warmed up', 'chip-ok'], warming: ['Warming up', 'chip-warn'], paused: ['Paused', 'chip-idle'],
    active: ['Active', 'chip-ok'],
  };
  const [label, cls] = map[status] || [status, 'chip-idle'];
  return `<span class="chip ${cls}">${esc(label)}</span>`;
}

function fmtDate(d) {
  if (!d) return '—';
  const dt = new Date(d + (d.length === 10 ? 'T00:00:00' : ''));
  if (isNaN(dt)) return esc(d);
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
function fmtMoney(n) { return '$' + Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 }); }
function daysUntil(d) {
  if (!d) return null;
  const now = new Date(); now.setHours(0, 0, 0, 0);
  return Math.round((new Date(d + 'T00:00:00') - now) / 864e5);
}

function nav(user, active, clientQS) {
  const qs = clientQS || '';
  const items = user.role === 'admin'
    ? [['overview', '/admin', 'Overview'], ['clients', '/admin/clients', 'Clients'], ['content', '/content' + qs, 'Content'], ['outreach', '/outreach' + qs, 'Outreach'], ['financials', '/financials' + qs, 'Financials'], ['messages', '/messages' + qs, 'Messages'], ['strategy', '/strategy' + qs, 'Strategy']]
    : [['overview', '/', 'Overview'], ['content', '/content', 'Content'], ['outreach', '/outreach', 'Outreach'], ['financials', '/financials', 'Financials'], ['messages', '/messages', 'Messages'], ['strategy', '/strategy', 'Strategy']];
  return items.map(([key, href, label]) =>
    `<a href="${href}" class="nav-link${key === active ? ' active' : ''}">${label}</a>`).join('');
}

function layout({ user, title, active, body, clientQS }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} — Boldface HQ</title>
<link rel="stylesheet" href="/style.css">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(LOGO.replace('var(--accent)', '#e8b14a'))}">
</head>
<body>
<header class="topbar">
  <a class="brand" href="${user.role === 'admin' ? '/admin' : '/'}">
    ${LOGO}
    <span class="brand-text">Boldface <em>HQ</em></span>
  </a>
  <nav class="nav" id="mainNav">${nav(user, active, clientQS)}</nav>
  <div class="topbar-right">
    <div class="liveclock" aria-live="off">
      <span id="clock-time">--:--:--</span>
      <span id="clock-date"></span>
    </div>
    <div class="userbox">
      <span class="user-name">${esc(user.display_name)}</span>
      <a class="btn btn-ghost btn-sm" href="/logout">Log out</a>
    </div>
    <button class="hamburger" id="hamburger" aria-label="Menu"><span></span><span></span><span></span></button>
  </div>
</header>
<main class="page">
${body}
</main>
<footer class="footer">
  <span>Boldface HQ — see it as it happens</span>
</footer>
<script src="/app.js"></script>
</body>
</html>`;
}

function loginPage(error) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign in — Boldface HQ</title>
<link rel="stylesheet" href="/style.css">
</head>
<body class="login-body">
<div class="login-wrap">
  <div class="login-card fade-up">
    <div class="login-brand">${LOGO}<span class="brand-text">Boldface <em>HQ</em></span></div>
    <p class="login-tagline">See it as it happens</p>
    ${error ? `<div class="alert">${esc(error)}</div>` : ''}
    <form method="post" action="/login" class="login-form">
      <label>Username<input name="username" autocomplete="username" required autofocus></label>
      <label>Password<input type="password" name="password" autocomplete="current-password" required></label>
      <button class="btn btn-primary btn-block" type="submit">Sign in</button>
    </form>
    <p class="login-hint">Your login was set up for you by the Boldface team. If you've lost it, just message us and we'll sort it out.</p>
  </div>
</div>
<script src="/app.js"></script>
</body>
</html>`;
}

module.exports = { esc, layout, loginPage, statusChip, fmtDate, fmtMoney, daysUntil, LOGO };
