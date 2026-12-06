import { useCallback, useEffect, useState } from 'react';
import { api, errorText, formatDateTime, URGENCIES, type Dashboard, type RequestDetail } from '../api';
import { isStaff, useRequireAuth } from '../auth';
import { BloodGroupSelect } from '../components';
import { useLocator } from '../geo';
import { useRefresh } from '../notifications';

export default function Requests() {
  const me = useRequireAuth(isStaff);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { api<Dashboard>('/api/dashboard').then(setDashboard, e => setError(errorText(e))); }, []);
  useEffect(() => { if (me) load(); }, [me, load]);
  useRefresh(load);
  if (!me) return null;

  return (
    <section className="section">
      <div className="container">
        <div className="page-header">
          <h1 className="page-title">Emergency Requests</h1>
          <p className="page-subtitle">Post a request and matching donors nearby are alerted instantly. Last {30} days.</p>
        </div>
        {error && <div className="error-message" role="alert">{error}</div>}

        {dashboard && (
          <div className="tiles">
            <Tile label="Open requests" value={dashboard.openRequests} />
            <Tile label="Fill rate" value={`${Math.round(dashboard.fillRate * 100)}%`} hint="Requests where accepted donors covered the units needed" />
            <Tile label="Avg. response time" value={dashboard.avgResponseMinutes == null ? '—' : `${dashboard.avgResponseMinutes} min`} />
          </div>
        )}

        <div className="requests-layout">
          <NewRequestForm onCreated={id => { load(); setSelected(id); }} />
          <div className="stack">
            <div className="card">
              <h2 className="card-title">Your requests</h2>
              {dashboard?.requests.length === 0 && <p className="field-hint">No requests yet.</p>}
              {!!dashboard?.requests.length && (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead><tr><th>Hospital</th><th>Group</th><th>Units</th><th>Urgency</th><th>Status</th><th>Notified</th><th>Accepted</th><th>Declined</th><th /></tr></thead>
                    <tbody>
                      {dashboard.requests.map(r => (
                        <tr key={r.id} className={selected === r.id ? 'selected' : ''}>
                          <td>{r.hospital}</td><td>{r.bloodGroup}</td><td>{r.units}</td>
                          <td><span className={`urgency-badge ${r.urgency.toLowerCase()}`}>{r.urgency}</span></td>
                          <td>{r.status === 'Open' && new Date(r.expiresAt) < new Date() ? 'Expired' : r.status}</td>
                          <td>{r.notified}</td><td>{r.accepted}</td><td>{r.declined}</td>
                          <td><button className="link-button" onClick={() => setSelected(r.id)}>View</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            {selected != null && <RequestPanel id={selected} onChanged={load} />}
          </div>
        </div>
      </div>
    </section>
  );
}

function Tile({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return <div className="tile" title={hint}><div className="tile-value">{value}</div><div className="tile-label">{label}</div></div>;
}

function NewRequestForm({ onCreated }: { onCreated(id: number): void }) {
  const empty = { hospital: '', bloodGroup: '', units: '1', urgency: 'Urgent', radiusKm: '25', expiresInHours: '24', notes: '', location: '' };
  const [form, setForm] = useState(empty);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const locator = useLocator();
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const point = await locator.resolve(form.location || form.hospital);
      if (!point) throw new Error('Couldn\'t find that location. Try the area and city, or use your current location.');
      const created = await api<{ id: number }>('/api/requests', 'POST', {
        hospital: form.hospital, bloodGroup: form.bloodGroup, units: Number(form.units), urgency: form.urgency,
        radiusKm: Number(form.radiusKm), expiresInHours: Number(form.expiresInHours), notes: form.notes || null,
        latitude: point.lat, longitude: point.lng,
      });
      setForm(empty);
      onCreated(created.id);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card" onSubmit={submit}>
      <h2 className="card-title">New request</h2>
      <div className="form-group"><label htmlFor="req-hospital" className="form-label">Hospital</label><input id="req-hospital" required maxLength={200} className="form-input" value={form.hospital} onChange={set('hospital')} /></div>
      <div className="form-group">
        <label htmlFor="req-location" className="form-label">Hospital location</label>
        <input id="req-location" className="form-input" placeholder="Area and city (defaults to the hospital name)" value={form.location} onChange={set('location')} />
        <button type="button" className="link-button" onClick={locator.locate}>Use my current location</button>
        {locator.status && <p className="field-hint" role="status">{locator.status}</p>}
      </div>
      <div className="form-row">
        <div className="form-group"><label htmlFor="req-group" className="form-label">Blood group</label>
          <BloodGroupSelect id="req-group" required className="form-input" placeholder="Select" value={form.bloodGroup} onChange={v => setForm({ ...form, bloodGroup: v })} /></div>
        <div className="form-group"><label htmlFor="req-units" className="form-label">Units</label><input id="req-units" type="number" min={1} max={20} required className="form-input" value={form.units} onChange={set('units')} /></div>
      </div>
      <div className="form-row">
        <div className="form-group"><label htmlFor="req-urgency" className="form-label">Urgency</label>
          <select id="req-urgency" className="form-input" value={form.urgency} onChange={set('urgency')}>{URGENCIES.map(u => <option key={u}>{u}</option>)}</select></div>
        <div className="form-group"><label htmlFor="req-radius" className="form-label">Radius (km)</label><input id="req-radius" type="number" min={1} max={200} required className="form-input" value={form.radiusKm} onChange={set('radiusKm')} /></div>
        <div className="form-group"><label htmlFor="req-expiry" className="form-label">Expires in (h)</label><input id="req-expiry" type="number" min={1} max={168} required className="form-input" value={form.expiresInHours} onChange={set('expiresInHours')} /></div>
      </div>
      <div className="form-group"><label htmlFor="req-notes" className="form-label">Notes for donors (optional)</label><textarea id="req-notes" maxLength={1000} rows={3} className="form-input" value={form.notes} onChange={set('notes')} /></div>
      {error && <div className="error-message" role="alert">{error}</div>}
      <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? 'Posting…' : 'Post request & alert donors'}</button>
    </form>
  );
}

function RequestPanel({ id, onChanged }: { id: number; onChanged(): void }) {
  const [detail, setDetail] = useState<RequestDetail | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { api<RequestDetail>(`/api/requests/${id}`).then(setDetail, e => setError(errorText(e))); }, [id]);
  useEffect(load, [load]);
  useRefresh(load);

  const close = async (fulfilled: boolean) => {
    try {
      await api(`/api/requests/${id}/close`, 'POST', { fulfilled });
      load();
      onChanged();
    } catch (e) {
      setError(errorText(e));
    }
  };

  if (!detail) return error ? <div className="error-message" role="alert">{error}</div> : null;
  return (
    <div className="card">
      <h2 className="card-title">{detail.hospital}: {detail.units} × {detail.bloodGroup}</h2>
      <p className="field-hint">Posted {formatDateTime(detail.createdAt)} · expires {formatDateTime(detail.expiresAt)} · {detail.radiusKm} km radius</p>
      {detail.notes && <p className="field-hint">{detail.notes}</p>}
      {error && <div className="error-message" role="alert">{error}</div>}
      {detail.responses.length === 0 && <p className="field-hint">No donors matched yet. Matching runs right after posting; widen the radius in a new request if none appear.</p>}
      <ul className="response-list">
        {detail.responses.map((r, i) => (
          <li key={i}>
            <span><strong>{r.donorName}</strong> · {r.bloodGroup}</span>
            <span className={`status-${r.status.toLowerCase()}`}>{r.status}</span>
            {r.phone && <span><a href={`tel:${r.phone}`} className="form-link">{r.phone}</a> · <a href={`mailto:${r.email}`} className="form-link">{r.email}</a></span>}
          </li>
        ))}
      </ul>
      {detail.status === 'Open' && (
        <div className="request-actions">
          <button className="btn-primary" onClick={() => close(true)}>Mark fulfilled</button>
          <button className="btn-secondary" onClick={() => close(false)}>Cancel request</button>
        </div>
      )}
    </div>
  );
}
