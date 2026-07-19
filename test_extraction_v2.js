/**
 * Test v2: Extract from service activity summary table + apply account adjustments as a column.
 * Run: node test_extraction_v2.js
 */
require('./backend/node_modules/dotenv').config({ path: __dirname + '/.env' });

const fs        = require('fs');
const pdfParse  = require('./backend/node_modules/pdf-parse');
const Anthropic = require('./backend/node_modules/@anthropic-ai/sdk');

const PDF_PATH = process.argv[2] || '/Users/praveenpudota/Downloads/ATTBill_4751_Apr2026.pdf';

// Ground truth for verification
const EXPECTED = {
  bill_month:   '2026-04',
  total_amount: 534.36,
  lines: {
    '2253419359': { name: 'MEHER TEJ CHETTU',      activity: -27.78, plan: 35.99, equipment: 36.12, add_ons: 0,     company_fees: 4.13, govt_taxes: 1.00,  line_total: 49.46,  acct_adj: 0,      final_owed: 49.46  },
    '2489741373': { name: 'BALAKIRAN NARISETTY',   activity: 0,      plan: 30.99, equipment: 36.12, add_ons: 0,     company_fees: 4.17, govt_taxes: 0.67,  line_total: 71.95,  acct_adj: -27.78, final_owed: 44.17  },
    '4174896419': { name: 'BHARATH KUMAR PUDOTA',  activity: 66.27,  plan: 35.99, equipment: 36.12, add_ons: 0,     company_fees: 32.35,govt_taxes: 10.78, line_total: 181.51, acct_adj: 0,      final_owed: 181.51 },
    '5165541955': { name: 'PRAVEEN PUDOTA',         activity: -35.56, plan: 35.99, equipment: 38.89, add_ons: 0,     company_fees: 4.13, govt_taxes: 1.00,  line_total: 44.45,  acct_adj: 0,      final_owed: 44.45  },
    '5714200423': { name: 'PRATHIMA NARISETTY',     activity: -35.56, plan: 35.99, equipment: 30.56, add_ons: 0,     company_fees: 4.13, govt_taxes: 1.00,  line_total: 36.12,  acct_adj: 0,      final_owed: 36.12  },
    '5715242704': { name: 'BINDU MADDINENI',        activity: -27.78, plan: 35.99, equipment: 30.56, add_ons: 0,     company_fees: 4.13, govt_taxes: 1.00,  line_total: 43.90,  acct_adj: 0,      final_owed: 43.90  },
    '5715289526': { name: 'CHAITANYA MALLAVARAPU', activity: -30.56, plan: 35.99, equipment: 33.89, add_ons: 0,     company_fees: 4.13, govt_taxes: 1.00,  line_total: 44.45,  acct_adj: 0,      final_owed: 44.45  },
    '5718886001': { name: 'SAAKSHARA KANYADARA',   activity: -65.56, plan: 35.99, equipment: 27.78, add_ons: 10.00, company_fees: 4.13, govt_taxes: 1.60,  line_total: 13.94,  acct_adj: -10.60, final_owed: 3.34   },
    '7324213173': { name: 'LAKSHMI BALAKA',         activity: -27.78, plan: 35.99, equipment: 27.78, add_ons: 0,     company_fees: 4.13, govt_taxes: 1.00,  line_total: 41.12,  acct_adj: 0,      final_owed: 41.12  },
    '7324215505': { name: 'RAVI KUMAR DUGGAPU',    activity: -23.06, plan: 35.99, equipment: 27.78, add_ons: 0,     company_fees: 4.13, govt_taxes: 1.00,  line_total: 45.84,  acct_adj: 0,      final_owed: 45.84  },
  },
};

