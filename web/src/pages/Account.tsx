import { useEffect, useRef, useState } from 'react';
import { api, errorText, type Me } from '../api';
import { useAuth } from '../auth';
import { t } from '../i18n';
import { Link } from '../router';
import { AuthLayout } from './AuthLayout';

const param = (key: string) => new URLSearchParams(location.search).get(key) ?? '';

/** Landing page of the link in the confirmation email. */
export function Confirm() {
  const { me, setMe } = useAuth();
  const [state, setState] = useState<'working' | 'done' | 'failed'>('working');
  const [error, setError] = useState('');
  const sent = useRef(false);

  useEffect(() => {
    if (sent.current) return; // StrictMode runs effects twice; a token works only once
    sent.current = true;
    api('/api/auth/confirm', 'POST', { userId: param('userId'), token: param('token') })
      .then(() => {
        setState('done');
        api<Me>('/api/auth/me').then(setMe, () => undefined); // signed in on this device: refresh the banner
      })
      .catch(e => { setError(errorText(e)); setState('failed'); });
  }, []);

  return (
    <AuthLayout title={t('Confirm your email')} intro={t('One click, and hospitals near you can alert you.')}>
      {state === 'working' && <p className="muted" role="status">{t('Confirming…')}</p>}
      {state === 'done' && (
        <div className="stack-sm" role="status">
          <p className="ok-text">{t('Your email is confirmed. Hospitals near you can now alert you when they need your blood type.')}</p>
          <Link to={me ? '/profile' : '/login'} className="btn btn-primary btn-block">{t(me ? 'Go to your profile' : 'Log in')}</Link>
        </div>
      )}
      {state === 'failed' && (
        <div className="stack-sm">
          <p className="error" role="alert">{error}</p>
          <p className="muted">{t('Lost the link, or did it expire? Use "Forgot your password?" on the login page: setting a new password also confirms your email.')}</p>
          <Link to="/login" className="btn btn-ghost btn-block">{t('Log in')}</Link>
        </div>
      )}
    </AuthLayout>
  );
}

export function Forgot() {
  const [email, setEmail] = useState(param('email'));
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/api/auth/forgot', 'POST', { email });
      setSent(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title={t('Reset your password')} intro={t("Enter your account's email and we'll send you a link to choose a new password.")}>
      {sent ? (
        <div className="stack-sm" role="status">
          <p className="ok-text">{t('If an account uses {email}, a reset link is on its way. It works for 24 hours.', { email })}</p>
          <Link to="/login" className="btn btn-ghost btn-block">{t('Back to log in')}</Link>
        </div>
      ) : (
        <form className="form" onSubmit={submit}>
          <div className="field">
            <label htmlFor="forgot-email">{t('Email')}</label>
            <input id="forgot-email" className="input" type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>{busy ? t('Sending…') : t('Send reset link')}</button>
          <Link to="/login" className="btn-text">{t('Back to log in')}</Link>
        </form>
      )}
    </AuthLayout>
  );
}

/** Landing page of the link in the password reset email. */
export function Reset() {
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/api/auth/reset', 'POST', { email: param('email'), token: param('token'), password });
      setDone(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title={t('Choose a new password')} intro={param('email')}>
      {done ? (
        <div className="stack-sm" role="status">
          <p className="ok-text">{t('Your password is changed. Log in with the new one.')}</p>
          <Link to="/login" className="btn btn-primary btn-block">{t('Log in')}</Link>
        </div>
      ) : (
        <form className="form" onSubmit={submit}>
          <div className="field">
            <label htmlFor="reset-password">{t('New password')}</label>
            <input id="reset-password" className="input" type="password" required minLength={8} autoComplete="new-password" aria-describedby="reset-hint" value={password} onChange={e => setPassword(e.target.value)} />
            <p id="reset-hint" className="hint">{t('At least 8 characters, including a lowercase letter and a number.')}</p>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>{busy ? t('Saving…') : t('Save new password')}</button>
          {error && <Link to="/forgot" className="btn-text">{t('Get a new reset link')}</Link>}
        </form>
      )}
    </AuthLayout>
  );
}
