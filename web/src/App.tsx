import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { isStaff, useAuth } from './auth';
import { AccountMenu, LangSwitch, Logo, spring } from './components';
import { t, useLang } from './i18n';
import { useNotifications } from './notifications';
import { Link, usePathname } from './router';
import Home from './pages/Home';
import Login from './pages/Login';
import Register from './pages/Register';
import FindDonor from './pages/FindDonor';
import Profile from './pages/Profile';
import Requests from './pages/Requests';
import Admin from './pages/Admin';
import { Confirm, Forgot, Reset } from './pages/Account';

const routes: Record<string, () => React.ReactNode> = {
  '/': Home, '/login': Login, '/register': Register, '/find': FindDonor,
  '/profile': Profile, '/requests': Requests, '/admin': Admin,
  '/confirm': Confirm, '/forgot': Forgot, '/reset': Reset,
};
const authPages = ['/login', '/register', '/confirm', '/forgot', '/reset'];
const fullBleed = new Set(['/', '/find', ...authPages]); // pages that draw under the top bar
const noFooter = new Set(['/find', ...authPages]);

export default function App() {
  const pathname = usePathname();
  const lang = useLang(); // re-renders everything below on a language switch
  const { me } = useAuth();
  const [toast, dismissToast] = useNotifications(me);
  const Page = routes[pathname] ?? NotFound;

  useEffect(() => { scrollTo(0, 0); }, [pathname]);
  useEffect(() => { document.title = t('BloodConnect: find blood donors near you'); }, [lang]);

  return (
    <>
      <TopBar pathname={pathname} />
      <AnimatePresence mode="wait">
        <motion.main key={pathname} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }}>
          <Page />
        </motion.main>
      </AnimatePresence>
      {!noFooter.has(pathname) && <Footer />}
      <AnimatePresence>
        {toast && (
          <motion.div className="toast" role="alert" initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }} transition={spring}>
            <span>{toast}</span>
            <button onClick={dismissToast} aria-label={t('Dismiss alert')}>×</button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function TopBar({ pathname }: { pathname: string }) {
  const { me } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(scrollY > 24);
    onScroll();
    addEventListener('scroll', onScroll, { passive: true });
    return () => removeEventListener('scroll', onScroll);
  }, [pathname]);

  const nav = (to: string, label: string) => <Link to={to} aria-current={pathname === to ? 'page' : undefined}>{label}</Link>;
  return (
    <header className={`topbar ${scrolled || !fullBleed.has(pathname) ? 'solid' : ''}`}>
      <Link to="/" className="brand" aria-label={t('BloodConnect home')}><Logo />BloodConnect</Link>
      <nav className="nav" aria-label={t('Main')}>
        {nav('/find', t('Find donors'))}
        {isStaff(me) && nav('/requests', t('Hospital requests'))}
      </nav>
      <LangSwitch />
      <AccountMenu />
    </header>
  );
}

function Footer() {
  return (
    <footer className="footer">
      <span>{t('BloodConnect. Donors decide when their contact details are shared.')}</span>
      <nav aria-label={t('Footer')}>
        <Link to="/find">{t('Find donors')}</Link>
        <Link to="/register">{t('Become a donor')}</Link>
      </nav>
    </footer>
  );
}

function NotFound() {
  return (
    <div className="page stack">
      <h1 className="h1">{t("This page doesn't exist")}</h1>
      <p className="muted">{t('Check the address, or go back to the start.')}</p>
      <div><Link to="/" className="btn btn-ghost">{t('Go to the home page')}</Link></div>
    </div>
  );
}
