import { useEffect } from 'react';
import { isAdmin, isStaff, useAuth } from './auth';
import { UserIcon } from './components';
import { useNotifications } from './notifications';
import { Link, usePathname } from './router';
import Home from './pages/Home';
import Login from './pages/Login';
import Register from './pages/Register';
import FindDonor from './pages/FindDonor';
import Profile from './pages/Profile';
import Requests from './pages/Requests';
import Admin from './pages/Admin';

const routes: Record<string, () => React.ReactNode> = {
  '/': Home, '/login': Login, '/register': Register, '/find': FindDonor,
  '/profile': Profile, '/requests': Requests, '/admin': Admin,
};

export default function App() {
  const pathname = usePathname();
  const { me } = useAuth();
  const [toast, dismissToast] = useNotifications(me);
  const Page = routes[pathname] ?? NotFound;

  useEffect(() => { scrollTo(0, 0); }, [pathname]);

  return (
    <div className="app-container">
      <Header pathname={pathname} />
      {toast && (
        <div className="toast" role="alert">
          <span>{toast}</span>
          <button onClick={dismissToast} aria-label="Dismiss notification">×</button>
        </div>
      )}
      <main className="main-content"><Page /></main>
      <Footer />
    </div>
  );
}

function Header({ pathname }: { pathname: string }) {
  const { me } = useAuth();
  const nav = (to: string, label: string) => (
    <Link to={to} className={`nav-link ${pathname === to ? 'active' : ''}`} aria-current={pathname === to ? 'page' : undefined}>{label}</Link>
  );
  return (
    <header className="header">
      <div className="header-content">
        <div className="header-inner">
          <Link to="/" className="logo-container">
            <div className="logo-icon">🩸</div>
            <span className="logo">BloodConnect</span>
          </Link>
          <nav className="navigation">
            {nav('/', 'Home')}
            {nav('/find', 'Find Donor')}
            {me ? nav('/profile', 'Profile') : nav('/register', 'Register')}
            {isStaff(me) && nav('/requests', 'Requests')}
            {isAdmin(me) && nav('/admin', 'Admin')}
          </nav>
          {me ? (
            <Link to="/profile" className="login-button">
              <span className="avatar" aria-hidden="true">{me.name.charAt(0).toUpperCase() || '?'}</span>
              {me.name.split(' ')[0]}
            </Link>
          ) : (
            <Link to="/login" className={`login-button ${pathname === '/login' ? 'active' : ''}`}><UserIcon />Login</Link>
          )}
        </div>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="container text-center">
        <div className="logo-container footer-logo">
          <div className="logo-icon">🩸</div>
          <span className="logo">BloodConnect</span>
        </div>
        <p>Connecting donors with those in need, one drop at a time.</p>
        <nav className="footer-links">
          <Link to="/">Home</Link>
          <Link to="/find">Find Donor</Link>
          <Link to="/register">Register</Link>
        </nav>
      </div>
    </footer>
  );
}

function NotFound() {
  return (
    <section className="section">
      <div className="container text-center">
        <h1 className="page-title">Page not found</h1>
        <p className="page-subtitle"><Link to="/" className="form-link">Back to home</Link></p>
      </div>
    </section>
  );
}
