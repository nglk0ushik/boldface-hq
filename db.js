// Boldface HQ — database layer (node:sqlite, zero native deps)
const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');

const DATA_DIR = process.env.HQ_DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'hq.db'));
try { db.exec('PRAGMA journal_mode = WAL;'); } catch { db.exec('PRAGMA journal_mode = DELETE;'); }
db.exec('PRAGMA foreign_keys = ON;');

// ---------- password hashing (scrypt) ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function verifyPassword(pw, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(pw, salt, 64).toString('hex');
  try { return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(test, 'hex')); }
  catch { return false; }
}

// ---------- schema ----------
db.exec(`
CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  company TEXT NOT NULL,
  industry TEXT DEFAULT '',
  contact_email TEXT DEFAULT '',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  contract_value REAL NOT NULL DEFAULT 0,
  posts_quota INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  account_manager TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin','client')),
  client_id INTEGER REFERENCES clients(id) ON DELETE CASCADE,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT DEFAULT '',
  platform TEXT DEFAULT 'LinkedIn',
  scheduled_for TEXT,
  status TEXT NOT NULL DEFAULT 'idea' CHECK(status IN ('idea','draft','review','approved','scheduled','live','rejected')),
  client_comment TEXT DEFAULT '',
  updated_at TEXT DEFAULT (datetime('now')),
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS engagement (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  comments_made INTEGER DEFAULT 0,
  accounts_touched INTEGER DEFAULT 0,
  summary TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS outreach (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  company TEXT DEFAULT '',
  title TEXT DEFAULT '',
  industry TEXT DEFAULT '',
  company_size TEXT DEFAULT '',
  channel TEXT DEFAULT 'Email',
  source TEXT DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'sent' CHECK(stage IN ('sent','opened','replied','interested','call_booked','closed','lost')),
  sentiment TEXT DEFAULT '',
  notes TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS domains (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  domain TEXT NOT NULL,
  warmup_status TEXT DEFAULT 'warming',
  health_score INTEGER DEFAULT 100,
  daily_limit INTEGER DEFAULT 30,
  bounce_rate REAL DEFAULT 0,
  spam_rate REAL DEFAULT 0,
  last_checked TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  amount REAL NOT NULL,
  due_date TEXT NOT NULL,
  paid_date TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','overdue')),
  method TEXT DEFAULT '',
  invoice_no TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  sender_user_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  metric TEXT NOT NULL,
  target REAL NOT NULL,
  current REAL DEFAULT 0,
  unit TEXT DEFAULT '',
  period TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  summary TEXT NOT NULL,
  changes TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS sops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  category TEXT DEFAULT '',
  body TEXT NOT NULL,
  sort INTEGER DEFAULT 0
);
`);

function logActivity(clientId, actor, action) {
  db.prepare('INSERT INTO activity (client_id, actor, action) VALUES (?,?,?)').run(clientId, actor, action);
}

