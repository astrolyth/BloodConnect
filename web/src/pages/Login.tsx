import { useState } from 'react';
import { api, errorText, type Me } from '../api';
import { homeFor, useAuth } from '../auth';
import { t } from '../i18n';
import { Link, navigate } from '../router';
import { AuthLayout } from './AuthLayout';

export default function Login() {
  const { setMe } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const me = await api<Me>('/api/auth/login', 'POST', { email, password });
      setMe(me);
      const next = new URLSearchParams(location.search).get('next');
      navigate(next?.startsWith('/') && !next.startsWith('//') ? next : homeFor(me)); // same-site paths only
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title={t('Log in')} intro={t('For donors and hospital staff.')}>
      <form className="form" onSubmit={submit}>
        <div className="field">
          <label htmlFor="login-email">{t('Email')}</label>
          <input id="login-email" className="input" type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />
        </div>
        <div className="field">
          <div className="label-row">
            <label htmlFor="login-password">{t('Password')}</label>
            <Link to={`/forgot${email ? `?email=${encodeURIComponent(email)}` : ''}`} className="btn-text small">{t('Forgot your password?')}</Link>
          </div>
          <input id="login-password" className="input" type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {error && <p className="hint">{t('Just signed up? Confirm your email first. After several wrong passwords, wait 5 minutes and try again.')}</p>}
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>{busy ? t('Logging in…') : t('Log in')}</button>
      </form>
      <p className="divider">{t('New to BloodConnect?')}</p>
      <Link to="/register" className="btn btn-ghost btn-block">{t('Create a donor account')}</Link>
    </AuthLayout>
  );
}
