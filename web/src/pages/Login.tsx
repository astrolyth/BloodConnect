import { useState } from 'react';
import { api, errorText, type Me } from '../api';
import { homeFor, useAuth } from '../auth';
import { HeroSearch } from '../components';
import { Link, navigate } from '../router';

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
      navigate(homeFor(me));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="auth-page">
      <div className="auth-hero-section">
        <h1 className="hero-title">Save Lives Through Blood Donation</h1>
        <p className="hero-subtitle">Connect with nearby blood donors instantly during emergencies. Fast, reliable, and life-saving.</p>
        <HeroSearch />
      </div>
      <div className="auth-form-panel">
        <div className="form-card">
          <div className="form-header">
            <h2 className="form-title">Login to Your Account</h2>
            <p className="form-subtitle">Access your donor or hospital account</p>
          </div>
          <form className="auth-form" onSubmit={submit}>
            <div className="form-group">
              <label htmlFor="login-email" className="form-label">Email</label>
              <input id="login-email" type="email" required autoComplete="email" placeholder="your.email@example.com" className="form-input" value={email} onChange={e => setEmail(e.target.value)} />
            </div>
            <div className="form-group">
              <label htmlFor="login-password" className="form-label">Password</label>
              <input id="login-password" type="password" required autoComplete="current-password" placeholder="Enter your password" className="form-input" value={password} onChange={e => setPassword(e.target.value)} />
            </div>
            {error && <div className="error-message" role="alert">{error}</div>}
            <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? 'Logging in…' : 'Login'}</button>
            <p className="form-footer">Don't have an account? <Link to="/register" className="form-link">Register as a donor</Link></p>
          </form>
        </div>
      </div>
    </section>
  );
}
