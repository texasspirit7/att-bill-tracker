const express = require('express');
const router = express.Router();
const db = require('../db');

// GET /api/payments/balances — lifetime totals per payer group across all months
router.get('/balances', (req, res) => {
  const rows = db.prepare(`
    SELECT l.payer_group,
           b.bill_month,
           SUM(p.amount_owed)  AS owed,
           SUM(CASE WHEN p.status != 'unpaid' THEN p.amount_paid ELSE 0 END) AS paid
    FROM payments p
    JOIN lines l ON l.id = p.line_id
    JOIN bills b ON b.id = p.bill_id
    WHERE l.payer_group IS NOT NULL
    GROUP BY l.payer_group, b.bill_month
    ORDER BY l.payer_group, b.bill_month DESC
  `).all();

  // Sum opening_balance per payer group
  const openingRows = db.prepare(`
    SELECT payer_group, SUM(COALESCE(opening_balance, 0)) AS opening_balance
    FROM lines
    WHERE payer_group IS NOT NULL
    GROUP BY payer_group
  `).all();
  const openingByGroup = {};
  for (const r of openingRows) openingByGroup[r.payer_group] = r.opening_balance || 0;

  // Pivot into { payer_group -> { monthly_owed, opening_balance, total_paid, outstanding, months: [...] } }
  const map = {};
  for (const r of rows) {
    if (!map[r.payer_group]) {
      map[r.payer_group] = { payer_group: r.payer_group, monthly_owed: 0, total_paid: 0, months: [] };
    }
    map[r.payer_group].monthly_owed += r.owed;
    map[r.payer_group].total_paid += r.paid;
    map[r.payer_group].months.push({ bill_month: r.bill_month, owed: r.owed, paid: r.paid });
  }

  const result = Object.values(map).map(g => {
    const opening = openingByGroup[g.payer_group] || 0;
    const totalOwed = g.monthly_owed + opening;
    return {
      ...g,
      opening_balance: opening,
      total_owed: totalOwed,           // monthly + opening (used for grand totals)
      outstanding: totalOwed - g.total_paid,
    };
  });

  res.json(result);
});

// GET /api/payments/months
router.get('/months', (req, res) => {
  const rows = db.prepare(`
    SELECT DISTINCT b.bill_month
    FROM payments p
    JOIN bills b ON b.id = p.bill_id
    ORDER BY b.bill_month DESC
  `).all();
  res.json(rows.map(r => r.bill_month));
});

// GET /api/payments?month=YYYY-MM
router.get('/', (req, res) => {
  const { month } = req.query;
  if (!month) return res.status(400).json({ error: 'month query param required' });

  const payments = db.prepare(`
    SELECT p.id, p.amount_owed, p.amount_paid, p.status, p.paid_at, p.notes,
           l.phone_number, l.display_name, l.payer_group,
           b.bill_month, b.total_amount AS bill_total
    FROM payments p
    JOIN lines l ON l.id = p.line_id
    JOIN bills b ON b.id = p.bill_id
    WHERE b.bill_month = ?
    ORDER BY l.payer_group, l.id
  `).all(month);

  const summary = {
    total_owed:    payments.reduce((s, p) => s + p.amount_owed, 0),
    total_paid:    payments.filter(p => p.status !== 'unpaid').reduce((s, p) => s + (p.amount_paid || 0), 0),
    paid_count:    payments.filter(p => p.status === 'paid').length,
    unpaid_count:  payments.filter(p => p.status === 'unpaid').length,
    partial_count: payments.filter(p => p.status === 'partial').length,
  };
  summary.outstanding = summary.total_owed - summary.total_paid;

  res.json({ payments, summary });
});

// Lines with no payer_group show up in the UI as the 'Other' bucket
function groupFilter(payer_group) {
  return payer_group === 'Other'
    ? { cond: 'l.payer_group IS NULL', params: [] }
    : { cond: 'l.payer_group = ?', params: [payer_group] };
}

