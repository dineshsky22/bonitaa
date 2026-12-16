import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useAuth, isManager } from '../auth.jsx';
import { useToast } from '../toast.jsx';
import { PageHeader, Empty, useUsers } from '../components/ui.jsx';
import { duration, todayIST, fmtTime } from '../utils.js';
import CallReport, { RecBadge } from '../components/CallReport.jsx';

const istDate = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

function dayTitle(key) {
  const today = todayIST();
  if (key === today) return 'Today';
  if (key === istDate(new Date(`${today}T00:00:00+05:30`).getTime() - 1)) return 'Yesterday';
  return new Date(`${key}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' });
}

/** Connected calls as a plain list; a click opens the recording, summary and conversation. */
export default function Calls() {
  const { user } = useAuth();
  const toast = useToast();
  const users = useUsers();
  const [params, setParams] = useSearchParams();
  const date = params.get('date') || '';
  const exec = params.get('exec') || '';
  const [calls, setCalls] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [reload, setReload] = useState(0);

  const setP = (patch) => {
    const n = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? n.set(k, v) : n.delete(k));
    setParams(n);
  };

  useEffect(() => {
    let alive = true;
    api(`/calls${qs({ date, exec, connected: 1 })}`)
      .then((d) => alive && setCalls(d))
      .catch((e) => alive && toast(e.message, 'error'));
    return () => {
      alive = false;
    };
  }, [date, exec, toast, reload]);

  // New calls arrive from the phones: refresh by itself, faster while a recording is being analysed.
  const pending = (calls || []).some((c) => ['waiting', 'queued', 'transcribing', 'reporting'].includes(c.rec_status));
  useEffect(() => {
    const t = setInterval(() => setReload((n) => n + 1), pending ? 10000 : 60000);
    return () => clearInterval(t);
  }, [pending]);

  const days = new Map();
  for (const c of calls || []) {
    const key = istDate(c.called_at);
    days.set(key, [...(days.get(key) || []), c]);
  }

  return (
    <>
      <PageHeader title="Calls">
        {isManager(user) && (
          <select value={exec} onChange={(e) => setP({ exec: e.target.value })} aria-label="Executive">
            <option value="">All executives</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        )}
        <input type="date" className="date-pick" value={date} max={todayIST()} onChange={(e) => setP({ date: e.target.value })} aria-label="Day" />
        {date && (
          <button className="btn" onClick={() => setP({ date: '' })}>
            Last 7 days
          </button>
        )}
      </PageHeader>

      <div className="page">
        {!calls && <div className="muted">Loading…</div>}
        {calls?.length === 0 && (
          <div className="card">
            <Empty>{date ? 'No connected calls on this day.' : 'No connected calls in the last 7 days.'}</Empty>
          </div>
        )}
        {[...days].map(([key, list]) => (
          <section key={key} className="call-day">
            <div className="call-day-head">
              <span className="strong">{dayTitle(key)}</span>
              {list.some((c) => c.sample) && <span className="badge tone-bg-amber">Sample data</span>}
              <span className="muted small">
                {list.length} {list.length === 1 ? 'call' : 'calls'}
              </span>
            </div>
            <div className="card call-list">
              {list.map((c) => (
                <button key={c.id} className="call-item" onClick={() => setOpenId(c.id)}>
                  <span className="call-avatar">{(c.lead_name || '?').trim().charAt(0).toUpperCase()}</span>
                  <span className="call-who">
                    <span className="strong">{c.lead_name || c.lead_phone || 'Unknown'}</span>
                    <span className="muted small">
                      {c.lead_phone} · {c.user_name || '—'}
                    </span>
                  </span>
                  {c.rec_status !== 'done' && <RecBadge call={c} />}
                  <span className="call-when">
                    <span className="strong">{duration(c.duration_sec)}</span>
                    <span className="muted small">{fmtTime(c.called_at)}</span>
                  </span>
                  <span className="call-go" aria-hidden="true">
                    ›
                  </span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      {openId && <CallReport callId={openId} onClose={() => setOpenId(null)} onChanged={() => setReload((n) => n + 1)} />}
    </>
  );
}
