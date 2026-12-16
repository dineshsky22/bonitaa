import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { STATUS, STAGE, SOURCES } from '../constants.js';
import { fmtDateTime } from '../utils.js';

export function PageHeader({ title, children }) {
  return (
    <header className="page-header">
      <h1>{title}</h1>
      <div className="page-actions">
        {children}
        <NotificationBell />
      </div>
    </header>
  );
}

function NotificationBell() {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () =>
      api('/dashboard')
        .then((d) => alive && setData(d))
        .catch(() => {});
    load();
    const t = setInterval(load, 60000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  const due = (data?.due || []).filter((d) => new Date(d.follow_up_at) <= new Date());
  return (
    <div className="bell-wrap">
      <button className="icon-btn" onClick={() => setOpen((o) => !o)} aria-label="Follow-ups due">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.7 21a2 2 0 0 1-3.4 0" />
        </svg>
        {due.length > 0 && <span className="bell-dot">{due.length}</span>}
      </button>
      {open && <div className="bell-scrim" onClick={() => setOpen(false)} />}
      {open && (
        <div className="bell-menu" onMouseLeave={() => setOpen(false)}>
          <div className="bell-title">Follow-ups due</div>
          {due.length === 0 && <div className="muted small pad">Nothing due right now.</div>}
          {due.map((d) => (
            <Link key={d.id} to={`/leads?tab=due&lead=${d.id}`} className="bell-item" onClick={() => setOpen(false)}>
              <strong>{d.name || d.phone}</strong>
              <span className="muted small">{fmtDateTime(d.follow_up_at)}</span>
            </Link>
          ))}
          <Link to="/leads?tab=due" className="bell-all" onClick={() => setOpen(false)}>
            See all follow-ups
          </Link>
        </div>
      )}
    </div>
  );
}

export function StatCard({ label, value, sub, tone, onClick, active }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={`stat-card${onClick ? ' clickable' : ''}${active ? ' active' : ''}`} onClick={onClick}>
      <div className="stat-label">{label}</div>
      <div className={`stat-value${tone ? ` tone-${tone}` : ''}`}>{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </Tag>
  );
}

export function StatusBadge({ status }) {
  const s = STATUS[status];
  return <span className={`badge tone-bg-${s?.tone || 'gray'}`}>{s?.label || status}</span>;
}

export function StageBadge({ stage }) {
  const s = STAGE[stage];
  return (
    <span className="badge" style={{ background: `${s?.color}1a`, color: s?.color }}>
      {s?.label || stage}
    </span>
  );
}

export function SourceBadge({ source }) {
  return <span className={`src src-${source}`}>{SOURCES[source] || source}</span>;
}

export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

/** Password box with a show/hide eye button. */
export function PasswordInput(props) {
  const [show, setShow] = useState(false);
  return (
    <span className="pw-wrap">
      <input {...props} type={show ? 'text' : 'password'} />
      <button type="button" className="pw-eye" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'} title={show ? 'Hide password' : 'Show password'}>
        {show ? (
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
            <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
            <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
            <line x1="1" y1="1" x2="23" y2="23" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        )}
      </button>
    </span>
  );
}

export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}

export function useUsers() {
  const [users, setUsers] = useState([]);
  useEffect(() => {
    api('/users')
      .then(setUsers)
      .catch(() => {});
  }, []);
  return users;
}
