const jwt = require('jsonwebtoken');
const db  = require('../db');
const { COOKIE_NAME, authEnabled, jwtSecret, clearSession } = require('../lib/auth');

// Resolves the session cookie into req.user. Deliberately does NOT gate on
// status (pending/denied) — /auth/me needs the raw status so the frontend can
// show the right screen. Use requireApproved after this to block data routes.
function requireAuth(req, res, next) {
  if (!authEnabled()) return next();

  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return res.status(401).json({ error: 'Authentication required' });

  let payload;
  try {
    payload = jwt.verify(token, jwtSecret());
  } catch {
    clearSession(res);
    return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  }

  const row = db.prepare('SELECT * FROM authorized_users WHERE id = ?').get(payload.uid);
  if (!row) {
    clearSession(res);
    return res.status(401).json({ error: 'Account not found. Please sign in again.' });
  }

  req.user = { id: row.id, email: row.email, name: row.name, picture: row.picture, role: row.role, status: row.status };
  next();
}

module.exports = { requireAuth };
