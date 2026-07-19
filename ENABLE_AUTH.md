# Enabling Google Login (Authentication)

By default the site is open — no login required. This guide walks through turning on Google OAuth so only approved family members can access the tracker.

---

## Step 1 — Create a Google OAuth App

1. Go to [https://console.cloud.google.com](https://console.cloud.google.com)
2. Create a new project (or pick an existing one). Name it something like **ATT Bill Tracker**.
3. In the left menu → **APIs & Services → OAuth consent screen**
   - User type: **External**
   - App name: `ATT Bill Tracker`
   - User support email: your Gmail
   - Developer contact email: your Gmail
   - Scroll down → **Save and Continue** through all steps (no scopes needed beyond the defaults)
   - On the final screen, click **Back to Dashboard**
4. In the left menu → **APIs & Services → Credentials**
   - Click **+ Create Credentials → OAuth client ID**
   - Application type: **Web application**
   - Name: `ATT Bill Tracker`
   - Under **Authorized redirect URIs**, click **+ Add URI** and enter:
     ```
     http://localhost:3001/auth/google/callback
     ```
   - Click **Create**
5. A dialog shows your **Client ID** and **Client Secret** — copy both.

---

## Step 2 — Update the `.env` file

Open `ATT-Bill-Tracker/.env` and fill in the values you just copied:

```env
# Flip this to true to turn on Google login
ENABLE_AUTH=true

GOOGLE_CLIENT_ID=<paste your Client ID here>
GOOGLE_CLIENT_SECRET=<paste your Client Secret here>
GOOGLE_CALLBACK_URL=http://localhost:3001/auth/google/callback

# Change this to any long random string — it signs the login tokens
JWT_SECRET=some-long-random-string-change-this

# Your email — you will always have admin access regardless of DB
ADMIN_EMAILS=ppudot1@gmail.com
```

> **ADMIN_EMAILS** is a safety net. If your email is listed here, you are always an admin even if you never appear in the Users table. Add multiple emails as a comma-separated list: `ppudot1@gmail.com,other@gmail.com`

---

## Step 3 — Restart the backend

```bash
cd ATT-Bill-Tracker
npm start
```

If the backend was already running, stop it first:

```bash
pkill -f "node server.js"
npm start
```

---

## Step 4 — Test the login flow

1. Open [http://localhost:3002](http://localhost:3002) — you should see the login page.
2. Click **Sign in with Google** and log in with your Gmail (`ppudot1@gmail.com`).
3. Because your email is in `ADMIN_EMAILS`, you land directly on the dashboard as an admin.

---

## Step 5 — Approve family members

When a family member visits the site and signs in with Google for the first time:

- They see a **"Request submitted — pending approval"** message.
- You see a red badge on the **Users** nav link in the sidebar.
- Click **Users**, find their name in the **Pending Requests** section.
- Choose their role (**Viewer** = read-only, **Admin** = full access) and click **Approve**.
- They can now sign in and reach the site.

### Role permissions

| Role   | Dashboard | Payments | Upload Bill | Setup Lines | Users page |
|--------|-----------|----------|-------------|-------------|------------|
| Admin  | ✓         | ✓        | ✓           | ✓           | ✓          |
| Viewer | ✓         | ✓        | ✗           | ✗           | ✗          |

---

## Turning auth back off

Set `ENABLE_AUTH=false` in `.env` and restart the backend. The site returns to open access immediately — no login prompt, everyone is treated as admin. All user records are preserved in the database for when you turn it back on.

---

## If you're hosting on a MacBook (not localhost)

When you set up a Cloudflare Tunnel (see hosting guide), replace `localhost:3001` with your tunnel URL everywhere:

1. In `.env`:
   ```
   GOOGLE_CALLBACK_URL=https://your-tunnel-url.trycloudflare.com/auth/google/callback
   ```
2. In Google Console → Credentials → your OAuth client → **Authorized redirect URIs**, add:
   ```
   https://your-tunnel-url.trycloudflare.com/auth/google/callback
   ```
3. Restart the backend.

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| Login page doesn't appear | Make sure `ENABLE_AUTH=true` in `.env` and backend was restarted |
| "Error 400: redirect_uri_mismatch" | The callback URL in Google Console doesn't match `GOOGLE_CALLBACK_URL` in `.env` — they must be identical |
| Stuck on "pending" after signing in | Log in as admin, go to Users page and approve yourself |
| "Invalid or expired token" after restart | Normal if `JWT_SECRET` changed — sign in again |
| Google sign-in button goes to an error page | Check that `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set correctly in `.env` |
