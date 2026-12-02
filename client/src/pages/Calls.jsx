import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useAuth, isManager } from '../auth.jsx';
import { useToast } from '../toast.jsx';
import { PageHeader, StatCard, Empty, useUsers } from '../components/ui.jsx';
import BarChart from '../components/BarChart.jsx';
import { duration, pct, todayIST, fmtTime } from '../utils.js';

const dayLabel = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' });
const longDate = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const hourLabel = (h) => {
  const n = Number(h);
  return `${n % 12 || 12}${n < 12 ? 'am' : 'pm'}`;
};

function compare(cur, prev, unit = '') {
  if (!prev) return `no calls the ${unit} before`;
  const diff = cur - prev;
  if (diff === 0) return `same as the ${unit} before`;
  return `${diff > 0 ? '▲' : '▼'} ${Math.abs(pct(diff, prev))}% vs the ${unit} before`;
}

export default function Calls() {
  const { user } = useAuth();
  const toast = useToast();
  const users = useUsers();
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'day' ? 'day' : 'week';
  const date = params.get('date') || todayIST();
  const exec = params.get('exec') || '';
  const [data, setData] = useState(null);
  const [calls, setCalls] = useState([]);

  const setP = (patch) => {
    const n = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? n.set(k, v) : n.delete(k));
    setParams(n);
  };

  useEffect(() => {
    let alive = true;
    api(`/calls/stats${qs({ view, date, exec })}`)
      .then((d) => alive && setData(d))
      .catch((e) => toast(e.message, 'error'));
    if (view === 'day') {
      api(`/calls${qs({ date, exec })}`)
        .then((d) => alive && setCalls(d))
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [view, date, exec, toast]);

  const s = data?.summary;
  const p = data?.previous;
  const unit = view === 'day' ? 'day' : 'week';
  const rangeText = data ? (view === 'day' ? longDate(data.end) : `${longDate(data.start)} – ${longDate(data.end)}`) : '';
  const summaryText = s
    ? `Calls ${rangeText}: ${s.calls} calls, ${s.connected} connected, talk time ${duration(s.talk_sec)}.` +
      (s.taps ? ` ${s.taps} "Call" taps with no result logged.` : '') +
      (s.missed_open ? ` ${s.missed_open} missed calls not returned.` : '')
    : '';
  const shareText =
    summaryText +
    (data?.executives?.length
      ? '\n\n' + data.executives.filter((e) => e.calls || e.taps).map((e) => `${e.name}: ${e.calls} calls, ${e.connected} connected, ${duration(e.talk_sec)}`).join('\n')
      : '');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      toast('Summary copied');
    } catch {
      toast('Could not copy', 'error');
    }
  };

  return (
    <>
      <PageHeader title="Call monitoring">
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
        <label className="inline-label">
          <span className="muted small">{view === 'day' ? 'Day' : 'Week ending'}</span>
          <input type="date" value={date} max={todayIST()} onChange={(e) => setP({ date: e.target.value })} />
        </label>
      </PageHeader>

      <div className="page">
        <div className="tabs">
          <button className={`tab${view === 'day' ? ' active' : ''}`} onClick={() => setP({ view: 'day' })}>
            Daily
          </button>
          <button className={`tab${view === 'week' ? ' active' : ''}`} onClick={() => setP({ view: '' })}>
            Weekly
          </button>
        </div>

        <div className="card summary-card">
          <div className="row between">
            <h2>Summary</h2>
            <div className="row gap-sm">
              <button className="btn btn-sm" onClick={copy} disabled={!s}>
                Copy
              </button>
              <a className="btn btn-sm btn-outline" href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer">
                Share on WhatsApp
              </a>
            </div>
          </div>
          <p className="strong">{summaryText || 'Loading…'}</p>
        </div>

        <div className="stats-5">
          <StatCard label="Calls" value={s?.calls ?? '–'} sub={s && compare(s.calls, p.calls, unit)} />
          <StatCard
            label="Connected"
            value={s?.connected ?? '–'}
            tone="green"
            sub={s && `${pct(s.connected, s.calls) ?? '–'}% of outgoing · ${p.calls ? `${pct(p.connected, p.calls)}% the ${unit} before` : `no calls the ${unit} before`}`}
          />
          <StatCard label="Talk time" value={s ? duration(s.talk_sec) : '–'} sub={s && compare(s.talk_sec, p.talk_sec, unit)} />
          <StatCard label={'"Call" taps with no real call'} value={s?.taps ?? '–'} tone={s?.taps ? 'amber' : undefined} sub={s && `${s.missed_open} missed calls not returned`} />
          <StatCard label="Call notes written" value={s?.notes ?? '–'} sub={s && (s.notes ? `${pct(s.notes, s.calls)}% of calls have notes` : 'no notes yet')} />
        </div>

        <div className="card">
          <h2>{view === 'day' ? 'Hour by hour' : 'Day by day'}</h2>
          {data && (
            <BarChart
              aLabel="calls"
              bLabel="connected"
              data={data.buckets.map((b) => ({ label: view === 'day' ? hourLabel(b.key) : dayLabel(b.key), a: b.calls, b: b.connected, key: b.key }))}
              onBarClick={view === 'week' ? (d) => setP({ view: 'day', date: d.key }) : undefined}
            />
          )}
          {data && (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{view === 'day' ? 'Hour' : 'Day'}</th>
                    <th className="num">Executives calling</th>
                    <th className="num">Calls</th>
                    <th className="num">Connected</th>
                    <th className="num">Talk time</th>
                    <th className="num">Taps, no call</th>
                    <th className="num">Missed, not returned</th>
                    <th className="num">Call score</th>
                  </tr>
                </thead>
                <tbody>
                  {data.buckets.map((b) => (
                    <tr key={b.key} className={view === 'week' ? '' : 'no-hover'} onClick={view === 'week' ? () => setP({ view: 'day', date: b.key }) : undefined}>
                      <td className="strong">{view === 'day' ? hourLabel(b.key) : dayLabel(b.key)}</td>
                      <td className="num">
                        {b.execs_calling} <span className="muted small">of {b.execs_total}</span>
                      </td>
                      <td className="num">{b.calls}</td>
                      <td className="num">{b.calls ? `${b.connected} (${pct(b.connected, b.calls)}%)` : '–'}</td>
                      <td className="num">{duration(b.talk_sec)}</td>
                      <td className="num">{b.taps}</td>
                      <td className="num">{b.missed_open}</td>
                      <td className="num">{b.score ?? '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {view === 'week' && <p className="muted small">Click a day to see that day's calls.</p>}
        </div>

        <div className="card">
          <h2>Each executive {view === 'day' ? 'today' : 'this week'}</h2>
          {!data?.executives?.length ? (
            <Empty>No lead executives yet.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Executive</th>
                    <th className="num">Calls</th>
                    <th className="num">Connected</th>
                    <th className="num">Talk time</th>
                    <th className="num">Taps, no call</th>
                    <th className="num">Missed, not returned</th>
                    {view === 'day' && <th>First / last call</th>}
                    <th className="num">Call score</th>
                  </tr>
                </thead>
                <tbody>
                  {data.executives.map((e) => (
                    <tr key={e.id} className="no-hover">
                      <td className="strong">{e.name}</td>
                      <td className="num">{e.calls}</td>
                      <td className="num">{e.calls ? `${e.connected} (${pct(e.connected, e.calls)}%)` : '–'}</td>
                      <td className="num">{duration(e.talk_sec)}</td>
                      <td className={`num${e.taps ? ' tone-amber' : ''}`}>{e.taps}</td>
                      <td className={`num${e.missed_open ? ' tone-red' : ''}`}>{e.missed_open}</td>
                      {view === 'day' && <td>{e.first_call ? `${fmtTime(e.first_call)} – ${fmtTime(e.last_call)}` : '–'}</td>}
                      <td className="num">{e.score ?? '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted small">Call score (0–100) = 60% connect rate + 40% call volume against 40 calls per executive per day.</p>
        </div>

        {view === 'day' && (
          <div className="card">
            <h2>Calls on {longDate(date)}</h2>
            {calls.length === 0 ? (
              <Empty>No calls on this day.</Empty>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Executive</th>
                      <th>Lead</th>
                      <th>Result</th>
                      <th className="num">Talk time</th>
                      <th>Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {calls.map((c) => (
                      <tr key={c.id} className="no-hover">
                        <td>{fmtTime(c.called_at)}</td>
                        <td>{c.user_name || '—'}</td>
                        <td>
                          {c.lead_name || '—'} <span className="muted small">{c.lead_phone}</span>
                        </td>
                        <td>
                          <span className={`badge outcome-badge-${c.outcome}`}>
                            {{ tap: 'Tap only', connected: 'Connected', not_connected: 'Not connected', missed: c.returned ? 'Missed (returned)' : 'Missed' }[c.outcome]}
                          </span>
                        </td>
                        <td className="num">{c.outcome === 'connected' ? duration(c.duration_sec) : '–'}</td>
                        <td className="clip">{c.notes || ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
