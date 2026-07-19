import { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, NavLink, Navigate, useNavigate } from 'react-router-dom';
import { ParseProvider, useParse } from './ParseContext';
import { AuthProvider, useAuth } from './AuthContext';
import { apiFetch } from './utils/apiFetch';
import LoginGate from './components/LoginGate';
import Setup    from './pages/Setup';
import Upload   from './pages/Upload';
import Review   from './pages/Review';
import Dashboard from './pages/Dashboard';
import Payments from './pages/Payments';
import Bills    from './pages/Bills';
import Users    from './pages/Users';

/* ─── AT&T Globe Watermark ────────────────────────────── */
function AttWatermark() {
  return (
    <div className="att-watermark">
      <img src="/att-globe.jpg" alt="" aria-hidden="true" draggable="false" />
    </div>
  );
}

/* ─── Sidebar Globe Logo ──────────────────────────────── */
function GlobeLogo() {
  return (
    <img src="/att-globe.jpg" className="logo-globe" width="30" height="30" alt="AT&T" draggable="false" />
  );
}

/* ─── Nav Icons ───────────────────────────────────────── */
function IconDashboard() {
  return (
    <svg className="nav-icon" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="1" y="1" width="6" height="6" rx="1.2"/><rect x="9" y="1" width="6" height="6" rx="1.2"/>
      <rect x="1" y="9" width="6" height="6" rx="1.2"/><rect x="9" y="9" width="6" height="6" rx="1.2"/>
    </svg>
  );
}
function IconPayments() {
  return (
    <svg className="nav-icon" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="1" y="3.5" width="14" height="9" rx="1.5"/><path d="M1 6.5h14"/><path d="M4 10.5h3"/>
    </svg>
  );
}
function IconUpload() {
  return (
    <svg className="nav-icon" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 10V2"/><path d="M5 5L8 2l3 3"/><path d="M2 12h12"/>
    </svg>
  );
}
function IconSetup() {
  return (
    <svg className="nav-icon" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 4h12M2 8h12M2 12h12"/>
      <circle cx="5" cy="4" r="1.8" fill="currentColor" stroke="none"/>
      <circle cx="11" cy="8" r="1.8" fill="currentColor" stroke="none"/>
      <circle cx="6" cy="12" r="1.8" fill="currentColor" stroke="none"/>
    </svg>
  );
}
function IconBills() {
  return (
    <svg className="nav-icon" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 1H3a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V5L9 1z"/>
      <polyline points="9 1 9 5 13 5"/>
      <line x1="4" y1="9" x2="12" y2="9"/><line x1="4" y1="12" x2="9" y2="12"/>
    </svg>
  );
}
function IconUsers() {
  return (
    <svg className="nav-icon" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="6" cy="5" r="2.5"/><path d="M1 14c0-2.76 2.24-5 5-5s5 2.24 5 5"/>
      <path d="M11 3c1.38 0 2.5 1.12 2.5 2.5S12.38 8 11 8"/><path d="M15 14c0-2.21-1.79-4-4-4"/>
    </svg>
  );
}

/* ─── Parse Banner ────────────────────────────────────── */
function ParseBanner() {
  const { isParsing, parsedBill, parseError, clearBill } = useParse();
  const navigate = useNavigate();
  if (isParsing) return <div className="parse-banner parse-banner--loading"><div className="parse-spinner" /><span>Analyzing bill…</span></div>;
  if (parseError) return <div className="parse-banner parse-banner--error"><span>⚠ {parseError}</span><button onClick={clearBill} className="parse-banner-close">✕</button></div>;
  if (parsedBill) return <div className="parse-banner parse-banner--ready"><span>Bill ready</span><button className="btn btn-sm btn-primary" onClick={() => navigate('/review')}>Review →</button><button onClick={clearBill} className="parse-banner-close">✕</button></div>;
  return null;
}

/* ─── User chip (only shown when auth is enabled) ─────── */
function UserChip() {
  const { user, authEnabled, logout } = useAuth();
  if (!authEnabled || !user) return null;
  return (
    <div className="sidebar-user">
      {user.picture
        ? <img src={user.picture} alt="" className="sidebar-avatar" referrerPolicy="no-referrer" />
        : <div className="sidebar-avatar sidebar-avatar--placeholder">{user.name?.[0] ?? '?'}</div>
      }
      <div className="sidebar-user-info">
        <span className="sidebar-user-name">{user.name}</span>
        <span className="sidebar-user-email">{user.email}</span>
      </div>
      <button onClick={logout} className="sidebar-logout" title="Sign out">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 14H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h3"/>
          <path d="M10 11l3-3-3-3"/><path d="M13 8H6"/>
        </svg>
      </button>
    </div>
  );
}

