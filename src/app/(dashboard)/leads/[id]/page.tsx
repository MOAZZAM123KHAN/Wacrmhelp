'use client';

import { use, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  Activity,
  ArrowLeft,
  ArrowRightLeft,
  BadgeIndianRupee,
  Building2,
  CalendarClock,
  Car,
  CheckCircle2,
  Copy,
  History,
  Lock,
  Megaphone,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  Send,
  ShieldAlert,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { createClient } from '@/lib/supabase/client';
import { useCrmWorkspace } from '@/components/crm/crm-workspace-provider';
import {
  ConversionAdjustmentDialog,
  ConversionDialog,
  EditLeadDialog,
  StatusReasonDialog,
  TransferBranchDialog,
} from '@/components/crm/lead-action-dialogs';
import {
  LeadPriorityBadge,
  LeadStatusBadge,
} from '@/components/crm/status-badges';
import {
  ACTIVITY_TYPE_LABELS,
  ALLOWED_STATUS_TRANSITIONS,
  CHANNEL_LABELS,
  CrmClientError,
  crmFetch,
  formatInr,
  formatIstDateTime,
  formatLeadRef,
  LEAD_STAGE_META,
  SOURCE_LABELS,
} from '@/lib/crm/client';
import type { EligibleAssignee, LeadDetailResponse } from '@/lib/crm/leads-service';
import type {
  Appointment,
  LeadActivity,
  LeadActivityType,
  LeadAttribution,
  LeadStatus,
  LeadStatusHistoryEntry,
  PaginatedResult,
} from '@/lib/crm/types';
import { LEAD_ACTIVITY_TYPES } from '@/lib/crm/types';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';

type TimelineItem =
  | { kind: 'activity'; ts: string; data: LeadActivity }
  | { kind: 'status'; ts: string; data: LeadStatusHistoryEntry };

export default function LeadDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { canSendMessages, canManageMembers, isUnrestrictedAdmin } = useAuth();
  const { notifyCrmChanged } = useCrmWorkspace();

  const [detail, setDetail] = useState<LeadDetailResponse | null>(null);
  const [activities, setActivities] = useState<LeadActivity[]>([]);
  const [history, setHistory] = useState<LeadStatusHistoryEntry[]>([]);
  const [attributions, setAttributions] = useState<LeadAttribution[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [branchAssignees, setBranchAssignees] = useState<EligibleAssignee[]>([]);
  const [waAccessible, setWaAccessible] = useState<'unknown' | 'yes' | 'restricted' | 'none'>('unknown');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [transferredAway, setTransferredAway] = useState(false);

  // Dialog states
  const [editOpen, setEditOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);
  const [adjConversionId, setAdjConversionId] = useState<string | null>(null);
  const [reasonTarget, setReasonTarget] = useState<LeadStatus | null>(null);

  // Add note/activity inline state
  const [activityType, setActivityType] = useState<LeadActivityType>('note');
  const [activitySummary, setActivitySummary] = useState('');
  const [addingActivity, setAddingActivity] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [detRes, actRes, histRes, attrRes, apptRes] = await Promise.all([
        crmFetch<LeadDetailResponse>(`/api/crm/leads/${id}`),
        crmFetch<PaginatedResult<LeadActivity>>(
          `/api/crm/leads/${id}/activities?page_size=50`,
        ),
        crmFetch<{ items: LeadStatusHistoryEntry[] }>(`/api/crm/leads/${id}/history`),
        crmFetch<{ items: LeadAttribution[] }>(`/api/crm/leads/${id}/attributions`),
        crmFetch<PaginatedResult<Appointment>>(
          `/api/crm/appointments?lead_id=${encodeURIComponent(id)}&page_size=10`,
        ),
      ]);

      setDetail(detRes);
      setActivities(actRes.items ?? []);
      setHistory(histRes.items ?? []);
      setAttributions(attrRes.items ?? []);
      setAppointments(apptRes.items ?? []);
      setTransferredAway(false);

      // Load eligible employees for lead's branch
      const branchQs = detRes.lead.branch_id
        ? `?branch_id=${encodeURIComponent(detRes.lead.branch_id)}`
        : '';
      crmFetch<{ items: EligibleAssignee[] }>(`/api/crm/assignees${branchQs}`)
        .then((res) => setBranchAssignees(res.items ?? []))
        .catch(() => setBranchAssignees([]));

      // Verify whether linked WhatsApp thread is accessible under branch-aware RLS (067)
      const primaryConv = detRes.conversations[0]?.conversation_id;
      if (!primaryConv) {
        setWaAccessible('none');
      } else {
        const sb = createClient();
        const { data: convRow } = await sb
          .from('conversations')
          .select('id')
          .eq('id', primaryConv)
          .maybeSingle();
        setWaAccessible(convRow?.id ? 'yes' : 'restricted');
      }
    } catch (err) {
      if (err instanceof CrmClientError && (err.status === 403 || err.status === 404)) {
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to load lead detail.');
      }
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const timeline = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = [
      ...activities.map((a) => ({
        kind: 'activity' as const,
        ts: a.occurred_at,
        data: a,
      })),
      ...history.map((h) => ({
        kind: 'status' as const,
        ts: h.changed_at,
        data: h,
      })),
    ];
    return items.sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
  }, [activities, history]);

  const handleAssign = async (assignedUserId: string) => {
    if (!detail || !canSendMessages) return;
    try {
      await crmFetch(`/api/crm/leads/${detail.lead.id}/assign`, {
        method: 'POST',
        body: JSON.stringify({
          assigned_user_id: assignedUserId || null,
        }),
      });
      toast.success('Assignee updated');
      notifyCrmChanged();
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to assign lead');
    }
  };

  const handleStatusChange = async (nextStatus: LeadStatus) => {
    if (!detail || !canSendMessages) return;
    if (nextStatus === 'converted') {
      setConvertOpen(true);
      return;
    }
    if (nextStatus === 'lost' || detail.lead.status === 'lost') {
      setReasonTarget(nextStatus);
      return;
    }
    try {
      await crmFetch(`/api/crm/leads/${detail.lead.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: nextStatus }),
      });
      toast.success(`Status changed to ${LEAD_STAGE_META[nextStatus].label}`);
      notifyCrmChanged();
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Status update failed');
    }
  };

  const handleAddActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !activitySummary.trim() || addingActivity) return;
    setAddingActivity(true);
    try {
      await crmFetch(`/api/crm/leads/${detail.lead.id}/activities`, {
        method: 'POST',
        body: JSON.stringify({
          activity_type: activityType,
          summary: activitySummary.trim(),
        }),
      });
      setActivitySummary('');
      toast.success('Activity logged');
      notifyCrmChanged();
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to log activity');
    } finally {
      setAddingActivity(false);
    }
  };

  if (transferredAway) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-border bg-card p-8 text-center space-y-3">
        <ArrowRightLeft className="mx-auto h-8 w-8 text-primary" />
        <h2 className="text-base font-semibold text-foreground">
          Lead Transferred Out of Your Branch Scope
        </h2>
        <p className="text-xs text-muted-foreground">
          The service enquiry, open appointments, and pending follow-ups were moved to
          the target branch. Because your role is scoped to your assigned branches,
          this record is no longer accessible here.
        </p>
        <div className="flex justify-center gap-2 pt-2">
          <Link
            href="/leads"
            className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground"
          >
            Back to All Leads
          </Link>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-xl bg-muted" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="h-80 animate-pulse rounded-xl bg-muted lg:col-span-2" />
          <div className="h-80 animate-pulse rounded-xl bg-muted" />
        </div>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-destructive/40 bg-destructive/5 p-8 text-center space-y-3">
        <ShieldAlert className="mx-auto h-8 w-8 text-destructive" />
        <h2 className="text-base font-semibold text-foreground">
          Unable to Open Service Enquiry
        </h2>
        <p className="text-xs text-muted-foreground">
          {error ?? 'Lead not found or outside your authorized branch scope.'}
        </p>
        <div className="flex justify-center gap-2">
          <Link
            href="/leads"
            className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-background px-3 text-xs font-medium"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Leads
          </Link>
          <Button size="sm" variant="outline" onClick={() => void loadAll()}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  const { lead, conversions } = detail;
  const primaryConversion = conversions.find((c) => c.entry_kind === 'primary');
  const netConvertedRevenue = conversions.reduce(
    (sum, c) => sum + Number(c.actual_revenue || 0),
    0,
  );
  const allowedNextStatuses = ALLOWED_STATUS_TRANSITIONS[lead.status] ?? [];
  const showSensitiveClickIds = canSendMessages || isUnrestrictedAdmin;

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/leads"
                className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <ArrowLeft className="h-3 w-3" />
                Leads
              </Link>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(lead.id);
                  toast.success('Copied lead UUID');
                }}
                className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-foreground hover:bg-muted/80"
                title="Copy full UUID"
              >
                {formatLeadRef(lead.id)}
                <Copy className="h-2.5 w-2.5 text-muted-foreground" />
              </button>
              <LeadStatusBadge status={lead.status} />
              <LeadPriorityBadge priority={lead.priority} />
              <span className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
                Score {lead.lead_score}/100
              </span>
            </div>

            <h2 className="text-lg font-semibold text-foreground">
              {lead.contact?.name ?? 'Unnamed Customer'} — {lead.title}
            </h2>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Building2 className="h-3.5 w-3.5" />
                Branch:{' '}
                <strong className="text-foreground">
                  {lead.branch ? `${lead.branch.name} (${lead.branch.code})` : 'Unassigned'}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1">
                <UserCheck className="h-3.5 w-3.5" />
                Advisor:{' '}
                <strong className="text-foreground">
                  {lead.assigned_user_name ?? 'Unassigned'}
                </strong>
              </span>
              <span>Created: {formatIstDateTime(lead.created_at)}</span>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {lead.contact?.phone && (
              <a
                href={`tel:${lead.contact.phone}`}
                title="Manual phone dial (calls are not auto-tracked without Phase 3 telephony)"
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted"
              >
                <Phone className="h-3.5 w-3.5 text-emerald-500" />
                Call
              </a>
            )}

            {waAccessible === 'yes' && (
              <Link
                href="/inbox"
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted"
              >
                <MessageSquare className="h-3.5 w-3.5 text-primary" />
                WhatsApp Inbox
              </Link>
            )}
            {waAccessible === 'restricted' && (
              <span
                title="This customer has enquiries across multiple branches sharing one WhatsApp thread. Restricted staff cannot view shared threads (067)."
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-muted/60 px-2.5 text-xs text-muted-foreground"
              >
                <Lock className="h-3.5 w-3.5" />
                WhatsApp Restricted
              </span>
            )}

            {canSendMessages && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 gap-1 text-xs"
                  onClick={() => setEditOpen(true)}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </Button>

                {allowedNextStatuses.length > 0 && (
                  <DropdownMenu>
                    <DropdownMenuTrigger className="inline-flex h-8 items-center gap-1 rounded-md border border-input bg-background px-2.5 text-xs font-medium hover:bg-muted">
                      Change Status
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                      {allowedNextStatuses.map((next) => (
                        <DropdownMenuItem
                          key={next}
                          onClick={() => void handleStatusChange(next)}
                          className="text-xs"
                        >
                          {LEAD_STAGE_META[next].label}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 gap-1 text-xs"
                  onClick={() => setTransferOpen(true)}
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  Transfer Branch
                </Button>

                {!primaryConversion && lead.status !== 'lost' && (
                  <Button
                    type="button"
                    size="sm"
                    className="h-8 gap-1 text-xs"
                    onClick={() => setConvertOpen(true)}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Record Conversion
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Main 3-column grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Left 2 Columns: Details, Attribution, Timeline */}
        <div className="space-y-5 lg:col-span-2">
          {/* Customer + Vehicle */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <section className="space-y-2 rounded-xl border border-border bg-card p-4">
              <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <UserCheck className="h-3.5 w-3.5 text-primary" />
                Customer
              </h3>
              <dl className="space-y-1.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Name</dt>
                  <dd className="font-medium text-foreground">
                    {lead.contact?.name ?? '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Mobile</dt>
                  <dd className="font-mono text-foreground">
                    {lead.contact?.phone ?? '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Email</dt>
                  <dd className="truncate text-foreground">
                    {lead.contact?.email ?? '—'}
                  </dd>
                </div>
              </dl>
              {lead.contact?.phone && (
                <p className="pt-1 text-[10px] text-muted-foreground">
                  Manual call link uses device dialer; call tracking arrives in Phase 3.
                </p>
              )}
            </section>

            <section className="space-y-2 rounded-xl border border-border bg-card p-4">
              <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Car className="h-3.5 w-3.5 text-primary" />
                Vehicle
              </h3>
              {lead.vehicle ? (
                <dl className="space-y-1.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Vehicle</dt>
                    <dd className="font-medium text-foreground">
                      {[lead.vehicle.make, lead.vehicle.model, lead.vehicle.variant]
                        .filter(Boolean)
                        .join(' ') || '—'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Registration</dt>
                    <dd className="font-mono font-medium text-foreground">
                      {lead.vehicle.registration_number ?? '—'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Year / Fuel</dt>
                    <dd className="text-foreground">
                      {[lead.vehicle.model_year, lead.vehicle.fuel_type]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No vehicle linked to this enquiry yet.
                </p>
              )}
            </section>
          </div>

          {/* Service Requirements */}
          <section className="space-y-3 rounded-xl border border-border bg-card p-4">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Wrench className="h-3.5 w-3.5 text-primary" />
              Service Requirements & Enquiry Summary
            </h3>
            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
              <div>
                <p className="text-muted-foreground">Service Category</p>
                <p className="font-medium text-foreground">
                  {lead.service_category_ref?.name ?? lead.service_category}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Requested Service</p>
                <p className="font-medium text-foreground">
                  {lead.requested_service ?? '—'}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Estimated Quote</p>
                <p className="font-semibold text-foreground">
                  {formatInr(lead.estimated_value, lead.estimated_currency)}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Pickup & Drop</p>
                <p className="font-medium text-foreground">
                  {lead.pickup_drop_requested ? 'Requested' : 'No'}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Preferred Slot</p>
                <p className="font-medium text-foreground">
                  {formatIstDateTime(lead.preferred_appointment_at)}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">First Contacted</p>
                <p className="font-medium text-foreground">
                  {formatIstDateTime(lead.first_contacted_at)}
                </p>
              </div>
            </div>
            {lead.customer_complaint && (
              <div className="rounded-lg border border-border/80 bg-muted/30 p-3 text-xs">
                <p className="mb-1 text-[11px] font-semibold text-muted-foreground">
                  Customer Complaint
                </p>
                <p className="whitespace-pre-wrap text-foreground">
                  {lead.customer_complaint}
                </p>
              </div>
            )}
            {lead.lost_reason && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs">
                <p className="mb-0.5 text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                  Lost Reason
                </p>
                <p className="text-foreground">{lead.lost_reason}</p>
              </div>
            )}
          </section>

          {/* Marketing Attribution */}
          <section className="space-y-3 rounded-xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Megaphone className="h-3.5 w-3.5 text-primary" />
                Marketing Attribution
              </h3>
              <span className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">
                {lead.source === 'unknown'
                  ? 'Unattributed / Unknown'
                  : lead.source_provider === 'manual' || !lead.source_provider
                    ? 'Manual Entry / Recorded'
                    : `Provider: ${lead.source_provider}`}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-lg border border-border/80 p-3 space-y-1">
                <p className="text-[11px] font-semibold text-muted-foreground">
                  First-Touch Attribution
                </p>
                {detail.first_touch_attribution ? (
                  <>
                    <p className="font-medium text-foreground">
                      {SOURCE_LABELS[detail.first_touch_attribution.source]} ·{' '}
                      {CHANNEL_LABELS[detail.first_touch_attribution.channel]}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Observed:{' '}
                      {formatIstDateTime(detail.first_touch_attribution.observed_at)}
                    </p>
                    {detail.first_touch_attribution.campaign_name && (
                      <p className="text-[11px] text-muted-foreground">
                        Campaign: {detail.first_touch_attribution.campaign_name}
                      </p>
                    )}
                    {detail.first_touch_attribution.keyword && (
                      <p className="text-[11px] text-muted-foreground">
                        Keyword: {detail.first_touch_attribution.keyword}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-muted-foreground">No first-touch record</p>
                )}
              </div>

              <div className="rounded-lg border border-border/80 p-3 space-y-1">
                <p className="text-[11px] font-semibold text-muted-foreground">
                  Last-Touch Attribution
                </p>
                {detail.last_touch_attribution ? (
                  <>
                    <p className="font-medium text-foreground">
                      {SOURCE_LABELS[detail.last_touch_attribution.source]} ·{' '}
                      {CHANNEL_LABELS[detail.last_touch_attribution.channel]}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Observed:{' '}
                      {formatIstDateTime(detail.last_touch_attribution.observed_at)}
                    </p>
                    {detail.last_touch_attribution.utm_campaign && (
                      <p className="text-[11px] text-muted-foreground">
                        UTM Campaign: {detail.last_touch_attribution.utm_campaign}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-muted-foreground">No last-touch record</p>
                )}
              </div>
            </div>

            {attributions.length > 0 && (
              <div className="space-y-2 pt-1">
                <p className="text-[11px] font-semibold text-muted-foreground">
                  Attribution History ({attributions.length})
                </p>
                <div className="divide-y divide-border rounded-lg border border-border text-xs">
                  {attributions.map((attr) => (
                    <div key={attr.id} className="p-2.5 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-foreground">
                          {SOURCE_LABELS[attr.source]} via {CHANNEL_LABELS[attr.channel]}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {formatIstDateTime(attr.observed_at)}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                        {attr.campaign_name && <span>Campaign: {attr.campaign_name}</span>}
                        {attr.utm_source && <span>utm_source: {attr.utm_source}</span>}
                        {attr.utm_medium && <span>utm_medium: {attr.utm_medium}</span>}
                        {attr.utm_campaign && (
                          <span>utm_campaign: {attr.utm_campaign}</span>
                        )}
                        {attr.keyword && <span>Keyword: {attr.keyword}</span>}
                        {showSensitiveClickIds && attr.gclid && (
                          <span className="font-mono">gclid: {attr.gclid}</span>
                        )}
                        {showSensitiveClickIds && attr.fbclid && (
                          <span className="font-mono">fbclid: {attr.fbclid}</span>
                        )}
                        {showSensitiveClickIds && attr.ctwa_clid && (
                          <span className="font-mono">ctwa: {attr.ctwa_clid}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Activity Timeline & Status History */}
          <section className="space-y-4 rounded-xl border border-border bg-card p-4">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Activity className="h-3.5 w-3.5 text-primary" />
              Activity Timeline & Status History
            </h3>

            {canSendMessages && (
              <form
                onSubmit={handleAddActivity}
                className="space-y-2 rounded-lg border border-border bg-background p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="activity-type-select" className="text-xs font-medium">
                    Log Activity:
                  </label>
                  <select
                    id="activity-type-select"
                    value={activityType}
                    onChange={(e) =>
                      setActivityType(e.target.value as LeadActivityType)
                    }
                    className="h-7 rounded border border-input bg-background px-2 text-xs"
                  >
                    {LEAD_ACTIVITY_TYPES.filter((t) => t !== 'system').map((t) => (
                      <option key={t} value={t}>
                        {ACTIVITY_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex gap-2">
                  <Textarea
                    rows={2}
                    value={activitySummary}
                    onChange={(e) => setActivitySummary(e.target.value)}
                    placeholder="Add internal note, call outcome, or workshop update..."
                    className="flex-1 text-xs"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={addingActivity || !activitySummary.trim()}
                    className="self-end gap-1 text-xs"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Add
                  </Button>
                </div>
              </form>
            )}

            {timeline.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                No activity events recorded yet.
              </p>
            ) : (
              <ol className="space-y-3 border-l-2 border-border pl-4">
                {timeline.map((item) =>
                  item.kind === 'activity' ? (
                    <li key={`act-${item.data.id}`} className="relative space-y-1 text-xs">
                      <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-background bg-primary" />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-foreground">
                          {ACTIVITY_TYPE_LABELS[item.data.activity_type]}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {formatIstDateTime(item.ts)}
                        </span>
                      </div>
                      {item.data.summary && (
                        <p className="whitespace-pre-wrap text-foreground/90">
                          {item.data.summary}
                        </p>
                      )}
                    </li>
                  ) : (
                    <li key={`st-${item.data.id}`} className="relative space-y-1 text-xs">
                      <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-background bg-amber-500" />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                          <History className="h-3 w-3 text-amber-500" />
                          Status:{' '}
                          {item.data.previous_status
                            ? `${LEAD_STAGE_META[item.data.previous_status].label} → `
                            : ''}
                          {LEAD_STAGE_META[item.data.new_status].label}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {formatIstDateTime(item.ts)}
                        </span>
                      </div>
                      {item.data.reason && (
                        <p className="text-[11px] text-muted-foreground">
                          Reason: {item.data.reason}
                        </p>
                      )}
                    </li>
                  ),
                )}
              </ol>
            )}
          </section>
        </div>

        {/* Right Sidebar: Assignment, Conversions, Follow-up & Appointment Summaries */}
        <div className="space-y-5">
          {/* Employee Assignment */}
          <section className="space-y-2.5 rounded-xl border border-border bg-card p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Employee Assignment
            </h3>
            {canSendMessages ? (
              <select
                aria-label="Assigned employee"
                value={lead.assigned_user_id ?? ''}
                onChange={(e) => void handleAssign(e.target.value)}
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="">Unassigned</option>
                {branchAssignees.map((emp) => (
                  <option key={emp.user_id} value={emp.user_id}>
                    {emp.full_name ?? 'Team Member'} ({emp.account_role})
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-xs font-medium text-foreground">
                {lead.assigned_user_name ?? 'Unassigned'}
              </p>
            )}
            <p className="text-[11px] text-muted-foreground">
              Only eligible members with access to this branch are shown.
            </p>
          </section>

          {/* Conversions & Verified Revenue */}
          <section className="space-y-3 rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <BadgeIndianRupee className="h-3.5 w-3.5 text-emerald-500" />
                Conversions & Revenue
              </h3>
              {canSendMessages && !primaryConversion && lead.status !== 'lost' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-6 px-2 text-[11px]"
                  onClick={() => setConvertOpen(true)}
                >
                  <Plus className="mr-1 h-3 w-3" />
                  Convert
                </Button>
              )}
            </div>

            {conversions.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                No conversion recorded yet. Estimated quote (
                {formatInr(lead.estimated_value, lead.estimated_currency)}) is not
                counted as verified revenue.
              </div>
            ) : (
              <div className="space-y-2.5 text-xs">
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3">
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                    Net Verified Revenue
                  </p>
                  <p className="text-lg font-bold text-foreground">
                    {formatInr(netConvertedRevenue, conversions[0].currency)}
                  </p>
                </div>

                {conversions.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-lg border border-border/80 p-2.5 space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold uppercase text-[10px] tracking-wider text-muted-foreground">
                        {c.entry_kind} · {c.conversion_type}
                      </span>
                      <span className="font-semibold text-foreground">
                        {formatInr(c.actual_revenue, c.currency)}
                      </span>
                    </div>
                    {c.invoice_reference && (
                      <p className="text-[11px] text-muted-foreground">
                        Invoice: {c.invoice_reference}
                      </p>
                    )}
                    {c.notes && (
                      <p className="text-[11px] text-muted-foreground">{c.notes}</p>
                    )}
                    <p className="text-[10px] text-muted-foreground">
                      {formatIstDateTime(c.converted_at)}
                    </p>
                  </div>
                ))}

                {canManageMembers && primaryConversion && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 w-full text-xs"
                    onClick={() => setAdjConversionId(primaryConversion.id)}
                  >
                    Add Revenue Adjustment
                  </Button>
                )}
              </div>
            )}
          </section>

          {/* Follow-up & Appointment Summaries (read-only Phase 1C preview) */}
          <section className="space-y-3 rounded-xl border border-border bg-card p-4">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <CalendarClock className="h-3.5 w-3.5 text-primary" />
              Follow-ups & Appointments
            </h3>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg border border-border p-2.5">
                <p className="text-[11px] text-muted-foreground">Pending Tasks</p>
                <p className="text-base font-semibold text-foreground">
                  {detail.follow_up_summary.pending_count}
                </p>
              </div>
              <div className="rounded-lg border border-border p-2.5">
                <p className="text-[11px] text-muted-foreground">Overdue</p>
                <p className="text-base font-semibold text-rose-500">
                  {detail.follow_up_summary.overdue_count}
                </p>
              </div>
            </div>

            {detail.follow_up_summary.next_due_at && (
              <p className="text-xs text-muted-foreground">
                Next follow-up:{' '}
                <strong className="text-foreground">
                  {formatIstDateTime(detail.follow_up_summary.next_due_at)}
                </strong>
              </p>
            )}

            {appointments.length > 0 ? (
              <div className="space-y-1.5 text-xs">
                <p className="text-[11px] font-semibold text-muted-foreground">
                  Linked Appointments ({appointments.length})
                </p>
                {appointments.map((a) => (
                  <div
                    key={a.id}
                    className="rounded border border-border/80 px-2.5 py-2 text-[11px]"
                  >
                    <p className="font-medium capitalize text-foreground">
                      {a.status.replace('_', ' ')}
                    </p>
                    <p className="text-muted-foreground">
                      {a.scheduled_start_at
                        ? formatIstDateTime(a.scheduled_start_at)
                        : `Requested: ${formatIstDateTime(a.requested_at)}`}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                No appointments linked yet. Full scheduling UI launches in Phase 1E.
              </p>
            )}
          </section>
        </div>
      </div>

      {/* Modals */}
      <EditLeadDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        lead={lead}
        onSuccess={() => {
          notifyCrmChanged();
          void loadAll();
        }}
      />

      <TransferBranchDialog
        open={transferOpen}
        onOpenChange={setTransferOpen}
        lead={lead}
        onTransferred={async () => {
          notifyCrmChanged();
          try {
            await crmFetch<LeadDetailResponse>(`/api/crm/leads/${id}`);
            await loadAll();
          } catch (err) {
            if (err instanceof CrmClientError && (err.status === 403 || err.status === 404)) {
              setTransferredAway(true);
            } else {
              await loadAll();
            }
          }
        }}
      />

      <ConversionDialog
        open={convertOpen}
        onOpenChange={setConvertOpen}
        lead={lead}
        onSuccess={() => {
          notifyCrmChanged();
          void loadAll();
        }}
      />

      {adjConversionId && (
        <ConversionAdjustmentDialog
          open={Boolean(adjConversionId)}
          onOpenChange={(open) => {
            if (!open) setAdjConversionId(null);
          }}
          leadId={lead.id}
          parentConversionId={adjConversionId}
          onSuccess={() => {
            setAdjConversionId(null);
            notifyCrmChanged();
            void loadAll();
          }}
        />
      )}

      {reasonTarget && (
        <StatusReasonDialog
          open={Boolean(reasonTarget)}
          onOpenChange={(open) => {
            if (!open) setReasonTarget(null);
          }}
          leadId={lead.id}
          fromStatus={lead.status}
          toStatus={reasonTarget}
          onSuccess={() => {
            setReasonTarget(null);
            notifyCrmChanged();
            void loadAll();
          }}
        />
      )}
    </div>
  );
}
