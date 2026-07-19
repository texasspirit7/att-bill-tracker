const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const Anthropic = require('@anthropic-ai/sdk');
const db = require('../db');
const { DATA_DIR } = require('../lib/dataDir');

const uploadsDir = path.join(DATA_DIR, 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

const upload = multer({
  dest: uploadsDir,
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB max
});

// Handle multer file-size error cleanly
function uploadSingle(req, res, next) {
  upload.single('pdf')(req, res, err => {
    if (err?.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'File too large. Maximum size is 15 MB.' });
    }
    if (err) return next(err);
    next();
  });
}

router.get('/', (req, res) => {
  const bills = db.prepare('SELECT * FROM bills ORDER BY bill_month DESC').all();
  res.json(bills);
});

// Return charges + payment status for a single saved bill month
router.get('/:month', (req, res) => {
  const bill = db.prepare('SELECT * FROM bills WHERE bill_month = ?').get(req.params.month);
  if (!bill) return res.status(404).json({ error: 'Bill not found' });

  const charges = db.prepare(`
    SELECT l.phone_number, l.display_name, l.payer_group,
           lc.activity_since_last_bill,
           lc.base_plan        AS plan,
           lc.device_installment AS equipment,
           lc.add_ons, lc.company_fees, lc.govt_taxes,
           COALESCE(p.amount_owed, 0)  AS amount_owed,
           COALESCE(p.amount_paid, 0)  AS amount_paid,
           COALESCE(p.status, 'unpaid') AS status,
           p.paid_at
    FROM line_charges lc
    JOIN  lines    l ON l.id  = lc.line_id
    LEFT JOIN payments p ON p.bill_id = lc.bill_id AND p.line_id = lc.line_id
    WHERE lc.bill_id = ?
    ORDER BY l.id
  `).all(bill.id);

  res.json({ bill, charges });
});

