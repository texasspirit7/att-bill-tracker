import { useState, useEffect } from 'react';
import { apiFetch } from '../utils/apiFetch';

function fmtMonth(ym) {
  const [y, m] = ym.split('-');
  return new Date(y, m - 1).toLocaleString('default', { month: 'long', year: 'numeric' });
}

function fmt(n) { return '$' + Number(n || 0).toFixed(2); }

const STATUS_COLOR = { paid: '#059669', partial: '#D97706', unpaid: '#DC2626' };

function StatusPill({ status }) {
  return (
    <span style={{
      fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 12,
      background: status === 'paid' ? '#ECFDF5' : status === 'partial' ? '#FFFBEB' : '#FEF2F2',
      color: STATUS_COLOR[status] || '#6B7280',
    }}>
      {status === 'paid' ? '✓ Paid' : status === 'partial' ? '~ Partial' : '✗ Unpaid'}
    </span>
  );
}

function BillRow({ bill }) {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(false);

  async function toggleOpen() {
    if (open) { setOpen(false); return; }
    setOpen(true);
    if (detail) return;
    setLoading(true);
    try {
      const res = await apiFetch(`/api/bills/${bill.bill_month}`);
      const data = await res.json();
      if (res.ok && Array.isArray(data.charges)) setDetail(data);
    } catch {
      // detail stays null → the row shows the fallback message below
    } finally {
      setLoading(false);
    }
  }

  const total = Number(bill.total_amount || 0);
  const uploaded = new Date(bill.uploaded_at).toLocaleDateString('default', { month: 'short', day: 'numeric', year: 'numeric' });

  return (
    <div className="bill-history-row">
      <button className="bill-history-header" onClick={toggleOpen} aria-expanded={open}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flex: 1 }}>
          <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--att-blue)', flexShrink: 0 }}>
            <path d="M9 1H3a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V5L9 1z"/>
            <polyline points="9 1 9 5 13 5"/>
            <line x1="4" y1="9" x2="12" y2="9"/><line x1="4" y1="12" x2="9" y2="12"/>
          </svg>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{fmtMonth(bill.bill_month)}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>Uploaded {uploaded}</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--att-blue)' }}>{fmt(total)}</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>bill total</div>
          </div>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2"
            style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s', color: 'var(--text-muted)', flexShrink: 0 }}>
            <polyline points="4 6 8 10 12 6"/>
          </svg>
        </div>
      </button>

      {open && (
        <div className="bill-history-detail">
          {loading ? (
            <div style={{ padding: '20px', textAlign: 'center' }}><div className="spinner" style={{ margin: '0 auto', width: 24, height: 24, borderWidth: 2 }} /></div>
          ) : detail ? (
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Payer</th>
                    <th>Plan</th>
                    <th>Device</th>
                    <th>Activity</th>
                    <th>Add-ons</th>
                    <th>Co. Fees</th>
                    <th>Govt Tax</th>
                    <th>Owed</th>
                    <th>Paid</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.charges.map((c, i) => (
                    <tr key={i}>
                      <td><strong>{c.display_name}</strong></td>
                      <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>{c.payer_group || '—'}</td>
                      <td>{fmt(c.plan)}</td>
                      <td>{fmt(c.equipment)}</td>
                      <td style={{ color: c.activity_since_last_bill < 0 ? '#27AE60' : c.activity_since_last_bill > 0 ? '#E67E22' : undefined }}>
                        {fmt(c.activity_since_last_bill)}
                      </td>
                      <td>{fmt(c.add_ons)}</td>
                      <td>{fmt(c.company_fees)}</td>
                      <td>{fmt(c.govt_taxes)}</td>
                      <td className="line-total">{fmt(c.amount_owed)}</td>
                      <td className="line-total" style={{ color: '#059669' }}>{fmt(c.amount_paid)}</td>
                      <td><StatusPill status={c.status} /></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={8}><strong>Bill Total</strong></td>
                    <td className="line-total"><strong>{fmt(total)}</strong></td>
                    <td className="line-total" style={{ color: '#059669' }}>
                      <strong>{fmt(detail.charges.reduce((s, c) => s + c.amount_paid, 0))}</strong>
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <div style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>
              Couldn't load this bill's details. Close and reopen to retry.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function Bills() {
  const [bills, setBills] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  function load() {
    setLoading(true);
    setError(null);
    apiFetch('/api/bills')
      .then(async r => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`);
        return d;
      })
      .then(d => setBills(Array.isArray(d) ? d : []))
      .catch(e => setError(e.message || 'Could not load bills.'))
      .finally(() => setLoading(false));
  }

  useEffect(() => { load(); }, []);

  if (loading) {
    return <div className="page"><div className="card loading-card"><div className="spinner" /></div></div>;
  }

  if (error) {
    return (
      <div className="page">
        <div className="page-header"><h1>Bill History</h1></div>
        <div className="empty-state">
          <div className="empty-icon">⚠️</div>
          <h2>Couldn't load bills</h2>
          <p>{error}</p>
          <button className="btn btn-primary" onClick={load}>Retry</button>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header"><h1>Bill History</h1>
        <span className="badge" style={{ marginLeft: 'auto' }}>{bills.length} bill{bills.length !== 1 ? 's' : ''}</span>
      </div>

      {bills.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">📄</div>
          <h2>No bills saved yet</h2>
          <p>Upload and save your first AT&T bill to start your history.</p>
        </div>
      ) : (
        <div className="bill-history-list">
          {bills.map(b => <BillRow key={b.id} bill={b} />)}
        </div>
      )}
    </div>
  );
}
