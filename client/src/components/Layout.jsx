import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth, isManager } from '../auth.jsx';
import { ROLES } from '../constants.js';

export default function Layout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname, loc.search]);

  const link = (to, label, end) => (
    <NavLink to={to} end={end} className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
      {label}
    </NavLink>
  );

  return (
    <div className={`shell${open ? ' nav-open' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <img src="/bonitaa-logo.png" alt="Bonitaa Skin and Hair Care" className="brand-logo" />
          <span className="brand-tag">CRM</span>
        </div>
        <nav>
          <div className="nav-section">Overview</div>
          {link('/', 'Dashboard', true)}
          <div className="nav-section">Leads &amp; sales</div>
          {link('/leads', 'Leads')}
          {link('/pipeline', 'Pipeline')}
          {link('/calls', 'Call monitoring')}
          {isManager(user) && (
            <>
              <div className="nav-section">Settings</div>
              {link('/team', 'Team')}
              {link('/settings/meta', 'Meta integration')}
            </>
          )}
        </nav>
        <div className="sidebar-user">
          <div>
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
          ☰
        </button>
        <Outlet />
      </main>
    </div>
  );
}
