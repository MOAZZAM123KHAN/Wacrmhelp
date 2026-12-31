'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  Car,
  ChevronDown,
  ChevronRight,
  Loader2,
  Search,
  Sparkles,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import {
  CHANNEL_LABELS,
  CrmClientError,
  crmFetch,
  FUEL_TYPE_LABELS,
  PRIORITY_META,
  SOURCE_LABELS,
} from '@/lib/crm/client';
import type { EligibleAssignee } from '@/lib/crm/leads-service';
import type {
  CustomerSummary,
  FuelType,
  LeadChannel,
  LeadPriority,
  LeadSource,
  PaginatedResult,
  Vehicle,
} from '@/lib/crm/types';
import {
  FUEL_TYPES,
  LEAD_CHANNELS,
  LEAD_PRIORITIES,
  LEAD_SOURCES,
} from '@/lib/crm/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useCrmWorkspace } from './crm-workspace-provider';

interface FormState {
  contact_id: string;
  contact_name: string;
  phone: string;
  email: string;
  vehicle_id: string;
  vehicle_registration: string;
  vehicle_make: string;
  vehicle_model: string;
  vehicle_variant: string;
  vehicle_fuel_type: FuelType | '';
  vehicle_model_year: string;
  vehicle_odometer_km: string;
  service_category_id: string;
  requested_service: string;
  customer_complaint: string;
  pickup_drop_requested: boolean;
  preferred_appointment_at: string;
  branch_id: string;
  assigned_user_id: string;
  title: string;
  source: LeadSource;
  channel: LeadChannel;
  priority: LeadPriority;
  lead_score: string;
  estimated_value: string;
  internal_notes: string;
  // Progressive-disclosure attribution fields
  campaign_name: string;
  campaign_id: string;
  ad_group_id: string;
  ad_set_id: string;
  ad_id: string;
  keyword: string;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  utm_term: string;
  utm_content: string;
  gclid: string;
  gbraid: string;
  wbraid: string;
  fbclid: string;
  ctwa_clid: string;
  landing_page: string;
  referrer: string;
}

