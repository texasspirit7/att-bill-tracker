import { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useParse } from '../ParseContext';
import { apiFetch } from '../utils/apiFetch';

const FIELDS = [
  { key: 'activity_since_last_bill', label: 'Activity',   title: 'Activity since last bill (trade-in promos, upgrade credits, intl charges)' },
  { key: 'plan',                     label: 'Plan',        title: 'Monthly plan charge (net of AutoPay & Signature discounts)' },
  { key: 'equipment',                label: 'Device/EIP',  title: 'Monthly device installment payment' },
  { key: 'add_ons',                  label: 'Add-ons',     title: 'Monthly add-on features (e.g. Next Up)' },
  { key: 'company_fees',             label: 'Co. Fees',    title: 'Company fees & surcharges' },
  { key: 'govt_taxes',               label: 'Govt Taxes',  title: 'Government fees & taxes' },
];

function formatPhone(phone) {
  const d = phone.replace(/\D/g, '');
  if (d.length === 10) return `(${d.slice(0,3)}) ${d.slice(3,6)}-${d.slice(6)}`;
  return phone;
}

function formatMonthLong(ym) {
  const [year, month] = ym.split('-');
  return new Date(year, month - 1).toLocaleString('default', { month: 'long', year: 'numeric' });
}

function activityStyle(val) {
  if (val < 0) return { color: '#27AE60' };
  if (val > 0) return { color: '#E67E22' };
  return {};
}

