'use strict';
/**
 * testDb.js — in-memory SQLite factory for regression tests.
 * Uses node:sqlite (Node 22+) — no extra dependencies.
 * Schema mirrors db.js exactly so tests catch schema drift.
 */
const { DatabaseSync } = require('node:sqlite');

function createTestDb() {
  const db = new DatabaseSync(':memory:');

  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phone_number TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      payer_group TEXT,
      opening_balance REAL DEFAULT 0,
      notes TEXT DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS bills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bill_month TEXT NOT NULL UNIQUE,
      total_amount REAL,
      uploaded_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS line_charges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bill_id INTEGER NOT NULL,
      line_id INTEGER NOT NULL,
      base_plan REAL DEFAULT 0,
      overages REAL DEFAULT 0,
      device_installment REAL DEFAULT 0,
      taxes_fees REAL DEFAULT 0,
      discounts REAL DEFAULT 0,
      tradein_promo REAL DEFAULT 0,
      activity_since_last_bill REAL DEFAULT 0,
      add_ons REAL DEFAULT 0,
      company_fees REAL DEFAULT 0,
      govt_taxes REAL DEFAULT 0,
      FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE,
      FOREIGN KEY (line_id) REFERENCES lines(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bill_id INTEGER NOT NULL,
      line_id INTEGER NOT NULL,
      amount_owed REAL NOT NULL DEFAULT 0,
      amount_paid REAL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'unpaid',
      paid_at TEXT,
      notes TEXT,
      FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE,
      FOREIGN KEY (line_id) REFERENCES lines(id) ON DELETE CASCADE,
      UNIQUE(bill_id, line_id)
    );

    CREATE TABLE IF NOT EXISTS payer_groups (
      name     TEXT PRIMARY KEY,
      auto_pay INTEGER NOT NULL DEFAULT 0
    );
  `);

  // Seed payer_groups matching production defaults (Praveen = auto-pay)
  const groups = [
    ['Ravi', 0], ['Praveen', 1], ['Kiran', 0],
    ['Bharath', 0], ['Meher', 0], ['Sandeep', 0],
  ];
  for (const [name, auto_pay] of groups) {
    db.prepare('INSERT OR IGNORE INTO payer_groups (name, auto_pay) VALUES (?, ?)').run(name, auto_pay);
  }

  return db;
}

function seedLine(db, { phone_number, display_name, payer_group = null, opening_balance = 0 }) {
  db.prepare(
    'INSERT INTO lines (phone_number, display_name, payer_group, opening_balance) VALUES (?, ?, ?, ?)'
  ).run(phone_number, display_name, payer_group, opening_balance);
  return db.prepare('SELECT * FROM lines WHERE phone_number = ?').get(phone_number);
}

function seedBill(db, { bill_month, total_amount }) {
  const r = db.prepare('INSERT INTO bills (bill_month, total_amount) VALUES (?, ?)').run(bill_month, total_amount);
  return db.prepare('SELECT * FROM bills WHERE id = ?').get(r.lastInsertRowid);
}

function seedLineCharge(db, {
  bill_id, line_id,
  base_plan = 0, device_installment = 0,
  activity_since_last_bill = 0, add_ons = 0,
  company_fees = 0, govt_taxes = 0,
}) {
  db.prepare(`
    INSERT INTO line_charges
      (bill_id, line_id, base_plan, device_installment, activity_since_last_bill, add_ons, company_fees, govt_taxes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(bill_id, line_id, base_plan, device_installment, activity_since_last_bill, add_ons, company_fees, govt_taxes);
}

function seedPayment(db, { bill_id, line_id, amount_owed, status = 'unpaid', amount_paid = 0 }) {
  db.prepare(
    'INSERT INTO payments (bill_id, line_id, amount_owed, amount_paid, status) VALUES (?, ?, ?, ?, ?)'
  ).run(bill_id, line_id, amount_owed, amount_paid, status);
}

module.exports = { createTestDb, seedLine, seedBill, seedLineCharge, seedPayment };
