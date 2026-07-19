const { authEnabled } = require('../lib/auth');

// Gates data routes on approval status. Runs after requireAuth (req.user is set).
function requireApproved(req, res, next) {
  if (!authEnabled()) return next();
  if (req.user?.status === 'pending') {
    return res.status(403).json({ error: 'Your access request is pending admin approval.' });
  }
  if (req.user?.status === 'denied') {
    return res.status(403).json({ error: 'Your access request was denied.' });
  }
  if (req.user?.status !== 'approved') {
    return res.status(403).json({ error: 'Access not granted.' });
  }
  next();
}

module.exports = { requireApproved };