async function main() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) { console.error('ANTHROPIC_API_KEY not set'); process.exit(1); }

  const buf     = fs.readFileSync(PDF_PATH);
  const pdfData = await pdfParse(buf);
  const text    = pdfData.text;

  const anthropic = new Anthropic({ apiKey });

  const lineSchema = {
    type: 'object',
    properties: {
      phone_number: { type: 'string',  description: '10-digit phone number, digits only' },
      display_name: { type: 'string',  description: 'Full name from the User column' },
      activity_since_last_bill: {
        type: 'number',
        description: 'Net amount from the "Activity since last bill" column. Negative = net credit (trade-in promos, upgrade credits), Positive = net charge (e.g. international calls). 0 if column is blank or shows only a dash.',
      },
      plan: {
        type: 'number',
        description: 'Amount from the Plan column — always a POSITIVE charge. This is the monthly plan fee already net of AutoPay and Signature discounts. IMPORTANT: in the extracted text this value sometimes appears prefixed with a stray "-" when the Activity column is blank; ignore that "-" and treat Plan as positive.',
      },
      equipment: { type: 'number', description: 'Amount from the Equipment column — always POSITIVE. Monthly device installment payment.' },
      add_ons:   { type: 'number', description: 'Amount from the Add-ons column — POSITIVE charge (e.g. Next Up feature). 0 if blank.' },
      company_fees: {
        type: 'number',
        description: 'Amount from the "Company fees & surcharges" column — always POSITIVE. IMPORTANT: in the extracted text this value sometimes appears prefixed with a stray "-" when the Add-ons column is blank; ignore that "-" and treat as positive.',
      },
      govt_taxes: { type: 'number', description: 'Amount from the "Government fees & taxes" column — always POSITIVE.' },
      line_total: { type: 'number', description: 'Amount from the Total column — read this directly, do NOT recalculate.' },
    },
    required: ['phone_number','display_name','activity_since_last_bill','plan','equipment','add_ons','company_fees','govt_taxes','line_total'],
  };

  const message = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 4096,
    tools: [{
      name: 'extract_bill',
      description: 'Extract AT&T bill data from the service activity table and account adjustments',
      input_schema: {
        type: 'object',
        properties: {
          bill_month:   { type: 'string', description: 'Billing period as YYYY-MM' },
          total_amount: { type: 'number', description: 'Total Due printed on the bill — read directly' },
          account_adjustments: {
            type: 'array',
            description: 'All items from the "Account activity → Adjustments" section. Each has a description, amount, and the phone number it references (shown next to the description in that section).',
            items: {
              type: 'object',
              properties: {
                description:  { type: 'string' },
                amount:       { type: 'number', description: 'Negative = credit, positive = charge' },
                phone_number: { type: 'string', description: '10-digit number this adjustment targets (digits only). Empty string if account-wide.' },
              },
              required: ['description','amount','phone_number'],
            },
          },
          lines: { type: 'array', items: lineSchema },
        },
        required: ['bill_month','total_amount','account_adjustments','lines'],
      },
    }],
    tool_choice: { type: 'tool', name: 'extract_bill' },
    messages: [{
      role: 'user',
      content: `Parse this AT&T bill using the exact steps below.

STEP 1 — Bill header
Read the Total Due and billing period (Issue Date gives the month).

STEP 2 — Account activity → Adjustments section (appears near the top of page 2)
This section lists credits and charges applied at the account level, BEFORE the Service activity table.
Each line has a description, phone number, date, and dollar amount.
Extract every item with its description, amount (negative=credit, positive=charge), and the 10-digit phone number it references.

STEP 3 — Service activity table (page 2)
Find the "Monthly charges" table with columns:
  Number | User | Page | Activity since last bill | Plan | Equipment | Add-ons | Company fees & surcharges | Government fees & taxes | Total

Extract one row per phone line. Skip the header and the Total summary row.
Exclude the Page column.

⚠️  PDF extraction artifact: when a cell in this table is empty (no value), the PDF may render it as a lone dash "-" that gets concatenated onto the next cell's dollar amount.
- If Activity since last bill is empty, Plan may appear as "-$XX.XX" — the Plan value is POSITIVE, ignore the leading "-".
- If Add-ons is empty, Company fees may appear as "-$XX.XX" — Company fees is always POSITIVE, ignore the leading "-".
Use the column meanings to determine the correct sign:
  • Activity since last bill: negative = credit (e.g. trade-in promo), positive = charge (e.g. international calls)
  • Plan, Equipment, Company fees, Govt taxes: always POSITIVE charges
  • Add-ons: POSITIVE charge (e.g. Next Up feature), 0 if blank

For line_total: read the Total column directly — do NOT recalculate.

STEP 4 — Verify
sum(line_total values) + sum(account_adjustments.amount) should equal total_amount.

AT&T Bill text:
${text.substring(0, 20000)}`,
    }],
  });

  const toolUse = message.content.find(b => b.type === 'tool_use');
  if (!toolUse) {
    console.error('No tool_use block. Content:', JSON.stringify(message.content).substring(0, 500));
    process.exit(1);
  }
  const parsed = toolUse.input;

  // Build adjustment map by phone number
  const adjByPhone = {};
  for (const adj of (parsed.account_adjustments || [])) {
    const ph = (adj.phone_number || '').replace(/\D/g, '');
    if (ph) adjByPhone[ph] = (adjByPhone[ph] || 0) + (Number(adj.amount) || 0);
  }

  // Add account_adjustment and final_owed to each line
  for (const l of parsed.lines) {
    l.account_adjustment = adjByPhone[l.phone_number] || 0;
    l.final_owed = Math.round(((l.line_total || 0) + l.account_adjustment) * 100) / 100;
  }

  // ── Print results ──────────────────────────────────────────────────────────
  console.log('='.repeat(80));
  console.log('EXTRACTION RESULTS — V2 (service activity table + account adjustments column)');
  console.log('='.repeat(80));
  console.log(`bill_month:   ${parsed.bill_month}   exp:${EXPECTED.bill_month}  ${parsed.bill_month === EXPECTED.bill_month ? '✓' : '✗'}`);
  console.log(`total_amount: $${parsed.total_amount}  exp:$${EXPECTED.total_amount}  ${parsed.total_amount === EXPECTED.total_amount ? '✓' : '✗'}`);
  console.log('');

  console.log('Account adjustments:');
  for (const a of (parsed.account_adjustments || [])) {
    console.log(`  ${a.description.padEnd(48)} ${String(a.amount).padStart(8)}  → phone: ${a.phone_number || '(account-wide)'}`);
  }
  console.log('');

  // Table header
  const H = ['Phone'.padEnd(12), 'Name'.padEnd(26), 'Activity'.padStart(10), 'Plan'.padStart(7), 'Equip'.padStart(7),
             'Add-ons'.padStart(8), 'Co.Fees'.padStart(8), 'GovTax'.padStart(7), 'LineTotal'.padStart(10),
             'AcctAdj'.padStart(9), 'FinalOwed'.padStart(10), 'Check'];
  console.log(H.join(' '));
  console.log('-'.repeat(130));

  let sumLineTotal = 0, sumFinalOwed = 0;
  let allOk = true;

  for (const l of parsed.lines) {
    const exp = EXPECTED.lines[l.phone_number];
    const checks = [];
    if (exp) {
      const chk = (got, want, label) => {
        const ok = Math.abs(got - want) < 0.02;
        if (!ok) { checks.push(`${label}:exp${want}`); allOk = false; }
        return ok ? '' : `✗${label}`;
      };
      chk(l.activity_since_last_bill, exp.activity,     'act');
      chk(l.plan,         exp.plan,         'plan');
      chk(l.equipment,    exp.equipment,    'equip');
      chk(l.add_ons,      exp.add_ons,      'addons');
      chk(l.company_fees, exp.company_fees, 'fees');
      chk(l.govt_taxes,   exp.govt_taxes,   'tax');
      chk(l.line_total,   exp.line_total,   'total');
      chk(l.account_adjustment, exp.acct_adj, 'adj');
      chk(l.final_owed,   exp.final_owed,   'owed');
    }
    const status = checks.length === 0 ? '✓' : checks.join(',');
    sumLineTotal  += l.line_total || 0;
    sumFinalOwed  += l.final_owed || 0;
    const row = [
      l.phone_number.padEnd(12),
      (l.display_name || '').substring(0, 25).padEnd(26),
      String(l.activity_since_last_bill ?? 0).padStart(10),
      String(l.plan ?? 0).padStart(7),
      String(l.equipment ?? 0).padStart(7),
      String(l.add_ons ?? 0).padStart(8),
      String(l.company_fees ?? 0).padStart(8),
      String(l.govt_taxes ?? 0).padStart(7),
      ('$' + (l.line_total || 0).toFixed(2)).padStart(10),
      (l.account_adjustment !== 0 ? '$' + l.account_adjustment.toFixed(2) : '').padStart(9),
      ('$' + (l.final_owed || 0).toFixed(2)).padStart(10),
      status,
    ];
    console.log(row.join(' '));
  }

  console.log('-'.repeat(130));
  const adjTotal = (parsed.account_adjustments || []).reduce((s, a) => s + (Number(a.amount) || 0), 0);
  console.log(`\nSum of line_total: $${sumLineTotal.toFixed(2)}  (expected: $${572.74})`);
  console.log(`Sum of adjustments: $${adjTotal.toFixed(2)}  (expected: $${-38.38})`);
  console.log(`Sum + adj = $${(sumLineTotal + adjTotal).toFixed(2)}  (expected total_amount: $${EXPECTED.total_amount})  ${Math.abs(sumLineTotal + adjTotal - EXPECTED.total_amount) < 0.02 ? '✓' : '✗'}`);
  console.log(`\nAll checks passed: ${allOk ? '✓ YES' : '✗ NO — see per-line status above'}`);
}

main().catch(err => { console.error(err); process.exit(1); });
