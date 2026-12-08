import { useState } from 'react';
import { api, errorText, type Me } from '../api';
import { useAuth } from '../auth';
import { t } from '../i18n';
import { Icon, PlaceInput, TypePicker } from '../components';
import { useLocator } from '../geo';
import { Link, navigate } from '../router';
import { AuthLayout } from './AuthLayout';

export default function Register() {
  const { setMe } = useAuth();
  const [form, setForm] = useState({ name: '', email: '', phone: '', bloodGroup: '', address: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const locator = useLocator();
  const field = (key: keyof typeof form) => ({ value: form[key], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value }) });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const point = await locator.resolve(form.address);
      // A profile back means signed in (no email confirmation on this server); 202 with no body means "check your inbox".
      const me = await api<Me | undefined>('/api/auth/register', 'POST', { ...form, latitude: point?.lat ?? null, longitude: point?.lng ?? null });
      if (!me) return setSent(true);
      setMe(me);
      navigate('/profile');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (sent) return (
    <AuthLayout title={t('Check your inbox')} intro={t('We sent a link to {email}. Open it to confirm your email, then log in.', { email: form.email })}>
      <Link to="/login" className="btn btn-primary btn-block">{t('Log in')}</Link>
    </AuthLayout>
  );

  return (
    <AuthLayout title={t('Become a donor')} intro={t('Takes a minute. Your contact details stay hidden until you accept a request.')}>
      <form className="form" onSubmit={submit}>
        <div className="field">
          <label htmlFor="reg-name">{t('Full name')}</label>
          <input id="reg-name" className="input" required maxLength={100} autoComplete="name" {...field('name')} />
        </div>
        <div className="row">
          <div className="field">
            <label htmlFor="reg-email">{t('Email')}</label>
            <input id="reg-email" className="input" type="email" required autoComplete="email" {...field('email')} />
          </div>
          <div className="field">
            <label htmlFor="reg-phone">{t('Phone')}</label>
            <input id="reg-phone" className="input" type="tel" required autoComplete="tel" {...field('phone')} />
          </div>
        </div>
        <TypePicker name="reg-type" legend={t('Your blood type')} value={form.bloodGroup} onChange={v => setForm({ ...form, bloodGroup: v })} required />
        <div className="field">
          <label htmlFor="reg-address">{t('Where you live')}</label>
          <div className="input-row">
            <PlaceInput id="reg-address" className="input" required maxLength={300} placeholder={t('Area and city')}
              value={form.address} onValue={address => setForm(f => ({ ...f, address }))} onPlace={locator.pick} />
            <button type="button" className="icon-btn" aria-label={t('Use my current location')} title={t('Use my current location')} onClick={() => locator.locate(a => setForm(f => ({ ...f, address: a })))}>
              <Icon name="locate" />
            </button>
          </div>
          <p className="hint" role="status">{locator.status || t('Used to match you with hospitals nearby. Others only ever see a rough distance.')}</p>
        </div>
        <div className="field">
          <label htmlFor="reg-password">{t('Password')}</label>
          <input id="reg-password" className="input" type="password" required minLength={8} autoComplete="new-password" aria-describedby="reg-password-hint" {...field('password')} />
          <p id="reg-password-hint" className="hint">{t('At least 8 characters, including a lowercase letter and a number.')}</p>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>{busy ? t('Creating account…') : t('Create donor account')}</button>
      </form>
      <p className="muted small">{t('Already registered?')} <Link to="/login" className="btn-text">{t('Log in')}</Link></p>
    </AuthLayout>
  );
}
