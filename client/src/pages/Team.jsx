import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useToast } from '../toast.jsx';
import { ROLES, MENUS, DEFAULT_MENUS, menusOf } from '../constants.js';
import { PageHeader, Modal, Field, PasswordInput } from '../components/ui.jsx';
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
            <table className="table table-cards team-cards">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Phone</th>
                  <th>Role</th>
                  <th>Menu access</th>
                  <th className="num">Open leads</th>
                  <th>Status</th>
                  <th>Added</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className={admin ? '' : 'no-hover'} onClick={admin ? () => setEditing(u) : undefined}>
                    <td className="strong">{u.name}</td>
                    <td className="c-email">{u.email}</td>
                    <td className="c-phone">{u.phone || '—'}</td>
                    <td className="c-role">{ROLES[u.role]}</td>
                    <td className="small c-menus">
                      {u.role === 'admin' ? (
                        <span className="muted">Everything</span>
                      ) : menusOf(u).length ? (
                        MENUS.filter((m) => menusOf(u).includes(m.key))
                          .map((m) => m.label)
                          .join(', ')
                      ) : (
                        <span className="tone-red">None</span>
                      )}
                    </td>
                    <td className="num c-open">{u.open_leads}</td>
                    <td className="c-state">{u.active ? <span className="badge tone-bg-green">Active</span> : <span className="badge tone-bg-gray">Disabled</span>}</td>
                    <td className="muted c-added">{fmtDate(u.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <ChangePassword />
        {admin && <DemoData onChanged={load} />}
        {admin && <SampleCalls />}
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
    menus: user.id ? menusOf(user) : DEFAULT_MENUS,
  });
  const toggleMenu = (key) =>
    setF((s) => ({ ...s, menus: s.menus.includes(key) ? s.menus.filter((m) => m !== key) : [...s.menus, key] }));
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    try {
      if (isNew) await api('/users', { method: 'POST', body: f });
      else await api(`/users/${user.id}`, { method: 'PATCH', body: f });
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
            <input type="email" value={f.email} onChange={set('email')} required />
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
            <PasswordInput value={f.password} onChange={set('password')} required={isNew} minLength={6} autoComplete="new-password" />
          </Field>
        </div>
        <fieldset className="menu-access">
          <legend className="field-label">Menu access</legend>
          {f.role === 'admin' ? (
            <p className="muted small">Admins see every menu, including Team and Meta integration.</p>
          ) : (
            <>
              <div className="menu-access-list">
                {MENUS.map((m) => (
                  <label key={m.key} className="check">
                    <input type="checkbox" checked={f.menus.includes(m.key)} onChange={() => toggleMenu(m.key)} /> {m.label}
                  </label>
                ))}
              </div>
              {!f.menus.length && <p className="tone-red small">With nothing ticked, this person will see no menus after logging in.</p>}
            </>
          )}
        </fieldset>
        {!isNew && (
          <label className="check">
            <input type="checkbox" checked={f.active} onChange={set('active')} /> Account active (can log in and receive leads)
          </label>
        )}
        <p className="muted small">
          Executives see only their own leads and calls. Sales managers see everyone's leads and can assign them. Team and Meta integration are for admins only.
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

function SampleCalls() {
  const toast = useToast();
  const [count, setCount] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/admin/demo-calls')
      .then((r) => setCount(r.calls))
      .catch(() => {});
  }, []);

  const run = async (method) => {
    setBusy(true);
    try {
      const r = await api('/admin/demo-calls', { method });
      setCount(method === 'POST' ? r.calls : 0);
      toast(method === 'POST' ? `${r.calls} sample calls added` : `${r.calls} sample calls removed`);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (count === null) return null;
  return (
    <div className="card narrow stack">
      <div>
        <h2>Sample calls</h2>
        <p className="muted small" style={{ margin: 0 }}>
          Made-up calls with AI summaries for showing the Call monitoring page. They are not linked to any lead. Remove them before going live.
        </p>
      </div>
      <div className="row gap-sm">
        <button className="btn btn-primary" disabled={busy} onClick={() => run('POST')}>
          {count ? 'Refresh for today' : 'Load sample calls'}
        </button>
        {count > 0 && (
          <button className="btn btn-danger-ghost" disabled={busy} onClick={() => run('DELETE')}>
            Remove {count} sample calls
          </button>
        )}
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
          <PasswordInput value={f.current} onChange={(e) => setF((s) => ({ ...s, current: e.target.value }))} required autoComplete="current-password" />
        </Field>
        <Field label="New password">
          <PasswordInput value={f.next} onChange={(e) => setF((s) => ({ ...s, next: e.target.value }))} required minLength={6} autoComplete="new-password" />
        </Field>
      </div>
      <div>
        <button className="btn btn-primary">Change password</button>
      </div>
    </form>
  );
}
