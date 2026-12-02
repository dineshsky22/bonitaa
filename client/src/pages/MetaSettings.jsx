import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useToast } from '../toast.jsx';
import { PageHeader, Field, Empty } from '../components/ui.jsx';
import { fmtDateTime } from '../utils.js';

export default function MetaSettings() {
  const { user } = useAuth();
  const toast = useToast();
  const admin = user.role === 'admin';
  const [f, setF] = useState(null);
  const [events, setEvents] = useState([]);
  const [forms, setForms] = useState(null);
  const [busy, setBusy] = useState('');

  const load = useCallback(() => {
    api('/meta/settings')
      .then(setF)
      .catch((e) => toast(e.message, 'error'));
    api('/meta/events')
      .then(setEvents)
      .catch(() => {});
  }, [toast]);
  useEffect(load, [load]);

  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? String(e.target.checked) : e.target.value }));

  const save = async (e) => {
    e?.preventDefault();
    setBusy('save');
    try {
      await api('/meta/settings', { method: 'PUT', body: f });
      toast('Settings saved');
      load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const action = async (name, fn) => {
    setBusy(name);
    try {
      await fn();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
      api('/meta/events')
        .then(setEvents)
        .catch(() => {});
    }
  };

  const testEvent = () =>
    action('test', async () => {
      await api('/meta/test-event', { method: 'POST' });
      toast('Test event sent. Check Events Manager › Test events.');
    });
  const loadForms = () => action('forms', async () => setForms(await api('/meta/forms')));
  const subscribe = () =>
    action('subscribe', async () => {
      await api('/meta/subscribe', { method: 'POST' });
      toast('Page subscribed to lead webhook');
    });
  const sync = () =>
    action('sync', async () => {
      const r = await api('/meta/sync', { method: 'POST', body: {} });
      toast(`${r.added} new leads (${r.fetched} checked)`);
    });

  const formIds = (f?.meta_form_ids || '').split(',').map((x) => x.trim()).filter(Boolean);
  const toggleForm = (id) => {
    const next = formIds.includes(id) ? formIds.filter((x) => x !== id) : [...formIds, id];
    setF((s) => ({ ...s, meta_form_ids: next.join(',') }));
  };
  const webhookUrl = `${window.location.origin}/api/meta/webhook`;
  const copy = (t) => navigator.clipboard.writeText(t).then(() => toast('Copied'));

  if (!f)
    return (
      <>
        <PageHeader title="Meta integration" />
        <div className="page muted">Loading…</div>
      </>
    );

  return (
    <>
      <PageHeader title="Meta integration">
        {admin && (
          <button className="btn btn-primary" onClick={save} disabled={busy === 'save'}>
            Save settings
          </button>
        )}
      </PageHeader>
      <form className="page settings" onSubmit={save}>
        {!admin && <div className="alert">Only an admin can change these settings.</div>}
        <fieldset disabled={!admin} className="stack">
          <section className="card stack">
            <div>
              <h2>1. Meta Pixel &amp; Conversions API</h2>
              <p className="muted small">
                When a Meta lead becomes <b>Contacted</b>, <b>Qualified</b> (Interested), <b>Booked</b> (Schedule) or <b>Closed won</b> (Purchase), the CRM
                sends that event to your Pixel. Meta then learns which leads turn into customers and shows the ads to more people like them. Phone and
                email are hashed (SHA-256) before sending.
              </p>
            </div>
            <div className="grid-2">
              <Field label="Pixel / dataset ID" hint="Events Manager › Data sources › your Pixel › Settings">
                <input value={f.meta_pixel_id} onChange={set('meta_pixel_id')} inputMode="numeric" />
              </Field>
              <Field label="Conversions API access token" hint={f.meta_access_token_set ? 'Saved. Type a new one to replace it.' : 'Pixel › Settings › Generate access token'}>
                <input type="password" value={f.meta_access_token} onChange={set('meta_access_token')} autoComplete="off" />
              </Field>
              <Field label="Test event code (optional)" hint="Use while testing, then clear it so events count as real">
                <input value={f.meta_test_event_code} onChange={set('meta_test_event_code')} placeholder="TEST12345" />
              </Field>
              <Field label="Graph API version">
                <input value={f.meta_graph_version} onChange={set('meta_graph_version')} />
              </Field>
            </div>
            <label className="check">
              <input type="checkbox" checked={f.meta_capi_enabled === 'true'} onChange={set('meta_capi_enabled')} /> Send lead status updates to Meta
            </label>
            <div>
              <button type="button" className="btn" onClick={testEvent} disabled={busy === 'test'}>
                {busy === 'test' ? 'Sending…' : 'Send test event'}
              </button>
              <span className="muted small"> Save first, then test.</span>
            </div>
          </section>

          <section className="card stack">
            <div>
              <h2>2. Lead Ads (Facebook &amp; Instagram forms)</h2>
              <p className="muted small">New form leads come into the CRM automatically through the webhook. Sync pulls older or missed leads.</p>
            </div>
            <div className="grid-2">
              <Field label="Facebook Page ID">
                <input value={f.meta_page_id} onChange={set('meta_page_id')} inputMode="numeric" />
              </Field>
              <Field label="Page access token" hint={f.meta_page_token_set ? 'Saved. Type a new one to replace it.' : 'Needs leads_retrieval and pages_manage_metadata. A System User token is best.'}>
                <input type="password" value={f.meta_page_token} onChange={set('meta_page_token')} autoComplete="off" />
              </Field>
              <Field label="App secret" hint={f.meta_app_secret_set ? 'Saved. Webhook signatures are checked.' : 'Used to check that webhook calls really come from Meta'}>
                <input type="password" value={f.meta_app_secret} onChange={set('meta_app_secret')} autoComplete="off" />
              </Field>
              <Field label="Webhook verify token" hint="Paste this in the Meta app › Webhooks › Page">
                <div className="input-row">
                  <input value={f.meta_verify_token} onChange={set('meta_verify_token')} />
                  <button type="button" className="btn btn-sm" onClick={() => copy(f.meta_verify_token)}>
                    Copy
                  </button>
                </div>
              </Field>
            </div>
            <Field label="Webhook callback URL" hint="Meta needs a public HTTPS address. On your laptop, use a tunnel (e.g. cloudflared) or deploy the CRM first.">
              <div className="input-row">
                <input value={webhookUrl} readOnly />
                <button type="button" className="btn btn-sm" onClick={() => copy(webhookUrl)}>
                  Copy
                </button>
              </div>
            </Field>

            <Field label="Lead form IDs to sync" hint="Comma separated, or load them from the Page below">
              <input value={f.meta_form_ids} onChange={set('meta_form_ids')} />
            </Field>
            {forms && (
              <div className="form-pick">
                {forms.length === 0 && <span className="muted small">No lead forms on this Page.</span>}
                {forms.map((fm) => (
                  <label key={fm.id} className="check">
                    <input type="checkbox" checked={formIds.includes(fm.id)} onChange={() => toggleForm(fm.id)} /> {fm.name}{' '}
                    <span className="muted small">
                      ({fm.status?.toLowerCase()}, {fm.leads_count ?? '?'} leads)
                    </span>
                  </label>
                ))}
              </div>
            )}
            <div className="row gap-sm wrap">
              <button type="button" className="btn" onClick={loadForms} disabled={busy === 'forms'}>
                Load forms from Page
              </button>
              <button type="button" className="btn" onClick={subscribe} disabled={busy === 'subscribe'}>
                Subscribe Page to webhook
              </button>
              <button type="button" className="btn" onClick={sync} disabled={busy === 'sync'}>
                {busy === 'sync' ? 'Syncing…' : 'Sync leads now'}
              </button>
            </div>
          </section>

          <section className="card stack">
            <h2>3. Lead rules</h2>
            <label className="check">
              <input type="checkbox" checked={f.auto_assign === 'true'} onChange={set('auto_assign')} /> Auto-assign new leads to the executive with the fewest open
              leads
            </label>
            <div className="grid-2">
              <Field label="'Not called in time' after (minutes)">
                <input type="number" min="1" value={f.not_called_minutes} onChange={set('not_called_minutes')} />
              </Field>
              <Field label="Mark lead stale after (days without contact)">
                <input type="number" min="1" value={f.stale_days} onChange={set('stale_days')} />
              </Field>
            </div>
          </section>
        </fieldset>

        <section className="card">
          <h2>Meta activity log</h2>
          {events.length === 0 ? (
            <Empty>Nothing sent or received yet.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Type</th>
                    <th>Event</th>
                    <th>Lead</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((e) => (
                    <tr key={e.id} className="no-hover">
                      <td>{fmtDateTime(e.created_at)}</td>
                      <td>{e.kind}</td>
                      <td>{e.event_name || '—'}</td>
                      <td>{e.lead_name || '—'}</td>
                      <td className="clip" title={e.detail}>
                        <span className={`badge ${e.ok ? 'tone-bg-green' : 'tone-bg-red'}`}>{e.ok ? 'OK' : 'Failed'}</span> <span className="small muted">{e.detail}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </form>
    </>
  );
}
