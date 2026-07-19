/**
 * Standalone test script for AT&T bill extraction.
 * Run from ATT-Bill-Tracker/backend directory:
 *   node ../test_extraction.js /path/to/bill.pdf
 *
 * Known issues with ORIGINAL prompt:
 * 1. Account-level adjustments are LINE-SPECIFIC (reference a phone number) but the
 *    original code distributes them equally across all lines — produces wrong amounts.
 * 2. Text truncated to 15000 chars but some bills exceed that.
 */

require('./backend/node_modules/dotenv').config({ path: __dirname + '/.env' });

const fs      = require('fs');
const path    = require('path');
const pdfParse  = require('./backend/node_modules/pdf-parse');
const Anthropic = require('./backend/node_modules/@anthropic-ai/sdk');

const PDF_PATH = process.argv[2] || '/Users/praveenpudota/Downloads/ATTBill_4751_Apr2026.pdf';

// ─── Expected ground truth for verification ──────────────────────────────────
const EXPECTED = {
  bill_month:   '2026-04',
  total_amount: 534.36,
  lines: {
    '2253419359': { name: 'MEHER TEJ CHETTU',      final_owed: 49.46  },
    '2489741373': { name: 'BALAKIRAN NARISETTY',   final_owed: 44.17  },  // 71.95 - 27.78
    '4174896419': { name: 'BHARATH KUMAR PUDOTA',  final_owed: 181.51 },
    '5165541955': { name: 'PRAVEEN PUDOTA',         final_owed: 44.45  },
    '5714200423': { name: 'PRATHIMA NARISETTY',     final_owed: 36.12  },
    '5715242704': { name: 'BINDU MADDINENI',        final_owed: 43.90  },
    '5715289526': { name: 'CHAITANYA MALLAVARAPU', final_owed: 44.45  },
    '5718886001': { name: 'SAAKSHARA KANYADARA',   final_owed: 3.34   },  // 13.94 - 10.60
    '7324213173': { name: 'LAKSHMI BALAKA',         final_owed: 41.12  },
    '7324215505': { name: 'RAVI KUMAR DUGGAPU',    final_owed: 45.84  },
  },
  sum_before_adj: 572.74,
  total_adjustments: -38.38,
};
// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) { console.error('ANTHROPIC_API_KEY not set in backend/.env'); process.exit(1); }

  console.log('Reading PDF:', PDF_PATH);
  const buf     = fs.readFileSync(PDF_PATH);
  const pdfData = await pdfParse(buf);
  const text    = pdfData.text;
  console.log(`PDF text length: ${text.length} chars  (${pdfData.numpages} pages)\n`);

  const anthropic = new Anthropic({ apiKey });

  const lineSchema = {
    type: 'object',
    properties: {
      phone_number:       { type: 'string',  description: '10-digit phone number, digits only, no formatting' },
      line_section_total: { type: 'number',  description: 'The "Total for XXX.XXX.XXXX" dollar amount stated in the per-line section — do NOT recalculate' },
      base_plan:          { type: 'number',  description: 'Monthly plan charge (net of AutoPay/paperless discount already applied in the plan price)' },
      overages:           { type: 'number',  description: 'Usage charges: international calls, extra data, roaming' },
      device_installment: { type: 'number',  description: 'Phone installment / EIP payment amount' },
      taxes_fees:         { type: 'number',  description: 'Government fees, taxes, surcharges for this line (sum of all)' },
      discounts:          { type: 'number',  description: 'Line-level discounts shown in the per-line section (Signature discount, etc.) — store as POSITIVE value' },
      tradein_promo:      { type: 'number',  description: 'One-time "Activity since last bill" credits in the per-line section (trade-in promos, upgrade promos, etc.) — store as POSITIVE value. Do NOT include credits from the Account Activity section here.' },
    },
    required: ['phone_number','line_section_total','base_plan','overages','device_installment','taxes_fees','discounts','tradein_promo'],
  };

  const message = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 4096,
    tools: [{
      name: 'extract_bill',
      description: 'Extract AT&T bill charges per phone line with precise account-level adjustment attribution',
      input_schema: {
        type: 'object',
        properties: {
          bill_month:   { type: 'string', description: 'Billing period as YYYY-MM (from Issue Date or billing period header)' },
          total_amount: { type: 'number', description: 'Total Due amount printed on the bill — read directly, do NOT calculate' },
          account_adjustments: {
            type: 'array',
            description: `Credits and charges listed in the "Account activity → Adjustments" section (NOT in individual line sections).
For each adjustment, identify the 10-digit phone number it references (if any is shown next to the description).
These are SEPARATE from the Activity-since-last-bill credits in individual line sections.`,
            items: {
              type: 'object',
              properties: {
                description: { type: 'string', description: 'Label exactly as it appears on the bill' },
                amount:      { type: 'number', description: 'Positive = charge, negative = credit' },
                phone_number: { type: 'string', description: 'The 10-digit number referenced in the adjustment line (digits only). Empty string if it applies to the whole account.' },
              },
              required: ['description', 'amount', 'phone_number'],
            },
          },
          lines: { type: 'array', items: lineSchema, description: 'One entry per phone line found in the bill' },
        },
        required: ['bill_month', 'total_amount', 'account_adjustments', 'lines'],
      },
    }],
    tool_choice: { type: 'tool', name: 'extract_bill' },
    messages: [{
      role: 'user',
      content: `Parse this AT&T bill. Follow these rules exactly:

STEP 1 — Find the Total Due and billing period at the top of the bill.

STEP 2 — Find the "Account activity → Adjustments" section (near the top, before the service detail pages).
  - List every adjustment item with its description, amount, and the phone number it references (if shown).
  - These adjustments will NOT appear in the individual per-line sections — they only appear in this section.
  - Credits are negative, charges are positive.
  - If a line item shows a phone number next to the description, record it in phone_number (digits only).

STEP 3 — For each phone line, find the per-line section (pages headed "Phone, XXX.XXX.XXXX").
  - line_section_total: read the "Total for XXX.XXX.XXXX" line exactly — do NOT recalculate.
  - base_plan: the monthly plan charge (already net of AutoPay discount).
  - overages: international calls, extra data charges.
  - device_installment: the installment plan payment.
  - discounts: line-level discounts shown in the per-line section (e.g. Signature discount). POSITIVE value.
  - tradein_promo: "Activity since last bill" one-time credits in the per-line section (trade-in promos, upgrade promos). POSITIVE value. Do NOT include credits from the Account Activity section here.
  - taxes_fees: sum of all government fees, taxes, surcharges for this line.

STEP 4 — Verify: sum(line_section_totals) + sum(account_adjustments) should equal total_amount.

AT&T Bill text:
${text.substring(0, 20000)}`,
    }],
  });

  const toolUse = message.content.find(b => b.type === 'tool_use');
  if (!toolUse) {
    console.error('No tool_use block returned. Response:');
    console.error(JSON.stringify(message.content, null, 2));
    process.exit(1);
  }

  const parsed = toolUse.input;

  // ─── Apply account adjustments to their target lines ──────────────────────
  const adjByPhone = {};
  for (const adj of (parsed.account_adjustments || [])) {
    const ph = (adj.phone_number || '').replace(/\D/g, '');
    if (!adjByPhone[ph]) adjByPhone[ph] = 0;
    adjByPhone[ph] += Number(adj.amount) || 0;
  }

  // Compute final_owed per line
  for (const l of parsed.lines) {
    const lineAdj = adjByPhone[l.phone_number] || 0;
    l.final_owed = Math.round(((l.line_section_total || 0) + lineAdj) * 100) / 100;
  }

  // ─── Print results ─────────────────────────────────────────────────────────
  console.log('='.repeat(70));
  console.log('EXTRACTED RESULTS');
  console.log('='.repeat(70));
  console.log(`bill_month:   ${parsed.bill_month}   (expected: ${EXPECTED.bill_month})  ${parsed.bill_month === EXPECTED.bill_month ? '✓' : '✗'}`);
  console.log(`total_amount: $${parsed.total_amount}  (expected: $${EXPECTED.total_amount})  ${parsed.total_amount === EXPECTED.total_amount ? '✓' : '✗'}`);
  console.log('');

  console.log('Account adjustments:');
  for (const adj of (parsed.account_adjustments || [])) {
    console.log(`  ${adj.description.padEnd(45)} $${adj.amount.toFixed(2).padStart(8)}  phone: ${adj.phone_number || '(account-wide)'}`);
  }
  const adjSum = (parsed.account_adjustments || []).reduce((s,a) => s + (Number(a.amount)||0), 0);
  console.log(`  Total adjustments: $${adjSum.toFixed(2)}  (expected: $${EXPECTED.total_adjustments})`);
  console.log('');

  console.log('Per-line charges:');
  console.log('  ' + 'Phone'.padEnd(12) + 'Name'.padEnd(26) + 'Sect.Total'.padStart(11) + 'Adj'.padStart(9) + 'Final Owed'.padStart(12) + '  Check');
  let sumSection = 0;
  for (const l of parsed.lines) {
    const exp   = EXPECTED.lines[l.phone_number];
    const adj   = adjByPhone[l.phone_number] || 0;
    const match = exp ? (Math.abs(l.final_owed - exp.final_owed) < 0.02 ? '✓' : `✗ exp $${exp.final_owed}`) : '? not in expected';
    sumSection += l.line_section_total || 0;
    console.log('  '
      + l.phone_number.padEnd(12)
      + (l.display_name || '').padEnd(26)
      + ('$' + (l.line_section_total||0).toFixed(2)).padStart(11)
      + (adj ? ('$'+adj.toFixed(2)).padStart(9) : ''.padStart(9))
      + ('$'+l.final_owed.toFixed(2)).padStart(12)
      + '  ' + match
    );
  }
  console.log('');
  console.log(`  Sum of section totals: $${sumSection.toFixed(2)}  (expected: $${EXPECTED.sum_before_adj})`);
  const computedTotal = sumSection + adjSum;
  console.log(`  Sum + adjustments:     $${computedTotal.toFixed(2)}  (expected total_amount: $${EXPECTED.total_amount})  ${Math.abs(computedTotal - EXPECTED.total_amount) < 0.02 ? '✓' : '✗'}`);
  console.log('');
  console.log('Raw parsed output (for debugging):');
  console.log(JSON.stringify(parsed, null, 2));
}

main().catch(err => { console.error(err); process.exit(1); });
