'use client';

import {
  CHANNEL_LABELS,
  LEAD_STAGE_META,
  PRIORITY_META,
  SOURCE_LABELS,
} from '@/lib/crm/client';
import type {
  LeadChannel,
  LeadPriority,
  LeadSource,
  LeadStatus,
} from '@/lib/crm/types';
import { cn } from '@/lib/utils';

export function LeadStatusBadge({
  status,
  className,
}: {
  status: LeadStatus;
  className?: string;
}) {
  const meta = LEAD_STAGE_META[status] ?? LEAD_STAGE_META.new;
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
        meta.badgeClass,
        className,
      )}
    >
      {meta.label}
    </span>
  );
}

export function LeadPriorityBadge({
  priority,
  className,
}: {
  priority: LeadPriority;
  className?: string;
}) {
  const meta = PRIORITY_META[priority] ?? PRIORITY_META.warm;
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
        meta.badgeClass,
        className,
      )}
    >
      {meta.label}
    </span>
  );
}

export function SourceChannelPill({
  source,
  channel,
}: {
  source: LeadSource;
  channel: LeadChannel;
}) {
  return (
    <div className="flex flex-col gap-0.5 text-xs">
      <span className="font-medium text-foreground">
        {SOURCE_LABELS[source] ?? source}
      </span>
      <span className="text-[11px] text-muted-foreground">
        via {CHANNEL_LABELS[channel] ?? channel}
      </span>
    </div>
  );
}
