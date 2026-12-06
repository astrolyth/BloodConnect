import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { api, errorText, formatDate, formatDateTime, type InboxItem, type Me } from '../api';
import { useAuth, useRequireAuth } from '../auth';
import { Icon, Modal, Switch, spring } from '../components';
import { useLocator } from '../geo';
import { useRefresh } from '../notifications';

const today = () => new Date().toISOString().slice(0, 10);

export default function Profile() {
  const me = useRequireAuth();
  const { setMe } = useAuth();
  const [editing, setEditing] = useState(false);
  const [availError, setAvailError] = useState('');
  const close = useCallback(() => setEditing(false), []);
  if (!me) return null;

  const isDonor = me.bloodGroup !== '';
  const eligible = !me.eligibleFrom || me.eligibleFrom <= today();

  const setAvailable = async (isAvailable: boolean) => {
    setAvailError('');
    try { setMe(await api<Me>('/api/auth/availability', 'PUT', { isAvailable })); }
    catch (e) { setAvailError(errorText(e)); }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div className="stack-sm">
          <p className="muted">Your profile</p>
          <h1 className="h1">{me.name}</h1>
        </div>
        {isDonor && <span className="big-type" aria-label={`Blood type ${me.bloodGroup}`}>{me.bloodGroup}</span>}
      </header>

      <div className="profile">
        <div className="stack">
          {isDonor && (
            <div className="card stack-sm">
              <Switch
                checked={me.isAvailable} onChange={setAvailable} label="Available to donate"
                detail={me.isAvailable ? 'Hospitals nearby can alert you.' : 'You won\'t be matched to new requests.'}
              />
              {!eligible && <p className="hint">You can donate again on {formatDate(me.eligibleFrom!)}. Until then you won't be matched.</p>}
              {availError && <p className="error" role="alert">{availError}</p>}
            </div>
          )}
          {isDonor && <Inbox />}
        </div>

        <section className="card">
          <h2 className="h3">Details</h2>
          <dl className="facts">
            <dt>Email</dt><dd>{me.email}</dd>
            <dt>Phone</dt><dd>{me.phone ?? 'Not set'}</dd>
            <dt>Address</dt><dd>{me.address || 'Not set'}</dd>
            {isDonor && <>
              <dt>Last donation</dt><dd>{me.lastDonationDate ? formatDate(me.lastDonationDate) : 'Not recorded'}</dd>
              <dt>Location</dt><dd>{me.latitude == null ? 'Not set, so you can\'t be matched to nearby requests' : 'Set. Others see only an approximate area.'}</dd>
            </>}
          </dl>
          <button className="btn btn-ghost btn-block" style={{ marginTop: '1.25rem' }} onClick={() => setEditing(true)}>Edit details</button>
        </section>
      </div>

      <Modal open={editing} title="Edit details" onClose={close}>
        <EditForm me={me} onSaved={m => { setMe(m); close(); }} onCancel={close} />
      </Modal>
    </div>
  );
}

function Inbox() {
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { api<InboxItem[]>('/api/requests/inbox').then(setItems, e => setError(errorText(e))); }, []);
  useEffect(load, [load]);
  useRefresh(load);

  const respond = async (id: number, accept: boolean) => {
    try { await api(`/api/requests/${id}/respond`, 'POST', { accept }); load(); }
    catch (e) { setError(errorText(e)); }
  };

  return (
    <section className="stack-sm" aria-live="polite">
      <h2 className="h3">Requests near you</h2>
      {error && <p className="error" role="alert">{error}</p>}
      {items?.length === 0 && <p className="muted">No open requests match you right now. When one does, it appears here and you get an alert.</p>}
      <AnimatePresence initial={false}>
        {items?.map(item => (
          <motion.article key={item.requestId} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring}
            className={`alert ${item.urgency.toLowerCase()}`}>
            <div className="alert-top">
              <div>
                <h3 className="h3">{item.hospital}</h3>
                <p className="hint">{item.units} unit{item.units === 1 ? '' : 's'} of {item.bloodGroup}, needed by {formatDateTime(item.expiresAt)}</p>
              </div>
              <span className={`urg ${item.urgency.toLowerCase()}`}>{item.urgency}</span>
            </div>
            {item.notes && <p className="muted small">{item.notes}</p>}
            {item.status === 'Notified' ? (
              <div className="actions">
                <button className="btn btn-primary" onClick={() => respond(item.requestId, true)}>Accept and share my contact</button>
                <button className="btn btn-ghost" onClick={() => respond(item.requestId, false)}>Decline</button>
              </div>
            ) : (
              <p className="small">
                <span className={item.status === 'Accepted' ? 'ok-text' : 'muted'}>
                  {item.status === 'Accepted' ? 'You accepted. The hospital can see your phone and email.' : 'You declined.'}
                </span>{' '}
                <button className="btn-text" onClick={() => respond(item.requestId, item.status !== 'Accepted')}>
                  {item.status === 'Accepted' ? 'Withdraw' : 'Accept instead'}
                </button>
              </p>
            )}
          </motion.article>
        ))}
      </AnimatePresence>
    </section>
  );
}

function EditForm({ me, onSaved, onCancel }: { me: Me; onSaved(me: Me): void; onCancel(): void }) {
  const [form, setForm] = useState({ name: me.name, email: me.email, phone: me.phone ?? '', address: me.address, lastDonationDate: me.lastDonationDate ?? '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const locator = useLocator();
  const field = (key: keyof typeof form) => ({ value: form[key], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value }) });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      // Re-geocode only when the address changed or the user asked for their current position.
      const point = locator.point ?? (form.address !== me.address || me.latitude == null ? await locator.resolve(form.address) : null);
      onSaved(await api<Me>('/api/auth/profile', 'PUT', {
        ...form, lastDonationDate: form.lastDonationDate || null,
        latitude: point?.lat ?? me.latitude, longitude: point?.lng ?? me.longitude,
      }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="form" onSubmit={save}>
      <div className="field"><label htmlFor="edit-name">Full name</label><input id="edit-name" className="input" required maxLength={100} {...field('name')} /></div>
      <div className="field"><label htmlFor="edit-email">Email</label><input id="edit-email" className="input" type="email" required {...field('email')} /></div>
      <div className="field"><label htmlFor="edit-phone">Phone</label><input id="edit-phone" className="input" type="tel" required {...field('phone')} /></div>
      <div className="field">
        <label htmlFor="edit-address">Where you live</label>
        <div className="input-row">
          <input id="edit-address" className="input" required maxLength={300} {...field('address')} />
          <button type="button" className="icon-btn" aria-label="Use my current location" title="Use my current location" onClick={() => locator.locate(a => setForm(f => ({ ...f, address: a })))}><Icon name="locate" /></button>
        </div>
        {locator.status && <p className="hint" role="status">{locator.status}</p>}
      </div>
      {me.bloodGroup && (
        <div className="field"><label htmlFor="edit-last-donation">Last donation date</label><input id="edit-last-donation" className="input" type="date" max={today()} {...field('lastDonationDate')} /></div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save details'}</button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
