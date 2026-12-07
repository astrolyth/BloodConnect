import { useCallback, useEffect, useState } from 'react';
import { api, errorText, formatDateTime, type AdminUser, type AuditRow } from '../api';
import { isAdmin, useRequireAuth } from '../auth';
import { t } from '../i18n';

const ROLES = ['Donor', 'Coordinator', 'Admin'];

export default function Admin() {
  const me = useRequireAuth(isAdmin);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [query, setQuery] = useState('');
  const fail = (e: unknown) => setMessage({ text: errorText(e), ok: false });
  const loadUsers = useCallback((q: string) => { api<AdminUser[]>(`/api/admin/users?q=${encodeURIComponent(q)}`).then(setUsers, fail); }, []);
  const load = useCallback(() => {
    loadUsers(query);
    api<AuditRow[]>('/api/admin/audit?take=100').then(setAudit, fail);
  }, [loadUsers, query]);
  useEffect(() => { if (me) load(); }, [me?.id]); // once on entry; the search box reloads users on submit
  if (!me) return null;

  const setRole = async (user: AdminUser, role: string) => {
    try {
      await api(`/api/admin/users/${user.id}/role`, 'PUT', { role });
      setMessage({ text: t("{name} is now {role}. They'll be asked to log in again within a minute.", { name: user.name, role: t(role) }), ok: true });
      load();
    } catch (e) {
      setMessage({ text: errorText(e), ok: false });
    }
  };

  return (
    <div className="page stack">
      <header className="page-head">
        <div className="stack-sm">
          <h1 className="h1">{t('Admin')}</h1>
          <p className="muted">{t('Promote hospital coordinators and review who accessed donor data.')}</p>
        </div>
      </header>
      {message && <p className={message.ok ? 'ok-text' : 'error'} role="status">{message.text}</p>}

      <section className="card">
        <h2 className="h3">{t('People')}</h2>
        <form className="field" role="search" onSubmit={e => { e.preventDefault(); loadUsers(query); }}>
          <label htmlFor="admin-user-search">{t('Search by name or email')}</label>
          <input id="admin-user-search" className="input" type="search" value={query} onChange={e => setQuery(e.target.value)} />
        </form>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{t('Name')}</th><th>{t('Email')}</th><th>{t('Blood type')}</th><th>{t('Role')}</th></tr></thead>
            <tbody>
              {users.map(u => (
                <tr key={u.id}>
                  <td>{u.name}</td><td>{u.email}</td><td>{u.bloodGroup || t('None')}</td>
                  <td>
                    <select aria-label={t('Role for {name}', { name: u.name })} className="input" value={u.roles[0] ?? ''} disabled={u.id === me.id} onChange={e => setRole(u, e.target.value)}>
                      {!u.roles.length && <option value="">{t('None')}</option>}
                      {ROLES.map(r => <option key={r} value={r}>{t(r)}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2 className="h3">{t('Audit log, latest 100')}</h2>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{t('When')}</th><th>{t('Who')}</th><th>{t('Action')}</th><th>{t('Subject')}</th><th>{t('Details')}</th></tr></thead>
            <tbody>
              {audit.map(a => (
                <tr key={a.id}>
                  <td>{formatDateTime(a.at)}</td><td>{a.actor ?? t('Anonymous or system')}</td><td><code>{a.action}</code></td>
                  <td className="mono">{a.subjectId?.slice(0, 8) ?? ''}</td><td className="mono">{a.details ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
