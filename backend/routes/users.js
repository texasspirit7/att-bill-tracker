const express = require('express');
const db = require('../db');
const router = express.Router();

router.get('/', (req, res) => {
  const all = db.prepare(`
    SELECT id, email, name, picture, role, status, added_at, approved_at, approved_by
    FROM authorized_users
    ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, added_at DESC
  `).all();
  res.json({ users: all, pendingCount: all.filter(u => u.status === 'pending').length });
});

router.patch('/:id', (req, res) => {
  const { role, status } = req.body;
  const { id } = req.params;
  const row = db.prepare('SELECT * FROM authorized_users WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'User not found' });

  const updates = {};
  if (role   && ['admin', 'viewer'].includes(role))                 updates.role   = role;
  if (status && ['approved', 'denied', 'pending'].includes(status)) updates.status = status;
  if (!Object.keys(updates).length) return res.status(400).json({ error: 'Nothing to update' });

  const setClause = Object.keys(updates).map(k => `${k} = ?`).join(', ');
  const values    = Object.values(updates);

  if (updates.status === 'approved') {
    db.prepare(`UPDATE authorized_users SET ${setClause}, approved_at=datetime('now'), approved_by=? WHERE id=?`)
      .run(...values, req.user?.email || 'admin', id);
  } else {
    db.prepare(`UPDATE authorized_users SET ${setClause} WHERE id=?`).run(...values, id);
  }

  res.json({ user: db.prepare('SELECT * FROM authorized_users WHERE id = ?').get(id) });
});

router.delete('/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM authorized_users WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'User not found' });
  if (row.email.toLowerCase() === req.user?.email?.toLowerCase()) {
    return res.status(400).json({ error: 'You cannot remove your own account.' });
  }
  db.prepare('DELETE FROM authorized_users WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

module.exports = router;
