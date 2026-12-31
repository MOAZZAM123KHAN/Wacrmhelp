import type {
  FuelType,
  LeadActivityType,
  LeadChannel,
  LeadPriority,
  LeadSource,
  LeadStatus,
} from './types';

export class CrmClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'CrmClientError';
    this.status = status;
    this.code = code;
  }
}

export async function crmFetch<T>(
  input: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(input, {
    ...init,
    headers,
    cache: 'no-store',
  });

  let payload: unknown = null;
  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    payload = await res.json().catch(() => null);
  }

  if (!res.ok) {
    const errObj =
      payload && typeof payload === 'object'
        ? (payload as { error?: string; code?: string })
        : {};
    const message =
      errObj.error ??
      (res.status === 401
        ? 'Session expired. Please sign in again.'
        : res.status === 403
          ? 'You do not have permission for this action.'
          : res.status === 404
            ? 'Requested record was not found or is outside your branch scope.'
            : res.status === 429
              ? 'Too many requests. Please wait a moment and try again.'
              : 'Request failed.');
    throw new CrmClientError(res.status, errObj.code ?? 'error', message);
  }

  return payload as T;
}

export function formatInr(
  value: number | null | undefined,
  currency = 'INR',
): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: currency || 'INR',
      maximumFractionDigits: value % 1 === 0 ? 0 : 2,
    }).format(value);
  } catch {
    return `${currency || 'INR'} ${value.toLocaleString('en-IN')}`;
  }
}

export function formatIstDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return (
    new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d) + ' IST'
  );
}

export function formatIstDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatLeadRef(id: string): string {
  return `ISM-${id.slice(0, 8).toUpperCase()}`;
}

export const LEAD_STAGE_META: Record<
  LeadStatus,
  { label: string; shortLabel: string; badgeClass: string; columnAccent: string }
> = {
  new: {
    label: 'New Lead',
    shortLabel: 'New',
    badgeClass: 'border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-300',
    columnAccent: 'border-t-sky-500',
  },
  contact_attempted: {
    label: 'Contact Attempted',
    shortLabel: 'Attempted',
    badgeClass: 'border-slate-500/40 bg-slate-500/10 text-slate-700 dark:text-slate-300',
    columnAccent: 'border-t-slate-400',
  },
  contacted: {
    label: 'Contacted',
    shortLabel: 'Contacted',
    badgeClass: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300',
    columnAccent: 'border-t-indigo-500',
  },
  qualified: {
    label: 'Qualified',
    shortLabel: 'Qualified',
    badgeClass: 'border-violet-500/40 bg-violet-500/10 text-violet-600 dark:text-violet-300',
    columnAccent: 'border-t-violet-500',
  },
  quotation_shared: {
    label: 'Quotation Shared',
    shortLabel: 'Quoted',
    badgeClass: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
    columnAccent: 'border-t-amber-500',
  },
  follow_up_required: {
    label: 'Follow-up Required',
    shortLabel: 'Follow-up',
    badgeClass: 'border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-300',
    columnAccent: 'border-t-orange-500',
  },
  appointment_booked: {
    label: 'Appointment Booked',
    shortLabel: 'Booked',
    badgeClass: 'border-cyan-500/40 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300',
    columnAccent: 'border-t-cyan-500',
  },
  vehicle_received: {
    label: 'Vehicle Received',
    shortLabel: 'In Workshop',
    badgeClass: 'border-teal-500/40 bg-teal-500/10 text-teal-700 dark:text-teal-300',
    columnAccent: 'border-t-teal-500',
  },
  service_completed: {
    label: 'Service Completed',
    shortLabel: 'Completed',
    badgeClass: 'border-lime-600/40 bg-lime-500/10 text-lime-700 dark:text-lime-300',
    columnAccent: 'border-t-lime-500',
  },
  converted: {
    label: 'Converted',
    shortLabel: 'Converted',
    badgeClass: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    columnAccent: 'border-t-emerald-500',
  },
  lost: {
    label: 'Lost',
    shortLabel: 'Lost',
    badgeClass: 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300',
    columnAccent: 'border-t-rose-500',
  },
};