router.post('/upload', uploadSingle, async (req, res) => {
  const filePath = req.file?.path;
  try {
    if (!process.env.ANTHROPIC_API_KEY) {
      return res.status(500).json({ error: 'ANTHROPIC_API_KEY is not set. Create a .env file with your key.' });
    }
    if (!filePath) {
      return res.status(400).json({ error: 'No PDF file uploaded.' });
    }

    const pdfParse = require('pdf-parse');
    const dataBuffer = fs.readFileSync(filePath);
    const pdfData = await pdfParse(dataBuffer);
    const text = pdfData.text;

    const lines = db.prepare('SELECT * FROM lines').all();
    if (lines.length === 0) {
      return res.status(400).json({ error: 'No lines configured. Go to Setup Lines first.' });
    }

    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

    const lineSchema = {
      type: 'object',
      properties: {
        phone_number:             { type: 'string', description: '10-digit phone number, digits only' },
        display_name:             { type: 'string', description: 'Full name from the User column' },
        activity_since_last_bill: {
          type: 'number',
          description: 'Net amount from the "Activity since last bill" column. Negative = net credit (trade-in promos, upgrade credits). Positive = net charge (e.g. international calls). 0 if blank.',
        },
        plan: {
          type: 'number',
          description: 'Amount from the Plan column — always POSITIVE. Monthly plan fee already net of AutoPay and Signature discounts. NOTE: when Activity column is blank the extracted text may show a stray "-" before this value; ignore it and treat Plan as positive.',
        },
        equipment:    { type: 'number', description: 'Amount from Equipment column — always POSITIVE. Monthly device installment.' },
        add_ons:      { type: 'number', description: 'Amount from Add-ons column — POSITIVE charge (e.g. Next Up feature). 0 if blank.' },
        company_fees: {
          type: 'number',
          description: 'Amount from "Company fees & surcharges" column — always POSITIVE. NOTE: when Add-ons column is blank the extracted text may show a stray "-" before this value; ignore it and treat as positive.',
        },
        govt_taxes:   { type: 'number', description: 'Amount from "Government fees & taxes" column — always POSITIVE.' },
        line_total:   { type: 'number', description: 'Amount from the Total column — read directly, do NOT recalculate.' },
      },
      required: ['phone_number','display_name','activity_since_last_bill','plan','equipment','add_ons','company_fees','govt_taxes','line_total'],
    };

    // 60-second timeout on Claude
    const claudePromise = anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 4096,
      tools: [{
        name: 'extract_bill',
        description: 'Extract AT&T bill data from the service activity summary table plus account-level adjustments',
        input_schema: {
          type: 'object',
          properties: {
            bill_month:          { type: 'string', description: 'Billing period as YYYY-MM (from Issue Date)' },
            total_amount:        { type: 'number', description: 'Total Due printed on the bill — read directly, do NOT calculate' },
            account_adjustments: {
              type: 'array',
              description: 'Every item in the "Account activity → Adjustments" section. Each has a description, amount, and the 10-digit phone number it references.',
              items: {
                type: 'object',
                properties: {
                  description:  { type: 'string' },
                  amount:       { type: 'number', description: 'Negative = credit, positive = charge' },
                  phone_number: { type: 'string', description: '10-digit number this targets (digits only). Empty string if account-wide.' },
                },
                required: ['description','amount','phone_number'],
              },
            },
            lines: { type: 'array', items: lineSchema, description: 'One row per phone line from the service activity table' },
          },
          required: ['bill_month','total_amount','account_adjustments','lines'],
        },
      }],
      tool_choice: { type: 'tool', name: 'extract_bill' },
      messages: [{
        role: 'user',
        content: `Parse this AT&T bill using the exact steps below.

STEP 1 — Bill header
Read the Total Due and Issue Date (use Issue Date month as YYYY-MM).

STEP 2 — "Account activity → Adjustments" section (appears near top of page 2, BEFORE the service activity table)
Extract every adjustment item. Each line shows: description, phone number, date, amount.
Record: description, amount (negative=credit, positive=charge), and the 10-digit phone number referenced.

STEP 3 — Service activity "Monthly charges" table (page 2)
Columns: Number | User | Page | Activity since last bill | Plan | Equipment | Add-ons | Company fees & surcharges | Government fees & taxes | Total

Extract one row per phone line. Exclude the Page column and the Total summary row.

⚠️  PDF text-extraction artifact: empty table cells may render as a lone "-" that gets merged with the next column's value.
  • If "Activity since last bill" is blank → Plan may appear as "-$XX.XX" — Plan is always POSITIVE, drop the leading "-".
  • If "Add-ons" is blank → Company fees may appear as "-$XX.XX" — Company fees is always POSITIVE, drop the leading "-".
Sign rules:
  • activity_since_last_bill: NEGATIVE = credit (trade-in, upgrade promo), POSITIVE = charge (international calls)
  • plan, equipment, company_fees, govt_taxes: always POSITIVE charges
  • add_ons: POSITIVE charge (e.g. Next Up feature), 0 if blank
  • line_total: read the Total column directly — do NOT recalculate

STEP 4 — Verify: sum(line_total) + sum(account_adjustments.amount) should equal total_amount.

AT&T Bill text:
${text.substring(0, 20000)}`,
      }],
    });

    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Bill parsing timed out after 60 seconds. Please try again.')), 60_000)
    );

    const message = await Promise.race([claudePromise, timeoutPromise]);

    const toolUse = message.content.find(b => b.type === 'tool_use');
    if (!toolUse) {
      const rawText = message.content.map(b => b.text || '').join('').substring(0, 500);
      console.error('No tool_use block. Content:', JSON.stringify(message.content).substring(0, 500));
      return res.status(500).json({
        error: 'Could not parse AI response. Please try uploading the bill again.',
        raw: rawText,
      });
    }
    const parsed = toolUse.input;

    // Fill in any lines Claude missed — flagged so Review can warn the user
    const pdfLineCount = parsed.lines.length; // lines actually on the bill, before auto-fill
    const parsedPhones = new Set(parsed.lines.map(l => l.phone_number));
    for (const line of lines) {
      if (!parsedPhones.has(line.phone_number)) {
        parsed.lines.push({
          phone_number: line.phone_number,
          display_name: line.display_name,
          activity_since_last_bill: 0, plan: 0, equipment: 0,
          add_ons: 0, company_fees: 0, govt_taxes: 0,
          line_total: 0, final_owed: 0, account_adjustment: 0,
          _auto_filled: true, // Review page shows a warning for these
        });
      }
    }

    // Build per-phone adjustment map
    const adjByPhone = {};
    const acctWide   = [];
    for (const adj of (parsed.account_adjustments || [])) {
      const ph = (adj.phone_number || '').replace(/\D/g, '');
      if (ph) adjByPhone[ph] = (adjByPhone[ph] || 0) + (Number(adj.amount) || 0);
      else acctWide.push(adj);
    }
    // Account-wide adjustments are split only across lines actually on the bill,
    // not auto-filled $0 placeholders
    const acctWidePerLine = acctWide.length > 0 && pdfLineCount > 0
      ? acctWide.reduce((s, a) => s + (Number(a.amount) || 0), 0) / pdfLineCount
      : 0;

    for (const l of parsed.lines) {
      const wideShare = l._auto_filled ? 0 : acctWidePerLine;
      l.account_adjustment = Math.round(
        ((adjByPhone[l.phone_number] || 0) + wideShare) * 100
      ) / 100;
      l.final_owed = Math.round(((l.line_total || 0) + l.account_adjustment) * 100) / 100;
      const dbLine = lines.find(dl => dl.phone_number === l.phone_number);
      if (dbLine) l.display_name = dbLine.display_name;
    }

    if (Object.keys(adjByPhone).length > 0 || acctWide.length > 0) {
      console.log('Adjustments — line-specific:', JSON.stringify(adjByPhone),
        '| account-wide per-line:', acctWidePerLine.toFixed(2));
    }

    res.json(parsed);
  } catch (err) {
    console.error('Upload error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
});

