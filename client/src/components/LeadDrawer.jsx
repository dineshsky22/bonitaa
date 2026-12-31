import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth, isManager } from '../auth.jsx';
import { useToast } from '../toast.jsx';
import { STATUSES, STAGES, CALL_REASONS, CALL_REASON } from '../constants.js';
import { StatusBadge, StageBadge, SourceBadge, Field } from './ui.jsx';
import CallReport, { RecBadge } from './CallReport.jsx';
import { fmtDateTime, toLocalInput, fromLocalInput, duration, waPhone, inr } from '../utils.js';
import { WA_TEMPLATES, greeting, waLink, waTarget } from '../whatsapp.js';

export default function LeadDrawer({ id, users, onClose, onChanged }) {
  const { user } = useAuth();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tapId, setTapId] = useState(null);
  const [edit, setEdit] = useState(null);
  const [log, setLog] = useState({ outcome: 'connected', reason: '', duration_min: '', status: '', follow_up_at: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const [reportId, setReportId] = useState(null);
  const [waOpen, setWaOpen] = useState(false);

  const load = useCallback(() => {
    api(`/leads/${id}`)
      .then((d) => {
        setData(d);
        setEdit({
          name: d.lead.name || '',
          phone: d.lead.phone || '',
          email: d.lead.email || '',
          city: d.lead.city || '',
          treatment: d.lead.treatment || '',
          status: d.lead.status,
          stage: d.lead.stage,
          value: d.lead.value || 0,
          follow_up_at: toLocalInput(d.lead.follow_up_at),
          assigned_to: d.lead.assigned_to || '',
          notes: d.lead.notes || '',
        });
      })
      .catch((e) => setError(e.message));
  }, [id]);

  useEffect(load, [load]);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const startCall = async () => {
    try {
      const call = await api(`/leads/${id}/calls/tap`, { method: 'POST' });
      setTapId(call.id);
    } catch (e) {
      toast(e.message, 'error');
    }
    window.location.href = `tel:${data.lead.phone}`;
  };

  const saveCall = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/leads/${id}/calls`, {
        method: 'POST',
        body: {
          call_id: tapId,
          outcome: log.outcome,
          reason: log.outcome === 'not_connected' ? log.reason || undefined : undefined,
          duration_min: log.duration_min,
          status: log.status || undefined,
          follow_up_at: log.follow_up_at ? fromLocalInput(log.follow_up_at) : undefined,
          notes: log.notes,
        },
      });
      setTapId(null);
      setLog({ outcome: 'connected', reason: '', duration_min: '', status: '', follow_up_at: '', notes: '' });
      toast('Call saved');
      load();
      onChanged?.();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveDetails = async (e) => {
    e.preventDefault();
    setBusy(true);
    const l = data.lead;
    const body = {};
    for (const k of ['name', 'phone', 'email', 'city', 'treatment', 'notes', 'status', 'stage']) {
      if ((edit[k] || '') !== (l[k] || '')) body[k] = edit[k];
    }
    if (Number(edit.value) !== Number(l.value)) body.value = edit.value;
    if (fromLocalInput(edit.follow_up_at) !== (l.follow_up_at ? new Date(l.follow_up_at).toISOString() : null))
      body.follow_up_at = fromLocalInput(edit.follow_up_at);
    if (isManager(user) && String(edit.assigned_to || '') !== String(l.assigned_to || '')) body.assigned_to = edit.assigned_to || null;
    // when status and stage are both edited, let the stage follow the status
    if (body.status && body.stage) delete body.stage;
    if (!Object.keys(body).length) {
      setBusy(false);
      return toast('Nothing changed');
    }
    try {
      await api(`/leads/${id}`, { method: 'PATCH', body });
      toast('Lead updated');
      load();
      onChanged?.();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!confirm('Delete this lead permanently?')) return;
    try {
      await api(`/leads/${id}`, { method: 'DELETE' });
      toast('Lead deleted');
      onChanged?.();
      onClose();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const l = data?.lead;
  const set = (k) => (e) => setEdit((s) => ({ ...s, [k]: e.target.value }));
  const setL = (k) => (e) => setLog((s) => ({ ...s, [k]: e.target.value }));

  return (
    <div className="drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Lead details">
        {!l && !error && <div className="pad muted">Loading…</div>}
        {error && <div className="pad error-text">{error}</div>}
        {l && (
          <>
            <div className="drawer-head">
              <div>
                <h2>{l.name || 'No name'}</h2>
                <div className="drawer-sub">
                  <StatusBadge status={l.status} /> <StageBadge stage={l.stage} /> <SourceBadge source={l.source} />
                </div>
              </div>
              <button className="icon-btn" onClick={onClose} aria-label="Close">
                ✕
              </button>
            </div>

            <div className="drawer-body">
              <div className="contact-row">
                <div>
                  <div className="contact-phone">{l.phone || 'No phone'}</div>
                  <div className="muted small">{[l.email, l.city].filter(Boolean).join(' · ')}</div>
                </div>
                {l.phone && (
                  <div className="row gap-sm">
                    <button className="btn btn-primary" onClick={startCall}>
                      Call
                    </button>
                    <button className="btn" onClick={() => setWaOpen((o) => !o)} aria-expanded={waOpen}>
                      WhatsApp
                    </button>
                  </div>
                )}
              </div>
              {l.phone && waOpen && (
                <div className="wa-menu">
                  <div className="muted small">Pick a message. WhatsApp opens with it ready, then tap Send.</div>
                  {WA_TEMPLATES.map((t) => (
                    <a
                      key={t.key}
                      className="wa-item"
                      href={waLink(waPhone(l.phone), t.text(greeting(l.name)))}
                      target={waTarget}
                      rel="noreferrer"
                      onClick={() => setWaOpen(false)}
                    >
                      <span className="strong">{t.label}</span>
                      <span className="muted small wa-preview">{t.text(greeting(l.name))}</span>
                    </a>
                  ))}
                  <a className="wa-item" href={waLink(waPhone(l.phone))} target={waTarget} rel="noreferrer" onClick={() => setWaOpen(false)}>
                    <span className="strong">Open chat only</span>
                    <span className="muted small">No message, type your own</span>
                  </a>
                </div>
              )}

              <dl className="facts">
                <dt>Treatment</dt>
                <dd>{l.treatment || '—'}</dd>
                <dt>Campaign</dt>
                <dd>{l.campaign || '—'}</dd>
                {l.adset && (
                  <>
                    <dt>Ad set / Ad</dt>
                    <dd>
                      {l.adset} / {l.ad_name || '—'}
                    </dd>
                  </>
                )}
                {l.form_name && (
                  <>
                    <dt>Lead form</dt>
                    <dd>{l.form_name}</dd>
                  </>
                )}
                <dt>Assigned to</dt>
                <dd>{l.assigned_name || 'Not assigned'}</dd>
                <dt>Value</dt>
                <dd>{inr(l.value)}</dd>
                <dt>Created</dt>
                <dd>{fmtDateTime(l.created_at)}</dd>
                <dt>First call</dt>
                <dd>{fmtDateTime(l.first_called_at)}</dd>
              </dl>

              <section className="drawer-section">
                <h3>{tapId ? 'How did the call go?' : 'Log a call'}</h3>
                <form onSubmit={saveCall} className="stack">
                  <div className="seg">
                    {[
                      ['connected', 'Connected'],
                      ['not_connected', 'Not connected'],
                      ['missed', 'Missed incoming'],
                    ].map(([k, label]) => (
                      <button type="button" key={k} className={log.outcome === k ? 'on' : ''} onClick={() => setLog((s) => ({ ...s, outcome: k }))}>
                        {label}
                      </button>
                    ))}
                  </div>
                  {log.outcome === 'not_connected' && (
                    <div className="field">
                      <span className="field-label">Reason</span>
                      <div className="seg seg-sm reason-chips">
                        {CALL_REASONS.map((r) => (
                          <button
                            type="button"
                            key={r.key}
                            className={log.reason === r.key ? 'on' : ''}
                            onClick={() => setLog((s) => ({ ...s, reason: s.reason === r.key ? '' : r.key }))}
                          >
                            {r.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="grid-2">
                    {log.outcome === 'connected' && (
                      <Field label="Talk time (minutes)">
                        <input type="number" min="0" step="0.5" value={log.duration_min} onChange={setL('duration_min')} />
                      </Field>
                    )}
                    <Field label="New status">
                      <select value={log.status} onChange={setL('status')}>
                        <option value="">Keep ({STATUSES.find((s) => s.key === l.status)?.label})</option>
                        {STATUSES.map((s) => (
                          <option key={s.key} value={s.key}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Next follow-up">
                      <input type="datetime-local" value={log.follow_up_at} onChange={setL('follow_up_at')} />
                    </Field>
                  </div>
                  <Field label="Call notes">
                    <textarea rows="2" value={log.notes} onChange={setL('notes')} placeholder="What did the customer say?" />
                  </Field>
                  <div>
                    <button className="btn btn-primary" disabled={busy}>
                      Save call
                    </button>
                  </div>
                </form>
              </section>

              <section className="drawer-section">
                <h3>Lead details</h3>
                <form onSubmit={saveDetails} className="stack">
                  <div className="grid-2">
                    <Field label="Name">
                      <input value={edit.name} onChange={set('name')} />
                    </Field>
                    <Field label="Phone">
                      <input value={edit.phone} onChange={set('phone')} />
                    </Field>
                    <Field label="Email">
                      <input type="email" value={edit.email} onChange={set('email')} />
                    </Field>
                    <Field label="City">
                      <input value={edit.city} onChange={set('city')} />
                    </Field>
                    <Field label="Treatment">
                      <input value={edit.treatment} onChange={set('treatment')} />
                    </Field>
                    <Field label="Value (₹)">
                      <input type="number" min="0" value={edit.value} onChange={set('value')} />
                    </Field>
                    <Field label="Status">
                      <select value={edit.status} onChange={set('status')}>
                        {STATUSES.map((s) => (
                          <option key={s.key} value={s.key}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Pipeline stage">
                      <select value={edit.stage} onChange={set('stage')}>
                        {STAGES.map((s) => (
                          <option key={s.key} value={s.key}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Follow-up">
                      <input type="datetime-local" value={edit.follow_up_at} onChange={set('follow_up_at')} />
                    </Field>
                    {isManager(user) && (
                      <Field label="Assigned to">
                        <select value={edit.assigned_to} onChange={set('assigned_to')}>
                          <option value="">Not assigned</option>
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
                    <textarea rows="3" value={edit.notes} onChange={set('notes')} />
                  </Field>
                  <div className="row between">
                    <button className="btn btn-primary" disabled={busy}>
                      Save changes
                    </button>
                    {user.role === 'admin' && (
                      <button type="button" className="btn btn-danger-ghost" onClick={remove}>
                        Delete lead
                      </button>
                    )}
                  </div>
                </form>
              </section>

              <section className="drawer-section">
                <h3>Calls ({data.calls.length})</h3>
                {data.calls.length === 0 && <div className="muted small">No calls yet.</div>}
                <ul className="timeline">
                  {data.calls.map((c) => (
                    <li key={c.id}>
                      <span className={`dot outcome-${c.outcome}`} />
                      <div>
                        <div>
                          <strong>{callLabel(c)}</strong>
                          {c.outcome === 'connected' && <span className="muted"> · {duration(c.duration_sec)}</span>}
                          {c.source === 'phone' && <span title="From the phone"> 📱</span>} <RecBadge call={c} />
                          {c.outcome !== 'tap' && (
                            <button className="link-btn small" onClick={() => setReportId(c.id)}>
                              {c.ai_score != null ? 'View report' : c.outcome === 'connected' ? 'Recording' : 'Details'}
                            </button>
                          )}
                        </div>
                        {c.notes && <div className="small">{c.notes}</div>}
                        <div className="muted small">
                          {c.user_name || '—'} · {fmtDateTime(c.called_at)}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="drawer-section">
                <h3>History</h3>
                <ul className="timeline">
                  {data.activities.map((a) => (
                    <li key={a.id}>
                      <span className="dot" />
                      <div>
                        <div className="small">{a.message}</div>
                        <div className="muted small">
                          {a.user_name || 'System'} · {fmtDateTime(a.created_at)}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </>
        )}
      </aside>
      {reportId && <CallReport callId={reportId} onClose={() => setReportId(null)} onChanged={load} />}
    </div>
  );
}

function callLabel(c) {
  if (c.outcome === 'tap') return 'Call tapped (no result logged)';
  if (c.outcome === 'missed') return c.returned ? 'Missed call (returned)' : 'Missed call (not returned)';
  if (c.outcome === 'connected') return 'Connected';
  return c.reason ? `Not connected · ${CALL_REASON[c.reason] || c.reason}` : 'Not connected';
}
