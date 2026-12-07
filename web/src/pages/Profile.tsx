import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { api, errorText, formatDate, formatDateTime, type DonationRow, type InboxItem, type Me } from '../api';
import { useAuth, useRequireAuth } from '../auth';
import { Icon, Modal, PlaceInput, Switch, spring } from '../components';
import { useLocator } from '../geo';
import { t } from '../i18n';
import { useRefresh } from '../notifications';
import { currentSubscription, disablePush, enablePush, pushSupported } from '../push';

const today = () => new Date().toLocaleDateString('en-CA'); // the device's local date as YYYY-MM-DD (toISOString would be UTC)
const daysUntil = (iso: string) => Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);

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
          <p className="muted">{t('Your profile')}</p>
          <h1 className="h1">{me.name}</h1>
        </div>
        {isDonor && <span className="big-type" aria-label={t('Blood type {type}', { type: me.bloodGroup })}>{me.bloodGroup}</span>}
      </header>

      {!me.emailConfirmed && <ConfirmBanner email={me.email} />}

      <div className="profile">
        <div className="stack">
          {isDonor && (
            <div className="card stack-sm">
              <Switch
                checked={me.isAvailable} onChange={setAvailable} label={t('Available to donate')}
                detail={t(me.isAvailable ? 'Hospitals nearby can alert you.' : "You won't be matched to new requests.")}
              />
              {!eligible && (
                <p className="hint">{t('You can donate again on {date}, in {days} days. Until then you won\'t be matched.', { date: formatDate(me.eligibleFrom!), days: daysUntil(me.eligibleFrom!) })}</p>
              )}
              {availError && <p className="error" role="alert">{availError}</p>}
              <PushSwitch />
            </div>
          )}
          {isDonor && <Inbox />}
        </div>

        <div className="stack">
          <section className="card">
            <h2 className="h3">{t('Details')}</h2>
            <dl className="facts">
              <dt>{t('Email')}</dt><dd>{me.email}</dd>
              <dt>{t('Phone')}</dt><dd>{me.phone ?? t('Not set')}</dd>
              <dt>{t('Address')}</dt><dd>{me.address || t('Not set')}</dd>
              {isDonor && <>
                <dt>{t('Last donation')}</dt><dd>{me.lastDonationDate ? formatDate(me.lastDonationDate) : t('Not recorded')}</dd>
                <dt>{t('Location')}</dt><dd>{t(me.latitude == null ? "Not set, so you can't be matched to nearby requests" : 'Set. Others see only an approximate area.')}</dd>
              </>}
            </dl>
            <button className="btn btn-ghost btn-block" style={{ marginTop: '1.25rem' }} onClick={() => setEditing(true)}>{t('Edit details')}</button>
          </section>
          {isDonor && <Donations key={me.lastDonationDate ?? ''} />}
        </div>
      </div>

      <Modal open={editing} title={t('Edit details')} onClose={close}>
        <EditForm me={me} onSaved={m => { setMe(m); close(); }} onCancel={close} />
      </Modal>
    </div>
  );
}

