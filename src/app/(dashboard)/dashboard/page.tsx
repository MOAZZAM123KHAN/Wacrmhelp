'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Building2, Kanban, ListFilter, Plus, ShieldAlert } from 'lucide-react'

import { createClient } from '@/lib/supabase/client'
import { useAuth } from '@/hooks/use-auth'
import { useRealtime } from '@/hooks/use-realtime'
import { useCrmWorkspace } from '@/components/crm/crm-workspace-provider'
import { Button } from '@/components/ui/button'
import { loadActivity } from '@/lib/dashboard/queries'
import type { ActivityItem } from '@/lib/dashboard/types'
import {
  browserTimeZone,
  loadOverview,
  needsSetup,
  parseOverviewRange,
  type DashboardOverview,
  type OverviewRange,
} from '@/lib/dashboard/overview'
import { derivePresence } from '@/lib/presence'

import { ActivityFeed } from '@/components/dashboard/activity-feed'
import { AttentionRow } from '@/components/dashboard/attention-row'
import { CampaignsCard } from '@/components/dashboard/campaigns-card'
import { KpiRow } from '@/components/dashboard/kpi-row'
import { MessageVolumeCard } from '@/components/dashboard/message-volume-card'
import { OverviewHeader } from '@/components/dashboard/overview-header'
import { PipelineCard } from '@/components/dashboard/pipeline-card'
import { ReplyQueueCard } from '@/components/dashboard/reply-queue-card'
import { SetupChecklist } from '@/components/dashboard/setup-checklist'
import { TeamCard } from '@/components/dashboard/team-card'

const POLL_MS = 60_000
const REALTIME_DEBOUNCE_MS = 2_000

export default function DashboardPage() {
  return (
    <Suspense fallback={null}>
      <DashboardPageInner />
    </Suspense>
  )
}

