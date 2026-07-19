'use strict';
/**
 * dashboard.test.js
 *
 * Regression tests for GET /api/dashboard logic.
 *
 * BUG-R1 (fixed 2026-06): dashboard.js used lc.plan + lc.equipment which do not
 * exist in line_charges. Correct columns are base_plan + device_installment.
 * This caused a 500 on any dashboard load when bills were present.
 */
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { createTestDb, seedLine, seedBill, seedLineCharge, seedPayment } = require('./helpers/testDb');

describe('Dashboard — SQL regression (BUG-R1)', () => {
  test('correct columns base_plan and device_installment exist in line_charges', () => {
    const db = createTestDb();
    assert.doesNotThrow(() => {
      db.prepare(`
        SELECT lc.base_plan, lc.device_installment,
               lc.activity_since_last_bill, lc.add_ons,
               lc.company_fees, lc.govt_taxes,
               lc.overages, lc.taxes_fees, lc.discounts, lc.tradein_promo
        FROM line_charges lc LIMIT 1
      `).all();
    }, 'Columns base_plan and device_installment must exist in line_charges');
  });

  test('invalid columns lc.plan and lc.equipment do NOT exist (proves old bug was real)', () => {
    const db = createTestDb();
    assert.throws(
      () => db.prepare('SELECT lc.plan FROM line_charges lc LIMIT 1').all(),
      /no such column/i,
      'lc.plan must not exist — the old query would have crashed here'
    );
    assert.throws(
      () => db.prepare('SELECT lc.equipment FROM line_charges lc LIMIT 1').all(),
      /no such column/i,
      'lc.equipment must not exist — the old query would have crashed here'
    );
  });

  test('monthlyData query returns correct shape with seeded data', () => {
    const db = createTestDb();
    const line = seedLine(db, { phone_number: '5551234567', display_name: 'TEST USER', payer_group: 'Ravi' });
    const bill = seedBill(db, { bill_month: '2024-01', total_amount: 45.50 });
    seedLineCharge(db, { bill_id: bill.id, line_id: line.id, base_plan: 35, device_installment: 10 });
    seedPayment(db, { bill_id: bill.id, line_id: line.id, amount_owed: 45.50 });

    // Exact query from dashboard.js monthlyData section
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

    assert.equal(charges.length, 1);
    assert.ok('base_plan' in charges[0], 'base_plan must appear in result');
    assert.ok('device_installment' in charges[0], 'device_installment must appear in result');
    assert.ok('total' in charges[0], 'total (amount_owed) must appear in result');
    assert.equal(charges[0].total, 45.50);
    assert.equal(charges[0].base_plan, 35);
    assert.equal(charges[0].device_installment, 10);
  });
});

describe('Dashboard — trendData', () => {
  test('each month entry includes a Total key summing all line amounts', () => {
    const db = createTestDb();
    const l1 = seedLine(db, { phone_number: '5551111111', display_name: 'Alice', payer_group: 'Ravi' });
    const l2 = seedLine(db, { phone_number: '5552222222', display_name: 'Bob',   payer_group: 'Kiran' });
    const bill = seedBill(db, { bill_month: '2024-02', total_amount: 90 });
    seedPayment(db, { bill_id: bill.id, line_id: l1.id, amount_owed: 45 });
    seedPayment(db, { bill_id: bill.id, line_id: l2.id, amount_owed: 45 });

    const lines = db.prepare('SELECT * FROM lines ORDER BY id').all();
    const bills = db.prepare('SELECT * FROM bills ORDER BY bill_month ASC').all();

    // Replicate trendData logic from dashboard.js
    const trendData = bills.map(b => {
      const entry = { month: b.bill_month };
      let monthTotal = 0;
      for (const line of lines) {
        const row = db.prepare(`
          SELECT COALESCE(p.amount_owed, 0) AS total
          FROM payments p WHERE p.bill_id = ? AND p.line_id = ?
        `).get(b.id, line.id);
        const amt = row ? Number(row.total.toFixed(2)) : 0;
        entry[line.display_name] = amt;
        monthTotal += amt;
      }
      entry['Total'] = Number(monthTotal.toFixed(2));
      return entry;
    });

    assert.equal(trendData.length, 1);
    assert.ok('Total' in trendData[0], 'Total key must be present in each trendData entry');
    assert.equal(trendData[0].Total, 90);
    assert.equal(trendData[0]['Alice'], 45);
    assert.equal(trendData[0]['Bob'], 45);
  });

  test('lines with no payment show 0 not undefined in trend', () => {
    const db = createTestDb();
    const l1 = seedLine(db, { phone_number: '5553333333', display_name: 'Charlie', payer_group: 'Bharath' });
    const l2 = seedLine(db, { phone_number: '5554444444', display_name: 'Dana',    payer_group: 'Meher' });
    const bill = seedBill(db, { bill_month: '2024-03', total_amount: 55 });
    seedPayment(db, { bill_id: bill.id, line_id: l1.id, amount_owed: 55 });
    // l2 has NO payment record this month

    const lines = db.prepare('SELECT * FROM lines ORDER BY id').all();
    const bills = db.prepare('SELECT * FROM bills ORDER BY bill_month ASC').all();

    const trendData = bills.map(b => {
      const entry = { month: b.bill_month };
      let monthTotal = 0;
      for (const line of lines) {
        const row = db.prepare(`
          SELECT COALESCE(p.amount_owed, 0) AS total
          FROM payments p WHERE p.bill_id = ? AND p.line_id = ?
        `).get(b.id, line.id);
        const amt = row ? Number(row.total.toFixed(2)) : 0;
        entry[line.display_name] = amt;
        monthTotal += amt;
      }
      entry['Total'] = Number(monthTotal.toFixed(2));
      return entry;
    });

    assert.equal(trendData[0]['Dana'], 0, 'Missing payment should show 0 not undefined');
    assert.equal(trendData[0].Total, 55);
  });
});

