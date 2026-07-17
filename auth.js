// Boldface HQ — sessions & role-based access
const crypto = require('node:crypto');
const { db, verifyPassword } = require('./db');

const SESSION_DAYS = 7;

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)').run(token, userId, expires);
  return token;
}

function destroySession(token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

function login(username, password) {
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username || '').trim().toLowerCase());
  if (!user) return null;
  if (!verifyPassword(String(password || ''), user.password_hash)) return null;
  return user;
}

function getSessionUser(req) {
  const cookies = Object.fromEntries((req.headers.cookie || '').split(';').map(c => {
    const i = c.indexOf('='); return [c.slice(0, i).trim(), decodeURIComponent(c.slice(i + 1))];
  }).filter(([k]) => k));
  const token = cookies['bfhq_session'];
  if (!token) return null;
  const row = db.prepare(`
    SELECT u.*, s.token AS session_token FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > datetime('now')`).get(token);
  return row || null;
}

// middleware
function requireAuth(req, res, next) {
  const user = getSessionUser(req);
  if (!user) return res.redirect('/login');
  req.user = user;
  // clients are always scoped to their own account — enforced here, not in the UI
  req.scopeClientId = user.role === 'admin' ? null : user.client_id;
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') return res.status(403).send('Not allowed.');
  next();
}

// resolve which client's data a request may touch.
// Admin may pass ?client=<id>; clients ALWAYS get their own id regardless of input.
function resolveClientId(req) {
  if (req.user.role === 'admin') {
    const q = parseInt(req.params.clientId || req.query.client || req.body?.client_id, 10);
    return Number.isFinite(q) ? q : null;
  }
  return req.user.client_id;
}

module.exports = { createSession, destroySession, login, getSessionUser, requireAuth, requireAdmin, resolveClientId };
