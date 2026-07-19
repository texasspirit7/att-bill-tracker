const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const express      = require('express');
const cors         = require('cors');
const cookieParser = require('cookie-parser');
const { requireAuth }              = require('./middleware/requireAuth');
const { requireApproved }          = require('./middleware/requireApproved');
const { requireAdmin, requireAdminForMutations } = require('./middleware/requireAdmin');
const { authEnabled, googleClientId } = require('./lib/auth');

const app    = express();
// Azure App Service injects PORT — don't override it there. BACKEND_PORT is
// the local-dev-only override.
const PORT   = process.env.PORT || process.env.BACKEND_PORT || 3001;
const AUTH   = authEnabled();
const isProd = process.env.NODE_ENV === 'production';

/* ─── CORS ──────────────────────────────────────────────── */
app.use(cors({
  origin: ['http://localhost:3000','http://127.0.0.1:3000','http://localhost:3002','http://127.0.0.1:3002'],
  credentials: true,
}));
app.use(express.json());
app.use(cookieParser());

/* ─── Auth routes (always mounted — /me and /config report authEnabled) */
app.use('/api/auth', require('./routes/auth'));

/* ─── Health (public) ───────────────────────────────────── */
app.get('/api/health', (req, res) => {
  const key = process.env.ANTHROPIC_API_KEY || '';
  res.json({ status: 'ok', hasApiKey: !!key, keyValid: key.startsWith('sk-ant-'), authEnabled: AUTH });
});

/* ─── Protected API routes ──────────────────────────────── */
app.use('/api/lines',        requireAuth, requireApproved, requireAdminForMutations, require('./routes/lines'));
app.use('/api/bills',        requireAuth, requireApproved, requireAdminForMutations, require('./routes/bills'));
app.use('/api/dashboard',    requireAuth, requireApproved, require('./routes/dashboard'));
app.use('/api/payments',     requireAuth, requireApproved, requireAdminForMutations, require('./routes/payments'));
app.use('/api/users',        requireAuth, requireApproved, requireAdmin, require('./routes/users'));
app.use('/api/payer-groups', requireAuth, requireApproved, require('./routes/payer_groups'));
app.use('/api/export',       requireAuth, requireApproved, requireAdmin, require('./routes/export'));

/* ─── Serve built frontend in production ────────────────── */
if (isProd) {
  const dist = path.join(__dirname, '..', 'frontend', 'dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api).*$/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

/* ─── Start ─────────────────────────────────────────────── */
app.listen(PORT, () => {
  console.log(`Backend running on http://localhost:${PORT}`);
  console.log(`Auth: ${AUTH ? 'ENABLED' : 'DISABLED (open access)'}`);
  if (!process.env.ANTHROPIC_API_KEY) console.warn('WARNING: ANTHROPIC_API_KEY not set.');
  if (AUTH && !googleClientId()) console.warn('WARNING: GOOGLE_CLIENT_ID not set — falling back to local (name/email) sign-in for now.');
});
