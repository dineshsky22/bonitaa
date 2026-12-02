import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useToast } from '../toast.jsx';
import { STAGES, SOURCES } from '../constants.js';
import { PageHeader, StatCard, StatusBadge, Empty } from '../components/ui.jsx';
import BarChart from '../components/BarChart.jsx';
import { inr, timeAgo, fmtDateTime } from '../utils.js';

export default function Dashboard() {
  const { user } = useAuth();
  const toast = useToast();
  const [summary, setSummary] = useState(null);
  const [pipeline, setPipeline] = useState(null);
  const [dash, setDash] = useState(null);

  useEffect(() => {
    Promise.all([api('/leads/summary'), api('/leads/pipeline'), api('/dashboard')])
      .then(([s, p, d]) => {
        setSummary(s);
        setPipeline(p);
        setDash(d);
      })
      .catch((e) => toast(e.message, 'error'));
  }, [toast]);

  const openValue = pipeline ? STAGES.filter((s) => !['won', 'lost'].includes(s.key)).reduce((a, s) => a + pipeline[s.key].value, 0) : 0;
  const maxCount = pipeline ? Math.max(1, ...STAGES.map((s) => pipeline[s.key].count)) : 1;
  const sourceTotal = dash ? Object.values(dash.sources).reduce((a, b) => a + b, 0) : 0;

  return (
    <>
      <PageHeader title={`Hello, ${user.name.split(' ')[0]}`} />
      <div className="page">
        <div className="stats-4">
          <StatCard label="Leads today" value={summary?.leads_today ?? '–'} sub={`${summary?.waiting_split ?? 0} waiting to be assigned`} />
          <StatCard label="Open leads" value={summary?.tab_open ?? '–'} sub={`${summary?.not_called_in_time ?? 0} not called in time`} />
          <StatCard label="Follow-ups due" value={summary?.followups_due ?? '–'} tone={summary?.followups_due ? 'amber' : undefined} />
          <StatCard label="Booked this month" value={summary?.booked_month ?? '–'} tone="green" sub={`${summary?.booked_today ?? 0} today`} />
        </div>

        <div className="grid-dash">
          <div className="card">
            <h2>Leads vs bookings, last 14 days</h2>
            {dash && (
              <BarChart
                aLabel="leads"
                bLabel="booked"
                height={200}
                data={dash.days.map((d) => ({
                  label: new Date(`${d.date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric' }),
                  a: d.leads,
                  b: d.booked,
                }))}
              />
            )}
          </div>

          <div className="card">
            <div className="row between">
              <h2>Pipeline</h2>
              <span className="muted small">Open value {inr(openValue)}</span>
            </div>
            <div className="hbars">
              {STAGES.map((s) => (
                <div className="hbar" key={s.key}>
                  <span className="hbar-label">{s.label}</span>
                  <span className="hbar-track">
                    <span className="hbar-fill" style={{ width: `${((pipeline?.[s.key].count || 0) / maxCount) * 100}%`, background: s.color }} />
                  </span>
                  <span className="hbar-num">{pipeline?.[s.key].count ?? '–'}</span>
                </div>
              ))}
            </div>
            <Link to="/pipeline" className="link small">
              Open pipeline →
            </Link>
          </div>

          <div className="card">
            <h2>Follow-ups due</h2>
            {!dash?.due?.length ? (
              <Empty>No follow-ups in the next 24 hours.</Empty>
            ) : (
              <ul className="list">
                {dash.due.map((d) => (
                  <li key={d.id}>
                    <Link to={`/leads?tab=due&lead=${d.id}`}>
                      <strong>{d.name || d.phone}</strong>
                      <span className={new Date(d.follow_up_at) <= new Date() ? 'tone-red small' : 'muted small'}>{fmtDateTime(d.follow_up_at)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card">
            <h2>Lead sources, last 14 days</h2>
            {!sourceTotal ? (
              <Empty>No leads yet.</Empty>
            ) : (
              <div className="hbars">
                {Object.entries(dash.sources)
                  .sort((a, b) => b[1] - a[1])
                  .map(([k, v]) => (
                    <div className="hbar" key={k}>
                      <span className="hbar-label">{SOURCES[k] || k}</span>
                      <span className="hbar-track">
                        <span className="hbar-fill" style={{ width: `${(v / sourceTotal) * 100}%` }} />
                      </span>
                      <span className="hbar-num">{v}</span>
                    </div>
                  ))}
              </div>
            )}
          </div>

          <div className="card span-2">
            <div className="row between">
              <h2>Newest leads</h2>
              <Link to="/leads?tab=all" className="link small">
                All leads →
              </Link>
            </div>
            {!dash?.recent?.length ? (
              <Empty>No leads yet. Add one or connect Meta lead ads.</Empty>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <tbody>
                    {dash.recent.map((r) => (
                      <tr key={r.id} onClick={() => (window.location.hash = `#/leads?tab=all&lead=${r.id}`)}>
                        <td className="strong">{r.name || r.phone}</td>
                        <td className="muted">{r.treatment || '—'}</td>
                        <td>
                          <StatusBadge status={r.status} />
                        </td>
                        <td>{r.assigned_name || <span className="muted">Not assigned</span>}</td>
                        <td className="muted">{timeAgo(r.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