// PATCH /api/payments/pay-group — mark all lines in a payer group paid at once
router.patch('/pay-group', (req, res) => {
  const { month, payer_group, amount_paid, notes } = req.body;
  if (!month || !payer_group) return res.status(400).json({ error: 'month and payer_group required' });

  const { cond, params } = groupFilter(payer_group);
  const records = db.prepare(`
    SELECT p.id, p.amount_owed, p.paid_at
    FROM payments p
    JOIN lines l ON l.id = p.line_id
    JOIN bills b ON b.id = p.bill_id
    WHERE b.bill_month = ? AND ${cond}
  `).all(month, ...params);

  if (records.length === 0) return res.status(404).json({ error: 'No payment records found for this group' });

  const totalOwed = records.reduce((s, r) => s + r.amount_owed, 0);
  const hasAmount = amount_paid !== undefined && amount_paid !== null && String(amount_paid).trim() !== '';
  const paid = hasAmount ? Number(amount_paid) : totalOwed;
  if (!Number.isFinite(paid) || paid <= 0) {
    return res.status(400).json({ error: 'Payment amount must be greater than $0.' });
  }
  const ratio = totalOwed > 0 ? paid / totalOwed : 1;
  const now = new Date().toISOString();

  db.exec('BEGIN');
  try {
    // Proportional split; last line absorbs rounding so the sum equals the entered amount
    let allocated = 0;
    records.forEach((rec, i) => {
      const linePaid = i === records.length - 1
        ? Math.round((paid - allocated) * 100) / 100
        : Math.round(rec.amount_owed * ratio * 100) / 100;
      allocated = Math.round((allocated + linePaid) * 100) / 100;
      const status = Math.abs(linePaid - rec.amount_owed) <= 0.02 ? 'paid' : (linePaid < rec.amount_owed ? 'partial' : 'paid');
      db.prepare(`
        UPDATE payments SET status = ?, amount_paid = ?, paid_at = ?, notes = ? WHERE id = ?
      `).run(status, linePaid, rec.paid_at || now, notes || null, rec.id);
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: err.message });
  }

  res.json({ success: true, updated: records.length });
});

// PATCH /api/payments/unpay-group — reset all lines in a group to unpaid
router.patch('/unpay-group', (req, res) => {
  const { month, payer_group } = req.body;
  if (!month || !payer_group) return res.status(400).json({ error: 'month and payer_group required' });

  const { cond, params } = groupFilter(payer_group);
  db.prepare(`
    UPDATE payments SET status = 'unpaid', amount_paid = 0, paid_at = NULL, notes = NULL
    WHERE id IN (
      SELECT p.id FROM payments p
      JOIN lines l ON l.id = p.line_id
      JOIN bills b ON b.id = p.bill_id
      WHERE b.bill_month = ? AND ${cond}
    )
  `).run(month, ...params);

  res.json({ success: true });
});

// PATCH /api/payments/:id — mark a single record paid/unpaid
router.patch('/:id', (req, res) => {
  const { status, amount_paid, notes } = req.body;
  const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(req.params.id);
  if (!payment) return res.status(404).json({ error: 'Payment not found' });

  const paid = Number(amount_paid) || 0;
  let resolvedStatus = status;

  if (status === 'paid') {
    resolvedStatus = paid > 0 && Math.abs(paid - payment.amount_owed) > 0.01
      ? (paid >= payment.amount_owed ? 'paid' : 'partial')
      : 'paid';
  }

  if (resolvedStatus === 'unpaid') {
    db.prepare(`UPDATE payments SET status='unpaid', amount_paid=0, paid_at=NULL, notes=NULL WHERE id=?`).run(req.params.id);
  } else {
    const paidAt = payment.paid_at || new Date().toISOString();
    db.prepare(`UPDATE payments SET status=?, amount_paid=?, paid_at=?, notes=? WHERE id=?`).run(
      resolvedStatus, paid || payment.amount_owed, paidAt, notes || null, req.params.id
    );
  }

  res.json(db.prepare('SELECT * FROM payments WHERE id = ?').get(req.params.id));
});

module.exports = router;
