import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { apiFetch } from '../utils/apiFetch';

const COLORS = ['#00A8E0','#E74C3C','#2ECC71','#F39C12','#9B59B6','#1ABC9C','#E67E22','#3498DB','#E91E63'];

function formatPhone(phone) {
  const d = phone.replace(/\D/g, '');
  if (d.length === 10) return `(${d.slice(0,3)}) ${d.slice(3,6)}-${d.slice(6)}`;
  return phone;
}

function fmtShort(ym) {
  const [y, m] = ym.split('-');
  return new Date(y, m - 1).toLocaleString('default', { month: 'short', year: '2-digit' });
}

function fmtLong(ym) {
  const [y, m] = ym.split('-');
  return new Date(y, m - 1).toLocaleString('default', { month: 'long', year: 'numeric' });
}

function fmt(n) { return '$' + Number(n || 0).toFixed(2); }

async function triggerDownload(url, filename) {
  try {
    const res = await apiFetch(url);
    if (!res.ok) return;
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  } catch {}
}

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [payerFilter, setPayerFilter] = useState('All');
  const navigate = useNavigate();

  function load() {
    setLoading(true);
    setError(null);
    apiFetch('/api/dashboard')
      .then(async r => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`);
        return d;
      })
      .then(d => setData(d))
      .catch(e => setError(e.message || 'Could not load the dashboard.'))
      .finally(() => setLoading(false));
  }

  useEffect(() => { load(); }, []);

  if (loading) {
    return <div className="page"><div className="card loading-card"><div className="spinner" /></div></div>;
  }

  if (error) {
    return (
      <div className="page">
        <div className="page-header"><h1>Dashboard</h1></div>
        <div className="empty-state">
          <div className="empty-icon">⚠️</div>
          <h2>Couldn't load the dashboard</h2>
          <p>{error}</p>
          <button className="btn btn-primary" onClick={load}>Retry</button>
        </div>
      </div>
    );
  }

  if (!data || data.monthlyData.length === 0) {
    return (
      <div className="page">
        <div className="page-header"><h1>Dashboard</h1></div>
        <div className="empty-state">
          <div className="empty-icon">📊</div>
          <h2>No bills yet</h2>
          <p>Upload your first AT&T bill to start tracking charges per line.</p>
          <button className="btn btn-primary" onClick={() => navigate('/upload')}>Upload Bill</button>
        </div>
      </div>
    );
  }

  // Unique payer groups present in the data
  const payerGroups = [...new Set(data.lines.map(l => l.payer_group).filter(Boolean))].sort();

  // Filter helpers
  const filteredAverages = payerFilter === 'All'
    ? data.lineAverages
    : data.lineAverages.filter(l => l.payer_group === payerFilter);

  const filteredLines = payerFilter === 'All'
    ? data.lines
    : data.lines.filter(l => l.payer_group === payerFilter);

  const filteredAvgBill = filteredAverages.length > 0
    ? filteredAverages.reduce((s, l) => s + l.avg_owed, 0)
    : 0;

  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="page">
      <div className="page-header">
        <h1>Dashboard</h1>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            className="btn btn-sm btn-secondary"
            onClick={() => triggerDownload('/api/export/csv', `att-bills-${today}.csv`)}
            title="Download all bills and payments as CSV"
          >
            Export CSV
          </button>
          <button
            className="btn btn-sm btn-secondary"
            onClick={() => triggerDownload('/api/export/backup', `att_bills_backup_${today}.db`)}
            title="Download a full database backup"
          >
            Backup DB
          </button>
        </div>
      </div>

      {/* Payer filter */}
      {payerGroups.length > 1 && (
        <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
          {['All', ...payerGroups].map(g => (
            <button
              key={g}
              className={`btn btn-sm ${payerFilter === g ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setPayerFilter(g)}
            >
              {g}
            </button>
          ))}
        </div>
      )}

      {/* All-time averages */}
      <div className="summary-cards">
        <div className="summary-card">
          <div className="summary-value">{fmt(payerFilter === 'All' ? data.avgMonthlyBill : filteredAvgBill)}</div>
          <div className="summary-label">{payerFilter === 'All' ? 'Avg Monthly Bill' : `${payerFilter} Avg / Month`}</div>
        </div>
        <div className="summary-card">
          <div className="summary-value">
            {fmt(filteredAverages.length > 0
              ? filteredAverages.reduce((s, l) => s + l.avg_owed, 0) / filteredAverages.length
              : 0)}
          </div>
          <div className="summary-label">Avg Cost / Line</div>
        </div>
        <div className="summary-card">
          <div className="summary-value">{data.monthlyData.length}</div>
          <div className="summary-label">Months Tracked</div>
        </div>
      </div>

      {/* Average cost per line */}
      {filteredAverages.length > 0 && (
        <div className="card">
          <h2>Average Monthly Cost Per Line
            <span style={{ fontSize: 13, fontWeight: 400, color: 'var(--text-muted)', marginLeft: 10 }}>
              across {data.monthlyData.length} month{data.monthlyData.length !== 1 ? 's' : ''}
            </span>
          </h2>
          <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Name</th>
                <th>Phone</th>
                <th>Payer</th>
                <th>Avg / Month</th>
                <th>Latest Bill</th>
                <th>% of Bill</th>
              </tr>
            </thead>
            <tbody>
              {filteredAverages.map((line, idx) => {
                const base = payerFilter === 'All' ? data.avgMonthlyBill : filteredAvgBill;
                const pct = base > 0 ? (line.avg_owed / base * 100) : 0;
                const lineIdx = data.lines.findIndex(l => l.id === line.id);
                const color = COLORS[(lineIdx >= 0 ? lineIdx : idx) % COLORS.length];
                return (
                  <tr key={line.id}>
                    <td style={{ color: 'var(--text-muted)' }}>{idx + 1}</td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <div style={{ width: 10, height: 10, borderRadius: '50%', background: color, flexShrink: 0 }} />
                        <strong>{line.display_name}</strong>
                      </div>
                    </td>
                    <td className="phone-cell">{formatPhone(line.phone_number)}</td>
                    <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>{line.payer_group || '—'}</td>
                    <td className="line-total">{fmt(line.avg_owed)}</td>
                    <td className="line-total">
                      {fmt(line.latest_owed)}
                      {line.latest_owed > line.avg_owed + 0.01 && (
                        <span style={{ fontSize: 11, color: '#E67E22', marginLeft: 4 }} title="Above average">▲</span>
                      )}
                      {line.latest_owed < line.avg_owed - 0.01 && (
                        <span style={{ fontSize: 11, color: '#27AE60', marginLeft: 4 }} title="Below average">▼</span>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 140 }}>
                        <div style={{ flex: 1, height: 8, borderRadius: 4, background: 'var(--border)' }}>
                          <div style={{ height: '100%', borderRadius: 4, background: color, width: `${Math.max(1, pct)}%` }} />
                        </div>
                        <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 38, textAlign: 'right' }}>
                          {pct.toFixed(1)}%
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={4}><strong>Bill Totals</strong></td>
                <td className="line-total"><strong>{fmt(payerFilter === 'All' ? data.avgMonthlyBill : filteredAvgBill)}</strong></td>
                <td className="line-total">
                  <strong>{fmt(data.monthlyData[data.monthlyData.length - 1]?.total_amount)}</strong>
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
          </div>
        </div>
      )}

      {/* Trend chart */}
      {data.trendData.length >= 2 && (
        <div className="card">
          <h2>Month-over-Month Trend
            {payerFilter !== 'All' && (
              <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--text-muted)', marginLeft: 10 }}>
                {payerFilter} only
              </span>
            )}
          </h2>
          <ResponsiveContainer width="100%" height={320}>
            <LineChart data={data.trendData} margin={{ top: 5, right: 30, left: 10, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="month" tickFormatter={fmtShort} />
              <YAxis tickFormatter={v => '$' + v} />
              <Tooltip formatter={v => ['$' + Number(v).toFixed(2)]} labelFormatter={fmtLong} />
              <Legend />
              {filteredLines.map((line, idx) => {
                const globalIdx = data.lines.findIndex(l => l.id === line.id);
                return (
                  <Line
                    key={line.phone_number}
                    type="monotone"
                    dataKey={line.display_name}
                    stroke={COLORS[(globalIdx >= 0 ? globalIdx : idx) % COLORS.length]}
                    strokeWidth={2}
                    dot={{ r: 4 }}
                    activeDot={{ r: 6 }}
                  />
                );
              })}
              {payerFilter === 'All' && (
                <Line
                  key="Total"
                  type="monotone"
                  dataKey="Total"
                  stroke="#2C3E50"
                  strokeWidth={3}
                  strokeDasharray="6 3"
                  dot={{ r: 5 }}
                  activeDot={{ r: 7 }}
                />
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
