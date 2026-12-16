import { useState } from 'react';
import { useAuth } from '../auth.jsx';
import { PasswordInput } from '../components/ui.jsx';
import { phoneApp } from '../api.js';

export default function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(email, password);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={submit}>
        <div className="brand brand-dark">
          <img src="/bonitaa-logo.png" alt="Bonitaa Skin and Hair Care" className="brand-logo brand-logo-lg" />
        </div>
        <p className="muted">Sign in to manage leads and calls.</p>
        <label className="field">
          <span className="field-label">Email</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required autoFocus />
        </label>
        <label className="field">
          <span className="field-label">Password</span>
          <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {error && <div className="alert">{error}</div>}
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        {phoneApp() && (
          <button type="button" className="link-btn small" onClick={() => phoneApp().changeServer()}>
            Change CRM address
          </button>
        )}
      </form>
    </div>
  );
}
