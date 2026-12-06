import { useEffect, useState } from 'react';
import { api, type PublicStats } from '../api';
import { HeroSearch } from '../components';
import { Link } from '../router';

const steps = [
  { icon: 'search', title: '1. Search for Donors', text: 'Enter the blood group you need and your location. We include every compatible blood group, not only exact matches.',
    path: 'M10 2a8 8 0 015.293 14.293l5.707 5.707a1 1 0 01-1.414 1.414l-5.707-5.707A8 8 0 1110 2zm0 2a6 6 0 100 12 6 6 0 000-12z' },
  { icon: 'location', title: '2. View on Map', text: 'See donors near you with approximate distance and availability. Exact addresses stay private.',
    path: 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z' },
  { icon: 'heart', title: '3. Request & Connect', text: 'Hospitals post an emergency request. Matching donors are alerted instantly and share contact details only when they accept.',
    path: 'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z' },
];

export default function Home() {
  const [stats, setStats] = useState<PublicStats | null>(null);
  useEffect(() => { api<PublicStats>('/api/stats').then(setStats, () => setStats(null)); }, []);
  const show = (n: number | undefined) => (n === undefined ? '—' : n.toLocaleString());

  return (
    <>
      <section className="hero-section-with-search">
        <div className="hero-overlay">
          <h1 className="hero-title">Save Lives Through Blood Donation</h1>
          <p className="hero-subtitle">Connect with nearby blood donors instantly during emergencies. Fast, reliable, and life-saving.</p>
          <HeroSearch />
        </div>
      </section>

      <section className="section how-it-works-section">
        <div className="container">
          <h2 className="section-title">How BloodConnect Works</h2>
          <p className="section-subtitle">Simple steps to save a life</p>
          <div className="steps-grid">
            {steps.map(s => (
              <div className="step" key={s.icon}>
                <div className={`step-icon ${s.icon}`}>
                  <svg fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d={s.path} /></svg>
                </div>
                <h3 className="step-title">{s.title}</h3>
                <p className="step-description">{s.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="stats-section">
        <div className="container">
          <div className="stats-grid">
            <div className="stat-card"><div className="stat-number">{show(stats?.registeredDonors)}</div><div className="stat-label">Registered Donors</div></div>
            <div className="stat-card"><div className="stat-number">{show(stats?.availableNow)}</div><div className="stat-label">Available to Donate Now</div></div>
            <div className="stat-card"><div className="stat-number">{show(stats?.requestsFulfilled)}</div><div className="stat-label">Requests Fulfilled</div></div>
          </div>
        </div>
      </section>

      <section className="cta-section">
        <div className="container text-center">
          <h2 className="cta-title">Ready to Make a Difference?</h2>
          <p className="cta-subtitle">Join our community of life-savers today and help those in need during emergencies.</p>
          <div className="cta-buttons">
            <Link to="/register" className="btn-secondary">Register as Donor</Link>
            <Link to="/find" className="btn-secondary-outline">Find Blood Now</Link>
          </div>
        </div>
      </section>
    </>
  );
}
