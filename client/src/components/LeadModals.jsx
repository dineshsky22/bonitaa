import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Papa from 'papaparse';
import { api } from '../api.js';
import { useAuth, isManager } from '../auth.jsx';
import { useToast } from '../toast.jsx';
import { SOURCES } from '../constants.js';
import { Modal, Field } from './ui.jsx';
import { fmtDateTime } from '../utils.js';

export function AddLeadModal({ users, onClose, onSaved }) {
  const { user } = useAuth();
  const toast = useToast();
  const [f, setF] = useState({ name: '', phone: '', email: '', city: '', treatment: '', source: 'manual', campaign: '', value: '', notes: '', assigned_to: '' });
  const [dup, setDup] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  const save = async (e, force = false) => {
    e?.preventDefault();
    setBusy(true);
    try {
      await api('/leads', { method: 'POST', body: { ...f, force } });
      toast('Lead added');
      onSaved();
      onClose();
    } catch (err) {
      if (err.status === 409) setDup(err.message);
      else toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Add lead"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          {dup ? (
            <button className="btn btn-primary" disabled={busy} onClick={() => save(null, true)}>
              Add anyway
            </button>
          ) : (
            <button className="btn btn-primary" form="add-lead" disabled={busy}>
              Add lead
            </button>
          )}
        </>
      }
    >
      <form id="add-lead" onSubmit={save} className="stack">
        {dup && <div className="alert">{dup}</div>}
        <div className="grid-2">
          <Field label="Name">
            <input value={f.name} onChange={set('name')} autoFocus />
          </Field>
          <Field label="Phone">
            <input value={f.phone} onChange={set('phone')} inputMode="tel" />
          </Field>
          <Field label="Email">
            <input type="email" value={f.email} onChange={set('email')} />
          </Field>
          <Field label="City">
            <input value={f.city} onChange={set('city')} />
          </Field>
          <Field label="Treatment">
            <input value={f.treatment} onChange={set('treatment')} placeholder="e.g. Hair transplant" />
          </Field>
          <Field label="Source">
            <select value={f.source} onChange={set('source')}>
              {Object.entries(SOURCES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Campaign">
            <input value={f.campaign} onChange={set('campaign')} />
          </Field>
          <Field label="Value (₹)">
            <input type="number" min="0" value={f.value} onChange={set('value')} />
          </Field>
          {isManager(user) && (
            <Field label="Assign to">
              <select value={f.assigned_to} onChange={set('assigned_to')}>
                <option value="">Leave unassigned</option>
                {users
                  .filter((u) => u.active)
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
              </select>
            </Field>
          )}
        </div>
        <Field label="Notes">
          <textarea rows="2" value={f.notes} onChange={set('notes')} />
        </Field>
      </form>
    </Modal>
  );
}

export function ImportCsvModal({ onClose, onSaved }) {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [headers, setHeaders] = useState([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const onFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (r) => {
        setRows(r.data);
        setHeaders(r.meta.fields || []);
      },
      error: (err) => toast(err.message, 'error'),
    });
  };

  const upload = async () => {
    setBusy(true);
    try {
      const r = await api('/leads/import', { method: 'POST', body: { rows } });
      setResult(r);
      onSaved();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Import leads from CSV"
      onClose={onClose}
      footer={
        result ? (
          <button className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        ) : (
          <>
            <button className="btn" onClick={onClose}>
              Cancel
            </button>
            <button className="btn btn-primary" disabled={!rows?.length || busy} onClick={upload}>
              {busy ? 'Importing…' : `Import ${rows?.length || ''} leads`}
            </button>
          </>
        )
      }
    >
      {result ? (
        <div className="stack">
          <div className="alert alert-ok">
            {result.added} leads added. {result.duplicates} already in the CRM (same phone) were skipped
            {result.skipped ? `, ${result.skipped} rows had no name or phone` : ''}.
          </div>
        </div>
      ) : (
        <div className="stack">
          <p className="muted small">
            The first row must be column names. Recognised columns: <b>name, phone, email, city, treatment, campaign, source, value, notes</b>. Leads
            with a phone already in the CRM are skipped.
          </p>
          <input type="file" accept=".csv,text/csv" onChange={onFile} />
          {rows && (
            <div className="muted small">
              Found <b>{rows.length}</b> rows. Columns: {headers.join(', ') || '—'}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

export function AssignModal({ count, users, onClose, onAssign }) {
  const [userId, setUserId] = useState('');
  return (
    <Modal
      title={`Assign ${count} lead${count === 1 ? '' : 's'}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!userId} onClick={() => onAssign(userId)}>
            Assign
          </button>
        </>
      }
    >
      <Field label="Assign to">
        <select value={userId} onChange={(e) => setUserId(e.target.value)} autoFocus>
          <option value="">Choose a team member</option>
          {users
            .filter((u) => u.active)
            .map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.open_leads} open)
              </option>
            ))}
        </select>
      </Field>
    </Modal>
  );
}

export function MetaLeadsModal({ onClose, onSaved }) {
  const { user } = useAuth();
  const toast = useToast();
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/meta/status')
      .then(setStatus)
      .catch((e) => toast(e.message, 'error'));
  }, [toast]);

  const sync = async () => {
    setBusy(true);
    try {
      const r = await api('/meta/sync', { method: 'POST', body: {} });
      toast(`${r.added} new leads from Meta (${r.fetched} checked)`);
      onSaved();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Meta lead ads" onClose={onClose}>
      {!status ? (
        <div className="muted">Loading…</div>
      ) : (
        <div className="stack">
          <ul className="checklist">
            <li className={status.lead_ads ? 'ok' : ''}>Facebook Page connected</li>
            <li className={status.forms.length ? 'ok' : ''}>
              Lead forms: {status.forms.length ? status.forms.length : 'none added'}
            </li>
            <li className={status.pixel ? 'ok' : ''}>Pixel &amp; Conversions API token saved</li>
            <li className={status.capi_enabled ? 'ok' : ''}>Sending lead status updates to Meta</li>
          </ul>
          <p className="muted small">
            New leads arrive automatically through the webhook. Use <b>Sync now</b> to pull any leads that were missed.
            {status.last_event && <> Last Meta activity: {fmtDateTime(status.last_event.created_at)}.</>}
          </p>
          <div className="row gap-sm">
            {isManager(user) && (
              <button className="btn btn-primary" disabled={busy || !status.lead_ads || !status.forms.length} onClick={sync}>
                {busy ? 'Syncing…' : 'Sync now'}
              </button>
            )}
            {isManager(user) && (
              <Link className="btn" to="/settings/meta" onClick={onClose}>
                Meta settings
              </Link>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
