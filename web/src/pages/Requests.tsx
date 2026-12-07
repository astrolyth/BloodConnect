import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { api, errorText, formatDateTime, URGENCIES, type Dashboard, type DonorResult, type RequestDetail, type Urgency } from '../api';
import { isStaff, useRequireAuth } from '../auth';
import { Icon, PlaceInput, Segmented, TypePicker, spring } from '../components';
import { useLocator } from '../geo';
import { num, t } from '../i18n';
import { NightMap } from '../map';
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
          <h1 className="h1">{t('Hospital requests')}</h1>
          <p className="muted">{t('Post a request and compatible donors nearby are alerted right away. Figures cover the last 30 days.')}</p>
        </div>
      </header>
      {error && <p className="error" role="alert">{error}</p>}

      {dashboard && (
        <div className="tiles">
          <div className="tile"><b>{num(dashboard.openRequests)}</b><span>{t('Open requests')}</span></div>
          <div className="tile" title={t('Requests where accepted donors covered the units needed')}><b>{num(Math.round(dashboard.fillRate * 100))}%</b><span>{t('Fill rate')}</span></div>
          <div className="tile"><b>{dashboard.avgResponseMinutes == null ? t('None yet') : t('{n} min', { n: dashboard.avgResponseMinutes })}</b><span>{t('Average donor response')}</span></div>
        </div>
      )}

      <div className="staff">
        <NewRequestForm onCreated={id => { load(); setSelected(id); }} />
        <div className="stack">
          <section className="card">
            <h2 className="h3">{t('Your requests')}</h2>
            {dashboard?.requests.length === 0 && <p className="muted">{t('No requests yet. Post one and matched donors appear here as they respond.')}</p>}
            {!!dashboard?.requests.length && (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>{t('Hospital')}</th><th>{t('Type')}</th><th>{t('Units')}</th><th>{t('Urgency')}</th><th>{t('Status')}</th><th>{t('Alerted')}</th><th>{t('Accepted')}</th><th>{t('Donated')}</th><th>{t('Declined')}</th><th /></tr></thead>
                  <tbody>
                    {dashboard.requests.map(r => (
                      <tr key={r.id} className={selected === r.id ? 'sel' : ''}>
                        <td>{r.hospital}</td><td>{r.bloodGroup}</td><td>{num(r.units)}</td>
                        <td><span className={`urg ${r.urgency.toLowerCase()}`}>{t(r.urgency)}</span></td>
                        <td>{t(r.status === 'Open' && new Date(r.expiresAt) < new Date() ? 'Expired' : r.status)}</td>
                        <td>{num(r.notified)}</td><td>{num(r.accepted)}</td><td>{num(r.donated)}</td><td>{num(r.declined)}</td>
                        <td><button className="btn-text" onClick={() => setSelected(r.id)}>{t('View')}</button></td>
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
      if (!point) throw new Error(t("We couldn't find that location. Try the area and city, or use your current location."));
      const created = await api<{ id: number }>('/api/requests', 'POST', {
        hospital: form.hospital, bloodGroup: form.bloodGroup, units: Number(form.units), urgency: form.urgency,
        radiusKm: Number(form.radiusKm), expiresInHours: Number(form.expiresInHours), notes: form.notes || null,
        latitude: point.lat, longitude: point.lng,
      });
      setForm(empty);
      locator.pick(null); // the next request starts with no picked hospital
      onCreated(created.id);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card form" onSubmit={submit}>
      <h2 className="h3">{t('New request')}</h2>
      <div className="field"><label htmlFor="req-hospital">{t('Hospital')}</label><PlaceInput id="req-hospital" className="input" required maxLength={200} hospitals value={form.hospital} onValue={hospital => setForm(f => ({ ...f, hospital }))} onPlace={locator.pick} /></div>
      <div className="field">
        <label htmlFor="req-location">{t('Hospital location')}</label>
        <div className="input-row">
          <PlaceInput id="req-location" className="input" placeholder={t('Area and city, if not in the name')} value={form.location} onValue={location => setForm(f => ({ ...f, location }))} onPlace={locator.pick} />
          <button type="button" className="icon-btn" aria-label={t('Use my current location')} title={t('Use my current location')} onClick={() => locator.locate(a => setForm(f => ({ ...f, location: a })))}><Icon name="locate" /></button>
        </div>
        {locator.status && <p className="hint" role="status">{locator.status}</p>}
      </div>
      <TypePicker name="req-type" legend={t('Blood type needed')} value={form.bloodGroup} onChange={v => setForm({ ...form, bloodGroup: v })} required />
      <Segmented name="req-urgency" legend={t('Urgency')} value={form.urgency} onChange={v => setForm({ ...form, urgency: v })}
        options={URGENCIES.map(u => ({ value: u, label: t(u) }))} />
      {form.urgency !== 'Normal' && <p className="hint">{t(form.urgency === 'Critical'
        ? 'If too few donors accept within 15 minutes, the radius doubles and more donors are alerted.'
        : 'If too few donors accept within an hour, the radius doubles and more donors are alerted.')}</p>}
      <div className="row">
        <div className="field"><label htmlFor="req-units">{t('Units')}</label><input id="req-units" className="input" type="number" min={1} max={20} required value={form.units} onChange={set('units')} /></div>
        <div className="field"><label htmlFor="req-radius">{t('Radius, km')}</label><input id="req-radius" className="input" type="number" min={1} max={200} required value={form.radiusKm} onChange={set('radiusKm')} /></div>
        <div className="field"><label htmlFor="req-expiry">{t('Open for, hours')}</label><input id="req-expiry" className="input" type="number" min={1} max={168} required value={form.expiresInHours} onChange={set('expiresInHours')} /></div>
      </div>
      <div className="field"><label htmlFor="req-notes">{t('Notes for donors (optional)')}</label><textarea id="req-notes" className="input" maxLength={1000} rows={3} value={form.notes} onChange={set('notes')} /></div>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className="btn btn-primary btn-block" disabled={busy}>{busy ? t('Posting…') : t('Post request and alert donors')}</button>
    </form>
  );
}

function RequestPanel({ id, onChanged }: { id: number; onChanged(): void }) {
  const [detail, setDetail] = useState<RequestDetail | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { api<RequestDetail>(`/api/requests/${id}`).then(setDetail, e => setError(errorText(e))); }, [id]);
  useEffect(load, [load]);
  useRefresh(load);

  const act = async (path: string, body?: unknown) => {
    setError('');
    try { await api(`/api/requests/${id}/${path}`, 'POST', body); load(); onChanged(); }
    catch (e) { setError(errorText(e)); }
  };

  // Accepted donors on the live map, at their approximate (~1 km) location. Updates as donors respond (SignalR).
  const center = useMemo(() => detail && { lat: detail.latitude, lng: detail.longitude }, [detail?.latitude, detail?.longitude]);
  const coming = useMemo<DonorResult[]>(() => (detail?.responses ?? [])
    .filter(r => r.approxLatitude != null)
    .map(r => ({ displayName: r.donorName, bloodGroup: r.bloodGroup, approxLatitude: r.approxLatitude, approxLongitude: r.approxLongitude, distanceKm: null, available: true })),
    [detail]);

  if (!detail) return error ? <p className="error" role="alert">{error}</p> : null;
  const donated = detail.responses.filter(r => r.status === 'Donated').length;
  return (
    <section className={`card alert ${detail.urgency.toLowerCase()}`}>
      <div className="alert-top">
        <div>
          <h2 className="h3">{detail.hospital}: {num(detail.units)} × {detail.bloodGroup}</h2>
          <p className="hint">{t('Posted {posted}. Open until {until}, {km} km radius.', { posted: formatDateTime(detail.createdAt), until: formatDateTime(detail.expiresAt), km: detail.radiusKm })}</p>
          {detail.escalations > 0 && <p className="hint">{t('Too few donors accepted, so the radius was widened automatically ({n}×).', { n: detail.escalations })}</p>}
        </div>
        <span className={`urg ${detail.urgency.toLowerCase()}`}>{t(detail.urgency)}</span>
      </div>
      {detail.notes && <p className="muted small">{detail.notes}</p>}

      <div className="panel-map">
        <NightMap center={center} donors={coming} radiusKm={detail.radiusKm} />
        <p className="map-key">{t('{n} on the way, {d} of {u} units donated', { n: coming.length - donated, d: donated, u: detail.units })}</p>
      </div>

      {error && <p className="error" role="alert">{error}</p>}
      {detail.responses.length === 0 && <p className="muted">{t('No donors matched yet. Matching runs right after posting. If none appear, post again with a wider radius.')}</p>}
      <ul className="responses">
        {detail.responses.map(r => (
          <li key={r.id}>
            <span><b>{r.donorName}</b> <span className="muted">{r.bloodGroup}</span></span>
            <span className={`st-${r.status.toLowerCase()}`}>{t(r.status === 'Notified' ? 'Alerted' : r.status)}</span>
            {r.phone && <span className="small"><a href={`tel:${r.phone}`}>{r.phone}</a>, <a href={`mailto:${r.email}`}>{r.email}</a></span>}
            {r.status === 'Accepted' && detail.status !== 'Cancelled' && (
              <button className="btn btn-ghost btn-sm" onClick={() => act(`responses/${r.id}/donated`)}>{t('Record donation')}</button>
            )}
          </li>
        ))}
      </ul>
      {detail.status === 'Open' && (
        <div className="actions">
          <button className="btn btn-vital" onClick={() => act('close', { fulfilled: true })}>{t('Mark fulfilled')}</button>
          <button className="btn btn-ghost" onClick={() => act('close', { fulfilled: false })}>{t('Cancel request')}</button>
        </div>
      )}
    </section>
  );
}
