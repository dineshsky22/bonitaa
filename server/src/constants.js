export const STATUSES = ['new', 'contacted', 'interested', 'callback', 'not_reachable', 'booked', 'not_interested', 'invalid'];
export const CLOSED_STATUSES = ['booked', 'not_interested', 'invalid'];
export const CLOSED_SQL = `('booked','not_interested','invalid')`;

export const STATUS_LABEL = {
  new: 'New',
  contacted: 'Contacted',
  interested: 'Interested',
  callback: 'Call back',
  not_reachable: 'Not reachable',
  booked: 'Booked',
  not_interested: 'Not interested',
  invalid: 'Invalid',
};

export const STAGES = ['new_lead', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost'];
export const STAGE_LABEL = {
  new_lead: 'New lead',
  contacted: 'Contacted',
  qualified: 'Qualified',
  proposal: 'Proposal',
  negotiation: 'Negotiation',
  won: 'Closed won',
  lost: 'Closed lost',
};

// Events sent to Meta Conversions API when a Meta lead moves forward.
export const STATUS_META_EVENT = {
  contacted: 'Contacted',
  interested: 'Qualified',
  booked: 'Schedule',
  not_interested: 'Disqualified',
};
export const STAGE_META_EVENT = { won: 'Purchase' };

export const DEFAULT_SETTINGS = {
  not_called_minutes: '15',
  stale_days: '3',
  auto_assign: 'false',
  meta_capi_enabled: 'false',
  meta_graph_version: 'v23.0',
};

// India has no daylight saving, so a fixed +05:30 offset is safe.
const IST_MS = 330 * 60 * 1000;
export function istDateStr(d = new Date()) {
  return new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);
}
export function istDayStart(dateStr) {
  return new Date(`${dateStr}T00:00:00+05:30`);
}
export function addDays(dateStr, n) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function istHour(d) {
  return new Date(new Date(d).getTime() + IST_MS).getUTCHours();
}
