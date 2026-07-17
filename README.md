# Boldface HQ — see it as it happens

The client portal and admin platform for Boldface. One backend, two views: your team sees everything across every client, each client sees only their own account — live content calendar and approvals, engagement log, full outreach log with domain health, payment schedule with invoices, messages, goals, strategy reviews, and how-we-work process docs.

## Run it

Needs Node.js 22 or newer (SQLite is built in — no other database to install).

```
cd hq
npm install
node server.js
```

Open http://localhost:3000

## Logins (change these before going live)

| Who | Username | Password |
|---|---|---|
| Admin (you) | `admin` | `boldface@2026` |
| Demo client — Northwind SaaS | `northwind` | `northwind@123` |
| Demo client — Brightpath Consulting | `brightpath` | `brightpath@123` |

New clients get their portal login created on the "New client" form, or from a client's manage page. Passwords are hashed (scrypt) — nothing is stored in plain text.

## How access control works

- Clients are locked to their own account at the query layer, not the UI. Forcing `?client=2` in the URL does nothing — the server ignores it for client sessions.
- `/admin` routes reject non-admin sessions with a 403.
- Sessions are httpOnly cookies, 7-day expiry, stored server-side so they can be revoked.

## Deploying when the domain is ready

Any Node host works (Railway, Render, Fly.io, a $5 VPS):

1. Upload this folder (or push to a git repo and connect it).
2. Start command: `node server.js`. Port comes from `PORT` env var.
3. Set `HQ_DATA_DIR` to a persistent volume path so the SQLite file survives restarts.
4. Point the domain's DNS at the host, enable HTTPS (hosts do this automatically).
5. Log in as admin, change the admin password data by creating your own login, and delete the demo clients from the database if you don't want them.

The database file lives in `data/hq.db`. Back it up by copying that one file.
