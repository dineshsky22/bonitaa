import React from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth, canSee } from './auth.jsx';
import { MENUS } from './constants.js';
import { ToastProvider } from './toast.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Leads from './pages/Leads.jsx';
import Pipeline from './pages/Pipeline.jsx';
import Calls from './pages/Calls.jsx';
import Team from './pages/Team.jsx';
import MetaSettings from './pages/MetaSettings.jsx';
import CallSettings from './pages/CallSettings.jsx';
import './styles.css';

function App() {
  const { user, loading } = useAuth();
  if (loading) return <div className="boot">Loading…</div>;
  if (!user) return <Login />;
  const admin = user.role === 'admin';
  const can = (m) => canSee(user, m);
  const home = MENUS.find((m) => can(m.key))?.path;
  return (
    <Routes>
      <Route element={<Layout />}>
        {can('dashboard') && <Route path="/" element={<Dashboard />} />}
        {can('leads') && <Route path="/leads" element={<Leads />} />}
        {can('pipeline') && <Route path="/pipeline" element={<Pipeline />} />}
        {can('calls') && <Route path="/calls" element={<Calls />} />}
        {admin && <Route path="/team" element={<Team />} />}
        {admin && <Route path="/settings/meta" element={<MetaSettings />} />}
        {admin && <Route path="/settings/calls" element={<CallSettings />} />}
        <Route path="*" element={home ? <Navigate to={home} replace /> : <NoAccess />} />
      </Route>
    </Routes>
  );
}

function NoAccess() {
  return (
    <div className="page">
      <div className="card narrow">
        <h2>No menus yet</h2>
        <p className="muted">Your account has no menus turned on. Ask your admin to give you access.</p>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <HashRouter>
      <ToastProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </ToastProvider>
    </HashRouter>
  </React.StrictMode>
);
