import { parseInternationalPhone } from '@/lib/whatsapp/phone-utils';
import { CrmApiError } from './errors';
import {
  APPOINTMENT_STATUSES,
  CONVERSION_TYPES,
  FOLLOW_UP_STATUSES,
  FUEL_TYPES,
  LEAD_ACTIVITY_TYPES,
  LEAD_CHANNELS,
  LEAD_PRIORITIES,
  LEAD_SOURCES,
  LEAD_STATUSES,
  type AppointmentStatus,
  type ConversionType,
  type FollowUpStatus,
  type FuelType,
  type LeadActivityType,
  type LeadChannel,
  type LeadPriority,
  type LeadSource,
  type LeadStatus,
} from './types';

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const BRANCH_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{1,31}$/;
export const CATEGORY_SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/;
export const CURRENCY_RE = /^[A-Z]{3}$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function assertUuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID_RE.test(value.trim())) {
    throw new CrmApiError('bad_request', `${field} must be a valid UUID`, 400);
  }
  return value.trim();
}

export function optionalUuid(value: unknown, field: string): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  return assertUuid(value, field);
}

export function requireNonEmptyString(
  value: unknown,
  field: string,
  maxLength = 500,
): string {
  if (typeof value !== 'string') {
    throw new CrmApiError('bad_request', `${field} must be a string`, 400);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new CrmApiError('bad_request', `${field} is required`, 400);
  }
  if (trimmed.length > maxLength) {
    throw new CrmApiError(
      'bad_request',
      `${field} must not exceed ${maxLength} characters`,
      400,
    );
  }
  return trimmed;
}

export function optionalString(
  value: unknown,
  field: string,
  maxLength = 2000,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') {
    throw new CrmApiError('bad_request', `${field} must be a string`, 400);
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLength) {
    throw new CrmApiError(
      'bad_request',
      `${field} must not exceed ${maxLength} characters`,
      400,
    );
  }
  return trimmed;
}

export function optionalEmail(value: unknown, field = 'email'): string | null | undefined {
  const s = optionalString(value, field, 320);
  if (s === undefined || s === null) return s;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) {
    throw new CrmApiError('bad_request', `${field} must be a valid email address`, 400);
  }
  return s.toLowerCase();
}

/**
 * Normalize phone input for IS MOTORS (default India country code for
 * 10-digit Indian mobile numbers starting 6-9, or full international E.164).
 */
export function normalizeCrmPhone(raw: unknown, field = 'phone'): string {
  if (typeof raw !== 'string') {
    throw new CrmApiError('bad_request', `${field} is required`, 400);
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new CrmApiError('bad_request', `${field} is required`, 400);
  }
  if (trimmed.startsWith('+')) {
    const digits = parseInternationalPhone(trimmed);
    if (!digits) {
      throw new CrmApiError(
        'bad_request',
        `${field} must be a valid E.164 phone number (e.g. +919876543210)`,
        400,
      );
    }
    return `+${digits}`;
  }
  const compact = trimmed.replace(/[\s().-]/g, '');
  if (/^[6-9]\d{9}$/.test(compact)) {
    return `+91${compact}`;
  }
  if (/^0[6-9]\d{9}$/.test(compact)) {
    return `+91${compact.slice(1)}`;
  }
  throw new CrmApiError(
    'bad_request',
    `${field} must be in E.164 format (e.g. +919876543210) or a valid 10-digit Indian mobile number`,
    400,
  );
}

export function assertEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string,
): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new CrmApiError(
      'bad_request',
      `${field} must be one of: ${allowed.join(', ')}`,
      400,
    );
  }
  return value as T;
}

export function optionalEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string,
): T | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return assertEnum(value, allowed, field);
}

export function optionalNumber(
  value: unknown,
  field: string,
  opts: { min?: number; max?: number; integer?: boolean } = {},
): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new CrmApiError('bad_request', `${field} must be a finite number`, 400);
  }
  if (opts.integer && !Number.isInteger(value)) {
    throw new CrmApiError('bad_request', `${field} must be an integer`, 400);
  }
  if (opts.min !== undefined && value < opts.min) {
    throw new CrmApiError('bad_request', `${field} must be >= ${opts.min}`, 400);
  }
  if (opts.max !== undefined && value > opts.max) {
    throw new CrmApiError('bad_request', `${field} must be <= ${opts.max}`, 400);
  }
  return value;
}

export function optionalBoolean(value: unknown, field: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') {
    throw new CrmApiError('bad_request', `${field} must be a boolean`, 400);
  }
  return value;
}

export function optionalIsoTimestamp(
  value: unknown,
  field: string,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'string') {
    throw new CrmApiError('bad_request', `${field} must be an ISO timestamp`, 400);
  }
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) {
    throw new CrmApiError('bad_request', `${field} is not a valid timestamp`, 400);
  }
  return new Date(parsed).toISOString();
}

export function optionalIsoDate(
  value: unknown,
  field: string,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !DATE_RE.test(value.trim())) {
    throw new CrmApiError('bad_request', `${field} must be YYYY-MM-DD`, 400);
  }
  return value.trim();
}