/* ─── Pending badge — polls every 60s ────────────────── */
function PendingBadge() {
  const { user, authEnabled } = useAuth();
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!authEnabled || user?.role !== 'admin') return;
    const load = () => apiFetch('/api/users').then(r => r.json()).then(d => setCount(d.pendingCount || 0)).catch(() => {});
    load();
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, [user, authEnabled]);
  if (count === 0) return null;
  return <span className="nav-pending-badge">{count}</span>;
}

/* ─── Admin-only route — skipped when auth is disabled ── */
function AdminOnly({ children }) {
  const { user, authEnabled } = useAuth();
  if (!authEnabled) return children;
  if (user?.role !== 'admin') return <Navigate to="/dashboard" replace />;
  return children;
}

/* ─── Hamburger button (mobile) ───────────────────────── */
function Hamburger({ open, onClick }) {
  return (
    <button className="hamburger" onClick={onClick} aria-label="Toggle menu">
      <span style={{ display: 'block', width: 20, height: 2, background: 'currentColor', borderRadius: 2, transition: 'transform 0.2s, opacity 0.2s', transform: open ? 'translateY(6px) rotate(45deg)' : 'none' }} />
      <span style={{ display: 'block', width: 20, height: 2, background: 'currentColor', borderRadius: 2, marginTop: 4, opacity: open ? 0 : 1, transition: 'opacity 0.2s' }} />
      <span style={{ display: 'block', width: 20, height: 2, background: 'currentColor', borderRadius: 2, marginTop: 4, transition: 'transform 0.2s, opacity 0.2s', transform: open ? 'translateY(-6px) rotate(-45deg)' : 'none' }} />
    </button>
  );
}

/* ─── App Layout ──────────────────────────────────────── */
function AppLayout() {
  const { user, authEnabled } = useAuth();
  const isAdmin = !authEnabled || user?.role === 'admin';
  const [mobileOpen, setMobileOpen] = useState(false);
  const closeMobile = () => setMobileOpen(false);

  return (
    <div className="app-layout">
      {/* Mobile overlay */}
      {mobileOpen && <div className="sidebar-overlay" onClick={closeMobile} />}

      <nav className={`sidebar${mobileOpen ? ' sidebar--open' : ''}`}>
        <div className="sidebar-logo">
          <GlobeLogo />
          <div className="logo-text-wrap">
            <span className="logo-brand">AT&amp;T</span>
            <span className="logo-sub">Bill Tracker</span>
          </div>
        </div>

        <NavLink to="/dashboard" onClick={closeMobile} className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}>
          <IconDashboard /> Dashboard
        </NavLink>
        <NavLink to="/payments" onClick={closeMobile} className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}>
          <IconPayments /> Payments
        </NavLink>
        <NavLink to="/bills" onClick={closeMobile} className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}>
          <IconBills /> Bill History
        </NavLink>

        {isAdmin && (
          <>
            <NavLink to="/upload" onClick={closeMobile} className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}>
              <IconUpload /> Upload Bill
            </NavLink>
            <NavLink to="/setup" onClick={closeMobile} className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}>
              <IconSetup /> Setup Lines
            </NavLink>
          </>
        )}

        {/* Users nav only when auth is on */}
        {authEnabled && isAdmin && (
          <NavLink to="/users" onClick={closeMobile} className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}>
            <IconUsers /> Users <PendingBadge />
          </NavLink>
        )}

        {/* "View only" chip for viewers */}
        {authEnabled && !isAdmin && (
          <div className="nav-role-chip"><span>👁 View only</span></div>
        )}

        <ParseBanner />
        <UserChip />
      </nav>

      <main className="main-content">
        {/* Mobile top bar */}
        <div className="mobile-topbar">
          <Hamburger open={mobileOpen} onClick={() => setMobileOpen(o => !o)} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <GlobeLogo />
            <span style={{ fontWeight: 700, fontSize: 15, color: 'var(--att-blue)' }}>AT&T Bill Tracker</span>
          </div>
        </div>
        <AttWatermark />
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/payments" element={<Payments />} />
          <Route path="/bills"    element={<Bills />} />
          <Route path="/upload" element={<AdminOnly><Upload /></AdminOnly>} />
          <Route path="/review" element={<AdminOnly><Review /></AdminOnly>} />
          <Route path="/setup"  element={<AdminOnly><Setup /></AdminOnly>} />
          <Route path="/users"  element={<AdminOnly><Users /></AdminOnly>} />
        </Routes>
      </main>
    </div>
  );
}

/* ─── Root ────────────────────────────────────────────── */
export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ParseProvider>
          <LoginGate>
            <AppLayout />
          </LoginGate>
        </ParseProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
