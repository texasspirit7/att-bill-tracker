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
const upload = multer({ dest: uploadsDir, limits: { fileSize: 15 * 1024 * 1024 } });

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
  const lines = db.prepare('SELECT * FROM lines ORDER BY id').all();
  res.json(lines);
});

// Extract lines from a PDF bill using Claude
router.post('/extract', uploadSingle, async (req, res) => {
  const filePath = req.file?.path;
  try {
    if (!process.env.ANTHROPIC_API_KEY) {
      return res.status(500).json({ error: 'ANTHROPIC_API_KEY not set.' });
    }
    if (!filePath) {
      return res.status(400).json({ error: 'No PDF file uploaded.' });
    }

    const pdfParse = require('pdf-parse');
    const dataBuffer = fs.readFileSync(filePath);
    const pdfData = await pdfParse(dataBuffer);
    const text = pdfData.text;

    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

    const message = await anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 2048,
      messages: [{
        role: 'user',
        content: `Extract every phone line listed on this AT&T bill.

For each line find:
1. The 10-digit phone number
2. The person's name or device label shown on the bill (e.g. "John's iPhone", "Mom", "Tablet")

Return ONLY valid JSON, no markdown:
{
  "lines": [
    { "phone_number": "10digitnumber", "display_name": "Name or label" }
  ]
}

Rules:
- Use 10-digit numbers with no formatting (no dashes, spaces, parentheses)
- Prefer a real person's name over generic labels like "Line 1" when visible
- Include ALL lines found, even if some only have a number and no name
- If no name is visible for a line, use a placeholder like "Line 1", "Line 2", etc.

AT&T Bill text:
${text.substring(0, 15000)}`
      }]
    });

    let parsed;
    try {
      let jsonStr = message.content[0].text.trim();
      jsonStr = jsonStr.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
      parsed = JSON.parse(jsonStr);
    } catch {
      return res.status(500).json({ error: 'Could not parse AI response. Try uploading the bill again.' });
    }

    res.json(parsed);
  } catch (err) {
    console.error('Extract error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
});

router.post('/', (req, res) => {
  const { phone_number, display_name } = req.body;
  if (!phone_number || !display_name) {
    return res.status(400).json({ error: 'phone_number and display_name are required' });
  }
  const clean = phone_number.replace(/\D/g, '');
  if (clean.length !== 10) {
    return res.status(400).json({ error: 'Phone number must be 10 digits' });
  }
  try {
    const existing = db.prepare('SELECT id FROM lines WHERE phone_number = ?').get(clean);
    if (existing) {
      db.prepare('UPDATE lines SET display_name = ? WHERE phone_number = ?').run(display_name, clean);
      res.json({ id: existing.id, phone_number: clean, display_name });
    } else {
      const result = db.prepare('INSERT INTO lines (phone_number, display_name) VALUES (?, ?)').run(clean, display_name);
      res.json({ id: result.lastInsertRowid, phone_number: clean, display_name });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/:id', (req, res) => {
  const line = db.prepare('SELECT * FROM lines WHERE id = ?').get(req.params.id);
  if (!line) return res.status(404).json({ error: 'Line not found' });
  // Only fields present in the body are updated; sending null clears (e.g. payer_group → none)
  const has = k => Object.prototype.hasOwnProperty.call(req.body, k);
  db.prepare('UPDATE lines SET payer_group = ?, display_name = ?, opening_balance = ?, notes = ? WHERE id = ?').run(
    has('payer_group') ? (req.body.payer_group || null) : line.payer_group,
    req.body.display_name ?? line.display_name,
    has('opening_balance') ? (Number(req.body.opening_balance) || 0) : (line.opening_balance || 0),
    has('notes') ? (req.body.notes || null) : line.notes,
    req.params.id
  );
  res.json(db.prepare('SELECT * FROM lines WHERE id = ?').get(req.params.id));
});

router.delete('/:id', (req, res) => {
  db.prepare('DELETE FROM lines WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

module.exports = router;
