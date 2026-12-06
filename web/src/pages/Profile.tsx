import { useCallback, useEffect, useState } from 'react';
import { api, errorText, formatDate, formatDateTime, type InboxItem, type Me } from '../api';
import { useAuth, useRequireAuth } from '../auth';
import { Feedback, Modal } from '../components';
import { useLocator } from '../geo';
import { useRefresh } from '../notifications';
import { Link } from '../router';

type Message = { text: string; ok: boolean } | null;
const today = () => new Date().toISOString().slice(0, 10);

export default function Profile() {
  const me = useRequireAuth();
  const { setMe, logout } = useAuth();
  const [modal, setModal] = useState<'availability' | 'edit' | null>(null);
  const close = useCallback(() => setModal(null), []);
  if (!me) return null;

  const isDonor = me.bloodGroup !== '';
  const eligible = !me.eligibleFrom || me.eligibleFrom <= today();

  return (
    <section className="section">
      <div className="container narrow">
        <div className="page-header">
          <h1 className="page-title">Your Profile</h1>
          <p className="page-subtitle">Manage your information and respond to emergency requests</p>
        </div>

        <div className="profile-grid">
          <div className="stack">
            <div className="card">
              <h2 className="card-title">Personal Information</h2>
              <div className="info-grid">
                <Info label="Name">{me.name}</Info>
                {isDonor && <Info label="Blood Group"><span className="blood-badge">{me.bloodGroup}</span></Info>}
                <Info label="Email">{me.email}</Info>
                <Info label="Phone">{me.phone ?? '—'}</Info>
                <Info label="Address" wide>{me.address || '—'}</Info>
                {isDonor && <>
                  <Info label="Availability" wide>
                    <span id="availability-badge" className={`avail-badge ${me.isAvailable ? 'avail-yes' : 'avail-no'}`}>{me.isAvailable ? 'Available' : 'Unavailable'}</span>
                  </Info>
                  <Info label="Last donation">{me.lastDonationDate ? formatDate(me.lastDonationDate) : 'Not recorded'}</Info>
                  <Info label="Eligibility">{eligible ? 'Eligible to donate' : `Eligible again on ${formatDate(me.eligibleFrom!)}`}</Info>
                  <Info label="Location" wide>
                    {me.latitude == null ? 'Not set: you won\'t be matched to nearby requests. Edit your profile to add it.' : 'Set (shown to others only as an approximate area)'}
                  </Info>
                </>}
              </div>
            </div>
            {isDonor && <Inbox />}
          </div>

          <div className="stack">
            <div className="card">
              <h3 className="card-title">Quick Actions</h3>
              <div className="stack-sm">
                <Link to="/find" className="btn-secondary w-full text-center">Find Donors</Link>
                {isDonor && <button className="btn-primary w-full" onClick={() => setModal('availability')}>Update Availability</button>}
                <button className="btn-secondary w-full" onClick={() => setModal('edit')}>Edit Profile</button>
                <button className="btn-secondary w-full danger" onClick={logout}>Logout</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {modal === 'availability' && <AvailabilityModal me={me} onSaved={setMe} onClose={close} />}
      {modal === 'edit' && <EditModal me={me} onSaved={setMe} onClose={close} />}
    </section>
  );
}

