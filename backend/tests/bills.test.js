'use strict';
/**
 * bills.test.js
 *
 * Regression tests for POST /bills/save payment upsert logic.
 *
 * BUG-R2 (implemented 2026-06): Praveen's lines must be auto-marked paid on
 * first insert. No one else in the group owes Praveen anything.
 *
 * BUG-R3: Re-saving a bill (existing payment record) must only update
 * amount_owed — never change status, amount_paid, or paid_at.
 */
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { createTestDb, seedLine, seedBill } = require('./helpers/testDb');

/**
 * Replicate the exact upsert block from backend/routes/bills.js POST /save.
 * Uses the payer_groups table (DB-driven) so test stays in sync with production.
 */
function upsertPayment(db, { bill_id, line_id, payer_group, amount_owed }) {
  const existing = db.prepare(
    'SELECT id FROM payments WHERE bill_id = ? AND line_id = ?'
  ).get(bill_id, line_id);

  if (existing) {
    db.prepare('UPDATE payments SET amount_owed = ? WHERE id = ?')
      .run(amount_owed, existing.id);
  } else {
    const pg = db.prepare('SELECT auto_pay FROM payer_groups WHERE name = ?').get(payer_group || '');
    if (pg?.auto_pay) {
      db.prepare(
        'INSERT INTO payments (bill_id, line_id, amount_owed, amount_paid, status, paid_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(bill_id, line_id, amount_owed, amount_owed, 'paid', new Date().toISOString());
    } else {
      db.prepare('INSERT INTO payments (bill_id, line_id, amount_owed) VALUES (?, ?, ?)')
        .run(bill_id, line_id, amount_owed);
    }
  }
}

describe('bills.js — Praveen auto-pay (BUG-R2)', () => {
  test('new payment for Praveen line is inserted as paid', () => {
    const db = createTestDb();
    const line = seedLine(db, { phone_number: '9990001111', display_name: 'PRAVEEN PUDOTA', payer_group: 'Praveen' });
    const bill = seedBill(db, { bill_month: '2024-03', total_amount: 50 });

    upsertPayment(db, { bill_id: bill.id, line_id: line.id, payer_group: line.payer_group, amount_owed: 50 });

    const payment = db.prepare('SELECT * FROM payments WHERE bill_id = ? AND line_id = ?').get(bill.id, line.id);
    assert.equal(payment.status, 'paid',  'Praveen payment must be auto-paid on insert');
    assert.equal(payment.amount_paid, 50, 'amount_paid must equal amount_owed');
    assert.ok(payment.paid_at,            'paid_at must be set');
  });

  test('new payment for Bindu (Praveen group) is also auto-paid', () => {
    const db = createTestDb();
    const line = seedLine(db, { phone_number: '9990002222', display_name: 'BINDU MADDINENI', payer_group: 'Praveen' });
    const bill = seedBill(db, { bill_month: '2024-03', total_amount: 42 });

    upsertPayment(db, { bill_id: bill.id, line_id: line.id, payer_group: line.payer_group, amount_owed: 42 });

    const payment = db.prepare('SELECT * FROM payments WHERE bill_id = ? AND line_id = ?').get(bill.id, line.id);
    assert.equal(payment.status, 'paid');
    assert.equal(payment.amount_paid, 42);
  });

  test('new payment for Ravi group line is inserted as unpaid', () => {
    const db = createTestDb();
    const line = seedLine(db, { phone_number: '9990003333', display_name: 'RAVI KUMAR', payer_group: 'Ravi' });
    const bill = seedBill(db, { bill_month: '2024-03', total_amount: 60 });

    upsertPayment(db, { bill_id: bill.id, line_id: line.id, payer_group: line.payer_group, amount_owed: 60 });

    const payment = db.prepare('SELECT * FROM payments WHERE bill_id = ? AND line_id = ?').get(bill.id, line.id);
    assert.equal(payment.status, 'unpaid', 'Non-Praveen payment must be unpaid by default');
    assert.equal(payment.amount_paid, 0);
    assert.equal(payment.paid_at, null);
  });

  test('new payment for Kiran group line is inserted as unpaid', () => {
    const db = createTestDb();
    const line = seedLine(db, { phone_number: '9990004444', display_name: 'BALAKIRAN', payer_group: 'Kiran' });
    const bill = seedBill(db, { bill_month: '2024-04', total_amount: 55 });

    upsertPayment(db, { bill_id: bill.id, line_id: line.id, payer_group: line.payer_group, amount_owed: 55 });

    const payment = db.prepare('SELECT * FROM payments WHERE bill_id = ? AND line_id = ?').get(bill.id, line.id);
    assert.equal(payment.status, 'unpaid');
    assert.equal(payment.amount_paid, 0);
    assert.equal(payment.paid_at, null);
  });
});

describe('bills.js — re-save preserves payment status (BUG-R3)', () => {
  test('re-saving a paid bill updates amount_owed but keeps status=paid', () => {
    const db = createTestDb();
    const line = seedLine(db, { phone_number: '9990005555', display_name: 'KIRAN', payer_group: 'Kiran' });
    const bill = seedBill(db, { bill_month: '2024-05', total_amount: 65 });

    // First save — unpaid
    upsertPayment(db, { bill_id: bill.id, line_id: line.id, payer_group: line.payer_group, amount_owed: 65 });

    // User manually marks as paid
    db.prepare('UPDATE payments SET status = ?, amount_paid = ?, paid_at = ? WHERE bill_id = ? AND line_id = ?')
      .run('paid', 65, new Date().toISOString(), bill.id, line.id);

    // Re-save with updated amount (e.g. bill correction)
    upsertPayment(db, { bill_id: bill.id, line_id: line.id, payer_group: line.payer_group, amount_owed: 70 });

    const payment = db.prepare('SELECT * FROM payments WHERE bill_id = ? AND line_id = ?').get(bill.id, line.id);
    assert.equal(payment.status, 'paid',   'Re-save must NOT reset a paid status to unpaid');
    assert.equal(payment.amount_owed, 70,  'amount_owed must be updated to the new value');
    assert.equal(payment.amount_paid, 65,  'amount_paid must NOT be changed by re-save');
  });

  test('re-saving an unpaid bill updates amount_owed, leaves status=unpaid', () => {
    const db = createTestDb();
    const line = seedLine(db, { phone_number: '9990006666', display_name: 'MEHER', payer_group: 'Meher' });
    const bill = seedBill(db, { bill_month: '2024-05', total_amount: 48 });

    upsertPayment(db, { bill_id: bill.id, line_id: line.id, payer_group: line.payer_group, amount_owed: 48 });
    upsertPayment(db, { bill_id: bill.id, line_id: line.id, payer_group: line.payer_group, amount_owed: 52 });

    const payment = db.prepare('SELECT * FROM payments WHERE bill_id = ? AND line_id = ?').get(bill.id, line.id);
    assert.equal(payment.status, 'unpaid');
    assert.equal(payment.amount_owed, 52);
  });

  test('re-saving a Praveen bill does NOT re-trigger the auto-pay insert path', () => {
    const db = createTestDb();
    const line = seedLine(db, { phone_number: '9990007777', display_name: 'PRAVEEN PUDOTA', payer_group: 'Praveen' });
    const bill = seedBill(db, { bill_month: '2024-06', total_amount: 45 });

    // First save → auto-paid at 45
    upsertPayment(db, { bill_id: bill.id, line_id: line.id, payer_group: line.payer_group, amount_owed: 45 });

    const after1st = db.prepare('SELECT * FROM payments WHERE bill_id = ? AND line_id = ?').get(bill.id, line.id);
    assert.equal(after1st.status, 'paid');
    assert.equal(after1st.amount_paid, 45);

    // Re-save with corrected amount
    upsertPayment(db, { bill_id: bill.id, line_id: line.id, payer_group: line.payer_group, amount_owed: 47 });

    const after2nd = db.prepare('SELECT * FROM payments WHERE bill_id = ? AND line_id = ?').get(bill.id, line.id);
    assert.equal(after2nd.status, 'paid',  'Still paid after re-save');
    assert.equal(after2nd.amount_owed, 47, 'amount_owed updated');
    assert.equal(after2nd.amount_paid, 45, 'amount_paid unchanged (UPDATE path, not INSERT)');
  });
});
