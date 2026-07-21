import { useState, useEffect, useRef } from 'react';
import { apiFetch } from '../utils/apiFetch';


const PAYER_GROUPS = ['Ravi', 'Praveen', 'Kiran', 'Bharath', 'Meher', 'Sandeep'];

function formatPhone(phone) {
  const d = phone.replace(/\D/g, '');
  if (d.length === 10) return `(${d.slice(0,3)}) ${d.slice(3,6)}-${d.slice(6)}`;
  return phone;
}

export default function Setup() {
  const [lines, setLines] = useState([]);
  const [form, setForm] = useState({ phone_number: '', display_name: '' });
  const [editing, setEditing] = useState(null);
  const [message, setMessage] = useState(null);
  const [extracting, setExtracting] = useState(false);
  const [extracted, setExtracted] = useState(null);
  const [balanceInputs, setBalanceInputs] = useState({});
  const [noteInputs, setNoteInputs] = useState({});
  const [payerSettings, setPayerSettings] = useState({});
  const fileInputRef = useRef();

  useEffect(() => { fetchLines(); loadPayerSettings(); }, []);

  function loadPayerSettings() {
    apiFetch('/api/payer-groups').then(r => r.json()).then(d => {
      setPayerSettings(Object.fromEntries(d.groups.map(g => [g.name, g.auto_pay])));
    }).catch(() => {});
  }

  async function toggleAutoPay(name, value) {
    const prev = payerSettings[name];
    setPayerSettings(s => ({ ...s, [name]: value ? 1 : 0 }));
    try {
      const res = await apiFetch(`/api/payer-groups/${name}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ auto_pay: value ? 1 : 0 }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setPayerSettings(s => ({ ...s, [name]: prev })); // revert on failure
      showMessage('error', `Could not update auto-pay for ${name}.`);
    }
  }

  // Sync balanceInputs and noteInputs whenever lines reload
  useEffect(() => {
    setBalanceInputs(prev => {
      const next = { ...prev };
      for (const l of lines) {
        if (!(l.id in next)) next[l.id] = String(l.opening_balance || 0);
      }
      return next;
    });
    setNoteInputs(prev => {
      const next = { ...prev };
      for (const l of lines) {
        if (!(l.id in next)) next[l.id] = l.notes || '';
      }
      return next;
    });
  }, [lines]);

  async function fetchLines() {
    const res = await apiFetch('/api/lines');
    setLines(await res.json());
  }

  async function handleExtractFile(file) {
    if (!file || file.type !== 'application/pdf') {
      showMessage('error', 'Please select a PDF file.');
      return;
    }
    setExtracting(true);
    setExtracted(null);
    const formData = new FormData();
    formData.append('pdf', file);
    try {
      const res = await apiFetch('/api/lines/extract', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) {
        showMessage('error', data.error);
      } else if (!data.lines || data.lines.length === 0) {
        showMessage('error', 'No lines found in the bill. Try a different bill PDF.');
      } else {
        setExtracted(data.lines.map(l => ({ ...l, selected: true })));
      }
    } catch {
      showMessage('error', 'Could not reach the backend. Make sure it is running.');
    } finally {
      setExtracting(false);
      // reset input so same file can be re-uploaded
      fileInputRef.current.value = '';
    }
  }

  function updateExtracted(idx, field, value) {
    setExtracted(prev => prev.map((l, i) => i === idx ? { ...l, [field]: value } : l));
  }

  async function saveExtracted() {
    const toSave = extracted.filter(l => l.selected && l.display_name.trim());
    let saved = 0;
    for (const line of toSave) {
      const res = await apiFetch('/api/lines', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone_number: line.phone_number, display_name: line.display_name.trim() })
      });
      if (res.ok) saved++;
    }
    showMessage('success', `${saved} line${saved !== 1 ? 's' : ''} saved.`);
    setExtracted(null);
    fetchLines();
  }

  async function saveLine(e) {
    e.preventDefault();
    const res = await apiFetch('/api/lines', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form)
    });
    const data = await res.json();
    if (res.ok) {
      showMessage('success', `"${form.display_name}" saved.`);
      setForm({ phone_number: '', display_name: '' });
      setEditing(null);
      fetchLines();
    } else {
      showMessage('error', data.error);
    }
  }

  async function deleteLine(id, name) {
    const warning = `Remove ${name}?\n\nThis permanently deletes their charges and payment records from EVERY saved bill. Past bill totals will no longer match AT&T. This cannot be undone.`;
    if (!window.confirm(warning)) return;
    try {
      const res = await apiFetch(`/api/lines/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        showMessage('error', d.error || 'Could not remove the line.');
        return;
      }
      showMessage('success', `${name} removed.`);
    } catch {
      showMessage('error', 'Could not reach the backend.');
    }
    fetchLines();
  }

  async function patchLine(id, body, label) {
    try {
      const res = await apiFetch(`/api/lines/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        showMessage('error', d.error || `Could not save ${label}.`);
        return false;
      }
      return true;
    } catch {
      showMessage('error', `Could not reach the backend — ${label} was not saved.`);
      return false;
    }
  }

  async function setPayerGroup(id, payer_group) {
    await patchLine(id, { payer_group: payer_group || null }, 'the payer group');
    fetchLines();
  }

  async function saveOpeningBalance(id) {
    const val = Number(balanceInputs[id]) || 0;
    await patchLine(id, { opening_balance: val }, 'the opening balance');
  }

  async function saveNote(id) {
    await patchLine(id, { notes: noteInputs[id] || null }, 'the note');
  }

  function editLine(line) {
    setEditing(line.id);
    setForm({ phone_number: line.phone_number, display_name: line.display_name });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function showMessage(type, text) {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 4000);
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Setup Lines</h1>
        <span className="badge">{lines.length} / 10 configured</span>
      </div>

      {message && <div className={`alert alert-${message.type}`}>{message.text}</div>}

      {/* Import from bill */}
      <div className="card">
        <h2>Import Lines from Bill</h2>
        <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 16 }}>
          Upload any AT&T bill PDF and Claude will extract all phone numbers and names automatically.
          You only need to do this once — lines don't change between bills.
        </p>

        {extracting ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0' }}>
            <div className="spinner" style={{ width: 24, height: 24, borderWidth: 2 }} />
            <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>Reading bill with AI...</span>
          </div>
        ) : extracted ? (
          <>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 12 }}>
              Found {extracted.length} line{extracted.length !== 1 ? 's' : ''}. Edit any names before saving.
            </p>
            <div className="table-scroll">
            <table className="table" style={{ marginBottom: 16 }}>
              <thead>
                <tr>
                  <th style={{ width: 36 }}></th>
                  <th>Phone Number</th>
                  <th>Display Name</th>
                </tr>
              </thead>
              <tbody>
                {extracted.map((line, idx) => (
                  <tr key={idx}>
                    <td>
                      <input
                        type="checkbox"
                        checked={line.selected}
                        onChange={e => updateExtracted(idx, 'selected', e.target.checked)}
                        style={{ width: 16, height: 16, cursor: 'pointer' }}
                      />
                    </td>
                    <td className="phone-cell">{formatPhone(line.phone_number)}</td>
                    <td>
                      <input
                        type="text"
                        className="form-input"
                        value={line.display_name}
                        onChange={e => updateExtracted(idx, 'display_name', e.target.value)}
                        style={{ minWidth: 'unset', width: 220 }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                className="btn btn-primary"
                onClick={saveExtracted}
                disabled={!extracted.some(l => l.selected)}
              >
                Save Selected Lines
              </button>
              <button className="btn btn-secondary" onClick={() => setExtracted(null)}>
                Cancel
              </button>
            </div>
          </>
        ) : (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf"
              style={{ display: 'none' }}
              onChange={e => handleExtractFile(e.target.files[0])}
            />
            <button className="btn btn-primary" onClick={() => fileInputRef.current.click()}>
              Upload Bill PDF to Extract Lines
            </button>
          </>
        )}
      </div>

      {/* Manual add / edit */}
      <div className="card">
        <h2>{editing ? 'Edit Line' : 'Add Line Manually'}</h2>
        <form onSubmit={saveLine} className="form-row">
          <input
            type="text"
            placeholder="Person's name (e.g., Mom, John)"
            value={form.display_name}
            onChange={e => setForm(f => ({ ...f, display_name: e.target.value }))}
            required
            className="form-input"
          />
          <input
            type="text"
            placeholder="10-digit phone number"
            value={form.phone_number}
            onChange={e => setForm(f => ({ ...f, phone_number: e.target.value }))}
            required
            className="form-input"
            maxLength={15}
          />
          <button type="submit" className="btn btn-primary">
            {editing ? 'Update Line' : 'Add Line'}
          </button>
          {editing && (
            <button type="button" className="btn btn-secondary" onClick={() => { setEditing(null); setForm({ phone_number: '', display_name: '' }); }}>
              Cancel
            </button>
          )}
        </form>
      </div>

      {/* Configured lines */}
      {lines.length > 0 ? (
        <div className="card">
          <h2>Configured Lines</h2>
          <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Name</th>
                <th>Phone Number</th>
                <th>Payer</th>
                <th title="Pre-existing balance before the first tracked bill. Positive = they owe money.">Opening Bal</th>
                <th>Notes</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, idx) => (
                <tr key={line.id}>
                  <td style={{ color: 'var(--text-muted)' }}>{idx + 1}</td>
                  <td><strong>{line.display_name}</strong></td>
                  <td className="phone-cell">{formatPhone(line.phone_number)}</td>
                  <td>
                    <select
                      className="form-input"
                      style={{ minWidth: 'unset', width: 120, padding: '4px 8px' }}
                      value={line.payer_group || ''}
                      onChange={e => setPayerGroup(line.id, e.target.value)}
                    >
                      <option value="">— none —</option>
                      {PAYER_GROUPS.map(g => (
                        <option key={g} value={g}>{g}</option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <div className="amount-input-wrap" style={{ width: 110 }}>
                      <span className="dollar">$</span>
                      <input
                        type="number"
                        step="0.01"
                        className="amount-input"
                        value={balanceInputs[line.id] ?? '0'}
                        onChange={e => setBalanceInputs(b => ({ ...b, [line.id]: e.target.value }))}
                        onBlur={() => saveOpeningBalance(line.id)}
                        title="Pre-existing balance. Tab or click away to save."
                        style={{ width: 76 }}
                      />
                    </div>
                  </td>
                  <td>
                    <textarea
                      rows={2}
                      placeholder="e.g. Zelle: @john, pays early"
                      value={noteInputs[line.id] ?? ''}
                      onChange={e => setNoteInputs(n => ({ ...n, [line.id]: e.target.value }))}
                      onBlur={() => saveNote(line.id)}
                      style={{
                        width: 200,
                        fontSize: 12,
                        padding: '4px 8px',
                        border: '1px solid var(--border)',
                        borderRadius: 6,
                        resize: 'vertical',
                        fontFamily: 'inherit',
                        color: 'var(--text)',
                        background: 'var(--bg)',
                        lineHeight: 1.4,
                      }}
                    />
                  </td>
                  <td>
                    <div className="action-row">
                      <button className="btn btn-sm btn-secondary" onClick={() => editLine(line)}>Edit</button>
                      <button className="btn btn-sm btn-danger" onClick={() => deleteLine(line.id, line.display_name)}>Remove</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      ) : (
        <div className="empty-state">
          <div className="empty-icon">📱</div>
          <h2>No lines configured yet</h2>
          <p>Upload a bill PDF above to auto-import all 9 lines, or add them manually.</p>
        </div>
      )}

      {/* Payer group settings */}
      <div className="card">
        <h2>Payer Settings</h2>
        <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 16 }}>
          <strong>Auto-mark paid on save</strong> — when a new bill is saved, lines belonging to that payer group are automatically recorded as paid.
          Useful for the account holder who always pays their own lines.
        </p>
        <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>Payer Group</th>
              <th>Lines</th>
              <th>Auto-mark paid on save</th>
            </tr>
          </thead>
          <tbody>
            {PAYER_GROUPS.map(g => {
              const groupLines = lines.filter(l => l.payer_group === g);
              return (
                <tr key={g}>
                  <td><strong>{g}</strong></td>
                  <td style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                    {groupLines.length > 0 ? groupLines.map(l => l.display_name).join(', ') : '—'}
                  </td>
                  <td>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={!!payerSettings[g]}
                        onChange={e => toggleAutoPay(g, e.target.checked)}
                        style={{ width: 16, height: 16, cursor: 'pointer', accentColor: 'var(--att-blue)' }}
                      />
                      <span style={{ fontSize: 13, color: payerSettings[g] ? '#059669' : 'var(--text-muted)' }}>
                        {payerSettings[g] ? 'Auto-paid' : 'Off'}
                      </span>
                    </label>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}