function makeInitialState(branchId: string | null): FormState {
  return {
    contact_id: '',
    contact_name: '',
    phone: '',
    email: '',
    vehicle_id: '',
    vehicle_registration: '',
    vehicle_make: '',
    vehicle_model: '',
    vehicle_variant: '',
    vehicle_fuel_type: '',
    vehicle_model_year: '',
    vehicle_odometer_km: '',
    service_category_id: '',
    requested_service: '',
    customer_complaint: '',
    pickup_drop_requested: false,
    preferred_appointment_at: '',
    branch_id: branchId ?? '',
    assigned_user_id: '',
    title: '',
    source: 'walk_in',
    channel: 'in_person',
    priority: 'warm',
    lead_score: '50',
    estimated_value: '',
    internal_notes: '',
    campaign_name: '',
    campaign_id: '',
    ad_group_id: '',
    ad_set_id: '',
    ad_id: '',
    keyword: '',
    utm_source: '',
    utm_medium: '',
    utm_campaign: '',
    utm_term: '',
    utm_content: '',
    gclid: '',
    gbraid: '',
    wbraid: '',
    fbclid: '',
    ctwa_clid: '',
    landing_page: '',
    referrer: '',
  };
}

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ui-lead-${crypto.randomUUID()}`;
  }
  return `ui-lead-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function CreateLeadDrawer() {
  const router = useRouter();
  const { canSendMessages, isUnrestrictedAdmin } = useAuth();
  const {
    branches,
    serviceCategories,
    selectedBranchId,
    createLeadOpen,
    setCreateLeadOpen,
    notifyCrmChanged,
  } = useCrmWorkspace();

  const [form, setForm] = useState<FormState>(() => makeInitialState(selectedBranchId));
  const [submitting, setSubmitting] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [showAttribution, setShowAttribution] = useState(false);

  // Preserve one Idempotency-Key per logical submission across validation/network retries.
  const idempotencyKeyRef = useRef<string>(createIdempotencyKey());

  // Customer lookup
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerResults, setCustomerResults] = useState<CustomerSummary[]>([]);
  const [customerSearching, setCustomerSearching] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerSummary | null>(
    null,
  );

  // Customer existing vehicles
  const [customerVehicles, setCustomerVehicles] = useState<Vehicle[]>([]);

  // Branch-eligible employees
  const [branchAssignees, setBranchAssignees] = useState<EligibleAssignee[]>([]);

  useEffect(() => {
    if (!createLeadOpen) return;
    const defaultBranch =
      selectedBranchId ??
      branches.find((b) => b.is_default)?.id ??
      branches[0]?.id ??
      '';
    setForm((prev) => ({
      ...prev,
      branch_id: prev.branch_id || defaultBranch,
    }));
  }, [createLeadOpen, selectedBranchId, branches]);

  // Load eligible employees whenever branch_id changes
  useEffect(() => {
    if (!createLeadOpen) return;
    let active = true;
    const qs = form.branch_id ? `?branch_id=${encodeURIComponent(form.branch_id)}` : '';
    crmFetch<{ items: EligibleAssignee[] }>(`/api/crm/assignees${qs}`)
      .then((res) => {
        if (!active) return;
        setBranchAssignees(res.items ?? []);
        setForm((prev) => {
          if (
            prev.assigned_user_id &&
            !(res.items ?? []).some((a) => a.user_id === prev.assigned_user_id)
          ) {
            return { ...prev, assigned_user_id: '' };
          }
          return prev;
        });
      })
      .catch(() => {
        if (active) setBranchAssignees([]);
      });
    return () => {
      active = false;
    };
  }, [createLeadOpen, form.branch_id]);

  // Search existing customers cleanly
  useEffect(() => {
    if (!createLeadOpen) return;
    const trimmed = customerQuery.trim();
    if (trimmed.length < 2) {
      setCustomerResults([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      setCustomerSearching(true);
      try {
        const res = await crmFetch<PaginatedResult<CustomerSummary>>(
          `/api/crm/customers?q=${encodeURIComponent(trimmed)}&page_size=8`,
        );
        if (active) setCustomerResults(res.items ?? []);
      } catch {
        if (active) setCustomerResults([]);
      } finally {
        if (active) setCustomerSearching(false);
      }
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [createLeadOpen, customerQuery]);

  // Load vehicles for selected existing customer
  useEffect(() => {
    if (!selectedCustomer) {
      setCustomerVehicles([]);
      return;
    }
    let active = true;
    crmFetch<PaginatedResult<Vehicle>>(
      `/api/crm/vehicles?contact_id=${encodeURIComponent(selectedCustomer.id)}&page_size=25`,
    )
      .then((res) => {
        if (active) setCustomerVehicles(res.items ?? []);
      })
      .catch(() => {
        if (active) setCustomerVehicles([]);
      });
    return () => {
      active = false;
    };
  }, [selectedCustomer]);

  if (!canSendMessages) return null;

  const resetForm = () => {
    idempotencyKeyRef.current = createIdempotencyKey();
    setForm(makeInitialState(selectedBranchId ?? branches[0]?.id ?? null));
    setSelectedCustomer(null);
    setCustomerQuery('');
    setCustomerResults([]);
    setCustomerVehicles([]);
    setFieldError(null);
    setShowAttribution(false);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && !submitting) {
      setCreateLeadOpen(false);
    } else {
      setCreateLeadOpen(nextOpen);
    }
  };

  const selectExistingCustomer = (c: CustomerSummary) => {
    setSelectedCustomer(c);
    setCustomerResults([]);
    setCustomerQuery('');
    setForm((prev) => ({
      ...prev,
      contact_id: c.id,
      contact_name: c.name ?? '',
      phone: c.phone,
      email: c.email ?? '',
      vehicle_id: '',
    }));
  };

  const clearExistingCustomer = () => {
    setSelectedCustomer(null);
    setCustomerVehicles([]);
    setForm((prev) => ({
      ...prev,
      contact_id: '',
      vehicle_id: '',
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFieldError(null);

    if (!form.title.trim()) {
      setFieldError('Lead title is required.');
      return;
    }
    if (!form.contact_id && !form.phone.trim()) {
      setFieldError('Either select an existing customer or enter a mobile phone number.');
      return;
    }
    if (!form.branch_id && (!isUnrestrictedAdmin || branches.length > 0)) {
      setFieldError('Select an authorized workshop branch.');
      return;
    }

    const scoreNum = form.lead_score.trim() ? Number(form.lead_score) : 0;
    if (!Number.isInteger(scoreNum) || scoreNum < 0 || scoreNum > 100) {
      setFieldError('Lead score must be a whole number between 0 and 100.');
      return;
    }

    const estVal = form.estimated_value.trim()
      ? Number(form.estimated_value)
      : undefined;
    if (estVal !== undefined && (!Number.isFinite(estVal) || estVal < 0)) {
      setFieldError('Estimated quotation value must be a positive number.');
      return;
    }

    const modelYear = form.vehicle_model_year.trim()
      ? Number(form.vehicle_model_year)
      : undefined;
    const odometer = form.vehicle_odometer_km.trim()
      ? Number(form.vehicle_odometer_km)
      : undefined;

    const attrFields: Record<string, unknown> = {
      source: form.source,
      channel: form.channel,
      source_provider: 'manual',
    };
    const optionalAttrKeys = [
      'campaign_name',
      'campaign_id',
      'ad_group_id',
      'ad_set_id',
      'ad_id',
      'keyword',
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_term',
      'utm_content',
      'gclid',
      'gbraid',
      'wbraid',
      'fbclid',
      'ctwa_clid',
      'landing_page',
      'referrer',
    ] as const;
    for (const k of optionalAttrKeys) {
      const val = form[k].trim();
      if (val) attrFields[k] = val;
    }

    const payload: Record<string, unknown> = {
      title: form.title.trim(),
      contact_id: form.contact_id || undefined,
      phone: form.contact_id ? undefined : form.phone.trim(),
      contact_name: form.contact_name.trim() || undefined,
      email: form.email.trim() || undefined,
      branch_id: form.branch_id || undefined,
      assigned_user_id: form.assigned_user_id || undefined,
      service_category_id: form.service_category_id || undefined,
      requested_service: form.requested_service.trim() || undefined,
      customer_complaint: form.customer_complaint.trim() || undefined,
      pickup_drop_requested: form.pickup_drop_requested,
      preferred_appointment_at: form.preferred_appointment_at
        ? new Date(form.preferred_appointment_at).toISOString()
        : undefined,
      priority: form.priority,
      lead_score: scoreNum,
      estimated_value: estVal,
      estimated_currency: 'INR',
      source: form.source,
      channel: form.channel,
      internal_notes: form.internal_notes.trim() || undefined,
      attribution: attrFields,
    };

    if (form.vehicle_id) {
      payload.vehicle_id = form.vehicle_id;
    } else if (
      form.vehicle_registration.trim() ||
      form.vehicle_make.trim() ||
      form.vehicle_model.trim()
    ) {
      payload.vehicle_registration = form.vehicle_registration.trim() || undefined;
      payload.vehicle_make = form.vehicle_make.trim() || undefined;
      payload.vehicle_model = form.vehicle_model.trim() || undefined;
      payload.vehicle_variant = form.vehicle_variant.trim() || undefined;
      payload.vehicle_fuel_type = form.vehicle_fuel_type || undefined;
      payload.vehicle_model_year = modelYear;
      payload.vehicle_odometer_km = odometer;
    }

    setSubmitting(true);
    try {
      const res = await crmFetch<{ lead_id: string; created: boolean }>(
        '/api/crm/leads',
        {
          method: 'POST',
          headers: { 'Idempotency-Key': idempotencyKeyRef.current },
          body: JSON.stringify(payload),
        },
      );
      toast.success(
        res.created ? 'Service enquiry created' : 'Existing enquiry returned (idempotent)',
      );
      notifyCrmChanged();
      resetForm();
      setCreateLeadOpen(false);
      router.push(`/leads/${res.lead_id}`);
    } catch (err) {
      const message =
        err instanceof CrmClientError
          ? err.message
          : 'Unable to create service enquiry. Please check fields and retry.';
      setFieldError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet open={createLeadOpen} onOpenChange={handleOpenChange}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto p-0 sm:max-w-2xl"
      >
        <SheetHeader className="border-b border-border px-6 py-4">
          <SheetTitle className="text-base font-semibold">
            Create New Service Enquiry
          </SheetTitle>
          <SheetDescription className="text-xs">
            Atomically links or creates customer, vehicle, service lead, and
            attribution touch under your authorized branch.
          </SheetDescription>
        </SheetHeader>

        <form onSubmit={handleSubmit} className="space-y-6 px-6 py-5">
          {fieldError && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
            >
              {fieldError}
            </div>
          )}

          {branches.length === 0 && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              No workshop branches exist yet. Set up an authorized branch under{' '}
              <button
                type="button"
                className="underline font-semibold"
                onClick={() => {
                  setCreateLeadOpen(false);
                  router.push('/branches');
                }}
              >
                Administration → Branches
              </button>{' '}
              first.
            </div>
          )}

          {/* 1. Customer Information */}
          <section className="space-y-3 rounded-lg border border-border bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <UserCheck className="h-3.5 w-3.5 text-primary" />
                Customer Information
              </h3>
              {selectedCustomer && (
                <button
                  type="button"
                  onClick={clearExistingCustomer}
                  className="text-xs text-primary hover:underline"
                >
                  Use new customer instead
                </button>
              )}
            </div>

            {!selectedCustomer ? (
              <div className="space-y-2">
                <Label htmlFor="lead-customer-search" className="text-xs">
                  Search existing customer (by name or phone)
                </Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    id="lead-customer-search"
                    value={customerQuery}
                    onChange={(e) => setCustomerQuery(e.target.value)}
                    placeholder="Type at least 2 characters..."
                    className="h-8 pl-8 text-xs"
                  />
                  {customerSearching && (
                    <Loader2 className="absolute right-2.5 top-2.5 h-3.5 w-3.5 animate-spin text-muted-foreground" />
                  )}
                </div>
                {customerResults.length > 0 && (
                  <ul className="max-h-36 divide-y divide-border overflow-y-auto rounded-md border border-border bg-popover text-xs">
                    {customerResults.map((c) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          onClick={() => selectExistingCustomer(c)}
                          className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-muted"
                        >
                          <span className="font-medium text-foreground">
                            {c.name ?? 'Unnamed Customer'}
                          </span>
                          <span className="text-muted-foreground">{c.phone}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <div className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
                Linked existing customer:{' '}
                <span className="font-semibold text-foreground">
                  {selectedCustomer.name ?? 'Customer'}
                </span>{' '}
                ({selectedCustomer.phone})
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="lead-contact-name" className="text-xs">
                  Customer Name
                </Label>
                <Input
                  id="lead-contact-name"
                  value={form.contact_name}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, contact_name: e.target.value }))
                  }
                  placeholder="e.g. Aarav Kulkarni"
                  disabled={Boolean(selectedCustomer?.name)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="lead-phone" className="text-xs">
                  Mobile Number {!selectedCustomer && '*'}
                </Label>
                <Input
                  id="lead-phone"
                  value={form.phone}
                  onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                  placeholder="+91 98220 01122"
                  disabled={Boolean(selectedCustomer)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="lead-email" className="text-xs">
                  Email (optional)
                </Label>
                <Input
                  id="lead-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                  placeholder="customer@example.com"
                  disabled={Boolean(selectedCustomer?.email)}
                  className="h-8 text-xs"
                />
              </div>
            </div>
          </section>

          {/* 2. Vehicle Information */}
          <section className="space-y-3 rounded-lg border border-border bg-card p-4">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Car className="h-3.5 w-3.5 text-primary" />
              Vehicle Information
            </h3>

            {customerVehicles.length > 0 && (
              <div className="space-y-1">
                <Label htmlFor="lead-existing-vehicle" className="text-xs">
                  Select Customer Vehicle (or leave blank to enter a new vehicle)
                </Label>
                <select
                  id="lead-existing-vehicle"
                  value={form.vehicle_id}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, vehicle_id: e.target.value }))
                  }
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="">Register new vehicle below</option>
                  {customerVehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {[v.make, v.model, v.registration_number]
                        .filter(Boolean)
                        .join(' · ')}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {!form.vehicle_id && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="lead-veh-reg" className="text-xs">
                    Registration Number
                  </Label>
                  <Input
                    id="lead-veh-reg"
                    value={form.vehicle_registration}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        vehicle_registration: e.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="MH 12 AB 1234"
                    className="h-8 text-xs uppercase"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="lead-veh-make" className="text-xs">
                    Manufacturer
                  </Label>
                  <Input
                    id="lead-veh-make"
                    value={form.vehicle_make}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, vehicle_make: e.target.value }))
                    }
                    placeholder="BMW / Audi / Honda"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="lead-veh-model" className="text-xs">
                    Model
                  </Label>
                  <Input
                    id="lead-veh-model"
                    value={form.vehicle_model}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, vehicle_model: e.target.value }))
                    }
                    placeholder="320d / City"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="lead-veh-variant" className="text-xs">
                    Variant
                  </Label>
                  <Input
                    id="lead-veh-variant"
                    value={form.vehicle_variant}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, vehicle_variant: e.target.value }))
                    }
                    placeholder="Luxury Line / ZX"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="lead-veh-fuel" className="text-xs">
                    Fuel Type
                  </Label>
                  <select
                    id="lead-veh-fuel"
                    value={form.vehicle_fuel_type}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        vehicle_fuel_type: e.target.value as FuelType | '',
                      }))
                    }
                    className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="">Select fuel</option>
                    {FUEL_TYPES.map((ft) => (
                      <option key={ft} value={ft}>
                        {FUEL_TYPE_LABELS[ft]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="lead-veh-year" className="text-xs">
                      Year
                    </Label>
                    <Input
                      id="lead-veh-year"
                      type="number"
                      min={1950}
                      max={2100}
                      value={form.vehicle_model_year}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          vehicle_model_year: e.target.value,
                        }))
                      }
                      placeholder="2022"
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="lead-veh-odo" className="text-xs">
                      Odometer (km)
                    </Label>
                    <Input
                      id="lead-veh-odo"
                      type="number"
                      min={0}
                      value={form.vehicle_odometer_km}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          vehicle_odometer_km: e.target.value,
                        }))
                      }
                      placeholder="42000"
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* 3. Service Requirements */}
          <section className="space-y-3 rounded-lg border border-border bg-card p-4">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Wrench className="h-3.5 w-3.5 text-primary" />
              Service Requirements
            </h3>

            <div className="space-y-1">
              <Label htmlFor="lead-title" className="text-xs">
                Enquiry Summary / Title *
              </Label>
              <Input
                id="lead-title"
                required
                value={form.title}
                onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                placeholder="e.g. BMW 320d Periodic Service & AC Cooling Check"
                className="h-8 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="lead-category" className="text-xs">
                  Service Category
                </Label>
                <select
                  id="lead-category"
                  value={form.service_category_id}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, service_category_id: e.target.value }))
                  }
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="">General / Uncategorized</option>
                  {serviceCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="lead-requested-service" className="text-xs">
                  Requested Service
                </Label>
                <Input
                  id="lead-requested-service"
                  value={form.requested_service}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, requested_service: e.target.value }))
                  }
                  placeholder="60k km periodic maintenance"
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="lead-complaint" className="text-xs">
                Customer Complaint
              </Label>
              <Textarea
                id="lead-complaint"
                rows={2}
                value={form.customer_complaint}
                onChange={(e) =>
                  setForm((p) => ({ ...p, customer_complaint: e.target.value }))
                }
                placeholder="Low AC cooling at idle, slight front brake vibration..."
                className="text-xs"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-end">
              <div className="space-y-1">
                <Label htmlFor="lead-pref-appt" className="text-xs">
                  Preferred Appointment Date & Time
                </Label>
                <Input
                  id="lead-pref-appt"
                  type="datetime-local"
                  value={form.preferred_appointment_at}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      preferred_appointment_at: e.target.value,
                    }))
                  }
                  className="h-8 text-xs"
                />
              </div>
              <div className="flex items-center justify-between rounded-md border border-border px-3 py-1.5">
                <Label htmlFor="lead-pickup" className="text-xs font-medium">
                  Pickup & Drop Requested
                </Label>
                <Switch
                  id="lead-pickup"
                  checked={form.pickup_drop_requested}
                  onCheckedChange={(checked) =>
                    setForm((p) => ({ ...p, pickup_drop_requested: checked }))
                  }
                />
              </div>
            </div>
          </section>

          {/* 4. Lead Information */}
          <section className="space-y-3 rounded-lg border border-border bg-card p-4">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              Lead Assignment & Routing
            </h3>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="lead-branch" className="text-xs">
                  Workshop Branch *
                </Label>
                <select
                  id="lead-branch"
                  value={form.branch_id}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, branch_id: e.target.value }))
                  }
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="">Select branch</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="lead-assignee" className="text-xs">
                  Assign Service Advisor
                </Label>
                <select
                  id="lead-assignee"
                  value={form.assigned_user_id}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, assigned_user_id: e.target.value }))
                  }
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="">Unassigned</option>
                  {branchAssignees.map((emp) => (
                    <option key={emp.user_id} value={emp.user_id}>
                      {emp.full_name ?? 'Team Member'} ({emp.account_role})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="lead-source" className="text-xs">
                  Acquisition Source
                </Label>
                <select
                  id="lead-source"
                  value={form.source}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, source: e.target.value as LeadSource }))
                  }
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  {LEAD_SOURCES.map((src) => (
                    <option key={src} value={src}>
                      {SOURCE_LABELS[src]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="lead-channel" className="text-xs">
                  Communication Channel
                </Label>
                <select
                  id="lead-channel"
                  value={form.channel}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, channel: e.target.value as LeadChannel }))
                  }
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  {LEAD_CHANNELS.map((ch) => (
                    <option key={ch} value={ch}>
                      {CHANNEL_LABELS[ch]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="lead-priority" className="text-xs">
                  Priority / Temperature
                </Label>
                <select
                  id="lead-priority"
                  value={form.priority}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      priority: e.target.value as LeadPriority,
                    }))
                  }
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  {LEAD_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {PRIORITY_META[p].label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="lead-score" className="text-xs">
                    Score (0-100)
                  </Label>
                  <Input
                    id="lead-score"
                    type="number"
                    min={0}
                    max={100}
                    value={form.lead_score}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, lead_score: e.target.value }))
                    }
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="lead-est-val" className="text-xs">
                    Est. Quote (INR)
                  </Label>
                  <Input
                    id="lead-est-val"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.estimated_value}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, estimated_value: e.target.value }))
                    }
                    placeholder="15000"
                    className="h-8 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="lead-notes" className="text-xs">
                Internal Note
              </Label>
              <Textarea
                id="lead-notes"
                rows={2}
                value={form.internal_notes}
                onChange={(e) =>
                  setForm((p) => ({ ...p, internal_notes: e.target.value }))
                }
                placeholder="Context for service advisor..."
                className="text-xs"
              />
            </div>
          </section>

          {/* 5. Attribution Information (Progressive Disclosure) */}
          <section className="rounded-lg border border-border bg-card">
            <button
              type="button"
              onClick={() => setShowAttribution((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground"
            >
              <span>Marketing Attribution & Click IDs (Optional)</span>
              {showAttribution ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </button>

            {showAttribution && (
              <div className="grid grid-cols-1 gap-3 border-t border-border p-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="attr-campaign" className="text-xs">
                    Campaign Name
                  </Label>
                  <Input
                    id="attr-campaign"
                    value={form.campaign_name}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, campaign_name: e.target.value }))
                    }
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="attr-campaign-id" className="text-xs">
                    Campaign ID
                  </Label>
                  <Input
                    id="attr-campaign-id"
                    value={form.campaign_id}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, campaign_id: e.target.value }))
                    }
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="attr-utm-source" className="text-xs">
                    utm_source
                  </Label>
                  <Input
                    id="attr-utm-source"
                    value={form.utm_source}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, utm_source: e.target.value }))
                    }
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="attr-utm-medium" className="text-xs">
                    utm_medium
                  </Label>
                  <Input
                    id="attr-utm-medium"
                    value={form.utm_medium}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, utm_medium: e.target.value }))
                    }
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="attr-utm-campaign" className="text-xs">
                    utm_campaign
                  </Label>
                  <Input
                    id="attr-utm-campaign"
                    value={form.utm_campaign}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, utm_campaign: e.target.value }))
                    }
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="attr-keyword" className="text-xs">
                    Keyword
                  </Label>
                  <Input
                    id="attr-keyword"
                    value={form.keyword}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, keyword: e.target.value }))
                    }
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="attr-gclid" className="text-xs">
                    GCLID
                  </Label>
                  <Input
                    id="attr-gclid"
                    value={form.gclid}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, gclid: e.target.value }))
                    }
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="attr-fbclid" className="text-xs">
                    FBCLID
                  </Label>
                  <Input
                    id="attr-fbclid"
                    value={form.fbclid}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, fbclid: e.target.value }))
                    }
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="attr-ctwa" className="text-xs">
                    CTWA Click ID
                  </Label>
                  <Input
                    id="attr-ctwa"
                    value={form.ctwa_clid}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, ctwa_clid: e.target.value }))
                    }
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="attr-wbraid" className="text-xs">
                    GBRAID / WBRAID
                  </Label>
                  <Input
                    id="attr-wbraid"
                    value={form.wbraid}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, wbraid: e.target.value }))
                    }
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="attr-landing" className="text-xs">
                    Landing Page URL
                  </Label>
                  <Input
                    id="attr-landing"
                    value={form.landing_page}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, landing_page: e.target.value }))
                    }
                    placeholder="https://www.ismotors.in/..."
                    className="h-8 text-xs"
                  />
                </div>
              </div>
            )}
          </section>

          <SheetFooter className="flex flex-row items-center justify-end gap-2 border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  Creating...
                </>
              ) : (
                'Create Lead'
              )}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