export function parsePagination(searchParams: URLSearchParams): {
  page: number;
  pageSize: number;
  from: number;
  to: number;
} {
  const rawPage = searchParams.get('page');
  const rawPageSize = searchParams.get('page_size');

  const page = rawPage ? Number(rawPage) : 1;
  const pageSize = rawPageSize ? Number(rawPageSize) : 25;

  if (!Number.isInteger(page) || page < 1 || page > 10_000) {
    throw new CrmApiError('bad_request', 'page must be an integer >= 1', 400);
  }
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw new CrmApiError('bad_request', 'page_size must be between 1 and 100', 400);
  }
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  return { page, pageSize, from, to };
}

export function extractIdempotencyKey(
  request: Request,
  body?: Record<string, unknown>,
): string | null {
  const headerKey = request.headers.get('idempotency-key')?.trim();
  const bodyKey =
    typeof body?.idempotency_key === 'string' ? body.idempotency_key.trim() : '';
  const key = headerKey || bodyKey;
  if (!key) return null;
  if (key.length > 160) {
    throw new CrmApiError(
      'bad_request',
      'Idempotency-Key must not exceed 160 characters',
      400,
    );
  }
  return key;
}

export interface ValidatedAttributionInput {
  source?: LeadSource;
  channel?: LeadChannel;
  source_provider?: string | null;
  medium?: string | null;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  utm_term?: string | null;
  utm_content?: string | null;
  keyword?: string | null;
  campaign_id?: string | null;
  campaign_name?: string | null;
  ad_group_id?: string | null;
  ad_set_id?: string | null;
  ad_id?: string | null;
  form_id?: string | null;
  gclid?: string | null;
  wbraid?: string | null;
  gbraid?: string | null;
  fbclid?: string | null;
  ctwa_clid?: string | null;
  landing_page?: string | null;
  referrer?: string | null;
  external_event_id?: string | null;
  idempotency_key?: string | null;
  observed_at?: string | null;
}

export function validateAttributionInput(
  raw: unknown,
): ValidatedAttributionInput | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new CrmApiError('bad_request', 'attribution must be an object', 400);
  }
  const obj = raw as Record<string, unknown>;
  return {
    source: optionalEnum(obj.source, LEAD_SOURCES, 'attribution.source'),
    channel: optionalEnum(obj.channel, LEAD_CHANNELS, 'attribution.channel'),
    source_provider: optionalString(obj.source_provider, 'attribution.source_provider', 80),
    medium: optionalString(obj.medium, 'attribution.medium', 120),
    utm_source: optionalString(obj.utm_source, 'attribution.utm_source', 200),
    utm_medium: optionalString(obj.utm_medium, 'attribution.utm_medium', 200),
    utm_campaign: optionalString(obj.utm_campaign, 'attribution.utm_campaign', 250),
    utm_term: optionalString(obj.utm_term, 'attribution.utm_term', 250),
    utm_content: optionalString(obj.utm_content, 'attribution.utm_content', 250),
    keyword: optionalString(obj.keyword, 'attribution.keyword', 250),
    campaign_id: optionalString(obj.campaign_id, 'attribution.campaign_id', 160),
    campaign_name: optionalString(obj.campaign_name, 'attribution.campaign_name', 250),
    ad_group_id: optionalString(obj.ad_group_id, 'attribution.ad_group_id', 160),
    ad_set_id: optionalString(obj.ad_set_id, 'attribution.ad_set_id', 160),
    ad_id: optionalString(obj.ad_id, 'attribution.ad_id', 160),
    form_id: optionalString(obj.form_id, 'attribution.form_id', 160),
    gclid: optionalString(obj.gclid, 'attribution.gclid', 256),
    wbraid: optionalString(obj.wbraid, 'attribution.wbraid', 256),
    gbraid: optionalString(obj.gbraid, 'attribution.gbraid', 256),
    fbclid: optionalString(obj.fbclid, 'attribution.fbclid', 256),
    ctwa_clid: optionalString(obj.ctwa_clid, 'attribution.ctwa_clid', 256),
    landing_page: optionalString(obj.landing_page, 'attribution.landing_page', 1000),
    referrer: optionalString(obj.referrer, 'attribution.referrer', 1000),
    external_event_id: optionalString(obj.external_event_id, 'attribution.external_event_id', 200),
    idempotency_key: optionalString(obj.idempotency_key, 'attribution.idempotency_key', 160),
    observed_at: optionalIsoTimestamp(obj.observed_at, 'attribution.observed_at'),
  };
}

export function assertLeadStatus(v: unknown, field = 'status'): LeadStatus {
  return assertEnum(v, LEAD_STATUSES, field);
}
export function assertLeadPriority(v: unknown, field = 'priority'): LeadPriority {
  return assertEnum(v, LEAD_PRIORITIES, field);
}
export function assertFuelType(v: unknown, field = 'fuel_type'): FuelType {
  return assertEnum(v, FUEL_TYPES, field);
}
export function assertLeadActivityType(v: unknown, field = 'activity_type'): LeadActivityType {
  return assertEnum(v, LEAD_ACTIVITY_TYPES, field);
}
export function assertConversionType(v: unknown, field = 'conversion_type'): ConversionType {
  return assertEnum(v, CONVERSION_TYPES, field);
}
export function assertFollowUpStatus(v: unknown, field = 'status'): FollowUpStatus {
  return assertEnum(v, FOLLOW_UP_STATUSES, field);
}
export function assertAppointmentStatus(v: unknown, field = 'status'): AppointmentStatus {
  return assertEnum(v, APPOINTMENT_STATUSES, field);
}
