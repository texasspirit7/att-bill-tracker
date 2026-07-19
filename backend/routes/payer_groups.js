const express = require('express');
const router = express.Router();
const db = require('../db');

const PAYER_GROUPS = ['Ravi', 'Praveen', 'Kiran', 'Bharath', 'Meher', 'Sandeep'];

router.get('/', (req, res) => {
  const rows = db.prepare('SELECT name, auto_pay FROM payer_groups').all();
  const map  = Object.fromEntries(rows.map(r => [r.name, r.auto_pay]));
  const groups = PAYER_GROUPS.map(name => ({ name, auto_pay: map[name] ?? 0 }));
  res.json({ groups });
});

router.patch('/:name', (req, res) => {
  const { name } = req.params;
  if (!PAYER_GROUPS.includes(name)) return res.status(404).json({ error: 'Payer group not found' });
  const auto_pay = req.body.auto_pay ? 1 : 0;
  db.prepare(
    'INSERT INTO payer_groups (name, auto_pay) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET auto_pay = excluded.auto_pay'
  ).run(name, auto_pay);
  res.json({ name, auto_pay });
});

module.exports = router;
