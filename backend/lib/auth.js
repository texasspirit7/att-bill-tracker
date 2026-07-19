const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const db = require('../db');

const COOKIE_NAME = 'att_session';

function authEnabled()  { return process.env.ENABLE_AUTH === 'true'; }
function googleClientId() { return process.env.GOOGLE_CLIENT_ID || ''; }

const PLACEHOLDER_SECRET = 'change-me-to-a-long-random-string';
function jwtSecret() {
  const secret = process.env.JWT_SECRET || '';
  if (process.env.NODE_ENV === 'production' && (!secret || secret === PLACEHOLDER_SECRET)) {
    throw new Error('JWT_SECRET must be set to a real random string in production (see .env.example).');
  }
  return secret || 'dev-secret';
}
function adminEmails() {
  return (process.env.ADMIN_EMAILS || '')
    .split(',').map(e => e.trim().toLowerCase()).filter(Boolean);
}
// 'google' once a real Client ID is configured; 'local' (name/email, no password) as an
// interim mode so the approval workflow can be exercised before Google is wired up.
function authProvider() { return googleClientId() ? 'google' : 'local'; }

let googleClient = null;
function getGoogleClient() {
  if (!googleClient && googleClientId()) googleClient = new OAuth2Client(googleClientId());
  return googleClient;
}

async function verifyGoogleCredential(credential) {
  const client = getGoogleClient();
  if (!client) throw new Error('Google sign-in is not configured (GOOGLE_CLIENT_ID missing)');
  const ticket = await client.verifyIdToken({ idToken: credential, audience: googleClientId() });
  const payload = ticket.getPayload();
  if (!payload?.email || !payload.email_verified) {
    throw new Error('Google account email is not verified');
  }
  return {
    email: payload.email.toLowerCase(),
    name: payload.name || payload.email,
    picture: payload.picture || null,
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Lightweight interim sign-in: trusts the client-submitted name/email with no password
// and no external verification. Only active while authProvider() === 'local' — set
// GOOGLE_CLIENT_ID to switch to real Google sign-in with no other changes needed.
function verifyLocalCredential({ name, email }) {
  if (authProvider() !== 'local') {
    throw new Error('Local sign-in is disabled — Google sign-in is configured');
  }
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName  = String(name || '').trim();
  if (!EMAIL_RE.test(cleanEmail)) throw new Error('Enter a valid email address');
  if (!cleanName) throw new Error('Enter your name');
  return { email: cleanEmail, name: cleanName, picture: null };
}

function findOrCreateUser({ email, name, picture }) {
  const isAdmin = adminEmails().includes(email);
  const existing = db.prepare('SELECT * FROM authorized_users WHERE email = ?').get(email);
  if (existing) {
    db.prepare(`
      UPDATE authorized_users SET name = ?, picture = ?,
        role   = CASE WHEN ? THEN 'admin'    ELSE role   END,
        status = CASE WHEN ? THEN 'approved' ELSE status END
      WHERE id = ?
    `).run(name, picture, isAdmin ? 1 : 0, isAdmin ? 1 : 0, existing.id);
    return db.prepare('SELECT * FROM authorized_users WHERE id = ?').get(existing.id);
  }
  const result = db.prepare(`
    INSERT INTO authorized_users (email, name, picture, role, status, approved_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    email, name, picture,
    isAdmin ? 'admin'  : 'viewer',
    isAdmin ? 'approved' : 'pending',
    isAdmin ? new Date().toISOString() : null
  );
  return db.prepare('SELECT * FROM authorized_users WHERE id = ?').get(result.lastInsertRowid);
}

function issueSession(res, user) {
  const token = jwt.sign({ uid: user.id, email: user.email }, jwtSecret(), { expiresIn: '30d' });
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
}

function clearSession(res) { res.clearCookie(COOKIE_NAME); }

function publicUser(user) {
  const { id, email, name, picture, role, status } = user;
  return { id, email, name, picture, role, status };
}

module.exports = {
  COOKIE_NAME,
  authEnabled, googleClientId, authProvider, adminEmails, jwtSecret,
  verifyGoogleCredential, verifyLocalCredential,
  findOrCreateUser, issueSession, clearSession, publicUser,
};
