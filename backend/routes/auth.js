const express = require('express');
const router = express.Router();
const {
  authEnabled, authProvider, googleClientId,
  verifyGoogleCredential, verifyLocalCredential,
  findOrCreateUser, issueSession, clearSession, publicUser,
} = require('../lib/auth');
const { requireAuth } = require('../middleware/requireAuth');

// Frontend reads this on load to decide which sign-in UI to render
router.get('/config', (req, res) => {
  res.json({ authEnabled: authEnabled(), authProvider: authProvider(), googleClientId: googleClientId() });
});

router.post('/google', async (req, res) => {
  try {
    const { credential } = req.body || {};
    if (!credential) return res.status(400).json({ error: 'Missing Google credential' });
    const profile = await verifyGoogleCredential(credential);
    const user = findOrCreateUser(profile);
    // Session is issued regardless of status — /me reports the real status so
    // the frontend can show "pending approval" / "denied" persistently, not
    // just as a one-time error toast that's lost on reload.
    issueSession(res, user);
    res.json({ user: publicUser(user) });
  } catch (err) {
    console.error('[auth/google]', err);
    res.status(401).json({ error: err.message || 'Google sign-in failed' });
  }
});

router.post('/local', (req, res) => {
  try {
    const { name, email } = req.body || {};
    const profile = verifyLocalCredential({ name, email });
    const user = findOrCreateUser(profile);
    issueSession(res, user);
    res.json({ user: publicUser(user) });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Sign-in failed' });
  }
});

// requireAuth only (not requireApproved) — always returns the real status so
// the frontend gate can distinguish pending / denied / approved after reload.
router.get('/me', (req, res) => {
  if (!authEnabled()) {
    return res.json({ user: { name: 'Local', role: 'admin', status: 'approved' }, authEnabled: false });
  }
  requireAuth(req, res, () => res.json({ user: publicUser(req.user), authEnabled: true }));
});

router.post('/logout', (req, res) => {
  clearSession(res);
  res.json({ ok: true });
});

module.exports = router;
