import { useCallback, useEffect, useRef, useState } from 'react';
import { api, getToken } from '../api.js';
import { useAuth, isManager } from '../auth.jsx';
import { useToast } from '../toast.jsx';
import { STATUSES, CALL_REASON } from '../constants.js';
import { Modal } from './ui.jsx';
import { fmtDateTime, duration } from '../utils.js';

/* Recording + AI status of one call, as a short badge. */
export const REC_STATUS = {
  waiting: { label: 'Waiting for recording', tone: 'gray' },
  missing: { label: 'No recording', tone: 'amber' },
  queued: { label: 'Analysing…', tone: 'blue' },
  transcribing: { label: 'Analysing…', tone: 'blue' },
  reporting: { label: 'Analysing…', tone: 'blue' },
  done: { label: 'Ready', tone: 'green' },
  failed: { label: 'Report failed', tone: 'red' },
  waiting_key: { label: 'AI keys missing', tone: 'amber' },
};

export const AI_OUTCOME = {
  appointment_booked: 'Appointment booked',
  will_visit_later: 'Will visit later',
  call_back: 'Call back',
  price_concern: 'Price concern',
  needs_more_info: 'Needs more info',
  not_interested: 'Not interested',
  wrong_number: 'Wrong number',
  no_conversation: 'No conversation',
  other: 'Other',
};

export function RecBadge({ call }) {
  if (call.ai_score != null) {
    const tone = call.ai_score >= 7 ? 'green' : call.ai_score >= 5 ? 'amber' : 'red';
    return (
      <span className={`badge tone-bg-${tone}`} title={AI_OUTCOME[call.ai_outcome] || ''}>
        {call.ai_score}/10{call.red_flags ? ` · ⚠ ${call.red_flags}` : ''}
      </span>
    );
  }
  const st = REC_STATUS[call.rec_status];
  return st ? <span className={`badge tone-bg-${st.tone}`}>{st.label}</span> : null;
}

export const canUpload = (call) => call.outcome === 'connected';

