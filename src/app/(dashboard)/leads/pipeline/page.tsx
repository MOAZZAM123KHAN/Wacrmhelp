'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { toast } from 'sonner';
import {
  ArrowRightLeft,
  Calendar,
  Car,
  ChevronRight,
  ListFilter,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  User,
} from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { useCrmWorkspace } from '@/components/crm/crm-workspace-provider';
import {
  ConversionDialog,
  StatusReasonDialog,
} from '@/components/crm/lead-action-dialogs';
import { LeadPriorityBadge } from '@/components/crm/status-badges';
import {
  ALLOWED_STATUS_TRANSITIONS,
  CrmClientError,
  crmFetch,
  formatInr,
  formatIstDate,
  formatLeadRef,
  LEAD_STAGE_META,
  PRIORITY_META,
  SOURCE_LABELS,
} from '@/lib/crm/client';
import type { HydratedLead } from '@/lib/crm/leads-service';
import type {
  LeadPriority,
  LeadSource,
  LeadStatus,
  PaginatedResult,
} from '@/lib/crm/types';
import { LEAD_PRIORITIES, LEAD_SOURCES, LEAD_STATUSES } from '@/lib/crm/types';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const COLUMN_PAGE_SIZE = 20;

interface ColumnState {
  items: HydratedLead[];
  total: number;
  page: number;
  loadingMore: boolean;
}

type BoardState = Record<LeadStatus, ColumnState>;

function createEmptyBoard(): BoardState {
  const state = {} as BoardState;
  for (const st of LEAD_STATUSES) {
    state[st] = { items: [], total: 0, page: 1, loadingMore: false };
  }
  return state;
}

export default function LeadPipelinePage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-12 animate-pulse rounded-lg bg-muted" />
          <div className="h-[520px] animate-pulse rounded-lg bg-muted" />
        </div>
      }
    >
      <LeadPipelineInner />
    </Suspense>
  );
}

function LeadPipelineInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { canSendMessages } = useAuth();
  const {
    branches,
    assignees,
    selectedBranchId,
    setCreateLeadOpen,
    crmVersion,
  } = useCrmWorkspace();

  const [searchDraft, setSearchDraft] = useState(
    () => searchParams.get('q') ?? '',
  );
  const branchFilter = searchParams.get('branch_id') ?? selectedBranchId ?? '';
  const assigneeFilter = searchParams.get('assigned_user_id') ?? '';
  const priorityFilter = (searchParams.get('priority') ?? '') as LeadPriority | '';
  const sourceFilter = (searchParams.get('source') ?? '') as LeadSource | '';
  const queryFilter = searchParams.get('q') ?? '';

  const updateFilter = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (!v) next.delete(k);
        else next.set(k, v);
      }
      const qs = next.toString();
      router.replace(qs ? `/leads/pipeline?${qs}` : '/leads/pipeline', {
        scroll: false,
      });
    },
    [router, searchParams],
  );

  useEffect(() => {
    const trimmed = searchDraft.trim();
    if (trimmed === queryFilter) return;
    const t = window.setTimeout(() => {
      updateFilter({ q: trimmed || null });
    }, 300);
    return () => window.clearTimeout(t);
  }, [searchDraft, queryFilter, updateFilter]);

  const [board, setBoard] = useState<BoardState>(createEmptyBoard);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeLeadId, setActiveLeadId] = useState<string | null>(null);

  // Modal transition state
  const [reasonTarget, setReasonTarget] = useState<{
    lead: HydratedLead;
    toStatus: LeadStatus;
  } | null>(null);
  const [convertTarget, setConvertTarget] = useState<HydratedLead | null>(null);

  const buildStageQuery = useCallback(
    (status: LeadStatus, page: number) => {
      const params = new URLSearchParams();
      params.set('status', status);
      params.set('page', String(page));
      params.set('page_size', String(COLUMN_PAGE_SIZE));
      params.set('sort_by', 'last_activity_at');
      params.set('sort_order', 'desc');
      if (queryFilter) params.set('q', queryFilter);
      if (branchFilter) params.set('branch_id', branchFilter);
      if (assigneeFilter) params.set('assigned_user_id', assigneeFilter);
      if (priorityFilter) params.set('priority', priorityFilter);
      if (sourceFilter) params.set('source', sourceFilter);
      return `/api/crm/leads?${params.toString()}`;
    },
    [queryFilter, branchFilter, assigneeFilter, priorityFilter, sourceFilter],
  );

  const loadBoard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const results = await Promise.all(
        LEAD_STATUSES.map(async (st) => {
          const res = await crmFetch<PaginatedResult<HydratedLead>>(
            buildStageQuery(st, 1),
          );
          return [st, res] as const;
        }),
      );
      const next = createEmptyBoard();
      for (const [st, res] of results) {
        next[st] = {
          items: res.items,
          total: res.pagination.total,
          page: 1,
          loadingMore: false,
        };
      }
      setBoard(next);
    } catch (err) {
      setError(
        err instanceof CrmClientError
          ? err.message
          : 'Failed to load Kanban pipeline.',
      );
    } finally {
      setLoading(false);
    }
  }, [buildStageQuery]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard, crmVersion]);

  const loadMoreStage = async (stage: LeadStatus) => {
    const col = board[stage];
    if (col.loadingMore || col.items.length >= col.total) return;
    const nextPage = col.page + 1;
    setBoard((prev) => ({
      ...prev,
      [stage]: { ...prev[stage], loadingMore: true },
    }));
    try {
      const res = await crmFetch<PaginatedResult<HydratedLead>>(
        buildStageQuery(stage, nextPage),
      );
      setBoard((prev) => ({
        ...prev,
        [stage]: {
          items: [...prev[stage].items, ...res.items],
          total: res.pagination.total,
          page: nextPage,
          loadingMore: false,
        },
      }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to load more leads');
      setBoard((prev) => ({
        ...prev,
        [stage]: { ...prev[stage], loadingMore: false },
      }));
    }
  };

  const allLeadsById = useMemo(() => {
    const map = new Map<string, HydratedLead>();
    for (const st of LEAD_STATUSES) {
      for (const item of board[st].items) map.set(item.id, item);
    }
    return map;
  }, [board]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const attemptTransition = async (lead: HydratedLead, targetStatus: LeadStatus) => {
    if (!canSendMessages) return;
    if (lead.status === targetStatus) return;

    if (targetStatus === 'converted') {
      setConvertTarget(lead);
      return;
    }
    if (targetStatus === 'lost' || lead.status === 'lost') {
      setReasonTarget({ lead, toStatus: targetStatus });
      return;
    }

    // Optimistic UI update — always restored if server state machine rejects
    const snapshot = board;
    setBoard((prev) => {
      const next = { ...prev };
      const fromCol = prev[lead.status];
      const toCol = prev[targetStatus];
      next[lead.status] = {
        ...fromCol,
        items: fromCol.items.filter((i) => i.id !== lead.id),
        total: Math.max(0, fromCol.total - 1),
      };
      next[targetStatus] = {
        ...toCol,
        items: [{ ...lead, status: targetStatus }, ...toCol.items],
        total: toCol.total + 1,
      };
      return next;
    });

    try {
      const updated = await crmFetch<HydratedLead>(
        `/api/crm/leads/${lead.id}/status`,
        {
          method: 'POST',
          body: JSON.stringify({ status: targetStatus }),
        },
      );
      setBoard((prev) => ({
        ...prev,
        [targetStatus]: {
          ...prev[targetStatus],
          items: prev[targetStatus].items.map((item) =>
            item.id === updated.id ? updated : item,
          ),
        },
      }));
      toast.success(`Moved to ${LEAD_STAGE_META[targetStatus].label}`);
    } catch (err) {
      setBoard(snapshot);
      toast.error(
        err instanceof CrmClientError
          ? err.message
          : 'This stage transition is not permitted',
      );
    }
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveLeadId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveLeadId(null);
    const { active, over } = event;
    if (!over) return;
    const leadId = String(active.id);
    const targetStage = String(over.id) as LeadStatus;
    if (!(LEAD_STATUSES as readonly string[]).includes(targetStage)) return;
    const lead = allLeadsById.get(leadId);
    if (!lead || lead.status === targetStage) return;
    void attemptTransition(lead, targetStage);
  };

  const activeLead = activeLeadId ? (allLeadsById.get(activeLeadId) ?? null) : null;

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative w-full min-w-[200px] sm:w-56">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              placeholder="Search customer, phone, reg..."
              aria-label="Search pipeline"
              className="h-8 pl-8 text-xs"
            />
          </div>

          <select
            aria-label="Filter by branch"
            value={branchFilter}
            onChange={(e) => updateFilter({ branch_id: e.target.value || null })}
            className="h-8 min-w-[160px] rounded-md border border-input bg-background px-2 text-xs"
          >
            {branches.length > 1 && <option value="">All Authorized Branches</option>}
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by employee"
            value={assigneeFilter}
            onChange={(e) =>
              updateFilter({ assigned_user_id: e.target.value || null })
            }
            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
          >
            <option value="">All Employees</option>
            <option value="unassigned">Unassigned</option>
            {assignees.map((emp) => (
              <option key={emp.user_id} value={emp.user_id}>
                {emp.full_name ?? 'Member'}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => updateFilter({ priority: e.target.value || null })}
            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
          >
            <option value="">All Priorities</option>
            {LEAD_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_META[p].label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by source"
            value={sourceFilter}
            onChange={(e) => updateFilter({ source: e.target.value || null })}
            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
          >
            <option value="">All Sources</option>
            {LEAD_SOURCES.map((s) => (
              <option key={s} value={s}>
                {SOURCE_LABELS[s]}
              </option>
            ))}
          </select>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void loadBoard()}
            aria-label="Refresh pipeline"
            className="h-8 px-2"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/leads"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted"
          >
            <ListFilter className="h-3.5 w-3.5" />
            Table View
          </Link>
          {canSendMessages && (
            <Button
              type="button"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={() => setCreateLeadOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              New Lead
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-destructive/40 bg-destructive/5 py-10 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <Button variant="outline" size="sm" onClick={() => void loadBoard()}>
            Retry
          </Button>
        </div>
      )}

      {!error && loading ? (
        <div className="flex gap-3 overflow-x-auto pb-3">
          {LEAD_STATUSES.slice(0, 6).map((st) => (
            <div
              key={st}
              className="h-[460px] w-72 shrink-0 animate-pulse rounded-xl border border-border bg-card/60"
            />
          ))}
        </div>
      ) : !error ? (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={() => setActiveLeadId(null)}
        >
          <div className="flex gap-3 overflow-x-auto pb-4">
            {LEAD_STATUSES.map((stage) => (
              <KanbanColumn
                key={stage}
                stage={stage}
                column={board[stage]}
                canEdit={canSendMessages}
                onMoveStage={(lead, next) => void attemptTransition(lead, next)}
                onLoadMore={() => void loadMoreStage(stage)}
              />
            ))}
          </div>

          <DragOverlay>
            {activeLead ? (
              <div className="w-72 rotate-1 opacity-95 shadow-xl">
                <LeadCardContent lead={activeLead} canEdit={false} />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      ) : null}

      {reasonTarget && (
        <StatusReasonDialog
          open={Boolean(reasonTarget)}
          onOpenChange={(open) => {
            if (!open) setReasonTarget(null);
          }}
          leadId={reasonTarget.lead.id}
          fromStatus={reasonTarget.lead.status}
          toStatus={reasonTarget.toStatus}
          onSuccess={() => {
            setReasonTarget(null);
            void loadBoard();
          }}
        />
      )}

      {convertTarget && (
        <ConversionDialog
          open={Boolean(convertTarget)}
          onOpenChange={(open) => {
            if (!open) setConvertTarget(null);
          }}
          lead={convertTarget}
          onSuccess={() => {
            setConvertTarget(null);
            void loadBoard();
          }}
        />
      )}
    </div>
  );
}

function KanbanColumn({
  stage,
  column,
  canEdit,
  onMoveStage,
  onLoadMore,
}: {
  stage: LeadStatus;
  column: ColumnState;
  canEdit: boolean;
  onMoveStage: (lead: HydratedLead, target: LeadStatus) => void;
  onLoadMore: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  const meta = LEAD_STAGE_META[stage];

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'flex max-h-[calc(100vh-220px)] w-72 shrink-0 flex-col rounded-xl border border-t-4 border-border bg-card/70',
        meta.columnAccent,
        isOver && 'ring-2 ring-primary/60 bg-primary/5',
      )}
    >
      <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
        <span className="text-xs font-semibold text-foreground">
          {meta.label}
        </span>
        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
          {column.total}
        </span>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-2.5">
        {column.items.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border/80 py-8 text-center text-[11px] text-muted-foreground">
            No enquiries
          </div>
        ) : (
          column.items.map((lead) => (
            <DraggableLeadCard
              key={lead.id}
              lead={lead}
              canEdit={canEdit}
              onMoveStage={onMoveStage}
            />
          ))
        )}

        {column.items.length < column.total && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onLoadMore}
            disabled={column.loadingMore}
            className="h-7 w-full text-[11px] text-muted-foreground"
          >
            {column.loadingMore ? (
              <Loader2 className="mr-1 h-3 w-3 animate-spin" />
            ) : null}
            Load more ({column.total - column.items.length} left)
          </Button>
        )}
      </div>
    </div>
  );
}

function DraggableLeadCard({
  lead,
  canEdit,
  onMoveStage,
}: {
  lead: HydratedLead;
  canEdit: boolean;
  onMoveStage: (lead: HydratedLead, target: LeadStatus) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({
      id: lead.id,
      disabled: !canEdit,
    });

  const style = transform
    ? { transform: CSS.Translate.toString(transform) }
    : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(isDragging && 'opacity-30')}
      {...attributes}
      {...listeners}
    >
      <LeadCardContent
        lead={lead}
        canEdit={canEdit}
        onMoveStage={onMoveStage}
      />
    </div>
  );
}

