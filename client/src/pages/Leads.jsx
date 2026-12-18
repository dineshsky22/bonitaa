import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useAuth, isManager } from '../auth.jsx';
import { useToast } from '../toast.jsx';
import { LEAD_TABS, SOURCES } from '../constants.js';
import { PageHeader, StatCard, StatusBadge, SourceBadge, Empty, useUsers } from '../components/ui.jsx';
import LeadDrawer from '../components/LeadDrawer.jsx';
import { AddLeadModal, ImportCsvModal, AssignModal, MetaLeadsModal } from '../components/LeadModals.jsx';
import { fmtDateTime, timeAgo } from '../utils.js';

const PAGE = 50;

export default function Leads() {
  const { user } = useAuth();
  const toast = useToast();
  const users = useUsers();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'open';
  const applied = {
    q: params.get('q') || '',
    exec: params.get('exec') || '',
    notCalled: params.get('notCalled') === '1',
    source: params.get('source') || '',
    from: params.get('from') || '',
    to: params.get('to') || '',
  };

  const [form, setForm] = useState(applied);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(new Set());
  const [modal, setModal] = useState(null);
  const [moreFilters, setMoreFilters] = useState(false); // phones only: the other filters are folded away
  const drawerId = params.get('lead');

  const filterKey = `${tab}|${applied.q}|${applied.exec}|${applied.notCalled}|${applied.source}|${applied.from}|${applied.to}`;

  const load = useCallback(
    async (append = false, offset = 0, quiet = false) => {
      if (!quiet) setLoading(true);
      try {
        const base = { q: applied.q, exec: applied.exec, notCalled: applied.notCalled, source: applied.source, from: applied.from, to: applied.to };
        const [list, sum] = await Promise.all([
          api(`/leads${qs({ ...base, tab, limit: PAGE, offset })}`),
          append ? Promise.resolve(null) : api(`/leads/summary${qs(base)}`),
        ]);
        setRows((r) => (append ? [...r, ...list.rows] : list.rows));
        setTotal(list.total);
        if (sum) setSummary(sum);
      } catch (e) {
        if (!quiet) toast(e.message, 'error');
      } finally {
        if (!quiet) setLoading(false);
      }
    },
    [filterKey]
  );

  useEffect(() => {
    setSelected(new Set());
    load();
  }, [load]);

  // New Meta leads show up without a manual reload: every minute, and when the page comes back into view.
  // Skipped once "Load more" has been used, so the longer list is not cut back to the first page.
  const rowCount = useRef(0);
  rowCount.current = rows.length;
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden && rowCount.current <= PAGE) load(false, 0, true);
    };
    const timer = setInterval(refresh, 60e3);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load]);

  useEffect(() => setForm(applied), [filterKey]);

  // On phones the tabs scroll sideways; keep the chosen one in view.
  useEffect(() => {
    const el = document.querySelector('.tabs .tab.active');
    if (el) el.parentElement.scrollLeft = el.offsetLeft - el.parentElement.offsetLeft - 14;
  }, [tab, summary]);

  const update = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === '' || v === false || v === null || v === undefined) next.delete(k);
      else next.set(k, v === true ? '1' : v);
    }
    setParams(next);
  };

  const show = (e) => {
    e?.preventDefault();
    update({ q: form.q.trim(), exec: form.exec, notCalled: form.notCalled, source: form.source, from: form.from, to: form.to });
  };

  const clearFilters = () => update({ q: '', exec: '', notCalled: '', source: '', from: '', to: '' });
  const filterCount = [applied.exec, applied.notCalled, applied.source, applied.from, applied.to].filter(Boolean).length;
  const hasFilters = applied.q || applied.exec || applied.notCalled || applied.source || applied.from || applied.to;

  const toggle = (id) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const allChecked = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggleAll = () => setSelected(allChecked ? new Set() : new Set(rows.map((r) => r.id)));

  const assign = async (userId) => {
    try {
      const r = await api('/leads/assign', { method: 'POST', body: { ids: [...selected], user_id: Number(userId) } });
      toast(`${r.assigned} lead(s) assigned`);
      setModal(null);
      setSelected(new Set());
      load();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const autoSplit = async () => {
    try {
      const r = await api('/leads/auto-split', { method: 'POST' });
      toast(r.assigned ? `${r.assigned} lead(s) split between executives` : 'No leads waiting');
      load();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const counts = summary
    ? {
        open: summary.tab_open,
        due: summary.tab_due,
        all: summary.tab_all,
        ...Object.fromEntries(LEAD_TABS.map((t) => [t.key, summary[`tab_${t.key}`]]).filter(([, v]) => v !== undefined)),
      }
    : {};
  const manager = isManager(user);

  return (
    <>
      <PageHeader title="Leads">
        {user.role === 'admin' && (
          <button className="btn" onClick={() => setModal('meta')}>
            Meta lead ads
          </button>
        )}
        {manager && (
          <button className="btn" onClick={() => setModal('import')}>
            Import CSV
          </button>
        )}
        <button className="btn btn-primary" onClick={() => setModal('add')}>
          Add lead
        </button>
      </PageHeader>

      <div className="page">
        <div className="stats-4">
          <StatCard
            label="Leads today"
            value={summary?.leads_today ?? '–'}
            sub={
              manager && summary?.waiting_split ? (
                <>
                  {summary.waiting_split} waiting to be split ·{' '}
                  <button className="link-btn" onClick={autoSplit}>
                    Split now
                  </button>
                </>
              ) : (
                `${summary?.waiting_split ?? 0} waiting to be split`
              )
            }
          />
          <StatCard
            label="Not called in time"
            value={summary?.not_called_in_time ?? '–'}
            tone={summary?.not_called_in_time ? 'red' : 'green'}
            sub={`no call ${summary?.not_called_minutes ?? 15} min after assigning`}
          />
          <StatCard label="Follow-ups due" value={summary?.followups_due ?? '–'} tone={summary?.followups_due ? 'amber' : undefined} onClick={() => update({ tab: 'due' })} />
          <StatCard label="Booked today" value={summary?.booked_today ?? '–'} sub={`${summary?.booked_month ?? 0} this month`} />
        </div>

        <div className="tabs" role="tablist">
          {LEAD_TABS.map((t) => (
            <button key={t.key} role="tab" aria-selected={tab === t.key} className={`tab${tab === t.key ? ' active' : ''}`} onClick={() => update({ tab: t.key === 'open' ? '' : t.key })}>
              {t.label}
              {counts[t.key] !== undefined && <span className="tab-count">{counts[t.key]}</span>}
            </button>
          ))}
        </div>

        <form className={`card filter-bar lead-filters${moreFilters ? ' filters-open' : ''}`} onSubmit={show}>
          <label className="field grow">
            <span className="field-label">Search name, phone, city, campaign</span>
            <input value={form.q} onChange={(e) => setForm((f) => ({ ...f, q: e.target.value }))} />
          </label>
          <button type="button" className="btn filter-toggle" aria-expanded={moreFilters} onClick={() => setMoreFilters((v) => !v)}>
            Filters{filterCount ? ` (${filterCount})` : ''} {moreFilters ? '▴' : '▾'}
          </button>
          {manager && (
            <label className="field">
              <span className="field-label">Executive</span>
              <select value={form.exec} onChange={(e) => setForm((f) => ({ ...f, exec: e.target.value }))}>
                <option value="">Everyone</option>
                <option value="unassigned">Not assigned</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            <span className="field-label">Source</span>
            <select value={form.source} onChange={(e) => setForm((f) => ({ ...f, source: e.target.value }))}>
              <option value="">All sources</option>
              {Object.entries(SOURCES).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="field field-date">
            <span className="field-label">From</span>
            <input type="date" value={form.from} max={form.to || undefined} onChange={(e) => setForm((f) => ({ ...f, from: e.target.value }))} />
          </label>
          <label className="field field-date">
            <span className="field-label">To</span>
            <input type="date" value={form.to} min={form.from || undefined} onChange={(e) => setForm((f) => ({ ...f, to: e.target.value }))} />
          </label>
          <label className="check">
            <input type="checkbox" checked={form.notCalled} onChange={(e) => setForm((f) => ({ ...f, notCalled: e.target.checked }))} /> Not called yet
          </label>
          <button className="btn btn-primary">Show</button>
          {hasFilters && (
            <button type="button" className="btn" onClick={clearFilters}>
              Clear
            </button>
          )}
          {manager && (
            <button type="button" className={`btn assign-btn${selected.size ? ' has-selection' : ''}`} disabled={!selected.size} onClick={() => setModal('assign')}>
              Assign selected{selected.size ? ` (${selected.size})` : ''}
            </button>
          )}
        </form>

        <div className="card table-card">
          {rows.length === 0 && !loading ? (
            <Empty>No leads here.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table table-cards lead-cards">
                <thead>
                  <tr>
                    {manager && (
                      <th className="w-check">
                        <input type="checkbox" checked={allChecked} onChange={toggleAll} aria-label="Select all" />
                      </th>
                    )}
                    <th>Lead</th>
                    <th>Treatment / campaign</th>
                    <th>Source</th>
                    <th>Status</th>
                    <th>Assigned to</th>
                    <th>Follow-up</th>
                    <th className="num">Calls</th>
                    <th>Received</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const late = r.follow_up_at && new Date(r.follow_up_at) <= new Date();
                    return (
                      <tr key={r.id} className={selected.has(r.id) ? 'selected' : ''} onClick={() => update({ lead: r.id })}>
                        {manager && (
                          <td className="w-check" onClick={(e) => e.stopPropagation()}>
                            <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.name}`} />
                          </td>
                        )}
                        <td className="c-lead">
                          <div className="strong">{r.name || '—'}</div>
                          <div className="muted small">
                            {r.phone}
                            {r.city ? ` · ${r.city}` : ''}
                          </div>
                        </td>
                        <td className="c-treatment">
                          <div>{r.treatment || '—'}</div>
                          <div className="muted small">{r.campaign || ''}</div>
                        </td>
                        <td className="c-source">
                          <SourceBadge source={r.source} />
                        </td>
                        <td className="c-status">
                          <StatusBadge status={r.status} />
                          {!r.first_called_at && r.assigned_to && <div className="tiny tone-red">not called</div>}
                        </td>
                        <td className="c-assigned">{r.assigned_name || <span className="muted">—</span>}</td>
                        <td className={`c-follow${r.follow_up_at ? '' : ' c-empty'}${late ? ' tone-red' : ''}`}>{r.follow_up_at ? fmtDateTime(r.follow_up_at) : <span className="muted">—</span>}</td>
                        <td className="num c-calls">{r.call_count}</td>
                        <td className="muted c-received" title={fmtDateTime(r.created_at)}>
                          {timeAgo(r.created_at)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {rows.length < total && (
            <div className="load-more">
              <button className="btn" disabled={loading} onClick={() => load(true, rows.length)}>
                {loading ? 'Loading…' : `Load more (${total - rows.length} left)`}
              </button>
            </div>
          )}
        </div>
      </div>

      {modal === 'add' && <AddLeadModal users={users} onClose={() => setModal(null)} onSaved={() => load()} />}
      {modal === 'import' && <ImportCsvModal onClose={() => setModal(null)} onSaved={() => load()} />}
      {modal === 'meta' && <MetaLeadsModal onClose={() => setModal(null)} onSaved={() => load()} />}
      {modal === 'assign' && <AssignModal count={selected.size} users={users} onClose={() => setModal(null)} onAssign={assign} />}
      {drawerId && <LeadDrawer id={drawerId} users={users} onClose={() => update({ lead: null })} onChanged={() => load()} />}
    </>
  );
}