/** Full call report: recording, AI summary, coaching and transcript. */
export default function CallReport({ callId, onClose, onChanged }) {
  const { user } = useAuth();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [audioUrl, setAudioUrl] = useState(null);
  const [lang, setLang] = useState('english');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  const load = useCallback(() => {
    api(`/phone/calls/${callId}/report`)
      .then(setData)
      .catch((e) => toast(e.message, 'error'));
  }, [callId, toast]);
  useEffect(load, [load]);

  // Poll while the AI is working on it.
  const st = data?.recording?.status;
  useEffect(() => {
    if (!['queued', 'transcribing', 'reporting'].includes(st)) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [st, load]);

  // The audio needs the login token, so it is fetched as a blob.
  const hasAudio = data?.recording?.has_audio;
  useEffect(() => {
    if (!hasAudio) return;
    let url = null;
    let alive = true;
    api(`/phone/calls/${callId}/audio`, { raw: true })
      .then((r) => r.blob())
      .then((b) => {
        if (!alive) return;
        url = URL.createObjectURL(b);
        setAudioUrl(url);
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [callId, hasAudio, data?.recording?.uploaded_at]);

  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/phone/calls/${callId}/recording?name=${encodeURIComponent(file.name)}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getToken()}`, 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Upload failed (${res.status})`);
      toast('Recording uploaded. The AI report will be ready in a minute.');
      load();
      onChanged?.();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const retry = async () => {
    try {
      await api(`/phone/calls/${callId}/retry`, { method: 'POST' });
      toast('Sent to the AI again');
      load();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const c = data?.call;
  const rec = data?.recording;
  const r = rec?.report;
  const t = rec?.transcript;
  const mine = c && (user.role !== 'executive' || c.user_id === user.id);

  return (
    <Modal title={c ? `Call with ${c.lead_name || c.lead_phone || 'lead'}` : 'Call'} onClose={onClose} wide>
      {!c ? (
        <div className="muted">Loading…</div>
      ) : (
        <div className="stack call-report">
          <div className="muted small">
            {c.direction === 'incoming' ? 'Incoming' : 'Outgoing'} · {c.outcome === 'connected' ? duration(c.duration_sec) : c.outcome.replace('_', ' ')}{c.reason ? ` (${CALL_REASON[c.reason] || c.reason})` : ''} ·{' '}
            {c.user_name || '—'} · {fmtDateTime(c.called_at)} · {c.source === 'phone' ? '📱 from the phone' : '✍️ logged by hand'}
          </div>

          {audioUrl && <audio controls src={audioUrl} className="call-audio" />}

          {!rec && (
            <div className="alert">
              {c.rec_status === 'waiting'
                ? 'Waiting for the phone app to upload the recording.'
                : c.rec_status === 'missing'
                  ? 'The phone app found no recording for this call. Turn on automatic call recording in the phone dialer.'
                  : 'No recording for this call.'}
            </div>
          )}
          {rec && ['queued', 'transcribing', 'reporting'].includes(rec.status) && (
            <div className="alert alert-info">
              {rec.status === 'reporting' ? 'Writing the call report…' : rec.status === 'transcribing' ? 'Listening to the call…' : 'In the queue for the AI…'}
              {rec.error ? ` (last try: ${rec.error})` : ''}
            </div>
          )}
          {rec && ['failed', 'waiting_key'].includes(rec.status) && (
            <div className="alert">
              {rec.error || 'The AI could not read this call.'}{' '}
              {isManager(user) && rec.status === 'failed' && (
                <button className="link-btn" onClick={retry}>
                  Try again
                </button>
              )}
            </div>
          )}

          {mine && canUpload(c) && (!rec || rec.status === 'failed') && (
            <div className="row gap-sm">
              <input ref={fileRef} type="file" accept="audio/*,.m4a,.amr,.3gp,.aac,.mp3,.ogg,.opus,.wav" hidden onChange={(e) => upload(e.target.files[0])} />
              <button className="btn btn-sm" disabled={busy} onClick={() => fileRef.current?.click()}>
                {busy ? 'Uploading…' : rec ? 'Replace recording' : 'Upload recording'}
              </button>
              <span className="muted small">From the phone's call recordings folder.</span>
            </div>
          )}

          {r && (
            <>
              <div className="report-head">
                <div className={`score-ring tone-bg-${r.exec_score >= 7 ? 'green' : r.exec_score >= 5 ? 'amber' : 'red'}`}>
                  <b>{r.exec_score}</b>/10
                </div>
                <div>
                  <div className="strong">{AI_OUTCOME[r.outcome] || r.outcome}</div>
                  <div className="small">{r.score_reason}</div>
                  <div className="muted small">
                    Customer mood: {r.customer_sentiment}
                    {r.suggested_status ? ` · Suggested status: ${STATUSES.find((s) => s.key === r.suggested_status)?.label || r.suggested_status}` : ''}
                  </div>
                </div>
              </div>

              {r.red_flags.length > 0 && (
                <div className="alert">
                  <b>⚠ Red flags</b>
                  <ul>
                    {r.red_flags.map((x, i) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="report-grid">
                <section>
                  <h3>Summary</h3>
                  <p>{r.summary}</p>
                  {r.tamil_summary && <p className="muted">{r.tamil_summary}</p>}
                </section>
                <section>
                  <h3>Customer</h3>
                  <dl className="facts">
                    <dt>Concern</dt>
                    <dd>{r.customer_concern || '—'}</dd>
                    <dt>Treatment</dt>
                    <dd>{r.treatment_interest || '—'}</dd>
                    <dt>Appointment</dt>
                    <dd>{r.appointment || '—'}</dd>
                    <dt>Next step</dt>
                    <dd>{r.next_action || '—'}</dd>
                    <dt>Follow-up</dt>
                    <dd>{r.follow_up_date || '—'}</dd>
                  </dl>
                  {r.objections.length > 0 && (
                    <>
                      <div className="field-label">Doubts / objections</div>
                      <ul className="small">
                        {r.objections.map((x, i) => (
                          <li key={i}>{x}</li>
                        ))}
                      </ul>
                    </>
                  )}
                </section>
                <section>
                  <h3>Did well</h3>
                  <ul className="small">{r.did_well.length ? r.did_well.map((x, i) => <li key={i}>{x}</li>) : <li className="muted">—</li>}</ul>
                </section>
                <section>
                  <h3>To improve</h3>
                  <ul className="small">{r.to_improve.length ? r.to_improve.map((x, i) => <li key={i}>{x}</li>) : <li className="muted">—</li>}</ul>
                </section>
              </div>
            </>
          )}

          {!r && t?.summary && (
            <section className="call-brief">
              <h3>Summary</h3>
              <p>{t.summary}</p>
              {t.tamil_summary && <p className="muted">{t.tamil_summary}</p>}
            </section>
          )}

          {t && (
            <section>
              <div className="row between">
                <h3>Conversation {t.language ? <span className="muted small">({t.language})</span> : null}</h3>
                <div className="seg seg-sm">
                  <button type="button" className={lang === 'english' ? 'on' : ''} onClick={() => setLang('english')}>
                    English
                  </button>
                  <button type="button" className={lang === 'original' ? 'on' : ''} onClick={() => setLang('original')}>
                    As spoken
                  </button>
                </div>
              </div>
              {t.note && <p className="muted small">{t.note}</p>}
              <div className="transcript">
                {(t.turns || []).map((x, i) => (
                  <div key={i} className={`turn turn-${x.speaker.toLowerCase()}`}>
                    <span className="turn-who">
                      {x.speaker} <span className="muted">{x.start}</span>
                    </span>
                    <span>{lang === 'english' ? x.english : x.original}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </Modal>
  );
}
