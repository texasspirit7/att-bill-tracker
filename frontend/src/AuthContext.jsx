import { createContext, useContext, useState, useEffect } from 'react';
import { apiFetch } from './utils/apiFetch';

const AuthContext = createContext(null);

async function request(url, options) {
  const res = await apiFetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export function AuthProvider({ children }) {
  const [loading,        setLoading]        = useState(true);
  const [authEnabled,    setAuthEnabled]    = useState(false);
  const [authProvider,   setAuthProvider]   = useState('local');
  const [googleClientId, setGoogleClientId] = useState('');
  const [user,           setUser]           = useState(null);
  const [error,          setError]          = useState(null);

  async function refresh() {
    setLoading(true);
    try {
      const cfg = await request('/api/auth/config');
      setAuthEnabled(cfg.authEnabled);
      setAuthProvider(cfg.authProvider);
      setGoogleClientId(cfg.googleClientId || '');
      try {
        const { user: me } = await request('/api/auth/me');
        setUser(me);
      } catch {
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { refresh(); }, []);

  async function login(name, email) {
    setError(null);
    try {
      const { user: me } = await request('/api/auth/local', { method: 'POST', body: JSON.stringify({ name, email }) });
      setUser(me);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  }

  async function loginWithGoogle(credential) {
    setError(null);
    try {
      const { user: me } = await request('/api/auth/google', { method: 'POST', body: JSON.stringify({ credential }) });
      setUser(me);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  }

  async function logout() {
    await request('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
  }

  const isAdmin = !authEnabled || user?.role === 'admin';

  return (
    <AuthContext.Provider value={{
      loading, authEnabled, authProvider, googleClientId, user, error,
      login, loginWithGoogle, logout, isAdmin, refresh,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be inside AuthProvider');
  return ctx;
}
