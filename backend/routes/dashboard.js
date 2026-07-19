const express = require('express');
const router = express.Router();
const db = require('../db');

router.get('/', (req, res) => {
  const lines = db.prepare('SELECT * FROM lines ORDER BY id').all();
  const bills = db.prepare('SELECT * FROM bills ORDER BY bill_month ASC').all();

  const monthlyData = bills.map(bill => {
    // Join line_charges with payments so we get both breakdown detail and authoritative amount_owed
    const charges = db.prepare(`
      SELECT l.phone_number, l.display_name, l.payer_group,
             lc.activity_since_last_bill, lc.add_ons,
             lc.company_fees, lc.govt_taxes,
             lc.base_plan, lc.overages, lc.device_installment, lc.taxes_fees,
             lc.discounts, lc.tradein_promo,
             COALESCE(p.amount_owed, 0) AS total
      FROM line_charges lc
      JOIN lines l ON l.id = lc.line_id
      LEFT JOIN payments p ON p.bill_id = lc.bill_id AND p.line_id = lc.line_id
      WHERE lc.bill_id = ?
      ORDER BY l.id
    `).all(bill.id);

    const calculatedTotal = charges.reduce((s, c) => s + (c.total || 0), 0);

    return {
      bill_month: bill.bill_month,
      total_amount: bill.total_amount,
      calculated_total: Number(calculatedTotal.toFixed(2)),
      charges,
    };
  });

  const trendData = bills.map(bill => {
    const entry = { month: bill.bill_month };
    let monthTotal = 0;
    for (const line of lines) {
      const row = db.prepare(`
        SELECT COALESCE(p.amount_owed, 0) AS total
        FROM payments p
        WHERE p.bill_id = ? AND p.line_id = ?
      `).get(bill.id, line.id);
      const amt = row ? Number(row.total.toFixed(2)) : 0;
      entry[line.display_name] = amt;
      monthTotal += amt;
    }
    entry['Total'] = Number(monthTotal.toFixed(2));
    return entry;
  });

  // Average monthly bill across all tracked months
  const avgMonthlyBill = bills.length > 0
    ? Number((bills.reduce((s, b) => s + (b.total_amount || 0), 0) / bills.length).toFixed(2))
    : 0;

  // Per-line average amount_owed across all bills, sorted highest first
  const lineAverages = lines.map(line => {
    const r = db.prepare('SELECT AVG(amount_owed) AS avg_owed FROM payments WHERE line_id = ?').get(line.id);
    const latest = db.prepare(`
      SELECT p.amount_owed FROM payments p
      JOIN bills b ON b.id = p.bill_id
      WHERE p.line_id = ?
      ORDER BY b.bill_month DESC LIMIT 1
    `).get(line.id);
    return {
      ...line,
      avg_owed:    Number((r?.avg_owed          || 0).toFixed(2)),
      latest_owed: Number((latest?.amount_owed  || 0).toFixed(2)),
    };
  }).sort((a, b) => b.avg_owed - a.avg_owed);

  res.json({ lines, monthlyData, trendData, avgMonthlyBill, lineAverages });
});

module.exports = router;