function LeadCardContent({
  lead,
  canEdit,
  onMoveStage,
}: {
  lead: HydratedLead;
  canEdit: boolean;
  onMoveStage?: (lead: HydratedLead, target: LeadStatus) => void;
}) {
  const allowedTargets = ALLOWED_STATUS_TRANSITIONS[lead.status] ?? [];

  return (
    <div className="space-y-2 rounded-lg border border-border bg-background p-3 shadow-xs transition-colors hover:border-primary/40">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Link
            href={`/leads/${lead.id}`}
            onPointerDown={(e) => e.stopPropagation()}
            className="block truncate text-xs font-semibold text-foreground hover:text-primary hover:underline"
          >
            {lead.contact?.name ?? 'Unnamed Customer'}
          </Link>
          <p className="truncate font-mono text-[10px] text-muted-foreground">
            {formatLeadRef(lead.id)} · {lead.branch?.name ?? 'No Branch'}
          </p>
        </div>
        <LeadPriorityBadge priority={lead.priority} />
      </div>

      <p className="line-clamp-2 text-[11px] font-medium text-foreground/90">
        {lead.title}
      </p>

      <div className="space-y-1 text-[11px] text-muted-foreground">
        {lead.vehicle && (
          <div className="flex items-center gap-1.5 truncate">
            <Car className="h-3 w-3 shrink-0" />
            <span className="truncate">
              {[lead.vehicle.make, lead.vehicle.model, lead.vehicle.registration_number]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <span className="truncate">
            {lead.service_category_ref?.name ?? lead.service_category}
          </span>
          <span className="font-semibold text-foreground">
            {formatInr(lead.estimated_value, lead.estimated_currency)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 text-[10px]">
          <span className="truncate">{SOURCE_LABELS[lead.source]}</span>
          {lead.assigned_user_name && (
            <span className="inline-flex items-center gap-1 truncate">
              <User className="h-2.5 w-2.5" />
              {lead.assigned_user_name}
            </span>
          )}
        </div>
        {lead.next_follow_up_at && (
          <div className="flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-300">
            <Calendar className="h-2.5 w-2.5 shrink-0" />
            Follow-up: {formatIstDate(lead.next_follow_up_at)}
          </div>
        )}
      </div>

      <div
        className="flex items-center justify-between border-t border-border/60 pt-2"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <Link
          href={`/leads/${lead.id}`}
          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-primary hover:underline"
        >
          Details <ChevronRight className="h-3 w-3" />
        </Link>

        {canEdit && allowedTargets.length > 0 && onMoveStage && (
          <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex h-6 items-center gap-1 rounded border border-border px-1.5 text-[10px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
              <ArrowRightLeft className="h-2.5 w-2.5" />
              Move
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {allowedTargets.map((next) => (
                <DropdownMenuItem
                  key={next}
                  onClick={() => onMoveStage(lead, next)}
                  className="text-xs"
                >
                  {LEAD_STAGE_META[next].label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  );
}
