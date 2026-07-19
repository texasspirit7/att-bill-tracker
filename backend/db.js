const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const { DATA_DIR } = require('./lib/dataDir');

const db = new DatabaseSync(path.join(DATA_DIR, 'att_bills.db'));

db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    phone_number TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL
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
    FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE,
    FOREIGN KEY (line_id) REFERENCES lines(id) ON DELETE CASCADE
  );
`);

db.exec(`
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
`);

// Migrations for existing databases
try { db.exec('ALTER TABLE line_charges ADD COLUMN discounts REAL DEFAULT 0'); } catch {}
try { db.exec('ALTER TABLE line_charges ADD COLUMN tradein_promo REAL DEFAULT 0'); } catch {}
try { db.exec('ALTER TABLE lines ADD COLUMN payer_group TEXT'); } catch {}
// v2 extraction columns (service activity table format)
try { db.exec('ALTER TABLE line_charges ADD COLUMN activity_since_last_bill REAL DEFAULT 0'); } catch {}
try { db.exec('ALTER TABLE line_charges ADD COLUMN add_ons REAL DEFAULT 0'); } catch {}
try { db.exec('ALTER TABLE line_charges ADD COLUMN company_fees REAL DEFAULT 0'); } catch {}
try { db.exec('ALTER TABLE line_charges ADD COLUMN govt_taxes REAL DEFAULT 0'); } catch {}
// opening balance — pre-existing amount owed before the first tracked bill
try { db.exec('ALTER TABLE lines ADD COLUMN opening_balance REAL DEFAULT 0'); } catch {}
// free-text notes per line (contact info, payment preferences, etc.)
try { db.exec('ALTER TABLE lines ADD COLUMN notes TEXT DEFAULT NULL'); } catch {}

// Payer group configuration (auto-pay toggle, etc.)
db.exec(`
  CREATE TABLE IF NOT EXISTS payer_groups (
    name     TEXT PRIMARY KEY,
    auto_pay INTEGER NOT NULL DEFAULT 0
  );
`);
// Seed default groups; Praveen starts with auto_pay=1 (preserves existing behaviour)
try {
  db.exec(`
    INSERT OR IGNORE INTO payer_groups (name, auto_pay) VALUES ('Ravi',    0);
    INSERT OR IGNORE INTO payer_groups (name, auto_pay) VALUES ('Praveen', 1);
    INSERT OR IGNORE INTO payer_groups (name, auto_pay) VALUES ('Kiran',   0);
    INSERT OR IGNORE INTO payer_groups (name, auto_pay) VALUES ('Bharath', 0);
    INSERT OR IGNORE INTO payer_groups (name, auto_pay) VALUES ('Meher',   0);
    INSERT OR IGNORE INTO payer_groups (name, auto_pay) VALUES ('Sandeep', 0);
  `);
} catch {}

// Performance indexes
try { db.exec('CREATE INDEX IF NOT EXISTS idx_lc_bill ON line_charges(bill_id)'); } catch {}
try { db.exec('CREATE INDEX IF NOT EXISTS idx_lc_line ON line_charges(line_id)'); } catch {}
try { db.exec('CREATE INDEX IF NOT EXISTS idx_pay_bill ON payments(bill_id)'); } catch {}
try { db.exec('CREATE INDEX IF NOT EXISTS idx_pay_line ON payments(line_id)'); } catch {}

// User access management (used when ENABLE_AUTH=true)
db.exec(`
  CREATE TABLE IF NOT EXISTS authorized_users (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    email       TEXT UNIQUE NOT NULL,
    name        TEXT,
    picture     TEXT,
    role        TEXT NOT NULL DEFAULT 'viewer',
    status      TEXT NOT NULL DEFAULT 'pending',
    added_at    TEXT DEFAULT (datetime('now')),
    approved_at TEXT,
    approved_by TEXT
  );
`);

module.exports = db;
