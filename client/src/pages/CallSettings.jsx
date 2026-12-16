import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useToast } from '../toast.jsx';
import { PageHeader, Field, PasswordInput } from '../components/ui.jsx';
import { timeAgo } from '../utils.js';
import { ROLES } from '../constants.js';

const QUEUE_LABEL = {
  queued: 'Waiting',
  transcribing: 'Listening',
  reporting: 'Writing report',
  done: 'Done',
  failed: 'Failed',
  waiting_key: 'Waiting for API keys',
};

export default function CallSettings() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [f, setF] = useState(null);
  const [app, setApp] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api('/phone/settings')
      .then((d) => {
        setData(d);
        setF(d.settings);
      })
      .catch((e) => toast(e.message, 'error'));
    api('/phone/app')
      .then(setApp)
      .catch(() => {});
  }, [toast]);
  useEffect(load, [load]);

  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? String(e.target.checked) : e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/phone/settings', { method: 'PUT', body: f });
      toast('Saved');
      load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const retryFailed = async () => {
    try {
      const r = await api('/phone/retry-failed', { method: 'POST' });
      toast(r.queued ? `${r.queued} call(s) sent to the AI again` : 'Nothing to retry');
      load();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const appUrl = `${window.location.origin}/download/bonitaa-crm.apk`;

  return (
    <>
      <PageHeader title="Call recording & AI" />
      <div className="page">
        {!f ? (
          <div className="muted">Loading…</div>
        ) : (
          <>
            <form className="card narrow stack" onSubmit={save}>
              <div>
                <h2>AI call summaries</h2>
                <p className="muted small" style={{ margin: 0 }}>
                  After a lead call, the phone app uploads the phone's own call recording. Google Gemini writes the conversation (Tamil +
                  English) and a short summary. With an Anthropic key, Claude also writes a full report with a 1–10 score; leave it empty if you do not
                  need that. Keys are stored on the server and never shown again.
                </p>
              </div>
              <label className="check">
                <input type="checkbox" checked={f.call_ai_enabled !== 'false'} onChange={set('call_ai_enabled')} /> Make AI summaries for recorded calls
              </label>
              <div className="grid-2">
                <Field label="Google Gemini API key" hint="aistudio.google.com → Get API key">
                  <PasswordInput value={f.gemini_api_key} onChange={set('gemini_api_key')} autoComplete="off" placeholder="Not set" />
                </Field>
                <Field label="Anthropic API key (optional)" hint="Only for the full report and score">
                  <PasswordInput value={f.anthropic_api_key} onChange={set('anthropic_api_key')} autoComplete="off" placeholder="Not set" />
                </Field>
                <Field label="Gemini model" hint="Used for the transcript">
                  <input value={f.gemini_model} onChange={set('gemini_model')} />
                </Field>
                <Field label="Keep recordings for (days)" hint="Then the audio is deleted; the report stays">
                  <input type="number" min="1" value={f.call_audio_keep_days} onChange={set('call_audio_keep_days')} />
                </Field>
              </div>
              <div>
                <button className="btn btn-primary" disabled={busy}>
                  Save
                </button>
              </div>
            </form>

            <div className="card narrow stack">
              <div className="row between">
                <h2>Report queue</h2>
                {(data.queue.failed || data.queue.waiting_key) > 0 && (
                  <button className="btn btn-sm" onClick={retryFailed}>
                    Retry failed
                  </button>
                )}
              </div>
              <div className="row gap-sm wrap">
                {Object.keys(data.queue).length === 0 && <span className="muted small">No recordings yet.</span>}
                {Object.entries(data.queue).map(([k, n]) => (
                  <span key={k} className={`badge ${k === 'failed' ? 'tone-bg-red' : k === 'done' ? 'tone-bg-green' : 'tone-bg-gray'}`}>
                    {QUEUE_LABEL[k] || k}: {n}
                  </span>
                ))}
              </div>
              <div className="muted small">
                Last 30 days: {data.usage.reports} reports · Claude tokens {data.usage.input_tokens.toLocaleString('en-IN')} in /{' '}
                {data.usage.output_tokens.toLocaleString('en-IN')} out
              </div>
            </div>

            <div className="card narrow stack">
              <h2>Android app for executives</h2>
              {app?.available ? (
                <div className="stack">
                  <div>
                    Download link (version {app.version || '—'}):{' '}
                    <a href={appUrl} target="_blank" rel="noreferrer">
                      {appUrl}
                    </a>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ alignSelf: 'flex-start' }}
                    onClick={() => navigator.clipboard.writeText(appUrl).then(() => toast('Link copied'))}
                  >
                    Copy link
                  </button>
                </div>
              ) : (
                <div className="muted small">The app file is not on the server yet.</div>
              )}
              <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>
                <li>Open the link on the executive's Android phone and install the app (allow "install unknown apps" once).</li>
                <li>Enter the CRM address, log in, and allow Call logs, Music and audio (or Files) and Phone when asked.</li>
                <li>In the phone's own dialer settings, turn on automatic call recording (Samsung, Mi/Redmi, Oppo, Realme, Vivo, OnePlus).</li>
                <li>Call leads from the app. Only calls to the executive's leads are sent; personal calls stay on the phone.</li>
              </ol>
            </div>

            <div className="card table-card">
              <h2 className="pad">Phones</h2>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Role</th>
                      <th>Last sync</th>
                      <th>Call log access</th>
                      <th>Call recorder</th>
                      <th>App version</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.phones.map((p) => (
                      <tr key={p.id} className="no-hover">
                        <td className="strong">{p.name}</td>
                        <td>{ROLES[p.role]}</td>
                        <td>{p.phone_synced_at ? timeAgo(p.phone_synced_at) : <span className="muted">Never</span>}</td>
                        <td>{p.phone_permission == null ? '—' : p.phone_permission ? 'Allowed' : <span className="tone-red">Not allowed</span>}</td>
                        <td>{p.phone_recorder == null ? '—' : p.phone_recorder ? 'Found' : <span className="tone-amber">Not found</span>}</td>
                        <td>{p.phone_app_version || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}
