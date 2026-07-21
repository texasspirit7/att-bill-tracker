import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../utils/apiFetch';

const PAYER_GROUPS = ['Ravi', 'Praveen', 'Kiran', 'Bharath', 'Meher', 'Sandeep'];

function fmt(n) { return '$' + Number(n || 0).toFixed(2); }

function fmtLong(ym) {
  const [y, m] = ym.split('-');
  return new Date(y, m - 1).toLocaleString('default', { month: 'long', year: 'numeric' });
}

function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('default', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatPhone(phone) {
  const d = phone.replace(/\D/g, '');
  if (d.length === 10) return `(${d.slice(0,3)}) ${d.slice(3,6)}-${d.slice(6)}`;
  return phone;
}

function groupStatus(lines) {
  if (lines.every(l => l.status === 'paid'))    return 'paid';
  if (lines.every(l => l.status === 'unpaid'))  return 'unpaid';
  return 'partial';
}

function StatusBadge({ status }) {
  const styles = {
    paid:    { background: '#d4edda', color: '#155724' },
    unpaid:  { background: '#f8d7da', color: '#721c24' },
    partial: { background: '#fff3cd', color: '#856404' },
  };
  return (
    <span style={{ ...styles[status], padding: '3px 10px', borderRadius: 20, fontSize: 12, fontWeight: 600 }}>
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </span>
  );
}

export default function Payments() {
  const [months, setMonths] = useState([]);
  const [selectedMonth, setSelectedMonth] = useState(null);
  const [payments, setPayments] = useState([]);
  const [summary, setSummary] = useState(null);
  const [balances, setBalances] = useState([]);
  const [showBalances, setShowBalances] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [expanded, setExpanded] = useState({});
  const [markingGroup, setMarkingGroup] = useState(null);
  const [payForm, setPayForm] = useState({ amount_paid: '', notes: '' });
  const navigate = useNavigate();

  function loadAll() {
    setLoading(true);
    setLoadError(null);
    Promise.all([
      apiFetch('/api/payments/months').then(r => r.json()),
      apiFetch('/api/payments/balances').then(r => r.json()),
    ]).then(([m, b]) => {
      if (!Array.isArray(m) || !Array.isArray(b)) throw new Error(m?.error || b?.error || 'Unexpected response');
      setMonths(m);
      if (m.length > 0) setSelectedMonth(m[0]);
      setBalances(b);
    }).catch(e => setLoadError(e.message || 'Could not load payments.'))
      .finally(() => setLoading(false));
  }

  useEffect(() => { loadAll(); }, []);

  function refreshBalances() {
    apiFetch('/api/payments/balances').then(r => r.json()).then(setBalances).catch(() => {});
  }

  useEffect(() => { if (selectedMonth) fetchPayments(selectedMonth); }, [selectedMonth]);

  async function fetchPayments(month) {
    try {
      const res = await apiFetch(`/api/payments?month=${month}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load payments');
      setPayments(data.payments || []);
      setSummary(data.summary || null);
    } catch (e) {
      setActionError(e.message || 'Could not load payments for this month.');
    }
  }

  // Group payments by payer_group; ungrouped lines fall into an 'Other' bucket
  function buildGroups() {
    const map = {};
    for (const p of payments) {
      const key = p.payer_group || 'Other';
      if (!map[key]) map[key] = [];
      map[key].push(p);
    }
    // Order: defined groups first, then Other
    const order = [...PAYER_GROUPS.filter(g => map[g]), ...(map['Other'] ? ['Other'] : [])];
    return order.map(name => ({ name, lines: map[name] }));
  }

  function startMarkingGroup(group) {
    const total = group.lines.reduce((s, l) => s + l.amount_owed, 0);
    setMarkingGroup(group.name);
    setPayForm({ amount_paid: total.toFixed(2), notes: '' });
  }

  async function confirmGroupPaid(groupName) {
    setActionError(null);
    try {
      const res = await apiFetch('/api/payments/pay-group', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month: selectedMonth, payer_group: groupName, amount_paid: payForm.amount_paid, notes: payForm.notes }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setActionError(d.error || `Could not record the payment for ${groupName}.`);
        return;
      }
      setMarkingGroup(null);
      fetchPayments(selectedMonth);
      refreshBalances();
    } catch {
      setActionError('Could not reach the backend. The payment was NOT recorded.');
    }
  }

  async function undoGroup(groupName) {
    if (!window.confirm(`Undo payment for ${groupName}?\n\nThis clears the paid amount, date, and notes for ${fmtLong(selectedMonth)} and cannot be recovered.`)) return;
    setActionError(null);
    try {
      const res = await apiFetch('/api/payments/unpay-group', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month: selectedMonth, payer_group: groupName }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setActionError(d.error || `Could not undo the payment for ${groupName}.`);
        return;
      }
      fetchPayments(selectedMonth);
      refreshBalances();
    } catch {
      setActionError('Could not reach the backend. Nothing was changed.');
    }
  }

  const currentIdx = months.indexOf(selectedMonth);
  const groups = buildGroups();
  const allPaid = groups.length > 0 && groups.every(g => groupStatus(g.lines) === 'paid');

  if (loading) return <div className="page"><div className="card loading-card"><div className="spinner" /></div></div>;

  if (loadError) {
    return (
      <div className="page">
        <div className="page-header"><h1>Payments</h1></div>
        <div className="empty-state">
          <div className="empty-icon">⚠️</div>
          <h2>Couldn't load payments</h2>
          <p>{loadError}</p>
          <button className="btn btn-primary" onClick={loadAll}>Retry</button>
        </div>
      </div>
    );
  }

  if (months.length === 0) {
    return (
      <div className="page">
        <div className="page-header"><h1>Payments</h1></div>
        <div className="empty-state">
          <div className="empty-icon">💸</div>
          <h2>No bills saved yet</h2>
          <p>Upload and save a bill first — payment records are created automatically.</p>
          <button className="btn btn-primary" onClick={() => navigate('/upload')}>Upload Bill</button>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Payments</h1>
        <div className="month-nav">
          <button className="btn btn-sm btn-secondary" disabled={currentIdx >= months.length - 1}
            onClick={() => setSelectedMonth(months[currentIdx + 1])}>←</button>
          <span className="month-label">{selectedMonth ? fmtLong(selectedMonth) : '—'}</span>
          <button className="btn btn-sm btn-secondary" disabled={currentIdx <= 0}
            onClick={() => setSelectedMonth(months[currentIdx - 1])}>→</button>
        </div>
      </div>

      {actionError && (
        <div className="alert alert-error" style={{ marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span>⚠ {actionError}</span>
          <button className="btn btn-sm btn-secondary" onClick={() => setActionError(null)}>✕</button>
        </div>
      )}

      {/* Cross-month balance summary */}
      {balances.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: showBalances ? 12 : 0 }}>
            <h2 style={{ margin: 0 }}>Total Balance — All Months</h2>
            <button className="btn btn-sm btn-secondary" onClick={() => setShowBalances(s => !s)}>
              {showBalances ? 'Hide ▲' : 'Show ▼'}
            </button>
          </div>
          {showBalances && (
            <div className="table-scroll">
            <table className="table" style={{ marginTop: 4 }}>
              <thead>
                <tr>
                  <th>Payer</th>
                  <th title="Pre-existing balance entered in Setup Lines">Opening Bal</th>
                  <th title="Sum of monthly bill amounts">Monthly Bills</th>
                  <th title="Opening balance + monthly bills">Total Owed</th>
                  <th>Total Paid</th>
                  <th>Outstanding</th>
                  <th>Months</th>
                </tr>
              </thead>
              <tbody>
                {PAYER_GROUPS.filter(g => balances.find(b => b.payer_group === g)).map(g => {
                  const b = balances.find(x => x.payer_group === g);
                  const hasOpening = b.opening_balance > 0.005;
                  return (
                    <tr key={g}>
                      <td><strong>{g}</strong></td>
                      <td style={{ color: hasOpening ? '#E74C3C' : 'var(--text-muted)', fontWeight: hasOpening ? 600 : 400 }}>
                        {hasOpening ? fmt(b.opening_balance) : '—'}
                      </td>
                      <td>{fmt(b.monthly_owed)}</td>
                      <td style={{ fontWeight: 600 }}>{fmt(b.total_owed)}</td>
                      <td style={{ color: '#27AE60', fontWeight: 600 }}>{fmt(b.total_paid)}</td>
                      <td style={{ color: b.outstanding > 0.01 ? '#E74C3C' : '#27AE60', fontWeight: 600 }}>
                        {b.outstanding > 0.01 ? fmt(b.outstanding) : '✓ Clear'}
                      </td>
                      <td style={{ color: 'var(--text-muted)', fontSize: 12 }}>{b.months.length}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr style={{ background: '#f5f7fa', fontWeight: 700 }}>
                  <td>Total</td>
                  <td style={{ color: balances.some(b => b.opening_balance > 0.005) ? '#E74C3C' : 'var(--text-muted)' }}>
                    {fmt(balances.reduce((s, b) => s + (b.opening_balance || 0), 0))}
                  </td>
                  <td>{fmt(balances.reduce((s, b) => s + (b.monthly_owed || 0), 0))}</td>
                  <td>{fmt(balances.reduce((s, b) => s + b.total_owed, 0))}</td>
                  <td style={{ color: '#27AE60' }}>{fmt(balances.reduce((s, b) => s + b.total_paid, 0))}</td>
                  <td style={{ color: balances.reduce((s, b) => s + b.outstanding, 0) > 0.01 ? '#E74C3C' : '#27AE60' }}>
                    {fmt(balances.reduce((s, b) => s + b.outstanding, 0))}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
            </div>
          )}
        </div>
      )}

      {/* Summary cards */}
      {summary && (
        <div className="summary-cards">
          <div className="summary-card">
            <div className="summary-value">{fmt(summary.total_owed)}</div>
            <div className="summary-label">Total Owed</div>
          </div>
          <div className="summary-card">
            <div className="summary-value" style={{ color: '#27AE60' }}>{fmt(summary.total_paid)}</div>
            <div className="summary-label">Collected</div>
          </div>
          <div className="summary-card">
            <div className="summary-value" style={{ color: summary.outstanding > 0.01 ? '#E74C3C' : '#27AE60' }}>
              {fmt(summary.outstanding)}
            </div>
            <div className="summary-label">Outstanding</div>
          </div>
          <div className="summary-card">
            <div className="summary-value">
              <span style={{ color: '#27AE60' }}>{groups.filter(g => groupStatus(g.lines) === 'paid').length}</span>
              <span style={{ color: 'var(--text-muted)', fontSize: 18 }}> / {groups.length}</span>
            </div>
            <div className="summary-label">Groups Paid</div>
          </div>
        </div>
      )}

      {allPaid && (
        <div className="alert alert-success" style={{ marginBottom: 16, fontWeight: 600 }}>
          All {groups.length} payers have paid for {fmtLong(selectedMonth)}.
        </div>
      )}

      {groups.length === 0 && payments.length > 0 && (
        <div className="alert" style={{ background: '#fff3cd', color: '#856404', border: '1px solid #ffc107', marginBottom: 16 }}>
          No payer groups assigned. Go to <button className="btn btn-sm btn-secondary" style={{ marginLeft: 6 }} onClick={() => navigate('/setup')}>Setup Lines</button> and assign each line to a payer.
        </div>
      )}

      {/* Group cards */}
      {groups.map(group => {
        const totalOwed = group.lines.reduce((s, l) => s + l.amount_owed, 0);
        const totalPaid = group.lines.reduce((s, l) => s + (l.amount_paid || 0), 0);
        const status = groupStatus(group.lines);
        const isExpanded = expanded[group.name];
        const isMarking = markingGroup === group.name;
        const paidAt = group.lines.find(l => l.paid_at)?.paid_at;

        return (
          <div key={group.name} className="card" style={{ marginBottom: 12, borderLeft: `4px solid ${status === 'paid' ? '#27AE60' : status === 'partial' ? '#F39C12' : '#E74C3C'}` }}>
            {/* Group header row */}
            <div className="payment-group-header" style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 16 }}>{group.name}</strong>
                  <StatusBadge status={status} />
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {group.lines.length} line{group.lines.length > 1 ? 's' : ''}
                  </span>
                  {paidAt && status !== 'unpaid' && (
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>· paid {fmtDate(paidAt)}</span>
                  )}
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
                  {group.lines.map(l => l.display_name).join(', ')}
                </div>
              </div>

              <div className="payment-group-amount" style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 20, fontWeight: 700, color: status === 'paid' ? '#27AE60' : 'var(--text)' }}>
                  {fmt(totalOwed)}
                </div>
                {status === 'partial' && (
                  <div style={{ fontSize: 12, color: '#F39C12' }}>paid {fmt(totalPaid)} · owes {fmt(totalOwed - totalPaid)}</div>
                )}
              </div>

              <div className="payment-group-actions" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                {status !== 'paid' ? (
                  <button className="btn btn-primary btn-sm" onClick={() => startMarkingGroup(group)}>
                    Mark Paid
                  </button>
                ) : (
                  <button className="btn btn-secondary btn-sm" onClick={() => undoGroup(group.name)}>
                    Undo
                  </button>
                )}
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => setExpanded(e => ({ ...e, [group.name]: !e[group.name] }))}
                >
                  {isExpanded ? 'Hide lines ▲' : 'Show lines ▼'}
                </button>
              </div>
            </div>

            {/* Inline pay form */}
            {isMarking && (
              <div style={{ marginTop: 12, padding: '12px 0 4px', borderTop: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--att-dark)' }}>{group.name} paid:</span>
                <div className="amount-input-wrap" style={{ width: 120 }}>
                  <span className="dollar">$</span>
                  <input
                    type="number" step="0.01" min="0"
                    className="amount-input"
                    value={payForm.amount_paid}
                    onChange={e => setPayForm(f => ({ ...f, amount_paid: e.target.value }))}
                    style={{ width: 86 }}
                    autoFocus
                  />
                </div>
                <input
                  type="text"
                  placeholder="Notes (e.g. Zelle received)"
                  value={payForm.notes}
                  onChange={e => setPayForm(f => ({ ...f, notes: e.target.value }))}
                  className="form-input"
                  style={{ maxWidth: 240 }}
                />
                <button
                  className="btn btn-primary btn-sm"
                  disabled={!(Number(payForm.amount_paid) > 0)}
                  onClick={() => confirmGroupPaid(group.name)}
                >Confirm</button>
                <button className="btn btn-secondary btn-sm" onClick={() => setMarkingGroup(null)}>Cancel</button>
                {Number(payForm.amount_paid) > 0 && Math.abs(Number(payForm.amount_paid) - totalOwed) > 0.02 && (
                  <span style={{ fontSize: 12, color: '#E67E22' }}>
                    {Number(payForm.amount_paid) < totalOwed
                      ? `Δ −${fmt(totalOwed - Number(payForm.amount_paid))} short`
                      : `Δ +${fmt(Number(payForm.amount_paid) - totalOwed)} over`}
                  </span>
                )}
              </div>
            )}

            {/* Expandable per-line breakdown */}
            {isExpanded && (
              <div className="table-scroll">
              <table className="table" style={{ marginTop: 12, fontSize: 13 }}>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Phone</th>
                    <th>Owed</th>
                    <th>Paid</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {group.lines.map(l => (
                    <tr key={l.id}>
                      <td>{l.display_name}</td>
                      <td className="phone-cell">{formatPhone(l.phone_number)}</td>
                      <td>{fmt(l.amount_owed)}</td>
                      <td style={{ color: l.status !== 'unpaid' ? '#27AE60' : 'var(--text-muted)' }}>
                        {l.status !== 'unpaid' ? fmt(l.amount_paid) : '—'}
                      </td>
                      <td><StatusBadge status={l.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </div>
        );
      })}

      {/* All months quick-select */}
      {months.length > 1 && (
        <div className="card">
          <h2>All Months</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {months.map(m => (
              <button key={m} className={`btn btn-sm ${m === selectedMonth ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setSelectedMonth(m)}>
                {fmtLong(m)}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
