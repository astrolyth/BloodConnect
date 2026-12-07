import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import { api, type Me } from './api';
import { disablePush } from './push';
import { navigate } from './router';

interface Auth {
  me: Me | null;
  loading: boolean;
  setMe(me: Me | null): void;
  logout(): Promise<void>;
}

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<Me>('/api/auth/me').then(setMe, () => setMe(null)).finally(() => setLoading(false));
  }, []);

  const logout = async () => {
    await disablePush(); // needs the session, so before logging out
    await api('/api/auth/logout', 'POST');
    setMe(null);
    navigate('/');
  };

  return <AuthContext value={{ me, loading, setMe, logout }}>{children}</AuthContext>;
}

export const useAuth = () => use(AuthContext)!;
export const isStaff = (me: Me | null) => !!me?.roles.some(r => r === 'Coordinator' || r === 'Admin');
export const isAdmin = (me: Me | null) => !!me?.roles.includes('Admin');
export const homeFor = (me: Me) => (isStaff(me) ? '/requests' : '/profile');

/** Sends signed-out visitors to the login page; returns the user once known. */
export function useRequireAuth(check: (me: Me) => boolean = () => true) {
  const { me, loading } = useAuth();
  useEffect(() => {
    if (!loading && !me) navigate(`/login?next=${encodeURIComponent(location.pathname)}`, true);
    else if (me && !check(me)) navigate('/', true);
  }, [loading, me]);
  return me && check(me) ? me : null;
}
