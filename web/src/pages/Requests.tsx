import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { api, errorText, formatDateTime, URGENCIES, type Dashboard, type RequestDetail, type Urgency } from '../api';
import { isStaff, useRequireAuth } from '../auth';
import { Icon, Segmented, TypePicker, spring } from '../components';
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
    <div className="page">
      <header className="page-head">
        <div className="stack-sm">
          <h1 className="h1">Hospital requests</h1>
          <p className="muted">Post a request and compatible donors nearby are alerted right away. Figures cover the last 30 days.</p>
        </div>
      </header>
      {error && <p className="error" role="alert">{error}</p>}

      {dashboard && (
        <div className="tiles">
          <div className="tile"><b>{dashboard.openRequests}</b><span>Open requests</span></div>
          <div className="tile" title="Requests where accepted donors covered the units needed"><b>{Math.round(dashboard.fillRate * 100)}%</b><span>Fill rate</span></div>
          <div className="tile"><b>{dashboard.avgResponseMinutes == null ? 'None yet' : `${dashboard.avgResponseMinutes} min`}</b><span>Average donor response</span></div>
        </div>
      )}

      <div className="staff">
        <NewRequestForm onCreated={id => { load(); setSelected(id); }} />
        <div className="stack">
          <section className="card">
            <h2 className="h3">Your requests</h2>
            {dashboard?.requests.length === 0 && <p className="muted">No requests yet. Post one and matched donors appear here as they respond.</p>}
            {!!dashboard?.requests.length && (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Hospital</th><th>Type</th><th>Units</th><th>Urgency</th><th>Status</th><th>Alerted</th><th>Accepted</th><th>Declined</th><th /></tr></thead>
                  <tbody>
                    {dashboard.requests.map(r => (
                      <tr key={r.id} className={selected === r.id ? 'sel' : ''}>
                        <td>{r.hospital}</td><td>{r.bloodGroup}</td><td>{r.units}</td>
                        <td><span className={`urg ${r.urgency.toLowerCase()}`}>{r.urgency}</span></td>
                        <td>{r.status === 'Open' && new Date(r.expiresAt) < new Date() ? 'Expired' : r.status}</td>
                        <td>{r.notified}</td><td>{r.accepted}</td><td>{r.declined}</td>
                        <td><button className="btn-text" onClick={() => setSelected(r.id)}>View</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <AnimatePresence mode="wait">
            {selected != null && (
              <motion.div key={selected} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring}>
                <RequestPanel id={selected} onChanged={load} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

function NewRequestForm({ onCreated }: { onCreated(id: number): void }) {
  const empty = { hospital: '', bloodGroup: '', units: '1', urgency: 'Urgent' as Urgency, radiusKm: '25', expiresInHours: '24', notes: '', location: '' };
  const [form, setForm] = useState(empty);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const locator = useLocator();
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const point = await locator.resolve(form.location || form.hospital);
      if (!point) throw new Error('We couldn\'t find that location. Try the area and city, or use your current location.');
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
    <form className="card form" onSubmit={submit}>
      <h2 className="h3">New request</h2>
      <div className="field"><label htmlFor="req-hospital">Hospital</label><input id="req-hospital" className="input" required maxLength={200} value={form.hospital} onChange={set('hospital')} /></div>
      <div className="field">
        <label htmlFor="req-location">Hospital location</label>
        <div className="input-row">
          <input id="req-location" className="input" placeholder="Area and city, if not in the name" value={form.location} onChange={set('location')} />
          <button type="button" className="icon-btn" aria-label="Use my current location" title="Use my current location" onClick={() => locator.locate(a => setForm(f => ({ ...f, location: a })))}><Icon name="locate" /></button>
        </div>
        {locator.status && <p className="hint" role="status">{locator.status}</p>}
      </div>
      <TypePicker name="req-type" legend="Blood type needed" value={form.bloodGroup} onChange={v => setForm({ ...form, bloodGroup: v })} required />
      <Segmented name="req-urgency" legend="Urgency" value={form.urgency} onChange={v => setForm({ ...form, urgency: v })}
        options={URGENCIES.map(u => ({ value: u, label: u }))} />
      <div className="row">
        <div className="field"><label htmlFor="req-units">Units</label><input id="req-units" className="input" type="number" min={1} max={20} required value={form.units} onChange={set('units')} /></div>
        <div className="field"><label htmlFor="req-radius">Radius, km</label><input id="req-radius" className="input" type="number" min={1} max={200} required value={form.radiusKm} onChange={set('radiusKm')} /></div>
        <div className="field"><label htmlFor="req-expiry">Open for, hours</label><input id="req-expiry" className="input" type="number" min={1} max={168} required value={form.expiresInHours} onChange={set('expiresInHours')} /></div>
      </div>
      <div className="field"><label htmlFor="req-notes">Notes for donors (optional)</label><textarea id="req-notes" className="input" maxLength={1000} rows={3} value={form.notes} onChange={set('notes')} /></div>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Posting…' : 'Post request and alert donors'}</button>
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
    try { await api(`/api/requests/${id}/close`, 'POST', { fulfilled }); load(); onChanged(); }
    catch (e) { setError(errorText(e)); }
  };

  if (!detail) return error ? <p className="error" role="alert">{error}</p> : null;
  return (
    <section className={`card alert ${detail.urgency.toLowerCase()}`}>
      <div className="alert-top">
        <div>
          <h2 className="h3">{detail.hospital}: {detail.units} × {detail.bloodGroup}</h2>
          <p className="hint">Posted {formatDateTime(detail.createdAt)}. Open until {formatDateTime(detail.expiresAt)}, {detail.radiusKm} km radius.</p>
        </div>
        <span className={`urg ${detail.urgency.toLowerCase()}`}>{detail.urgency}</span>
      </div>
      {detail.notes && <p className="muted small">{detail.notes}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {detail.responses.length === 0 && <p className="muted">No donors matched yet. Matching runs right after posting. If none appear, post again with a wider radius.</p>}
      <ul className="responses">
        {detail.responses.map((r, i) => (
          <li key={i}>
            <span><b>{r.donorName}</b> <span className="muted">{r.bloodGroup}</span></span>
            <span className={`st-${r.status.toLowerCase()}`}>{r.status === 'Notified' ? 'Alerted' : r.status}</span>
            {r.phone && <span className="small"><a href={`tel:${r.phone}`}>{r.phone}</a>, <a href={`mailto:${r.email}`}>{r.email}</a></span>}
          </li>
        ))}
      </ul>
      {detail.status === 'Open' && (
        <div className="actions">
          <button className="btn btn-vital" onClick={() => close(true)}>Mark fulfilled</button>
          <button className="btn btn-ghost" onClick={() => close(false)}>Cancel request</button>
        </div>
      )}
    </section>
  );
}
