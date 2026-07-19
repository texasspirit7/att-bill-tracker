const { authEnabled } = require('../lib/auth');

function requireAdminForMutations(req, res, next) {
  if (!authEnabled()) return next();
  const mutating = ['POST', 'PUT', 'PATCH', 'DELETE'];
  if (mutating.includes(req.method) && req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required for this action.' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!authEnabled()) return next();
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required.' });
  }
  next();
}

module.exports = { requireAdmin, requireAdminForMutations };
