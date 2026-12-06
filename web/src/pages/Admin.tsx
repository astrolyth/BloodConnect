import { useCallback, useEffect, useState } from 'react';
import { api, errorText, formatDateTime, type AdminUser, type AuditRow } from '../api';
import { isAdmin, useRequireAuth } from '../auth';

const ROLES = ['Donor', 'Coordinator', 'Admin'];

export default function Admin() {
  const me = useRequireAuth(isAdmin);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const load = useCallback(() => {
    const fail = (e: unknown) => setMessage({ text: errorText(e), ok: false });
    api<AdminUser[]>('/api/admin/users').then(setUsers, fail);
    api<AuditRow[]>('/api/admin/audit?take=100').then(setAudit, fail);
  }, []);
  useEffect(() => { if (me) load(); }, [me, load]);
  if (!me) return null;

  const setRole = async (user: AdminUser, role: string) => {
    try {
      await api(`/api/admin/users/${user.id}/role`, 'PUT', { role });
      setMessage({ text: `${user.name} is now ${role}. They'll be asked to log in again within a minute.`, ok: true });
      load();
    } catch (e) {
      setMessage({ text: errorText(e), ok: false });
    }
  };

  return (
    <div className="page stack">
      <header className="page-head">
        <div className="stack-sm">
          <h1 className="h1">Admin</h1>
          <p className="muted">Promote hospital coordinators and review who accessed donor data.</p>
        </div>
      </header>
      {message && <p className={message.ok ? 'ok-text' : 'error'} role="status">{message.text}</p>}

      <section className="card">
        <h2 className="h3">People</h2>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Name</th><th>Email</th><th>Blood type</th><th>Role</th></tr></thead>
            <tbody>
              {users.map(u => (
                <tr key={u.id}>
                  <td>{u.name}</td><td>{u.email}</td><td>{u.bloodGroup || 'None'}</td>
                  <td>
                    <select aria-label={`Role for ${u.name}`} className="input" value={u.roles[0] ?? ''} disabled={u.id === me.id} onChange={e => setRole(u, e.target.value)}>
                      {!u.roles.length && <option value="">None</option>}
                      {ROLES.map(r => <option key={r}>{r}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2 className="h3">Audit log, latest 100</h2>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Subject</th><th>Details</th></tr></thead>
            <tbody>
              {audit.map(a => (
                <tr key={a.id}>
                  <td>{formatDateTime(a.at)}</td><td>{a.actor ?? 'Anonymous or system'}</td><td><code>{a.action}</code></td>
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
