import { useCallback, useEffect, useState } from 'react';
import { api, errorText, formatDateTime, type AdminUser, type AuditRow } from '../api';
import { isAdmin, useRequireAuth } from '../auth';

const ROLES = ['Donor', 'Coordinator', 'Admin'];

export default function Admin() {
  const me = useRequireAuth(isAdmin);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [message, setMessage] = useState('');
  const load = useCallback(() => {
    api<AdminUser[]>('/api/admin/users').then(setUsers, e => setMessage(errorText(e)));
    api<AuditRow[]>('/api/admin/audit?take=100').then(setAudit, e => setMessage(errorText(e)));
  }, []);
  useEffect(() => { if (me) load(); }, [me, load]);
  if (!me) return null;

  const setRole = async (user: AdminUser, role: string) => {
    try {
      await api(`/api/admin/users/${user.id}/role`, 'PUT', { role });
      setMessage(`${user.name} is now ${role}. They'll be asked to sign in again within a minute.`);
      load();
    } catch (e) {
      setMessage(errorText(e));
    }
  };

  return (
    <section className="section">
      <div className="container">
        <div className="page-header">
          <h1 className="page-title">Administration</h1>
          <p className="page-subtitle">Promote hospital coordinators and review who accessed donor data.</p>
        </div>
        {message && <div className="modal-feedback success" role="status">{message}</div>}

        <div className="card">
          <h2 className="card-title">Users</h2>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Name</th><th>Email</th><th>Blood group</th><th>Role</th></tr></thead>
              <tbody>
                {users.map(u => (
                  <tr key={u.id}>
                    <td>{u.name}</td><td>{u.email}</td><td>{u.bloodGroup || '—'}</td>
                    <td>
                      <select aria-label={`Role for ${u.name}`} className="form-input compact" value={u.roles[0] ?? ''} disabled={u.id === me.id} onChange={e => setRole(u, e.target.value)}>
                        {!u.roles.length && <option value="">None</option>}
                        {ROLES.map(r => <option key={r}>{r}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <h2 className="card-title">Audit log (latest 100)</h2>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Subject</th><th>Details</th></tr></thead>
              <tbody>
                {audit.map(a => (
                  <tr key={a.id}>
                    <td>{formatDateTime(a.at)}</td><td>{a.actor ?? 'Anonymous / system'}</td><td><code>{a.action}</code></td>
                    <td className="mono">{a.subjectId?.slice(0, 8) ?? '—'}</td><td className="mono">{a.details ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
