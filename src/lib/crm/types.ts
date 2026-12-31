export const LEAD_STATUSES = [
  'new',
  'contact_attempted',
  'contacted',
  'qualified',
  'quotation_shared',
  'follow_up_required',
  'appointment_booked',
  'vehicle_received',
  'service_completed',
  'converted',
  'lost',
] as const;

export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const LEAD_SOURCES = [
  'google_ads',
  'meta_ads',
  'facebook_ads',
  'instagram_ads',
  'google_business_profile',
  'organic_search',
  'organic_social',
  'direct_website',
  'referral',
  'walk_in',
  'existing_customer',
  'other',
  'unknown',
] as const;

export type LeadSource = (typeof LEAD_SOURCES)[number];

export const LEAD_CHANNELS = [
  'whatsapp',
  'phone',
  'website_form',
  'meta_instant_form',
  'facebook_messenger',
  'instagram_dm',
  'email',
  'in_person',
  'manual_entry',
  'unknown',
] as const;

export type LeadChannel = (typeof LEAD_CHANNELS)[number];

export const LEAD_PRIORITIES = ['hot', 'warm', 'cold'] as const;
export type LeadPriority = (typeof LEAD_PRIORITIES)[number];

export const FUEL_TYPES = [
  'petrol',
  'diesel',
  'cng',
  'lpg',
  'hybrid',
  'electric',
  'other',
] as const;
export type FuelType = (typeof FUEL_TYPES)[number];

export const LEAD_ACTIVITY_TYPES = [
  'note',
  'call_inbound',
  'call_outbound',
  'whatsapp_inbound',
  'whatsapp_outbound',
  'email_inbound',
  'email_outbound',
  'system',
] as const;
export type LeadActivityType = (typeof LEAD_ACTIVITY_TYPES)[number];

export const CONVERSION_TYPES = [
  'service_completed',
  'invoice_paid',
  'other',
] as const;
export type ConversionType = (typeof CONVERSION_TYPES)[number];

export const FOLLOW_UP_STATUSES = [
  'pending',
  'completed',
  'cancelled',
] as const;
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];

export const APPOINTMENT_STATUSES = [
  'requested',
  'confirmed',
  'rescheduled',
  'cancelled',
  'completed',
  'no_show',
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export interface Branch {
  id: string;
  account_id: string;
  code: string;
  name: string;
  city: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  operating_hours: Record<string, unknown> | null;
  timezone: string;
  is_active: boolean;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

export interface BranchMemberGrant {
  account_id: string;
  branch_id: string;
  user_id: string;
  granted_by_user_id: string | null;
  created_at: string;
  full_name?: string | null;
  email?: string | null;
  account_role?: string | null;
  branch_scope_restricted?: boolean;
}

export interface ServiceCategory {
  id: string;
  account_id: string;
  slug: string;
  name: string;
  description: string | null;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface Vehicle {
  id: string;
  account_id: string;
  contact_id: string;
  branch_id: string | null;
  registration_number: string | null;
  registration_normalized: string;
  vin: string | null;
  vin_normalized: string;
  make: string | null;
  model: string | null;
  variant: string | null;
  model_year: number | null;
  fuel_type: FuelType | null;
  odometer_km: number | null;
  last_service_date: string | null;
  next_service_due_date: string | null;
  service_history_summary: string | null;
  notes: string | null;
  created_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Lead {
  id: string;
  account_id: string;
  contact_id: string;
  vehicle_id: string | null;
  branch_id: string | null;
  assigned_user_id: string | null;
  created_by_user_id: string | null;
  service_category_id: string | null;
  service_category: string;
  title: string;
  description: string | null;
  customer_complaint: string | null;
  requested_service: string | null;
  status: LeadStatus;
  priority: LeadPriority;
  lead_score: number;
  estimated_value: number | null;
  estimated_currency: string;
  preferred_appointment_at: string | null;
  pickup_drop_requested: boolean;
  lost_reason: string | null;
  first_contacted_at: string | null;
  last_activity_at: string | null;
  source: LeadSource;
  channel: LeadChannel;
  source_provider: string | null;
  external_lead_id: string | null;
  idempotency_key: string | null;
  first_touch_attribution_id: string | null;
  last_touch_attribution_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface LeadAttribution {
  id: string;
  account_id: string;
  lead_id: string;
  source: LeadSource;
  channel: LeadChannel;
  source_provider: string;
  medium: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_term: string | null;
  utm_content: string | null;
  keyword: string | null;
  campaign_id: string | null;
  campaign_name: string | null;
  ad_group_id: string | null;
  ad_set_id: string | null;
  ad_id: string | null;
  form_id: string | null;
  gclid: string | null;
  wbraid: string | null;
  gbraid: string | null;
  fbclid: string | null;
  ctwa_clid: string | null;
  landing_page: string | null;
  referrer: string | null;
  external_event_id: string | null;
  idempotency_key: string | null;
  observed_at: string;
  created_at: string;
}

export interface LeadStatusHistoryEntry {
  id: string;
  account_id: string;
  lead_id: string;
  previous_status: LeadStatus | null;
  new_status: LeadStatus;
  changed_by_user_id: string | null;
  reason: string | null;
  changed_at: string;
}

export interface LeadActivity {
  id: string;
  account_id: string;
  lead_id: string;
  contact_id: string;
  activity_type: LeadActivityType;
  summary: string | null;
  conversation_id: string | null;
  message_id: string | null;
  external_activity_id: string | null;
  idempotency_key: string | null;
  created_by_user_id: string | null;
  occurred_at: string;
  created_at: string;
}

export interface LeadConversationLink {
  id: string;
  account_id: string;
  lead_id: string;
  contact_id: string;
  conversation_id: string;
  is_primary: boolean;
  linked_by_user_id: string | null;
  created_at: string;
}

export interface LeadConversion {
  id: string;
  account_id: string;
  branch_id: string;
  lead_id: string;
  entry_kind: 'primary' | 'adjustment';
  parent_conversion_id: string | null;
  conversion_type: ConversionType;
  actual_revenue: number;
  currency: string;
  invoice_reference: string | null;
  notes: string | null;
  external_conversion_id: string | null;
  idempotency_key: string | null;
  converted_at: string;
  recorded_by_user_id: string | null;
  created_at: string;
}

export interface FollowUpTask {
  id: string;
  account_id: string;
  branch_id: string;
  lead_id: string;
  assigned_user_id: string | null;
  created_by_user_id: string | null;
  title: string;
  notes: string | null;
  due_at: string;
  status: FollowUpStatus;
  completed_at: string | null;
  idempotency_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface Appointment {
  id: string;
  account_id: string;
  branch_id: string;
  lead_id: string;
  contact_id: string;
  vehicle_id: string | null;
  assigned_user_id: string | null;
  created_by_user_id: string | null;
  requested_at: string;
  scheduled_start_at: string | null;
  scheduled_end_at: string | null;
  status: AppointmentStatus;
  pickup_drop_requested: boolean;
  notes: string | null;
  idempotency_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface CustomerSummary {
  id: string;
  phone: string;
  phone_normalized: string;
  name: string | null;
  email: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: {
    page: number;
    page_size: number;
    total: number;
    total_pages: number;
  };
}