router.post('/save', (req, res) => {
  const { bill_month, total_amount, lines, force } = req.body;
  if (!bill_month || !lines) {
    return res.status(400).json({ error: 'bill_month and lines are required' });
  }
  try {
    // Duplicate detection — return 409 unless caller explicitly passes force=true
    const existing = db.prepare('SELECT id, uploaded_at FROM bills WHERE bill_month = ?').get(bill_month);
    if (existing && !force) {
      const [y, m] = bill_month.split('-');
      const label = new Date(y, m - 1).toLocaleString('default', { month: 'long', year: 'numeric' });
      return res.status(409).json({
        error: `A bill for ${label} is already saved.`,
        bill_month,
        uploaded_at: existing.uploaded_at,
      });
    }

    db.exec('BEGIN');
    let billId;
    try {
      if (existing) {
        db.prepare('DELETE FROM line_charges WHERE bill_id = ?').run(existing.id);
        db.prepare('UPDATE bills SET total_amount = ? WHERE id = ?').run(total_amount, existing.id);
        billId = existing.id;
      } else {
        billId = db.prepare('INSERT INTO bills (bill_month, total_amount) VALUES (?, ?)').run(bill_month, total_amount).lastInsertRowid;
      }

      for (const charge of lines) {
        const line = db.prepare('SELECT id FROM lines WHERE phone_number = ?').get(charge.phone_number);
        if (!line) continue;

        const act   = Number(charge.activity_since_last_bill) || 0;
        const plan  = Number(charge.plan)         || 0;
        const equip = Number(charge.equipment)    || 0;
        const addOn = Number(charge.add_ons)      || 0;
        const coFee = Number(charge.company_fees) || 0;
        const govTx = Number(charge.govt_taxes)   || 0;

        db.prepare(`
          INSERT INTO line_charges
            (bill_id, line_id,
             activity_since_last_bill, add_ons, company_fees, govt_taxes,
             base_plan, overages, device_installment, taxes_fees, discounts, tradein_promo)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          billId, line.id,
          act, addOn, coFee, govTx,
          plan,
          Math.max(0, act) + addOn,
          equip,
          coFee + govTx,
          0,
          Math.abs(Math.min(0, act))
        );
      }

      // Upsert payments — check payer_groups table for auto-pay setting
      for (const charge of lines) {
        const line = db.prepare('SELECT id, payer_group FROM lines WHERE phone_number = ?').get(charge.phone_number);
        if (!line) continue;

        const amountOwed = charge.final_owed !== undefined
          ? Number(charge.final_owed)
          : Number(charge.line_total) || 0;

        const existingPay = db.prepare('SELECT id FROM payments WHERE bill_id = ? AND line_id = ?').get(billId, line.id);
        if (existingPay) {
          // Re-save: only update owed amount, preserve paid status
          db.prepare('UPDATE payments SET amount_owed = ? WHERE id = ?').run(amountOwed, existingPay.id);
        } else {
          // New payment record — check auto-pay setting for this payer group
          const pg = db.prepare('SELECT auto_pay FROM payer_groups WHERE name = ?').get(line.payer_group || '');
          if (pg?.auto_pay) {
            db.prepare(
              'INSERT INTO payments (bill_id, line_id, amount_owed, amount_paid, status, paid_at) VALUES (?, ?, ?, ?, ?, ?)'
            ).run(billId, line.id, amountOwed, amountOwed, 'paid', new Date().toISOString());
          } else {
            db.prepare('INSERT INTO payments (bill_id, line_id, amount_owed) VALUES (?, ?, ?)').run(billId, line.id, amountOwed);
          }
        }
      }

      // Remove stale payment rows for lines no longer on this bill (after an overwrite)
      const chargedIds = db.prepare('SELECT line_id FROM line_charges WHERE bill_id = ?').all(billId).map(r => r.line_id);
      if (chargedIds.length > 0) {
        const placeholders = chargedIds.map(() => '?').join(',');
        db.prepare(`DELETE FROM payments WHERE bill_id = ? AND line_id NOT IN (${placeholders})`).run(billId, ...chargedIds);
      }

      db.exec('COMMIT');
    } catch (inner) {
      db.exec('ROLLBACK');
      throw inner;
    }
    res.json({ success: true, bill_id: billId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