describe('Dashboard — lineAverages', () => {
  test('avg_owed and latest_owed are correct, sorted descending by avg', () => {
    const db = createTestDb();
    const l1 = seedLine(db, { phone_number: '5555555551', display_name: 'Evan', payer_group: 'Ravi' });
    const l2 = seedLine(db, { phone_number: '5555555552', display_name: 'Fay',  payer_group: 'Kiran' });

    const b1 = seedBill(db, { bill_month: '2024-01', total_amount: 100 });
    const b2 = seedBill(db, { bill_month: '2024-02', total_amount: 110 });

    // Evan: 30 + 50 → avg 40, latest (max month = 2024-02) = 50
    seedPayment(db, { bill_id: b1.id, line_id: l1.id, amount_owed: 30 });
    seedPayment(db, { bill_id: b2.id, line_id: l1.id, amount_owed: 50 });

    // Fay: 70 + 60 → avg 65, latest = 60
    seedPayment(db, { bill_id: b1.id, line_id: l2.id, amount_owed: 70 });
    seedPayment(db, { bill_id: b2.id, line_id: l2.id, amount_owed: 60 });

    const lines = db.prepare('SELECT * FROM lines ORDER BY id').all();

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
        avg_owed:    Number((r?.avg_owed        || 0).toFixed(2)),
        latest_owed: Number((latest?.amount_owed || 0).toFixed(2)),
      };
    }).sort((a, b) => b.avg_owed - a.avg_owed);

    assert.equal(lineAverages[0].display_name, 'Fay',   'Fay (avg 65) should rank first');
    assert.equal(lineAverages[0].avg_owed, 65.00);
    assert.equal(lineAverages[0].latest_owed, 60.00);
    assert.equal(lineAverages[1].display_name, 'Evan');
    assert.equal(lineAverages[1].avg_owed, 40.00);
    assert.equal(lineAverages[1].latest_owed, 50.00);
  });

  test('line with no payments shows avg_owed=0 and latest_owed=0', () => {
    const db = createTestDb();
    const line = seedLine(db, { phone_number: '5555555553', display_name: 'Ghost', payer_group: 'Sandeep' });

    const r = db.prepare('SELECT AVG(amount_owed) AS avg_owed FROM payments WHERE line_id = ?').get(line.id);
    const latest = db.prepare(`
      SELECT p.amount_owed FROM payments p
      JOIN bills b ON b.id = p.bill_id
      WHERE p.line_id = ?
      ORDER BY b.bill_month DESC LIMIT 1
    `).get(line.id);

    const avg_owed    = Number((r?.avg_owed        || 0).toFixed(2));
    const latest_owed = Number((latest?.amount_owed || 0).toFixed(2));

    assert.equal(avg_owed, 0);
    assert.equal(latest_owed, 0);
  });
});