/**
 * Mirrors the Phase 1A/1B database transition state machine (`068`).
 * Used only as UI hint/affordance; backend PostgreSQL triggers remain authoritative.
 */
export const ALLOWED_STATUS_TRANSITIONS: Record<LeadStatus, LeadStatus[]> = {
  new: [
    'contact_attempted',
    'contacted',
    'qualified',
    'quotation_shared',
    'follow_up_required',
    'appointment_booked',
    'lost',
  ],
  contact_attempted: [
    'contacted',
    'qualified',
    'follow_up_required',
    'appointment_booked',
    'lost',
  ],
  contacted: [
    'contact_attempted',
    'qualified',
    'quotation_shared',
    'follow_up_required',
    'appointment_booked',
    'lost',
  ],
  qualified: [
    'quotation_shared',
    'follow_up_required',
    'appointment_booked',
    'vehicle_received',
    'converted',
    'lost',
  ],
  quotation_shared: [
    'follow_up_required',
    'appointment_booked',
    'vehicle_received',
    'converted',
    'lost',
  ],
  follow_up_required: [
    'contact_attempted',
    'contacted',
    'qualified',
    'quotation_shared',
    'appointment_booked',
    'lost',
  ],
  appointment_booked: [
    'follow_up_required',
    'vehicle_received',
    'converted',
    'lost',
  ],
  vehicle_received: ['service_completed', 'converted', 'lost'],
  service_completed: ['converted', 'lost'],
  converted: [],
  lost: ['new', 'contact_attempted', 'contacted', 'follow_up_required'],
};

export const PRIORITY_META: Record<
  LeadPriority,
  { label: string; badgeClass: string }
> = {
  hot: {
    label: 'Hot',
    badgeClass: 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300',
  },
  warm: {
    label: 'Warm',
    badgeClass: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  cold: {
    label: 'Cold',
    badgeClass: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  },
};

export const SOURCE_LABELS: Record<LeadSource, string> = {
  google_ads: 'Google Ads',
  meta_ads: 'Meta Ads',
  facebook_ads: 'Facebook Ads',
  instagram_ads: 'Instagram Ads',
  google_business_profile: 'Google Business Profile',
  organic_search: 'Organic Google Search',
  organic_social: 'Organic Social',
  direct_website: 'Direct Website',
  referral: 'Customer Referral',
  walk_in: 'Walk-in',
  existing_customer: 'Existing Customer',
  other: 'Other',
  unknown: 'Unknown / Unattributed',
};

export const CHANNEL_LABELS: Record<LeadChannel, string> = {
  whatsapp: 'WhatsApp',
  phone: 'Phone Call',
  website_form: 'Website Form',
  meta_instant_form: 'Meta Instant Form',
  facebook_messenger: 'Facebook Messenger',
  instagram_dm: 'Instagram DM',
  email: 'Email',
  in_person: 'In Person',
  manual_entry: 'Manual Entry',
  unknown: 'Unknown',
};

export const FUEL_TYPE_LABELS: Record<FuelType, string> = {
  petrol: 'Petrol',
  diesel: 'Diesel',
  cng: 'CNG',
  lpg: 'LPG',
  hybrid: 'Hybrid',
  electric: 'Electric',
  other: 'Other',
};

export const ACTIVITY_TYPE_LABELS: Record<LeadActivityType, string> = {
  note: 'Internal Note',
  call_inbound: 'Inbound Call',
  call_outbound: 'Outbound Call',
  whatsapp_inbound: 'WhatsApp Inbound',
  whatsapp_outbound: 'WhatsApp Outbound',
  email_inbound: 'Email Inbound',
  email_outbound: 'Email Outbound',
  system: 'System Event',
};
