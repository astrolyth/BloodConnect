import { useState } from 'react';
import { api, errorText, type Me } from '../api';
import { useAuth } from '../auth';
import { BloodGroupSelect, HeroSearch } from '../components';
import { useLocator } from '../geo';
import { Link, navigate } from '../router';

export default function Register() {
  const { setMe } = useAuth();
  const [form, setForm] = useState({ name: '', email: '', phone: '', bloodGroup: '', address: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const locator = useLocator();
  const field = (key: keyof typeof form) => ({ value: form[key], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value }) });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const point = await locator.resolve(form.address);
      const me = await api<Me>('/api/auth/register', 'POST', { ...form, latitude: point?.lat ?? null, longitude: point?.lng ?? null });
      setMe(me);
      navigate('/profile');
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
        <div className="form-card form-card-large">
          <div className="form-header">
            <h2 className="form-title">Register as a Donor</h2>
            <p className="form-subtitle">Join our community of life-savers</p>
          </div>
          <form className="auth-form" onSubmit={submit}>
            <div className="form-group">
              <label htmlFor="register-name" className="form-label">Full Name</label>
              <input id="register-name" required maxLength={100} autoComplete="name" placeholder="Enter your full name" className="form-input" {...field('name')} />
            </div>
            <div className="form-group">
              <label htmlFor="register-email" className="form-label">Email Address</label>
              <input id="register-email" type="email" required autoComplete="email" placeholder="your.email@example.com" className="form-input" {...field('email')} />
            </div>
            <div className="form-group">
              <label htmlFor="register-phone" className="form-label">Phone Number</label>
              <input id="register-phone" type="tel" required autoComplete="tel" placeholder="Enter your phone number" className="form-input" {...field('phone')} />
            </div>
            <div className="form-group">
              <label htmlFor="register-blood-group" className="form-label">Blood Group</label>
              <BloodGroupSelect id="register-blood-group" className="form-input" required placeholder="Select Blood Group" value={form.bloodGroup} onChange={v => setForm({ ...form, bloodGroup: v })} />
            </div>
            <div className="form-group">
              <label htmlFor="register-address" className="form-label">Address</label>
              <input id="register-address" required maxLength={300} autoComplete="street-address" placeholder="Area and city, e.g. Dhanmondi, Dhaka" className="form-input" {...field('address')} />
              <button type="button" className="link-button" onClick={locator.locate}>Use my current location instead</button>
              {locator.status && <p className="field-hint" role="status">{locator.status}</p>}
            </div>
            <div className="form-group">
              <label htmlFor="register-password" className="form-label">Password (min 8 characters, with a lowercase letter and a number)</label>
              <input id="register-password" type="password" required minLength={8} autoComplete="new-password" placeholder="Create a strong password" className="form-input" {...field('password')} />
            </div>
            {error && <div className="error-message" role="alert">{error}</div>}
            <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? 'Registering…' : 'Register as Donor'}</button>
            <p className="form-footer">Already have an account? <Link to="/login" className="form-link">Login here</Link></p>
          </form>
          <div className="form-info">
            <p className="form-info-text">Your exact address and contact details are never shown in search. Hospitals see them only after you accept their request.</p>
          </div>
        </div>
      </div>
    </section>
  );
}
