'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowUpDown,
  Columns3,
  Eye,
  Filter,
  Kanban,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { useCrmWorkspace } from '@/components/crm/crm-workspace-provider';
import {
  LeadPriorityBadge,
  LeadStatusBadge,
  SourceChannelPill,
} from '@/components/crm/status-badges';
import {
  CrmClientError,
  crmFetch,
  formatInr,
  formatIstDate,
  formatIstDateTime,
  formatLeadRef,
  LEAD_STAGE_META,
  PRIORITY_META,
  SOURCE_LABELS,
  CHANNEL_LABELS,
} from '@/lib/crm/client';
import type { HydratedLead } from '@/lib/crm/leads-service';
import type {
  LeadChannel,
  LeadPriority,
  LeadSource,
  LeadStatus,
  PaginatedResult,
} from '@/lib/crm/types';
import {
  LEAD_CHANNELS,
  LEAD_PRIORITIES,
  LEAD_SOURCES,
  LEAD_STATUSES,
} from '@/lib/crm/types';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';

type ColumnId =
  | 'ref'
  | 'customer'
  | 'phone'
  | 'vehicle'
  | 'registration'
  | 'service'
  | 'source'
  | 'branch'
  | 'assignee'
  | 'priority'
  | 'status'
  | 'estimated_value'
  | 'next_follow_up'
  | 'created_at'
  | 'last_activity';

const ALL_COLUMNS: { id: ColumnId; label: string; defaultVisible: boolean }[] = [
  { id: 'ref', label: 'Lead Ref', defaultVisible: true },
  { id: 'customer', label: 'Customer', defaultVisible: true },
  { id: 'phone', label: 'Phone', defaultVisible: true },
  { id: 'vehicle', label: 'Vehicle', defaultVisible: true },
  { id: 'registration', label: 'Registration No.', defaultVisible: true },
  { id: 'service', label: 'Requested Service', defaultVisible: true },
  { id: 'source', label: 'Source / Channel', defaultVisible: true },
  { id: 'branch', label: 'Branch', defaultVisible: true },
  { id: 'assignee', label: 'Assigned To', defaultVisible: true },
  { id: 'priority', label: 'Priority', defaultVisible: true },
  { id: 'status', label: 'Status', defaultVisible: true },
  { id: 'estimated_value', label: 'Est. Value', defaultVisible: true },
  { id: 'next_follow_up', label: 'Next Follow-up', defaultVisible: true },
  { id: 'created_at', label: 'Created Date', defaultVisible: true },
  { id: 'last_activity', label: 'Last Activity', defaultVisible: false },
];

export default function AllLeadsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-12 animate-pulse rounded-lg bg-muted" />
          <div className="h-96 animate-pulse rounded-lg bg-muted" />
        </div>
      }
    >
      <AllLeadsInner />
    </Suspense>
  );
}

function AllLeadsInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { canSendMessages } = useAuth();
  const {
    branches,
    serviceCategories,
    assignees,
    selectedBranchId,
    setCreateLeadOpen,
    crmVersion,
  } = useCrmWorkspace();

  const [searchDraft, setSearchDraft] = useState(
    () => searchParams.get('q') ?? '',
  );
  const [showFilters, setShowFilters] = useState(false);

  const [visibleCols, setVisibleCols] = useState<Record<ColumnId, boolean>>(() => {
    const base = {} as Record<ColumnId, boolean>;
    for (const c of ALL_COLUMNS) base[c.id] = c.defaultVisible;
    return base;
  });

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('ism_leads_cols');
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<Record<ColumnId, boolean>>;
        setVisibleCols((prev) => ({ ...prev, ...parsed }));
      }
    } catch {
      // Ignore storage error
    }
  }, []);

  const toggleColumn = (id: ColumnId) => {
    setVisibleCols((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        window.localStorage.setItem('ism_leads_cols', JSON.stringify(next));
      } catch {
        // Ignore storage error
      }
      return next;
    });
  };

  // Current filter values from URL
  const filters = useMemo(() => {
    return {
      q: searchParams.get('q') ?? '',
      branch_id: searchParams.get('branch_id') ?? selectedBranchId ?? '',
      assigned_user_id: searchParams.get('assigned_user_id') ?? '',
      status: (searchParams.get('status') ?? '') as LeadStatus | '',
      source: (searchParams.get('source') ?? '') as LeadSource | '',
      channel: (searchParams.get('channel') ?? '') as LeadChannel | '',
      service_category_id: searchParams.get('service_category_id') ?? '',
      priority: (searchParams.get('priority') ?? '') as LeadPriority | '',
      follow_up_status: searchParams.get('follow_up_status') ?? '',
      date_from: searchParams.get('date_from') ?? '',
      date_to: searchParams.get('date_to') ?? '',
      sort_by: searchParams.get('sort_by') ?? 'created_at',
      sort_order: searchParams.get('sort_order') ?? 'desc',
      page: Number(searchParams.get('page') ?? '1') || 1,
      page_size: Number(searchParams.get('page_size') ?? '25') || 25,
    };
  }, [searchParams, selectedBranchId]);

  const updateUrlParams = useCallback(
    (patch: Record<string, string | null>, resetPage = true) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (!v) next.delete(k);
        else next.set(k, v);
      }
      if (resetPage) next.set('page', '1');
      const qs = next.toString();
      router.replace(qs ? `/leads?${qs}` : '/leads', { scroll: false });
    },
    [router, searchParams],
  );

  // Sync search input after short debounce
  useEffect(() => {
    const trimmed = searchDraft.trim();
    if (trimmed === filters.q) return;
    const timer = window.setTimeout(() => {
      updateUrlParams({ q: trimmed || null });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchDraft, filters.q, updateUrlParams]);

  const [data, setData] = useState<PaginatedResult<HydratedLead> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLeads = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filters.q) params.set('q', filters.q);
      if (filters.branch_id) params.set('branch_id', filters.branch_id);
      if (filters.assigned_user_id) {
        params.set('assigned_user_id', filters.assigned_user_id);
      }
      if (filters.status) params.set('status', filters.status);
      if (filters.source) params.set('source', filters.source);
      if (filters.channel) params.set('channel', filters.channel);
      if (filters.service_category_id) {
        params.set('service_category_id', filters.service_category_id);
      }
      if (filters.priority) params.set('priority', filters.priority);
      if (filters.follow_up_status) {
        params.set('follow_up_status', filters.follow_up_status);
      }
      if (filters.date_from) {
        params.set('date_from', new Date(filters.date_from).toISOString());
      }
      if (filters.date_to) {
        const end = new Date(filters.date_to);
        end.setHours(23, 59, 59, 999);
        params.set('date_to', end.toISOString());
      }
      params.set('sort_by', filters.sort_by);
      params.set('sort_order', filters.sort_order);
      params.set('page', String(filters.page));
      params.set('page_size', String(filters.page_size));

      const res = await crmFetch<PaginatedResult<HydratedLead>>(
        `/api/crm/leads?${params.toString()}`,
      );
      setData(res);
    } catch (err) {
      setError(
        err instanceof CrmClientError
          ? err.message
          : 'Failed to load service leads.',
      );
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    void loadLeads();
  }, [loadLeads, crmVersion]);

  const activeFilterChips = useMemo(() => {
    const chips: { key: string; label: string }[] = [];
    if (filters.q) chips.push({ key: 'q', label: `Search: "${filters.q}"` });
    if (filters.branch_id) {
      const b = branches.find((br) => br.id === filters.branch_id);
      chips.push({
        key: 'branch_id',
        label: `Branch: ${b ? b.name : filters.branch_id}`,
      });
    }
    if (filters.assigned_user_id) {
      const emp = assignees.find((a) => a.user_id === filters.assigned_user_id);
      chips.push({
        key: 'assigned_user_id',
        label:
          filters.assigned_user_id === 'unassigned'
            ? 'Assignee: Unassigned'
            : `Assignee: ${emp?.full_name ?? 'Member'}`,
      });
    }
    if (filters.status) {
      chips.push({
        key: 'status',
        label: `Status: ${LEAD_STAGE_META[filters.status].label}`,
      });
    }
    if (filters.source) {
      chips.push({
        key: 'source',
        label: `Source: ${SOURCE_LABELS[filters.source]}`,
      });
    }
    if (filters.channel) {
      chips.push({
        key: 'channel',
        label: `Channel: ${CHANNEL_LABELS[filters.channel]}`,
      });
    }
    if (filters.service_category_id) {
      const cat = serviceCategories.find((c) => c.id === filters.service_category_id);
      chips.push({
        key: 'service_category_id',
        label: `Service: ${cat?.name ?? 'Category'}`,
      });
    }
    if (filters.priority) {
      chips.push({
        key: 'priority',
        label: `Priority: ${PRIORITY_META[filters.priority].label}`,
      });
    }
    if (filters.follow_up_status) {
      chips.push({
        key: 'follow_up_status',
        label: `Follow-up: ${filters.follow_up_status}`,
      });
    }
    if (filters.date_from) {
      chips.push({ key: 'date_from', label: `From: ${filters.date_from}` });
    }
    if (filters.date_to) {
      chips.push({ key: 'date_to', label: `To: ${filters.date_to}` });
    }
    return chips;
  }, [filters, branches, assignees, serviceCategories]);

  const clearAllFilters = () => {
    setSearchDraft('');
    router.replace('/leads', { scroll: false });
  };

  const toggleSort = (col: 'created_at' | 'last_activity_at' | 'priority') => {
    if (filters.sort_by === col) {
      updateUrlParams({
        sort_order: filters.sort_order === 'asc' ? 'desc' : 'asc',
      });
    } else {
      updateUrlParams({ sort_by: col, sort_order: 'desc' });
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              placeholder="Search name, phone, reg no., title..."
              aria-label="Search leads"
              className="h-9 pl-8 text-xs"
            />
          </div>

          <Button
            type="button"
            variant={showFilters ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => setShowFilters((v) => !v)}
            className="h-9 gap-1.5 text-xs"
          >
            <Filter className="h-3.5 w-3.5" />
            Filters
            {activeFilterChips.length > 0 && (
              <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">
                {activeFilterChips.length}
              </span>
            )}
          </Button>

          <Popover>
            <PopoverTrigger className="inline-flex h-9 items-center gap-1.5 rounded-md border border-input bg-background px-3 text-xs font-medium text-foreground hover:bg-muted">
              <Columns3 className="h-3.5 w-3.5" />
              Columns
            </PopoverTrigger>
            <PopoverContent align="start" className="w-56 p-2">
              <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Visible Columns
              </p>
              <div className="max-h-72 space-y-1 overflow-y-auto">
                {ALL_COLUMNS.map((col) => (
                  <label
                    key={col.id}
                    className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-muted"
                  >
                    <Checkbox
                      checked={visibleCols[col.id]}
                      onCheckedChange={() => toggleColumn(col.id)}
                    />
                    <span>{col.label}</span>
                  </label>
                ))}
              </div>
            </PopoverContent>
          </Popover>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void loadLeads()}
            aria-label="Refresh leads"
            className="h-9 px-2.5 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/leads/pipeline"
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted"
          >
            <Kanban className="h-3.5 w-3.5" />
            Pipeline Board
          </Link>
          {canSendMessages && (
            <Button
              type="button"
              size="sm"
              className="h-9 gap-1.5 text-xs"
              onClick={() => setCreateLeadOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              New Lead
            </Button>
          )}
        </div>
      </div>

      {/* Collapsible Advanced Filters */}
      {showFilters && (
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="space-y-1">
            <label htmlFor="flt-branch" className="text-[11px] font-medium text-muted-foreground">
              Branch
            </label>
            <select
              id="flt-branch"
              value={filters.branch_id}
              onChange={(e) =>
                updateUrlParams({ branch_id: e.target.value || null })
              }
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              {branches.length > 1 && <option value="">All Authorized</option>}
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="flt-assignee" className="text-[11px] font-medium text-muted-foreground">
              Assigned Employee
            </label>
            <select
              id="flt-assignee"
              value={filters.assigned_user_id}
              onChange={(e) =>
                updateUrlParams({ assigned_user_id: e.target.value || null })
              }
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="">Any Employee</option>
              <option value="unassigned">Unassigned Only</option>
              {assignees.map((emp) => (
                <option key={emp.user_id} value={emp.user_id}>
                  {emp.full_name ?? 'Member'} ({emp.account_role})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="flt-status" className="text-[11px] font-medium text-muted-foreground">
              Lead Status
            </label>
            <select
              id="flt-status"
              value={filters.status}
              onChange={(e) => updateUrlParams({ status: e.target.value || null })}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="">All Stages</option>
              {LEAD_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {LEAD_STAGE_META[st].label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="flt-source" className="text-[11px] font-medium text-muted-foreground">
              Acquisition Source
            </label>
            <select
              id="flt-source"
              value={filters.source}
              onChange={(e) => updateUrlParams({ source: e.target.value || null })}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="">All Sources</option>
              {LEAD_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {SOURCE_LABELS[s]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="flt-channel" className="text-[11px] font-medium text-muted-foreground">
              Communication Channel
            </label>
            <select
              id="flt-channel"
              value={filters.channel}
              onChange={(e) => updateUrlParams({ channel: e.target.value || null })}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="">All Channels</option>
              {LEAD_CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {CHANNEL_LABELS[c]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="flt-cat" className="text-[11px] font-medium text-muted-foreground">
              Service Category
            </label>
            <select
              id="flt-cat"
              value={filters.service_category_id}
              onChange={(e) =>
                updateUrlParams({ service_category_id: e.target.value || null })
              }
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="">All Categories</option>
              {serviceCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="flt-priority" className="text-[11px] font-medium text-muted-foreground">
              Priority
            </label>
            <select
              id="flt-priority"
              value={filters.priority}
              onChange={(e) =>
                updateUrlParams({ priority: e.target.value || null })
              }
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="">Any Priority</option>
              {LEAD_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_META[p].label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="flt-fu" className="text-[11px] font-medium text-muted-foreground">
              Follow-up Status
            </label>
            <select
              id="flt-fu"
              value={filters.follow_up_status}
              onChange={(e) =>
                updateUrlParams({ follow_up_status: e.target.value || null })
              }
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="">Any</option>
              <option value="pending">Pending Follow-up</option>
              <option value="overdue">Overdue Follow-up</option>
              <option value="none">No Pending Task</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="flt-from" className="text-[11px] font-medium text-muted-foreground">
              Created From
            </label>
            <Input
              id="flt-from"
              type="date"
              value={filters.date_from}
              onChange={(e) =>
                updateUrlParams({ date_from: e.target.value || null })
              }
              className="h-8 text-xs"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="flt-to" className="text-[11px] font-medium text-muted-foreground">
              Created To
            </label>
            <Input
              id="flt-to"
              type="date"
              value={filters.date_to}
              onChange={(e) =>
                updateUrlParams({ date_to: e.target.value || null })
              }
              className="h-8 text-xs"
            />
          </div>
        </div>
      )}

      {/* Active filter indicators */}
      {activeFilterChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {activeFilterChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => {
                if (chip.key === 'q') setSearchDraft('');
                updateUrlParams({ [chip.key]: null });
              }}
              className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/20"
            >
              {chip.label}
              <X className="h-3 w-3" />
            </button>
          ))}
          <button
            type="button"
            onClick={clearAllFilters}
            className="text-xs font-medium text-muted-foreground underline hover:text-foreground"
          >
            Clear all
          </button>
        </div>
      )}

      {/* Error State */}
      {error && (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-destructive/40 bg-destructive/5 py-10 text-center">
          <p className="text-sm font-medium text-destructive">{error}</p>
          <Button variant="outline" size="sm" onClick={() => void loadLeads()}>
            Retry
          </Button>
        </div>
      )}

      {/* Table / Empty / Loading */}
      {!error && loading ? (
        <div className="space-y-2 rounded-xl border border-border bg-card p-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-11 animate-pulse rounded-md bg-muted/60" />
          ))}
        </div>
      ) : !error && data && data.items.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-card py-16 text-center px-4">
          <p className="text-sm font-medium text-foreground">
            No matching service enquiries found
          </p>
          <p className="max-w-md text-xs text-muted-foreground">
            {activeFilterChips.length > 0
              ? 'Try removing one or more filters to broaden your search.'
              : 'Create your first service lead to start tracking workshop enquiries.'}
          </p>
          <div className="flex gap-2">
            {activeFilterChips.length > 0 && (
              <Button variant="outline" size="sm" onClick={clearAllFilters}>
                Clear Filters
              </Button>
            )}
            {canSendMessages && (
              <Button size="sm" onClick={() => setCreateLeadOpen(true)}>
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                Create Lead
              </Button>
            )}
          </div>
        </div>
      ) : !error && data ? (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {visibleCols.ref && <th className="px-3 py-2.5">Ref</th>}
                  {visibleCols.customer && <th className="px-3 py-2.5">Customer</th>}
                  {visibleCols.phone && <th className="px-3 py-2.5">Phone</th>}
                  {visibleCols.vehicle && <th className="px-3 py-2.5">Vehicle</th>}
                  {visibleCols.registration && <th className="px-3 py-2.5">Reg No.</th>}
                  {visibleCols.service && <th className="px-3 py-2.5">Service</th>}
                  {visibleCols.source && <th className="px-3 py-2.5">Source / Channel</th>}
                  {visibleCols.branch && <th className="px-3 py-2.5">Branch</th>}
                  {visibleCols.assignee && <th className="px-3 py-2.5">Assigned</th>}
                  {visibleCols.priority && (
                    <th className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => toggleSort('priority')}
                        className="inline-flex items-center gap-1 hover:text-foreground"
                      >
                        Priority <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                  )}
                  {visibleCols.status && <th className="px-3 py-2.5">Status</th>}
                  {visibleCols.estimated_value && <th className="px-3 py-2.5">Est. Value</th>}
                  {visibleCols.next_follow_up && <th className="px-3 py-2.5">Next Follow-up</th>}
                  {visibleCols.created_at && (
                    <th className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => toggleSort('created_at')}
                        className="inline-flex items-center gap-1 hover:text-foreground"
                      >
                        Created <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                  )}
                  {visibleCols.last_activity && (
                    <th className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => toggleSort('last_activity_at')}
                        className="inline-flex items-center gap-1 hover:text-foreground"
                      >
                        Last Activity <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                  )}
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.items.map((lead) => (
                  <tr
                    key={lead.id}
                    className="transition-colors hover:bg-muted/30"
                  >
                    {visibleCols.ref && (
                      <td className="px-3 py-2.5 font-mono text-[11px] font-medium text-primary whitespace-nowrap">
                        <Link href={`/leads/${lead.id}`} className="hover:underline">
                          {formatLeadRef(lead.id)}
                        </Link>
                      </td>
                    )}
                    {visibleCols.customer && (
                      <td className="px-3 py-2.5">
                        <Link
                          href={`/leads/${lead.id}`}
                          className="font-medium text-foreground hover:underline"
                        >
                          {lead.contact?.name ?? 'Unnamed Customer'}
                        </Link>
                        <p className="max-w-[200px] truncate text-[11px] text-muted-foreground">
                          {lead.title}
                        </p>
                      </td>
                    )}
                    {visibleCols.phone && (
                      <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                        {lead.contact?.phone ?? '—'}
                      </td>
                    )}
                    {visibleCols.vehicle && (
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {lead.vehicle
                          ? [lead.vehicle.make, lead.vehicle.model, lead.vehicle.variant]
                              .filter(Boolean)
                              .join(' ') || 'Vehicle'
                          : '—'}
                      </td>
                    )}
                    {visibleCols.registration && (
                      <td className="px-3 py-2.5 font-mono text-[11px] whitespace-nowrap">
                        {lead.vehicle?.registration_number ?? '—'}
                      </td>
                    )}
                    {visibleCols.service && (
                      <td className="px-3 py-2.5 max-w-[180px]">
                        <p className="truncate font-medium">
                          {lead.service_category_ref?.name ?? lead.service_category}
                        </p>
                        {lead.requested_service && (
                          <p className="truncate text-[11px] text-muted-foreground">
                            {lead.requested_service}
                          </p>
                        )}
                      </td>
                    )}
                    {visibleCols.source && (
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <SourceChannelPill source={lead.source} channel={lead.channel} />
                      </td>
                    )}
                    {visibleCols.branch && (
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {lead.branch ? `${lead.branch.name}` : 'Unassigned'}
                      </td>
                    )}
                    {visibleCols.assignee && (
                      <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                        {lead.assigned_user_name ?? 'Unassigned'}
                      </td>
                    )}
                    {visibleCols.priority && (
                      <td className="px-3 py-2.5">
                        <LeadPriorityBadge priority={lead.priority} />
                      </td>
                    )}
                    {visibleCols.status && (
                      <td className="px-3 py-2.5">
                        <LeadStatusBadge status={lead.status} />
                      </td>
                    )}
                    {visibleCols.estimated_value && (
                      <td className="px-3 py-2.5 font-medium whitespace-nowrap">
                        {formatInr(lead.estimated_value, lead.estimated_currency)}
                      </td>
                    )}
                    {visibleCols.next_follow_up && (
                      <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                        {formatIstDate(lead.next_follow_up_at)}
                      </td>
                    )}
                    {visibleCols.created_at && (
                      <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                        {formatIstDateTime(lead.created_at)}
                      </td>
                    )}
                    {visibleCols.last_activity && (
                      <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                        {formatIstDateTime(lead.last_activity_at)}
                      </td>
                    )}
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <Link
                        href={`/leads/${lead.id}`}
                        className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[11px] font-medium text-foreground hover:bg-muted"
                      >
                        <Eye className="h-3 w-3" />
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="flex flex-col items-center justify-between gap-2 border-t border-border px-4 py-3 text-xs text-muted-foreground sm:flex-row">
            <span>
              Showing page <strong>{data.pagination.page}</strong> of{' '}
              <strong>{Math.max(data.pagination.total_pages, 1)}</strong> (
              <strong>{data.pagination.total}</strong> total leads)
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                disabled={data.pagination.page <= 1}
                onClick={() =>
                  updateUrlParams(
                    { page: String(data.pagination.page - 1) },
                    false,
                  )
                }
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                disabled={data.pagination.page >= data.pagination.total_pages}
                onClick={() =>
                  updateUrlParams(
                    { page: String(data.pagination.page + 1) },
                    false,
                  )
                }
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
