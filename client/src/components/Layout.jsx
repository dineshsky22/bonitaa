import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth, isAdmin, canSee } from '../auth.jsx';
import { ROLES } from '../constants.js';

const ICONS = {
  dashboard: 'M3 12l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  leads: 'M16 20v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V20M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M21 20v-1.5a4 4 0 0 0-3-3.8M15.5 4.2a3.5 3.5 0 0 1 0 6.6',
  pipeline: 'M4 4h4v16H4zM10 4h4v11h-4zM16 4h4v7h-4z',
  calls: 'M21 16.5v3a1.5 1.5 0 0 1-1.7 1.5C10.600 20.300 3.700 13.400 3 4.700A1.500 1.500 0 0 1 4.500 3h3a1.500 1.500 0 0 1 1.500 1.300l.6 3a1.500 1.500 0 0 1-.5 1.400L7.800 10a13 13 0 0 0 6.200 6.200l1.300-1.300a1.500 1.500 0 0 1 1.400-.5l3 .6a1.500 1.500 0 0 1 1.300 1.500z',
  team: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1',
  meta: 'M10 14a4.500 4.500 0 0 0 6.500.4l3-3a4.500 4.500 0 0 0-6.400-6.400l-1.600 1.600M14 10a4.500 4.500 0 0 0-6.500-.4l-3 3a4.500 4.500 0 0 0 6.400 6.400l1.600-1.600',
  ai: 'M12 3l1.900 5.600L19.500 10.500l-5.600 1.900L12 18l-1.900-5.600L4.500 10.500l5.600-1.900zM19 16v5M16.500 18.500h5',
};

function Icon({ name }) {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname, loc.search]);

  const link = (to, label, icon, end) => (
    <NavLink to={to} end={end} className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
      <Icon name={icon} />
      <span>{label}</span>
    </NavLink>
  );
  const tab = (to, label, icon, end) => (
    <NavLink to={to} end={end} className={({ isActive }) => `bottom-tab${isActive ? ' active' : ''}`}>
      <Icon name={icon} />
      <span>{label}</span>
    </NavLink>
  );

  return (
    <div className={`shell${open ? ' nav-open' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <img src="/bonitaa-logo.png" alt="Bonitaa Skin and Hair Care" className="brand-logo" />
          <span className="brand-tag">CRM</span>
          <button className="nav-close" onClick={() => setOpen(false)} aria-label="Close menu">
            ✕
          </button>
        </div>
        <nav>
          {canSee(user, 'dashboard') && (
            <>
              <div className="nav-section">Overview</div>
              {link('/', 'Dashboard', 'dashboard', true)}
            </>
          )}
          {['leads', 'pipeline', 'calls'].some((m) => canSee(user, m)) && <div className="nav-section">Leads &amp; sales</div>}
          {canSee(user, 'leads') && link('/leads', 'Leads', 'leads')}
          {canSee(user, 'pipeline') && link('/pipeline', 'Pipeline', 'pipeline')}
          {canSee(user, 'calls') && link('/calls', 'Call monitoring', 'calls')}
          {isAdmin(user) && (
            <>
              <div className="nav-section">Settings</div>
              {link('/team', 'Team', 'team')}
              {link('/settings/meta', 'Meta integration', 'meta')}
              {link('/settings/calls', 'Call AI & app', 'ai')}
            </>
          )}
        </nav>
        <div className="sidebar-user">
          <span className="avatar">{user.name.trim().charAt(0).toUpperCase()}</span>
          <div className="sidebar-user-text">
            <div className="sidebar-user-name">{user.name}</div>
            <div className="sidebar-user-role">{ROLES[user.role]}</div>
          </div>
          <button className="link-btn" onClick={logout}>
            Log out
          </button>
        </div>
      </aside>
      <div className="scrim" onClick={() => setOpen(false)} />
      <main className="main">
        <button className="menu-btn" onClick={() => setOpen(true)} aria-label="Open menu">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M4 7h16M4 12h11M4 17h16" />
          </svg>
        </button>
        <Outlet />
      </main>
      <nav className="bottom-nav" aria-label="Main pages">
        {canSee(user, 'dashboard') && tab('/', 'Home', 'dashboard', true)}
        {canSee(user, 'leads') && tab('/leads', 'Leads', 'leads')}
        {canSee(user, 'pipeline') && tab('/pipeline', 'Pipeline', 'pipeline')}
        {canSee(user, 'calls') && tab('/calls', 'Calls', 'calls')}
      </nav>
    </div>
  );
}
