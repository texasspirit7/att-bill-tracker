import { useState } from 'react';
import { useAuth } from '../AuthContext';
import GoogleSignInButton from './GoogleSignInButton';

function GoogleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
    </svg>
  );
}

function Frame({ children }) {
  return (
    <div className="login-page">
      <div className="att-watermark">
        <svg viewBox="0 0 400 400" fill="none" stroke="currentColor" xmlns="http://www.w3.org/2000/svg">
          <circle cx="200" cy="200" r="188" strokeWidth="8"/>
          <ellipse cx="200" cy="200" rx="188" ry="56" strokeWidth="7"/>
          <ellipse cx="200" cy="200" rx="188" ry="112" strokeWidth="6"/>
          <ellipse cx="200" cy="200" rx="188" ry="158" strokeWidth="5"/>
          <ellipse cx="200" cy="200" rx="56" ry="188" strokeWidth="7"/>
          <ellipse cx="200" cy="200" rx="112" ry="188" strokeWidth="5"/>
        </svg>
      </div>
      <div className="login-card">
        <div className="login-logo">
          <svg width="64" height="64" viewBox="0 0 100 100" fill="none" stroke="var(--att-blue)" strokeLinecap="round" xmlns="http://www.w3.org/2000/svg">
            <circle cx="50" cy="50" r="46" strokeWidth="3"/>
            <ellipse cx="50" cy="50" rx="46" ry="15" strokeWidth="2.5"/>
            <ellipse cx="50" cy="50" rx="46" ry="33" strokeWidth="2"/>
            <ellipse cx="50" cy="50" rx="15" ry="46" strokeWidth="2.5"/>
            <ellipse cx="50" cy="50" rx="33" ry="46" strokeWidth="2"/>
          </svg>
          <div className="login-brand">
            <span className="login-brand-att">AT&amp;T</span>
            <span className="login-brand-sub">Bill Tracker</span>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

function LocalLoginForm() {
  const { login, error } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    await login(name, email);
    setBusy(false);
  }

  return (
    <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <input
        type="text" placeholder="Your name" value={name}
        onChange={e => setName(e.target.value)} required className="form-input"
      />
      <input
        type="email" placeholder="you@example.com" value={email}
        onChange={e => setEmail(e.target.value)} required className="form-input"
      />
      {error && <div className="alert alert-error" style={{ fontSize: 12 }}>{error}</div>}
      <button type="submit" className="btn btn-primary" disabled={busy}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}

function SignInScreen() {
  const { authProvider, error } = useAuth();
  return (
    <Frame>
      <p className="login-tagline">
        Sign in to continue. New accounts need admin approval before they can view bills.
      </p>
      {authProvider === 'google' ? (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          <GoogleSignInButton />
          {error && <div className="alert alert-error" style={{ fontSize: 12, width: '100%' }}>{error}</div>}
        </div>
      ) : (
        <LocalLoginForm />
      )}
      <p className="login-note">Access is restricted to family members only.</p>
    </Frame>
  );
}

function PendingScreen({ email, onSignOut }) {
  return (
    <Frame>
      <div className="login-status login-status--info">
        <span className="login-status-icon">⏳</span>
        <div>
          <div className="login-status-title">Request submitted!</div>
          <div className="login-status-body">
            Signed in as <strong>{email}</strong>. An admin needs to approve your account before you can view or upload bills.
          </div>
        </div>
      </div>
      <button className="btn btn-secondary" style={{ width: '100%' }} onClick={onSignOut}>Sign out</button>
    </Frame>
  );
}

function DeniedScreen({ onSignOut }) {
  return (
    <Frame>
      <div className="login-status login-status--error">
        <span className="login-status-icon">🚫</span>
        <div>
          <div className="login-status-title">Access denied</div>
          <div className="login-status-body">Contact an admin if you think this is a mistake.</div>
        </div>
      </div>
      <button className="btn btn-secondary" style={{ width: '100%' }} onClick={onSignOut}>Sign out</button>
    </Frame>
  );
}

export default function LoginGate({ children }) {
  const { loading, authEnabled, user, logout } = useAuth();

  if (loading) {
    return (
      <div className="login-page">
        <div className="spinner" style={{ width: 40, height: 40, borderWidth: 3 }} />
      </div>
    );
  }
  if (!authEnabled) return children;
  if (!user) return <SignInScreen />;
  if (user.status === 'pending') return <PendingScreen email={user.email} onSignOut={logout} />;
  if (user.status === 'denied') return <DeniedScreen onSignOut={logout} />;
  return children;
}
