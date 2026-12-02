import { useCallback, useEffect, useState } from 'react';
import { api, qs, downloadFile } from '../api.js';
import { useAuth, isManager } from '../auth.jsx';
import { useToast } from '../toast.jsx';
import { STAGES } from '../constants.js';
import { PageHeader, StageBadge, Empty, useUsers } from '../components/ui.jsx';
import LeadDrawer from '../components/LeadDrawer.jsx';
import { AddLeadModal, ImportCsvModal } from '../components/LeadModals.jsx';
import { inr, fmtDate, toLocalInput, fromLocalInput, todayIST } from '../utils.js';

const PAGE = 60;

export default function Pipeline() {
  const { user } = useAuth();
  const toast = useToast();
  const users = useUsers();
  const [stage, setStage] = useState('');
  const [exec, setExec] = useState('');
  const [stale, setStale] = useState(false);
  const [sort, setSort] = useState('newest');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [staleDays, setStaleDays] = useState(3);
  const [summary, setSummary] = useState(null);
  const [modal, setModal] = useState(null);
  const [drawer, setDrawer] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setSearch(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(
    async (append = false, offset = 0) => {
      setLoading(true);
      try {
        const base = { exec, q: search };
        const [list, sum] = await Promise.all([
          api(`/leads${qs({ ...base, tab: 'all', stage, stale, sort, limit: PAGE, offset })}`),
          append ? null : api(`/leads/pipeline${qs(base)}`),
        ]);
        setRows((r) => (append ? [...r, ...list.rows] : list.rows));
        setTotal(list.total);
        setStaleDays(list.staleDays);
        if (sum) setSummary(sum);
      } catch (e) {
        toast(e.message, 'error');
      } finally {
        setLoading(false);
      }
    },
    [exec, search, stage, stale, sort, toast]
  );

  useEffect(() => {
    load();
  }, [load]);

  const patch = async (id, body) => {
    try {
      const updated = await api(`/leads/${id}`, { method: 'PATCH', body });
      setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...updated, value: Number(updated.value), assigned_name: r.assigned_name } : r)));
      api(`/leads/pipeline${qs({ exec, q: search })}`).then(setSummary).catch(() => {});
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const isStale = (r) =>
    !['won', 'lost'].includes(r.stage) && Date.now() - new Date(r.last_contacted_at || r.created_at).getTime() > staleDays * 86400000;

  return (
    <>
      <PageHeader title="Pipeline">
        <button className="btn" onClick={() => load()} aria-label="Refresh" title="Refresh">
          ↻
        </button>
        <select value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Stage">
          <option value="">All stages</option>
          {STAGES.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
        {isManager(user) && (
          <select value={exec} onChange={(e) => setExec(e.target.value)} aria-label="Owner">
            <option value="">All owners</option>
            <option value="unassigned">Not assigned</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        )}
        <label className="check">
          <input type="checkbox" checked={stale} onChange={(e) => setStale(e.target.checked)} /> Stale only
        </label>
        <button className="btn btn-primary" onClick={() => setModal('add')}>
          + Add lead
        </button>
      </PageHeader>

      <div className="page">
        <div className="stage-cards">
          {STAGES.map((s) => (
            <button key={s.key} className={`stage-card${stage === s.key ? ' active' : ''}`} onClick={() => setStage(stage === s.key ? '' : s.key)}>
              <div className="stage-name" style={{ color: s.color }}>
                {s.label}
              </div>
              <div className="stage-count" style={{ color: s.color }}>
                {summary?.[s.key]?.count ?? '–'}
              </div>
              <div className="stage-value">{summary?.[s.key]?.value ? inr(summary[s.key].value) : ' '}</div>
            </button>
          ))}
        </div>

        <div className="card">
          <div className="toolbar">
            <input className="search" placeholder="Search leads…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search leads" />
            <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="value">Highest value</option>
              <option value="followup">Next follow-up</option>
              <option value="contacted">Longest since contact</option>
            </select>
            <div className="spacer" />
            <button className="btn" onClick={() => downloadFile(`/leads/export${qs({ exec, q: search, tab: 'all' })}`, `bonitaa-leads-${todayIST()}.csv`)}>
              ↓ CSV
            </button>
            {isManager(user) && (
              <button className="btn" onClick={() => setModal('import')}>
                ↑ Import CSV
              </button>
            )}
          </div>

          {rows.length === 0 && !loading ? (
            <Empty>No leads match these filters.</Empty>
          ) : (
            <div className="deal-grid">
              {rows.map((r) => (
                <DealCard key={r.id} lead={r} stale={isStale(r)} onOpen={() => setDrawer(r.id)} onPatch={(b) => patch(r.id, b)} />
              ))}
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
      {drawer && <LeadDrawer id={drawer} users={users} onClose={() => setDrawer(null)} onChanged={() => load()} />}
    </>
  );
}

function DealCard({ lead: r, stale, onOpen, onPatch }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(r.value || '');
  useEffect(() => setValue(r.value || ''), [r.value]);

  return (
    <div className={`deal${stale ? ' deal-stale' : ''}`}>
      <div className="deal-head">
        <button className="deal-name" onClick={onOpen}>
          {r.name || r.phone || 'No name'}
        </button>
        {stale && <span className="stale-tag">⚠ Stale</span>}
      </div>
      <dl className="deal-rows">
        <dt>Treatment</dt>
        <dd>{r.treatment || '—'}</dd>
        <dt>Stage</dt>
        <dd>
          <StageBadge stage={r.stage} />
        </dd>
        <dt>Owner</dt>
        <dd>{r.assigned_name || '—'}</dd>
        <dt>Last contacted</dt>
        <dd className={stale ? 'tone-amber' : ''}>{fmtDate(r.last_contacted_at || r.created_at)}</dd>
        <dt>Follow-up</dt>
        <dd>{r.follow_up_at ? fmtDate(r.follow_up_at) : '—'}</dd>
        <dt>Value</dt>
        <dd className="strong">{r.value ? inr(r.value) : '—'}</dd>
        <dt>Status notes</dt>
        <dd className="clip" title={r.notes || ''}>
          {r.notes || '—'}
        </dd>
      </dl>
      <div className="deal-foot">
        <button className="icon-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Quick edit">
          {open ? '▲' : '▼'}
        </button>
        {r.stage !== 'lost' && (
          <button
            className="icon-btn icon-btn-danger"
            title="Mark as closed lost"
            aria-label="Mark as closed lost"
            onClick={() => confirm(`Mark ${r.name || 'this lead'} as closed lost?`) && onPatch({ stage: 'lost' })}
          >
            ✕
          </button>
        )}
      </div>
      {open && (
        <div className="deal-edit">
          <label className="field">
            <span className="field-label">Stage</span>
            <select value={r.stage} onChange={(e) => onPatch({ stage: e.target.value })}>
              {STAGES.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Value (₹)</span>
            <input
              type="number"
              min="0"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onBlur={() => Number(value || 0) !== Number(r.value || 0) && onPatch({ value: value || 0 })}
            />
          </label>
          <label className="field">
            <span className="field-label">Follow-up</span>
            <input type="datetime-local" defaultValue={toLocalInput(r.follow_up_at)} onBlur={(e) => onPatch({ follow_up_at: fromLocalInput(e.target.value) })} />
          </label>
        </div>
      )}
    </div>
  );
}