function ConfirmBanner({ email }: { email: string }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');
  const resend = async () => {
    setState('sending');
    setError('');
    try { await api('/api/auth/confirm/resend', 'POST'); setState('sent'); }
    catch (e) { setError(errorText(e)); setState('idle'); }
  };
  return (
    <div className="alert urgent banner" role="status">
      <div className="alert-top">
        <div className="stack-sm">
          <h2 className="h3">{t('Confirm your email')}</h2>
          <p className="muted small">{t("We sent a link to {email}. Until you open it, hospitals can't find or alert you.", { email })}</p>
        </div>
        {state === 'sent'
          ? <span className="ok-text">{t('Sent. Check your inbox.')}</span>
          : <button className="btn btn-ghost" onClick={resend} disabled={state === 'sending'}>{t(state === 'sending' ? 'Sending…' : 'Send the link again')}</button>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

/** Web Push for this browser: alerts arrive even when no BloodConnect tab is open. */
function PushSwitch() {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const supported = pushSupported();

  useEffect(() => { void currentSubscription().then(s => setOn(!!s && Notification.permission === 'granted')); }, []);

  const toggle = async (next: boolean) => {
    setBusy(true);
    setError('');
    try {
      if (next) await enablePush(); else await disablePush();
      setOn(next);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Switch
        checked={on} onChange={toggle} disabled={!supported || busy} label={t('Alerts on this device')}
        detail={t(!supported
          ? "This browser can't show alerts while closed. On iPhone, add BloodConnect to your home screen first."
          : on ? 'You get a notification even when BloodConnect is closed.' : 'Get a notification even when BloodConnect is closed.')}
      />
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}

function Donations() {
  const [rows, setRows] = useState<DonationRow[] | null>(null);
  const load = useCallback(() => { api<DonationRow[]>('/api/auth/donations').then(setRows, () => setRows([])); }, []);
  useEffect(load, [load]);
  useRefresh(load);
  if (!rows) return null;
  return (
    <section className="card">
      <h2 className="h3">{t(rows.length === 1 ? '{n} donation through BloodConnect' : '{n} donations through BloodConnect', { n: rows.length })}</h2>
      {rows.length === 0
        ? <p className="muted small">{t('When a hospital records your donation, it shows up here and your waiting period starts by itself.')}</p>
        : (
          <ul className="responses">
            {rows.map(r => (
              <li key={r.donatedAt}><span>{r.hospital} <span className="muted">{r.bloodGroup}</span></span><span className="muted">{formatDate(r.donatedAt)}</span></li>
            ))}
          </ul>
        )}
    </section>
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
      <h2 className="h3">{t('Requests near you')}</h2>
      {error && <p className="error" role="alert">{error}</p>}
      {items?.length === 0 && <p className="muted">{t('No open requests match you right now. When one does, it appears here and you get an alert.')}</p>}
      <AnimatePresence initial={false}>
        {items?.map(item => (
          <motion.article key={item.requestId} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring}
            className={`alert ${item.urgency.toLowerCase()}`}>
            <div className="alert-top">
              <div>
                <h3 className="h3">{item.hospital}</h3>
                <p className="hint">{t(item.units === 1 ? '{n} unit of {type}, needed by {when}' : '{n} units of {type}, needed by {when}', { n: item.units, type: item.bloodGroup, when: formatDateTime(item.expiresAt) })}</p>
              </div>
              <span className={`urg ${item.urgency.toLowerCase()}`}>{t(item.urgency)}</span>
            </div>
            {item.notes && <p className="muted small">{item.notes}</p>}
            {item.status === 'Notified' && (
              <div className="actions">
                <button className="btn btn-primary" onClick={() => respond(item.requestId, true)}>{t('Accept and share my contact')}</button>
                <button className="btn btn-ghost" onClick={() => respond(item.requestId, false)}>{t('Decline')}</button>
              </div>
            )}
            {item.status === 'Donated' && <p className="ok-text">{t('The hospital recorded your donation. Thank you.')}</p>}
            {(item.status === 'Accepted' || item.status === 'Declined') && (
              <p className="small">
                <span className={item.status === 'Accepted' ? 'ok-text' : 'muted'}>
                  {t(item.status === 'Accepted' ? 'You accepted. The hospital can see your phone and email.' : 'You declined.')}
                </span>{' '}
                <button className="btn-text" onClick={() => respond(item.requestId, item.status !== 'Accepted')}>
                  {t(item.status === 'Accepted' ? 'Withdraw' : 'Accept instead')}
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
      <div className="field"><label htmlFor="edit-name">{t('Full name')}</label><input id="edit-name" className="input" required maxLength={100} {...field('name')} /></div>
      <div className="field">
        <label htmlFor="edit-email">{t('Email')}</label>
        <input id="edit-email" className="input" type="email" required {...field('email')} />
        {form.email.toLowerCase() !== me.email.toLowerCase() && <p className="hint">{t("We'll send a confirmation link to the new address.")}</p>}
      </div>
      <div className="field"><label htmlFor="edit-phone">{t('Phone')}</label><input id="edit-phone" className="input" type="tel" required {...field('phone')} /></div>
      <div className="field">
        <label htmlFor="edit-address">{t('Where you live')}</label>
        <div className="input-row">
          <PlaceInput id="edit-address" className="input" required maxLength={300} value={form.address} onValue={address => setForm(f => ({ ...f, address }))} onPlace={locator.pick} />
          <button type="button" className="icon-btn" aria-label={t('Use my current location')} title={t('Use my current location')} onClick={() => locator.locate(a => setForm(f => ({ ...f, address: a })))}><Icon name="locate" /></button>
        </div>
        {locator.status && <p className="hint" role="status">{locator.status}</p>}
      </div>
      {me.bloodGroup && (
        <div className="field"><label htmlFor="edit-last-donation">{t('Last donation date')}</label><input id="edit-last-donation" className="input" type="date" max={today()} {...field('lastDonationDate')} /></div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? t('Saving…') : t('Save details')}</button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>{t('Cancel')}</button>
      </div>
    </form>
  );
}