function DashboardPageInner() {
  const t = useTranslations('Dashboard.overview')
  const router = useRouter()
  const searchParams = useSearchParams()
  const range = parseOverviewRange(searchParams.get('range'))
  const {
    defaultCurrency,
    profile,
    profileLoading,
    isUnrestrictedAdmin,
    canSendMessages,
  } = useAuth()
  const { branches, serviceCategories, workspaceLoading, workspaceLoaded, setCreateLeadOpen } =
    useCrmWorkspace()

  // Branch-restricted staff must never invoke account-wide dashboard_overview RPC (067)
  // once branches exist in the account. Wait until profile & workspace resolve before calling.
  const canQueryAccountOverview =
    !profileLoading &&
    workspaceLoaded &&
    !workspaceLoading &&
    (isUnrestrictedAdmin || branches.length === 0)
  const isRestrictedBranchMode =
    !profileLoading &&
    workspaceLoaded &&
    !workspaceLoading &&
    !isUnrestrictedAdmin &&
    branches.length > 0

  const [overview, setOverview] = useState<DashboardOverview | null>(null)
  const [failed, setFailed] = useState(false)
  const [activity, setActivity] = useState<ActivityItem[] | null>(null)
  const [activityLoading, setActivityLoading] = useState(true)
  const [now, setNow] = useState(() => Date.now())
  const requestRef = useRef(0)
  const debounceRef = useRef<number | null>(null)

  const refresh = useCallback(
    (days: OverviewRange) => {
      if (!canQueryAccountOverview) return
      const request = ++requestRef.current
      loadOverview(createClient(), days, browserTimeZone())
        .then((data) => {
          if (request !== requestRef.current) return
          setOverview(data)
          setFailed(false)
          setNow(Date.now())
        })
        .catch((err) => {
          if (request !== requestRef.current) return
          console.error('[dashboard] overview failed:', err)
          setFailed(true)
        })
    },
    [canQueryAccountOverview],
  )

  useEffect(() => {
    refresh(range)
  }, [range, refresh])

  useEffect(() => {
    if (!canQueryAccountOverview) {
      setActivityLoading(false)
      return
    }
    loadActivity(createClient(), 50)
      .then(setActivity)
      .catch((err) => console.error('[dashboard] activity failed:', err))
      .finally(() => setActivityLoading(false))
  }, [canQueryAccountOverview])

  useEffect(() => {
    if (!canQueryAccountOverview) return
    const tick = window.setInterval(() => {
      setNow(Date.now())
      if (document.visibilityState === 'visible') refresh(range)
    }, POLL_MS)
    return () => window.clearInterval(tick)
  }, [canQueryAccountOverview, range, refresh])

  useEffect(
    () => () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current)
    },
    [],
  )

  const scheduleRefresh = useCallback(() => {
    if (!canQueryAccountOverview) return
    if (debounceRef.current) window.clearTimeout(debounceRef.current)
    debounceRef.current = window.setTimeout(() => refresh(range), REALTIME_DEBOUNCE_MS)
  }, [canQueryAccountOverview, range, refresh])

  useRealtime({
    channelName: 'dashboard-overview',
    onMessageEvent: scheduleRefresh,
    onConversationEvent: scheduleRefresh,
  })

  const handleRangeChange = useCallback(
    (next: OverviewRange) => {
      const params = new URLSearchParams(searchParams.toString())
      params.set('range', String(next))
      setFailed(false)
      router.replace(`/dashboard?${params.toString()}`, { scroll: false })
    },
    [router, searchParams],
  )

  const data = overview?.days === range ? overview : null

  const onlineCount = useMemo(
    () =>
      (overview?.replies.team ?? []).filter(
        (m) => derivePresence(m.presence ?? undefined, m.lastSeenAt, now) === 'online',
      ).length,
    [overview, now],
  )

  return (
    <div className="space-y-5">
      {/* IS MOTORS Phase 1C Quick Workspace Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            IS MOTORS CRM · Service Enquiries
          </p>
          <h2 className="text-base font-semibold text-foreground">
            Welcome back{profile?.full_name ? `, ${profile.full_name}` : ''}
          </h2>
          <p className="text-xs text-muted-foreground">
            {branches.length > 0
              ? `Authorized branches: ${branches.map((b) => b.name).join(', ')} · ${serviceCategories.length} active service categories`
              : 'Branch setup not completed yet — configure branches and categories in Administration.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/leads"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            <ListFilter className="h-3.5 w-3.5" />
            All Leads
          </Link>
          <Link
            href="/leads/pipeline"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            <Kanban className="h-3.5 w-3.5" />
            Lead Pipeline
          </Link>
          {isUnrestrictedAdmin && (
            <Link
              href="/branches"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            >
              <Building2 className="h-3.5 w-3.5" />
              Branches Setup
            </Link>
          )}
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

      {/* Honest state for branch-restricted staff (no account-wide RPC calls) */}
      {isRestrictedBranchMode ? (
        <div className="rounded-xl border border-border bg-card p-6">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-foreground">
                Branch-Scoped Workspace Active
              </h3>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Your account is scoped to your assigned workshop branch
                {branches.length === 1 ? ` (${branches[0].name})` : 'es'}. Account-wide
                WhatsApp and executive KPI aggregates are restricted to owners and
                unrestricted administrators. Branch-level management analytics will arrive
                in Phase 1G.
              </p>
              <p className="text-xs text-muted-foreground">
                Use <strong>All Leads</strong> and <strong>Lead Pipeline</strong> to
                manage enquiries in your authorized branch scope.
              </p>
            </div>
          </div>
        </div>
      ) : failed && !data ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border py-16 text-center">
          <p className="text-sm text-muted-foreground">{t('loadFailed')}</p>
          <Button variant="outline" size="sm" onClick={() => refresh(range)}>
            {t('retry')}
          </Button>
        </div>
      ) : canQueryAccountOverview ? (
        <>
          <OverviewHeader
            data={data}
            now={now}
            name={profile?.full_name ?? null}
            range={range}
            onRangeChange={handleRangeChange}
          />

          {data && needsSetup(data.setup) ? (
            <SetupChecklist setup={data.setup} />
          ) : (
            <>
              <AttentionRow data={data} now={now} onlineCount={onlineCount} />
              <KpiRow data={data} currency={defaultCurrency} />

              <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
                <MessageVolumeCard data={data} />
                <ReplyQueueCard data={data} now={now} />
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                <PipelineCard data={data} currency={defaultCurrency} />
                <TeamCard data={data} now={now} />
                <div className="lg:col-span-2 2xl:col-span-1">
                  <CampaignsCard data={data} />
                </div>
              </div>

              <ActivityFeed items={activity} loading={activityLoading} />
            </>
          )}
        </>
      ) : null}
    </div>
  )
}
