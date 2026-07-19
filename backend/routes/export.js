const express = require('express');
const router = express.Router();
const path = require('path');
const db = require('../db');
const { DATA_DIR } = require('../lib/dataDir');

// Download all bill + charge + payment data as a single CSV
router.get('/csv', (req, res) => {
  const rows = db.prepare(`
    SELECT
      b.bill_month,
      l.display_name  AS name,
      l.phone_number,
      l.payer_group,
      ROUND(lc.base_plan,               2) AS plan,
      ROUND(lc.device_installment,      2) AS equipment,
      ROUND(lc.activity_since_last_bill,2) AS activity,
      ROUND(lc.add_ons,                 2) AS add_ons,
      ROUND(lc.company_fees,            2) AS company_fees,
      ROUND(lc.govt_taxes,              2) AS govt_taxes,
      ROUND(COALESCE(p.amount_owed, 0), 2) AS amount_owed,
      ROUND(COALESCE(p.amount_paid, 0), 2) AS amount_paid,
      COALESCE(p.status, 'unpaid')          AS status,
      p.paid_at,
      p.notes                               AS payment_notes
    FROM bills b
    JOIN  line_charges lc ON lc.bill_id = b.id
    JOIN  lines        l  ON l.id = lc.line_id
    LEFT JOIN payments p  ON p.bill_id = b.id AND p.line_id = l.id
    ORDER BY b.bill_month DESC, l.id
  `).all();

  const headers = [
    'Month','Name','Phone','Payer',
    'Plan','Equipment','Activity','Add-ons','Co. Fees','Govt Taxes',
    'Owed','Paid','Status','Paid At','Notes',
  ];

  function escape(v) {
    if (v == null) return '';
    const s = String(v);
    if (/[,"\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  }

  const csvLines = [
    headers.join(','),
    ...rows.map(r => [
      r.bill_month, r.name, r.phone_number, r.payer_group,
      r.plan, r.equipment, r.activity, r.add_ons, r.company_fees, r.govt_taxes,
      r.amount_owed, r.amount_paid, r.status, r.paid_at, r.payment_notes,
    ].map(escape).join(',')),
  ];

  const filename = `att-bills-${new Date().toISOString().slice(0, 10)}.csv`;
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csvLines.join('\n'));
});

// Download a full SQLite backup
router.get('/backup', (req, res) => {
  const dbPath = path.join(DATA_DIR, 'att_bills.db');
  const filename = `att_bills_backup_${new Date().toISOString().slice(0, 10)}.db`;
  res.download(dbPath, filename, err => {
    if (err && !res.headersSent) {
      res.status(500).json({ error: 'Backup failed: ' + err.message });
    }
  });
});

module.exports = router;