export default function Review() {
  const { state } = useLocation();
  const navigate = useNavigate();
  const { parsedBill, clearBill } = useParse();
  const [bill, setBill] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [duplicateInfo, setDuplicateInfo] = useState(null); // {error, bill_month, uploaded_at}

  useEffect(() => {
    const source = parsedBill || state?.bill;
    if (!source) { navigate('/upload'); return; }
    const b = { ...source };
    b.lines = b.lines.map(l => ({
      ...l,
      activity_since_last_bill: l.activity_since_last_bill ?? 0,
      plan:         l.plan         ?? 0,
      equipment:    l.equipment    ?? 0,
      add_ons:      l.add_ons      ?? 0,
      company_fees: l.company_fees ?? 0,
      govt_taxes:   l.govt_taxes   ?? 0,
      line_total:   l.line_total   ?? 0,
      account_adjustment: l.account_adjustment ?? 0,
      final_owed:   l.final_owed   ?? 0,
    }));
    setBill(b);
  }, [parsedBill, state, navigate]);

  if (!bill) return null;

  // Lines Claude didn't find in the PDF — auto-filled with $0
  const autoFilledLines = bill.lines.filter(l => l._auto_filled);

  // Editing any charge column recomputes final_owed so edits actually change what gets saved
  function updateField(phoneNumber, field, value) {
    setBill(prev => ({
      ...prev,
      lines: prev.lines.map(l => {
        if (l.phone_number !== phoneNumber) return l;
        const updated = { ...l, [field]: value };
        const lineTotal = FIELDS.reduce((s, f) => s + (Number(updated[f.key]) || 0), 0);
        const adj = Number(updated.account_adjustment) || 0;
        return {
          ...updated,
          line_total: Math.round(lineTotal * 100) / 100,
          final_owed: Math.round((lineTotal + adj) * 100) / 100,
        };
      }),
    }));
  }

  // Editing account_adjustment also recomputes final_owed from the other fields
  function updateAdjustment(phoneNumber, value) {
    setBill(prev => ({
      ...prev,
      lines: prev.lines.map(l => {
        if (l.phone_number !== phoneNumber) return l;
        const adj = Number(value) || 0;
        const lineTotal = FIELDS.reduce((s, f) => s + (Number(l[f.key]) || 0), 0);
        return {
          ...l,
          account_adjustment: adj,
          final_owed: Math.round((lineTotal + adj) * 100) / 100,
        };
      }),
    }));
  }

  function lineOwed(line) {
    return Number(line.final_owed ?? 0);
  }

  const billStatedTotal = Number(bill.total_amount) || 0;
  const calcTotal = bill.lines.reduce((s, l) => s + lineOwed(l), 0);
  const diff = Math.abs(calcTotal - billStatedTotal);
  const tallies = diff < 0.02;

  async function saveBill({ force = false } = {}) {
    setSaving(true);
    setError(null);
    setDuplicateInfo(null);
    try {
      const payload = {
        bill_month:   bill.bill_month,
        total_amount: billStatedTotal,
        force,
        lines: bill.lines.map(l => ({
          phone_number:             l.phone_number,
          final_owed:               lineOwed(l),
          activity_since_last_bill: Number(l.activity_since_last_bill) || 0,
          plan:                     Number(l.plan)         || 0,
          equipment:                Number(l.equipment)    || 0,
          add_ons:                  Number(l.add_ons)      || 0,
          company_fees:             Number(l.company_fees) || 0,
          govt_taxes:               Number(l.govt_taxes)   || 0,
        })),
      };
      const res = await apiFetch('/api/bills/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.status === 409) {
        setDuplicateInfo(data);
        return;
      }
      if (res.ok) {
        clearBill();
        navigate('/payments');
      } else {
        setError(data.error);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Review Bill</h1>
        <span style={{ color: 'var(--text-muted)', fontSize: 15 }}>{formatMonthLong(bill.bill_month)}</span>
        <span className="total-badge" style={{ marginLeft: 'auto' }}>${billStatedTotal.toFixed(2)} bill total</span>
      </div>

      {/* Zero-fill warning — lines Claude didn't find in the PDF */}
      {autoFilledLines.length > 0 && (
        <div className="alert" style={{ background: '#fff3cd', color: '#856404', border: '1px solid #ffc107', marginBottom: 16 }}>
          <strong>⚠ {autoFilledLines.length} line{autoFilledLines.length > 1 ? 's' : ''} not found in this PDF</strong>
          {' '}— {autoFilledLines.map(l => l.display_name).join(', ')} {autoFilledLines.length > 1 ? 'are' : 'is'} showing $0.
          Verify before saving, or adjust the amounts below.
        </div>
      )}

      {/* Duplicate bill confirmation */}
      {duplicateInfo && (
        <div className="alert" style={{ background: '#FEF2F2', color: '#991B1B', border: '1px solid #FECACA', marginBottom: 16 }}>
          <div style={{ marginBottom: 10 }}>
            <strong>Bill already saved</strong> — {duplicateInfo.error}{' '}
            <span style={{ opacity: 0.6, fontSize: 12 }}>
              (saved {new Date(duplicateInfo.uploaded_at).toLocaleDateString()})
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-sm btn-danger" disabled={saving} onClick={() => saveBill({ force: true })}>
              {saving ? 'Saving…' : 'Overwrite anyway'}
            </button>
            <button className="btn btn-sm btn-secondary" onClick={() => setDuplicateInfo(null)}>Cancel</button>
          </div>
        </div>
      )}

      {error && <div className="alert alert-error">{error}</div>}

      {/* Account-level adjustments card */}
      {bill.account_adjustments && bill.account_adjustments.length > 0 && (
        <div className="card" style={{ marginBottom: 16, background: '#f0f8ff', border: '1px solid #bee3f8' }}>
          <h3 style={{ marginBottom: 8, fontSize: 14, color: 'var(--att-dark)' }}>
            Account-Level Adjustments
          </h3>
          <div className="table-scroll">
          <table className="table" style={{ fontSize: 13 }}>
            <thead>
              <tr><th>Description</th><th>Amount</th><th>Applied to</th></tr>
            </thead>
            <tbody>
              {bill.account_adjustments.map((a, i) => {
                const ph = (a.phone_number || '').replace(/\D/g, '');
                const targetLine = ph ? bill.lines.find(l => l.phone_number === ph) : null;
                const targetLabel = targetLine
                  ? (targetLine.display_name || formatPhone(ph))
                  : (ph ? formatPhone(ph) : `all ${bill.lines.length} lines equally`);
                return (
                  <tr key={i}>
                    <td>{a.description}</td>
                    <td style={{ color: a.amount < 0 ? '#27AE60' : '#E74C3C', fontWeight: 600 }}>
                      {a.amount < 0 ? `−$${Math.abs(a.amount).toFixed(2)}` : `+$${Number(a.amount).toFixed(2)}`}
                    </td>
                    <td style={{ color: 'var(--text-muted)' }}>{targetLabel}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </div>
      )}

      <div className="card">
        <p className="review-hint">
          Columns match the AT&T service activity table. <strong>Activity</strong> is green when it's a credit (trade-in / promo), orange when a charge.
          <strong> Acct Adj</strong> is editable — fix any mis-assigned adjustment directly in the table.
          <strong> Final Owed</strong> = line total + adjustment and is what gets saved as the payment amount.
        </p>
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Phone</th>
                {FIELDS.map(f => <th key={f.key} title={f.title}>{f.label}</th>)}
                <th title="Account-level adjustment — editable">Acct Adj</th>
                <th>Final Owed</th>
              </tr>
            </thead>
            <tbody>
              {bill.lines.map(line => (
                <tr
                  key={line.phone_number}
                  style={line._auto_filled ? { background: '#fffbeb' } : {}}
                >
                  <td>
                    <strong>{line.display_name || '—'}</strong>
                    {line._auto_filled && (
                      <span title="Not found in PDF — filled with $0" style={{ marginLeft: 6, fontSize: 11, color: '#856404', background: '#fef3c7', padding: '1px 6px', borderRadius: 4 }}>not in PDF</span>
                    )}
                  </td>
                  <td className="phone-cell">{formatPhone(line.phone_number)}</td>

                  {FIELDS.map(f => {
                    const val = Number(line[f.key]) || 0;
                    const isActivity = f.key === 'activity_since_last_bill';
                    const style = isActivity ? activityStyle(val) : {};
                    return (
                      <td key={f.key}>
                        <div className="amount-input-wrap" style={isActivity && val < 0 ? { borderColor: '#27AE60' } : {}}>
                          <span className="dollar" style={style}>$</span>
                          <input
                            type="number"
                            step="0.01"
                            className="amount-input"
                            value={line[f.key] ?? ''}
                            onChange={e => updateField(line.phone_number, f.key, e.target.value)}
                            style={style}
                          />
                        </div>
                      </td>
                    );
                  })}

                  {/* Account adjustment — now editable */}
                  <td>
                    <div className="amount-input-wrap" style={{
                      borderColor: Number(line.account_adjustment) < 0 ? '#27AE60'
                        : Number(line.account_adjustment) > 0 ? '#E74C3C' : undefined,
                    }}>
                      <span className="dollar" style={{
                        color: Number(line.account_adjustment) < 0 ? '#27AE60'
                          : Number(line.account_adjustment) > 0 ? '#E74C3C' : undefined,
                      }}>$</span>
                      <input
                        type="number"
                        step="0.01"
                        className="amount-input"
                        value={line.account_adjustment ?? 0}
                        onChange={e => updateAdjustment(line.phone_number, e.target.value)}
                        style={{
                          color: Number(line.account_adjustment) < 0 ? '#27AE60'
                            : Number(line.account_adjustment) > 0 ? '#E74C3C' : undefined,
                        }}
                      />
                    </div>
                  </td>

                  <td className="line-total">${lineOwed(line).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2}><strong>Total</strong></td>
                {FIELDS.map(f => <td key={f.key} />)}
                <td />
                <td className="line-total">${calcTotal.toFixed(2)}</td>
              </tr>
              <tr style={{ background: tallies ? '#f0fdf4' : '#fff8f0' }}>
                <td colSpan={2}>
                  <strong>AT&amp;T Bill Total</strong>
                  <span style={{ marginLeft: 8, fontSize: 12, color: 'var(--text-muted)' }}>(from PDF)</span>
                </td>
                {FIELDS.map(f => <td key={f.key} />)}
                <td />
                <td className="line-total grand-total" style={{ color: tallies ? '#27AE60' : '#E67E22' }}>
                  ${billStatedTotal.toFixed(2)}
                  {tallies
                    ? <span style={{ marginLeft: 6, fontSize: 12 }}>✓ matches</span>
                    : <span style={{ marginLeft: 6, fontSize: 12 }}>Δ ${diff.toFixed(2)} off</span>
                  }
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {!tallies && (
          <div className="alert" style={{ background: '#fff3cd', color: '#856404', border: '1px solid #ffc107', marginTop: 16 }}>
            Lines total (${calcTotal.toFixed(2)}) differs from AT&T bill total (${billStatedTotal.toFixed(2)}) by ${diff.toFixed(2)}.
            This may happen if the bill has lines not yet configured in Setup. Adjust any line before saving.
          </div>
        )}

        <div className="review-actions">
          <button className="btn btn-secondary" onClick={() => navigate('/upload')}>Back</button>
          <button className="btn btn-primary" onClick={() => saveBill()} disabled={saving}>
            {saving ? 'Saving...' : 'Save Bill'}
          </button>
        </div>
      </div>
    </div>
  );
}
