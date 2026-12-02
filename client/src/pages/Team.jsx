import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useToast } from '../toast.jsx';
import { ROLES } from '../constants.js';
import { PageHeader, Modal, Field } from '../components/ui.jsx';
import { fmtDate } from '../utils.js';

export default function Team() {
  const { user } = useAuth();
  const toast = useToast();
  const [users, setUsers] = useState([]);
  const [editing, setEditing] = useState(null); // {} for new user
  const admin = user.role === 'admin';

  const load = useCallback(() => {
    api('/users')
      .then(setUsers)
      .catch((e) => toast(e.message, 'error'));
  }, [toast]);
  useEffect(load, [load]);

  return (
    <>
      <PageHeader title="Team">
        {admin && (
          <button className="btn btn-primary" onClick={() => setEditing({})}>
            Add team member
          </button>
        )}
      </PageHeader>
      <div className="page">
        <div className="card table-card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Phone</th>
                  <th>Role</th>
                  <th className="num">Open leads</th>
                  <th>Status</th>
                  <th>Added</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className={admin ? '' : 'no-hover'} onClick={admin ? () => setEditing(u) : undefined}>
                    <td className="strong">{u.name}</td>
                    <td>{u.email}</td>
                    <td>{u.phone || '—'}</td>
                    <td>{ROLES[u.role]}</td>
                    <td className="num">{u.open_leads}</td>
                    <td>{u.active ? <span className="badge tone-bg-green">Active</span> : <span className="badge tone-bg-gray">Disabled</span>}</td>
                    <td className="muted">{fmtDate(u.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <ChangePassword />
        {admin && <DemoData onChanged={load} />}
      </div>
      {editing && <UserModal user={editing} onClose={() => setEditing(null)} onSaved={load} />}
    </>
  );
}

function UserModal({ user, onClose, onSaved }) {
  const toast = useToast();
  const isNew = !user.id;
  const [f, setF] = useState({
    name: user.name || '',
    email: user.email || '',
    phone: user.phone || '',
    role: user.role || 'executive',
    active: user.active ?? true,
    password: '',
  });
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    try {
      if (isNew) await api('/users', { method: 'POST', body: f });
      else {
        const { email, ...rest } = f;
        await api(`/users/${user.id}`, { method: 'PATCH', body: rest });
      }
      toast(isNew ? 'Team member added' : 'Saved');
      onSaved();
      onClose();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <Modal
      title={isNew ? 'Add team member' : `Edit ${user.name}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" form="user-form">
            Save
          </button>
        </>
      }
    >
      <form id="user-form" className="stack" onSubmit={save}>
        <div className="grid-2">
          <Field label="Name">
            <input value={f.name} onChange={set('name')} required autoFocus />
          </Field>
          <Field label="Email (login)">
            <input type="email" value={f.email} onChange={set('email')} required disabled={!isNew} />
          </Field>
          <Field label="Phone">
            <input value={f.phone} onChange={set('phone')} />
          </Field>
          <Field label="Role">
            <select value={f.role} onChange={set('role')}>
              {Object.entries(ROLES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label={isNew ? 'Password' : 'New password'} hint={isNew ? 'At least 6 characters' : 'Leave empty to keep the current password'}>
            <input type="password" value={f.password} onChange={set('password')} required={isNew} minLength={6} autoComplete="new-password" />
          </Field>
        </div>
        {!isNew && (
          <label className="check">
            <input type="checkbox" checked={f.active} onChange={set('active')} /> Account active (can log in and receive leads)
          </label>
        )}
        <p className="muted small">
          Executives see only their own leads. Sales managers see everything and can assign leads. Admins can also manage the team and Meta settings.
        </p>
      </form>
    </Modal>
  );
}

function DemoData({ onChanged }) {
  const toast = useToast();
  const [status, setStatus] = useState(null);
  const [created, setCreated] = useState(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    api('/admin/demo')
      .then(setStatus)
      .catch(() => {});
  }, []);
  useEffect(refresh, [refresh]);

  const load = async () => {
    setBusy(true);
    try {
      setCreated(await api('/admin/demo', { method: 'POST' }));
      toast('Demo data added');
      refresh();
      onChanged();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    if (!confirm('Delete all demo leads, calls and demo team members? Real data is not touched.')) return;
    setBusy(true);
    try {
      const r = await api('/admin/demo', { method: 'DELETE' });
      toast(`Removed ${r.leads} demo leads and ${r.users} demo users`);
      setCreated(null);
      refresh();
      onChanged();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!status) return null;
  const hasDemo = status.leads > 0 || status.users > 0;

  return (
    <div className="card narrow stack">
      <div>
        <h2>Demo data</h2>
        <p className="muted small" style={{ margin: 0 }}>
          Sample leads, executives and calls for showing the CRM before real leads arrive. Remove them before going live. Real leads are never touched.
        </p>
      </div>
      {hasDemo && (
        <div className="small">
          Currently loaded: <b>{status.leads}</b> demo leads, <b>{status.users}</b> demo team members.
        </div>
      )}
      {created && (
        <div className="alert alert-ok small">
          Demo logins: {[...created.executives, created.manager].join(', ')}
          <br />
          Password for all of them: <b>{created.password}</b> (shown only once)
        </div>
      )}
      <div className="row gap-sm">
        {!hasDemo && (
          <button className="btn btn-primary" disabled={busy || status.total > 0} onClick={load}>
            {busy ? 'Adding…' : 'Load demo data'}
          </button>
        )}
        {hasDemo && (
          <button className="btn btn-danger-ghost" disabled={busy} onClick={clear}>
            {busy ? 'Removing…' : 'Clear demo data'}
          </button>
        )}
        {!hasDemo && status.total > 0 && <span className="muted small">Only available while the CRM has no leads.</span>}
      </div>
    </div>
  );
}

function ChangePassword() {
  const toast = useToast();
  const [f, setF] = useState({ current: '', next: '' });
  const save = async (e) => {
    e.preventDefault();
    try {
      await api('/auth/password', { method: 'POST', body: f });
      toast('Password changed');
      setF({ current: '', next: '' });
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  return (
    <form className="card narrow stack" onSubmit={save}>
      <h2>Change my password</h2>
      <div className="grid-2">
        <Field label="Current password">
          <input type="password" value={f.current} onChange={(e) => setF((s) => ({ ...s, current: e.target.value }))} required autoComplete="current-password" />
        </Field>
        <Field label="New password">
          <input type="password" value={f.next} onChange={(e) => setF((s) => ({ ...s, next: e.target.value }))} required minLength={6} autoComplete="new-password" />
        </Field>
      </div>
      <div>
        <button className="btn btn-primary">Change password</button>
      </div>
    </form>
  );
}
