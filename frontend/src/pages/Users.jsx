import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from '../utils/apiFetch';
import { useAuth } from '../AuthContext';

function RoleBadge({ role }) {
  const s = role === 'admin' ? { background: '#dbeafe', color: '#1e40af' } : { background: '#f3f4f6', color: '#374151' };
  return <span style={{ ...s, padding: '2px 10px', borderRadius: 20, fontSize: 12, fontWeight: 600 }}>{role === 'admin' ? '⚡ Admin' : '👁 Viewer'}</span>;
}

function Avatar({ u }) {
  if (u.picture) return <img src={u.picture} alt="" style={{ width: 36, height: 36, borderRadius: '50%', border: '2px solid var(--border)', objectFit: 'cover', flexShrink: 0 }} referrerPolicy="no-referrer" />;
  return <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'var(--att-gradient)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontWeight: 700, fontSize: 15, flexShrink: 0 }}>{(u.name || u.email)[0].toUpperCase()}</div>;
}

export default function Users() {
  const [users,   setUsers]   = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy,    setBusy]    = useState({});
  const [message, setMessage] = useState(null);
  const { user: me } = useAuth();

  const load = useCallback(async () => {
    const res = await apiFetch('/api/users');
    const d = await res.json();
    setUsers(d.users || []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  function flash(type, text) { setMessage({ type, text }); setTimeout(() => setMessage(null), 4000); }

  async function patch(id, body) {
    setBusy(b => ({ ...b, [id]: true }));
    const res = await apiFetch(`/api/users/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await res.json();
    if (!res.ok) { flash('error', d.error); } else { setUsers(prev => prev.map(u => u.id === id ? d.user : u)); }
    setBusy(b => ({ ...b, [id]: false }));
  }

  async function remove(id, email) {
    if (!window.confirm(`Remove ${email}?`)) return;
    setBusy(b => ({ ...b, [id]: true }));
    const res = await apiFetch(`/api/users/${id}`, { method: 'DELETE' });
    const d = await res.json();
    if (!res.ok) { flash('error', d.error); } else { setUsers(prev => prev.filter(u => u.id !== id)); flash('success', `${email} removed.`); }
    setBusy(b => ({ ...b, [id]: false }));
  }

  const pending = users.filter(u => u.status === 'pending');
  const active  = users.filter(u => u.status === 'approved');
  const denied  = users.filter(u => u.status === 'denied');

  if (loading) return <div className="page"><div className="card loading-card"><div className="spinner" /></div></div>;

  return (
    <div className="page">
      <div className="page-header">
        <h1>Users</h1>
        {pending.length > 0 && <span className="badge badge-warn">{pending.length} pending</span>}
      </div>

      {message && <div className={`alert alert-${message.type}`}>{message.text}</div>}

      {pending.length > 0 && (
        <div className="card">
          <h2>Pending Requests <span style={{ fontSize: 13, fontWeight: 400, color: 'var(--text-muted)', marginLeft: 10 }}>Waiting for your approval</span></h2>
          <div className="user-list">
            {pending.map(u => (
              <div key={u.id} className="user-row user-row--pending">
                <Avatar u={u} />
                <div className="user-info">
                  <strong>{u.name || '(no name)'}</strong>
                  <span className="user-email">{u.email}</span>
                  <span className="user-date">Requested {new Date(u.added_at).toLocaleDateString()}</span>
                </div>
                <div className="user-actions">
                  <select className="form-input role-select" defaultValue="viewer" id={`role-${u.id}`} disabled={busy[u.id]}>
                    <option value="viewer">Viewer</option>
                    <option value="admin">Admin</option>
                  </select>
                  <button className="btn btn-sm btn-primary" disabled={busy[u.id]} onClick={() => patch(u.id, { status: 'approved', role: document.getElementById(`role-${u.id}`).value })}>
                    {busy[u.id] ? '…' : 'Approve'}
                  </button>
                  <button className="btn btn-sm btn-danger" disabled={busy[u.id]} onClick={() => patch(u.id, { status: 'denied' })}>Deny</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <h2>Active Users <span style={{ fontSize: 13, fontWeight: 400, color: 'var(--text-muted)', marginLeft: 10 }}>{active.length} with access</span></h2>
        {active.length === 0
          ? <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>No approved users yet.</p>
          : <div className="user-list">
              {active.map(u => {
                const isMe = u.email.toLowerCase() === me?.email?.toLowerCase();
                return (
                  <div key={u.id} className="user-row">
                    <Avatar u={u} />
                    <div className="user-info">
                      <strong>{u.name || '(no name)'} {isMe && <span style={{ fontSize: 11, color: 'var(--att-blue)' }}>• you</span>}</strong>
                      <span className="user-email">{u.email}</span>
                      <span className="user-date">Approved {u.approved_at ? new Date(u.approved_at).toLocaleDateString() : '—'}</span>
                    </div>
                    <div className="user-actions">
                      <RoleBadge role={u.role} />
                      <select className="form-input role-select" value={u.role} disabled={busy[u.id] || isMe} onChange={e => patch(u.id, { role: e.target.value })}>
                        <option value="viewer">Viewer</option>
                        <option value="admin">Admin</option>
                      </select>
                      {!isMe && <button className="btn btn-sm btn-danger" disabled={busy[u.id]} onClick={() => remove(u.id, u.email)}>Revoke</button>}
                    </div>
                  </div>
                );
              })}
            </div>
        }
      </div>

      {denied.length > 0 && (
        <div className="card">
          <h2 style={{ color: 'var(--text-muted)' }}>Denied</h2>
          <div className="user-list">
            {denied.map(u => (
              <div key={u.id} className="user-row" style={{ opacity: 0.65 }}>
                <Avatar u={u} />
                <div className="user-info"><strong>{u.name || '(no name)'}</strong><span className="user-email">{u.email}</span></div>
                <div className="user-actions">
                  <button className="btn btn-sm btn-secondary" disabled={busy[u.id]} onClick={() => patch(u.id, { status: 'approved', role: 'viewer' })}>Re-approve</button>
                  <button className="btn btn-sm btn-danger" disabled={busy[u.id]} onClick={() => remove(u.id, u.email)}>Remove</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