function Info({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return <div className={`info-row ${wide ? 'wide' : ''}`}><span className="info-label">{label}:</span><span className="info-value">{children}</span></div>;
}

function Inbox() {
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { api<InboxItem[]>('/api/requests/inbox').then(setItems, e => setError(errorText(e))); }, []);
  useEffect(load, [load]);
  useRefresh(load);

  const respond = async (id: number, accept: boolean) => {
    try {
      await api(`/api/requests/${id}/respond`, 'POST', { accept });
      load();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div className="card">
      <h2 className="card-title">Emergency Requests Near You</h2>
      {error && <div className="error-message" role="alert">{error}</div>}
      {items?.length === 0 && <p className="field-hint">No open requests match you right now. We'll alert you here when one does.</p>}
      <div className="stack-sm">
        {items?.map(item => (
          <div key={item.requestId} className={`request-card urgency-${item.urgency.toLowerCase()}`}>
            <div className="request-card-top">
              <div>
                <p className="request-hospital">{item.hospital}</p>
                <p className="field-hint">{item.units} unit{item.units === 1 ? '' : 's'} of {item.bloodGroup} · needed by {formatDateTime(item.expiresAt)}</p>
                {item.notes && <p className="field-hint">{item.notes}</p>}
              </div>
              <span className={`urgency-badge ${item.urgency.toLowerCase()}`}>{item.urgency}</span>
            </div>
            {item.status === 'Notified' ? (
              <div className="request-actions">
                <button className="btn-primary" onClick={() => respond(item.requestId, true)}>Accept & share my contact</button>
                <button className="btn-secondary" onClick={() => respond(item.requestId, false)}>Decline</button>
              </div>
            ) : (
              <p className="field-hint">
                You {item.status === 'Accepted' ? 'accepted. The hospital can now see your phone and email.' : 'declined.'}{' '}
                <button className="link-button" onClick={() => respond(item.requestId, item.status !== 'Accepted')}>
                  {item.status === 'Accepted' ? 'Withdraw' : 'Accept instead'}
                </button>
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function AvailabilityModal({ me, onSaved, onClose }: { me: Me; onSaved(me: Me): void; onClose(): void }) {
  const [message, setMessage] = useState<Message>(null);
  const save = async (isAvailable: boolean) => {
    try {
      onSaved(await api<Me>('/api/auth/availability', 'PUT', { isAvailable }));
      setMessage({ text: `Status updated to ${isAvailable ? 'Available' : 'Unavailable'} ✓`, ok: true });
      setTimeout(onClose, 1200);
    } catch (e) {
      setMessage({ text: errorText(e), ok: false });
    }
  };
  return (
    <Modal title="Update Availability" subtitle="Let hospitals know if you're currently able to donate." onClose={onClose}>
      <div className="availability-options">
        <button id="set-available" className={`avail-option-btn avail-option-yes ${me.isAvailable ? 'selected' : ''}`} onClick={() => save(true)}>
          <span className="avail-option-dot" style={{ background: '#22c55e' }} />Available
        </button>
        <button id="set-unavailable" className={`avail-option-btn avail-option-no ${!me.isAvailable ? 'selected' : ''}`} onClick={() => save(false)}>
          <span className="avail-option-dot" style={{ background: '#f97316' }} />Unavailable
        </button>
      </div>
      <Feedback message={message} />
      <div className="modal-actions"><button className="btn-secondary" onClick={onClose}>Cancel</button></div>
    </Modal>
  );
}

function EditModal({ me, onSaved, onClose }: { me: Me; onSaved(me: Me): void; onClose(): void }) {
  const [form, setForm] = useState({ name: me.name, email: me.email, phone: me.phone ?? '', address: me.address, lastDonationDate: me.lastDonationDate ?? '' });
  const [message, setMessage] = useState<Message>(null);
  const [busy, setBusy] = useState(false);
  const locator = useLocator();
  const field = (key: keyof typeof form) => ({ value: form[key], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value }) });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      // Re-geocode only when the address changed or the user asked for their current position.
      const point = locator.point ?? (form.address !== me.address || me.latitude == null ? await locator.resolve(form.address) : null);
      const latitude = point?.lat ?? me.latitude, longitude = point?.lng ?? me.longitude;
      onSaved(await api<Me>('/api/auth/profile', 'PUT', { ...form, lastDonationDate: form.lastDonationDate || null, latitude, longitude }));
      setMessage({ text: 'Profile updated successfully ✓', ok: true });
      setTimeout(onClose, 1200);
    } catch (err) {
      setMessage({ text: errorText(err), ok: false });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Edit Profile" subtitle="Update your personal information." onClose={onClose}>
      <form onSubmit={save}>
        <div className="form-group"><label htmlFor="edit-name" className="form-label">Full Name</label><input id="edit-name" required maxLength={100} className="form-input" {...field('name')} /></div>
        <div className="form-group"><label htmlFor="edit-email" className="form-label">Email</label><input id="edit-email" type="email" required className="form-input" {...field('email')} /></div>
        <div className="form-group"><label htmlFor="edit-phone" className="form-label">Phone</label><input id="edit-phone" type="tel" required className="form-input" {...field('phone')} /></div>
        <div className="form-group">
          <label htmlFor="edit-address" className="form-label">Address</label>
          <input id="edit-address" required maxLength={300} className="form-input" {...field('address')} />
          <button type="button" className="link-button" onClick={locator.locate}>Use my current location</button>
          {locator.status && <p className="field-hint" role="status">{locator.status}</p>}
        </div>
        {me.bloodGroup && (
          <div className="form-group">
            <label htmlFor="edit-last-donation" className="form-label">Last donation date</label>
            <input id="edit-last-donation" type="date" max={today()} className="form-input" {...field('lastDonationDate')} />
          </div>
        )}
        <Feedback message={message} />
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save Changes'}</button>
        </div>
      </form>
    </Modal>
  );
}