// ---------- seed (only on first run) ----------
const hasUsers = db.prepare('SELECT COUNT(*) c FROM users').get().c > 0;
if (!hasUsers) {
  const iso = d => d.toISOString().slice(0, 10);
  const today = new Date();
  const daysAgo = n => { const d = new Date(today); d.setDate(d.getDate() - n); return iso(d); };
  const daysAhead = n => { const d = new Date(today); d.setDate(d.getDate() + n); return iso(d); };

  const addClient = db.prepare(`INSERT INTO clients (name, company, industry, contact_email, start_date, end_date, contract_value, posts_quota, account_manager) VALUES (?,?,?,?,?,?,?,?,?)`);
  const c1 = addClient.run('Rohan Mehta', 'Northwind SaaS', 'B2B Software', 'rohan@northwind.io', daysAgo(45), daysAhead(135), 12000, 16, 'Koushik').lastInsertRowid;
  const c2 = addClient.run('Sara Iyer', 'Brightpath Consulting', 'Management Consulting', 'sara@brightpath.co', daysAgo(20), daysAhead(160), 9000, 12, 'Koushik').lastInsertRowid;

  const addUser = db.prepare(`INSERT INTO users (username, password_hash, display_name, role, client_id) VALUES (?,?,?,?,?)`);
  addUser.run('admin', hashPassword('boldface@2026'), 'Koushik (Boldface)', 'admin', null);
  addUser.run('northwind', hashPassword('northwind@123'), 'Rohan Mehta', 'client', c1);
  addUser.run('brightpath', hashPassword('brightpath@123'), 'Sara Iyer', 'client', c2);

  // posts
  const addPost = db.prepare(`INSERT INTO posts (client_id, title, body, platform, scheduled_for, status) VALUES (?,?,?,?,?,?)`);
  addPost.run(c1, 'Why most SaaS onboarding loses users in week one', 'A walkthrough of the three drop-off points we keep seeing in onboarding flows, and what the teams that fixed them did differently.', 'LinkedIn', daysAgo(30), 'live');
  addPost.run(c1, 'The pricing page mistake almost everyone makes', 'Most pricing pages answer "how much" before they answer "why you". Here is how to flip that order.', 'LinkedIn', daysAgo(22), 'live');
  addPost.run(c1, 'What 40 sales calls taught us about churn', 'We sat in on 40 customer calls last quarter. The reasons people leave are rarely the reasons they give.', 'LinkedIn', daysAgo(14), 'live');
  addPost.run(c1, 'Founder-led sales only breaks when you do this', 'The handoff from founder-led sales to a sales team fails at the same spot almost every time.', 'LinkedIn', daysAgo(6), 'live');
  addPost.run(c1, 'A simple way to think about product-market fit', 'Draft exploring the "pull vs push" framing with two short customer stories.', 'LinkedIn', daysAhead(2), 'review');
  addPost.run(c1, 'Hiring your first CS person too late', 'Outline ready — waiting on one customer quote for the middle section.', 'LinkedIn', daysAhead(5), 'draft');
  addPost.run(c1, 'Series on integration partnerships', 'Idea parked from our last call — three-part series on partnership-led growth.', 'LinkedIn', null, 'idea');
  addPost.run(c2, 'The consulting deck nobody reads past slide four', 'Why long decks lose the room, and the four-slide structure we now use for every recommendation.', 'LinkedIn', daysAgo(12), 'live');
  addPost.run(c2, 'How mid-size firms actually make decisions', 'Notes from fifteen years inside decision rooms — the real approval path looks nothing like the org chart.', 'LinkedIn', daysAgo(5), 'live');
  addPost.run(c2, 'Stop selling hours', 'Draft on moving from time-based to outcome-based pricing. Ready for your review.', 'LinkedIn', daysAhead(1), 'review');
  addPost.run(c2, 'The first ninety days of any engagement', 'Outline in progress — what clients should expect from a consultant in the first quarter.', 'LinkedIn', daysAhead(7), 'draft');

  // engagement
  const addEng = db.prepare(`INSERT INTO engagement (client_id, date, comments_made, accounts_touched, summary) VALUES (?,?,?,?,?)`);
  for (let i = 1; i <= 10; i++) {
    addEng.run(c1, daysAgo(i), 8 + (i % 5), 12 + (i % 7), 'Commented on target accounts in the B2B SaaS space and replied to everyone who engaged with recent posts.');
    if (i <= 8) addEng.run(c2, daysAgo(i), 6 + (i % 4), 9 + (i % 5), 'Engaged with consulting and operations leaders, plus follow-ups on last week\'s post thread.');
  }

  // outreach
  const addOut = db.prepare(`INSERT INTO outreach (client_id, date, contact_name, company, title, industry, company_size, channel, source, stage, sentiment, notes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  const stages = ['sent','sent','sent','opened','opened','replied','interested','call_booked'];
  const namesC1 = [['Priya Sharma','Clockwise HR','Head of Growth','HR Tech','51-200'],['James Okafor','Fieldlane','VP Marketing','Logistics SaaS','201-500'],['Anita Rao','Quill Analytics','CEO','Data Analytics','11-50'],['Mark Jensen','Bridgestack','Founder','DevTools','1-10'],['Lena Fischer','Optiva','CMO','MarTech','51-200'],['Tom Nguyen','Parcelbay','Head of Sales','E-commerce Ops','51-200'],['Ritika Bansal','Cloudmint','COO','FinTech','201-500'],['Dan Whitfield','Sprocketly','VP Product','SaaS','51-200']];
  namesC1.forEach((n, i) => addOut.run(c1, daysAgo(i % 6), n[0], n[1], n[2], n[3], n[4], 'Email', 'Apollo list — ICP filter', stages[i % stages.length], i % 3 === 0 ? 'positive' : '', i === 6 ? 'Asked for pricing deck, sent same day.' : ''));
  const namesC2 = [['Kavita Menon','Sterling Group','Managing Partner','PE / Advisory','11-50'],['Paul Richter','Novara Industries','Director of Ops','Manufacturing','501-1000'],['Grace Liu','Meridian Health','VP Strategy','Healthcare','1000+'],['Arjun Patel','Corelight Partners','Principal','Consulting','11-50'],['Sofia Marino','Atlas Retail','Head of Transformation','Retail','1000+']];
  namesC2.forEach((n, i) => addOut.run(c2, daysAgo(i % 4), n[0], n[1], n[2], n[3], n[4], i % 2 ? 'LinkedIn' : 'Email', 'Manual research — target list', stages[(i + 2) % stages.length], '', ''));

  // domains
  const addDom = db.prepare(`INSERT INTO domains (client_id, domain, warmup_status, health_score, daily_limit, bounce_rate, spam_rate) VALUES (?,?,?,?,?,?,?)`);
  addDom.run(c1, 'try-northwind.io', 'warmed', 96, 40, 1.2, 0.1);
  addDom.run(c1, 'get-northwind.io', 'warming', 82, 20, 0.8, 0.0);
  addDom.run(c2, 'hello-brightpath.co', 'warmed', 93, 35, 1.6, 0.2);

  // payments
  const addPay = db.prepare(`INSERT INTO payments (client_id, label, amount, due_date, paid_date, status, method, invoice_no) VALUES (?,?,?,?,?,?,?,?)`);
  addPay.run(c1, 'Month 1 retainer', 2000, daysAgo(45), daysAgo(44), 'paid', 'Bank transfer', 'BF-2026-014');
  addPay.run(c1, 'Month 2 retainer', 2000, daysAgo(15), daysAgo(15), 'paid', 'Bank transfer', 'BF-2026-021');
  addPay.run(c1, 'Month 3 retainer', 2000, daysAhead(15), null, 'pending', '', 'BF-2026-029');
  addPay.run(c1, 'Month 4 retainer', 2000, daysAhead(45), null, 'pending', '', '');
  addPay.run(c1, 'Month 5 retainer', 2000, daysAhead(75), null, 'pending', '', '');
  addPay.run(c1, 'Month 6 retainer', 2000, daysAhead(105), null, 'pending', '', '');
  addPay.run(c2, 'Month 1 retainer', 1500, daysAgo(20), daysAgo(19), 'paid', 'UPI', 'BF-2026-024');
  addPay.run(c2, 'Month 2 retainer', 1500, daysAhead(10), null, 'pending', '', 'BF-2026-031');
  addPay.run(c2, 'Month 3 retainer', 1500, daysAhead(40), null, 'pending', '', '');

  // goals
  const addGoal = db.prepare(`INSERT INTO goals (client_id, metric, target, current, unit, period) VALUES (?,?,?,?,?,?)`);
  addGoal.run(c1, 'Qualified calls booked', 12, 5, 'calls', 'This quarter');
  addGoal.run(c1, 'LinkedIn followers gained', 2000, 840, 'followers', 'This quarter');
  addGoal.run(c1, 'Reply rate on outreach', 8, 6.5, '%', 'Rolling 30 days');
  addGoal.run(c2, 'Qualified calls booked', 8, 2, 'calls', 'This quarter');
  addGoal.run(c2, 'Inbound profile visits', 5000, 1900, 'visits', 'This quarter');

  // reviews
  const addRev = db.prepare(`INSERT INTO reviews (client_id, date, summary, changes) VALUES (?,?,?,?)`);
  addRev.run(c1, daysAgo(14), 'Monthly review — content is landing well with founders but under-indexing with VPs of Sales, who are the buyers.', 'Shifting two posts a month toward sales-leadership topics and tightening the outreach list to VP Sales and CROs at 51-500 headcount companies.');
  addRev.run(c2, daysAgo(7), 'First check-in — early engagement is stronger on story-driven posts than framework posts.', 'Leaning into first-person stories from past engagements; keeping one framework post a month.');

  // sops
  const addSop = db.prepare(`INSERT INTO sops (title, category, body, sort) VALUES (?,?,?,?)`);
  addSop.run('How we plan your content', 'Content', 'Every month starts with a working session on your ideas, wins, and opinions. We turn those into a calendar of drafts, you review each one right here in the portal, and nothing goes live without your approval. Turnaround from draft to your inbox is two working days.', 1);
  addSop.run('How we run engagement', 'Content', 'Alongside posting, we spend time each weekday engaging as you — thoughtful comments on accounts your buyers follow, and replies to everyone who engages with your posts. You can see each day\'s work in the engagement log.', 2);
  addSop.run('How we build your outreach list', 'Outreach', 'We define your ideal customer with you on the onboarding call — industry, company size, role. Every contact we reach out to is checked against that profile before a single message goes out, and you can see the full list with our reasoning in the outreach tab.', 3);
  addSop.run('How we protect your sending domains', 'Outreach', 'Cold email dies when domains get burned, so we never send from your main domain. We buy and warm dedicated sending domains, keep daily volume under safe limits, and watch bounce and spam rates daily. Domain health is visible on your outreach page at all times.', 4);
  addSop.run('How payments work', 'Financials', 'Your payment schedule is agreed upfront and lives on the financials page — every due date, every amount, every invoice. You will never be surprised by a charge, and receipts are available the moment a payment clears.', 5);
  addSop.run('How we report', 'Reporting', 'This portal is live, so you never have to wait for a report to know where things stand. On top of that, we do a monthly strategy review together — what worked, what did not, and what we are changing next month. Those notes live in the strategy tab.', 6);

  // activity + messages
  logActivity(c1, 'Boldface', 'Post "Founder-led sales only breaks when you do this" went live');
  logActivity(c1, 'Boldface', 'Sent draft "A simple way to think about product-market fit" for your review');
  logActivity(c1, 'Boldface', '14 new reachouts added to the outreach log');
  logActivity(c2, 'Boldface', 'Post "How mid-size firms actually make decisions" went live');
  logActivity(c2, 'Boldface', 'Sent draft "Stop selling hours" for your review');

  const addMsg = db.prepare(`INSERT INTO messages (client_id, sender_user_id, body) VALUES (?,?,?)`);
  addMsg.run(c1, 1, 'Hi Rohan — new draft is up for review, and outreach volume goes up to 25 a day from Monday now that the second domain is warmed.');
  addMsg.run(c1, 2, 'Saw it, will review tonight. The last post did really well — three people mentioned it on calls this week.');
  addMsg.run(c2, 1, 'Hi Sara — first two weeks of numbers are in. Story posts are clearly winning, so we are adjusting the calendar. Notes are in the strategy tab.');
}

module.exports = { db, hashPassword, verifyPassword, logActivity };
