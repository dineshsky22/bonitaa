export const STATUSES = [
  { key: 'new', label: 'New', tone: 'blue' },
  { key: 'contacted', label: 'Contacted', tone: 'violet' },
  { key: 'interested', label: 'Interested', tone: 'amber' },
  { key: 'callback', label: 'Call back', tone: 'orange' },
  { key: 'not_reachable', label: 'Not reachable', tone: 'gray' },
  { key: 'booked', label: 'Booked', tone: 'green' },
  { key: 'not_interested', label: 'Not interested', tone: 'red' },
  { key: 'invalid', label: 'Invalid', tone: 'gray' },
];
export const STATUS = Object.fromEntries(STATUSES.map((s) => [s.key, s]));

export const LEAD_TABS = [
  { key: 'open', label: 'Open' },
  { key: 'new', label: 'New' },
  { key: 'due', label: 'Follow-ups due' },
  { key: 'contacted', label: 'Contacted' },
  { key: 'interested', label: 'Interested' },
  { key: 'callback', label: 'Call back' },
  { key: 'not_reachable', label: 'Not reachable' },
  { key: 'booked', label: 'Booked' },
  { key: 'not_interested', label: 'Not interested' },
  { key: 'invalid', label: 'Invalid' },
  { key: 'all', label: 'All' },
];

export const STAGES = [
  { key: 'new_lead', label: 'New lead', color: '#64748b' },
  { key: 'contacted', label: 'Contacted', color: '#8b5cf6' },
  { key: 'qualified', label: 'Qualified', color: '#d97706' },
  { key: 'proposal', label: 'Proposal', color: '#ea580c' },
  { key: 'negotiation', label: 'Negotiation', color: '#db2777' },
  { key: 'won', label: 'Closed won', color: '#059669' },
  { key: 'lost', label: 'Closed lost', color: '#475569' },
];
export const STAGE = Object.fromEntries(STAGES.map((s) => [s.key, s]));

export const SOURCES = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  manual: 'Manual',
  csv: 'CSV',
  website: 'Website',
  walkin: 'Walk-in',
  referral: 'Referral',
};

export const ROLES = { admin: 'Admin', manager: 'Sales manager', executive: 'Executive' };

/* Menus an admin can give to other users; Team and Meta integration are admin-only. */
export const MENUS = [
  { key: 'dashboard', label: 'Dashboard', path: '/' },
  { key: 'leads', label: 'Leads', path: '/leads' },
  { key: 'pipeline', label: 'Pipeline', path: '/pipeline' },
  { key: 'calls', label: 'Call monitoring', path: '/calls' },
];
export const DEFAULT_MENUS = ['dashboard', 'leads', 'pipeline'];
export const menusOf = (u) => (u.role === 'admin' ? MENUS.map((m) => m.key) : u.menus == null ? DEFAULT_MENUS : String(u.menus).split(',').filter(Boolean));

// Why a call did not connect (same keys as the server). RNR = ringing, no response.
export const CALL_REASONS = [
  { key: 'rnr', label: 'RNR' },
  { key: 'busy', label: 'Busy' },
  { key: 'switched_off', label: 'Switched off' },
  { key: 'not_reachable', label: 'Not reachable' },
  { key: 'wrong_number', label: 'Wrong number' },
];
export const CALL_REASON = Object.fromEntries(CALL_REASONS.map((r) => [r.key, r.label]));
