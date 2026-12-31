"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { useTotalUnread } from "@/hooks/use-total-unread";
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Building2,
  CalendarClock,
  Car,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Crown,
  FileBarChart2,
  GitBranch,
  Globe,
  Kanban,
  LayoutDashboard,
  ListFilter,
  LogOut,
  MapPin,
  Megaphone,
  MessageSquare,
  PhoneCall,
  Plug,
  Radio,
  Settings,
  Shield,
  Star,
  User,
  UserCog,
  Users,
  UsersRound,
  Workflow,
  X,
  Zap,
} from "lucide-react";
import type { AccountRole } from "@/lib/auth/roles";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const ROLE_CHIP: Record<
  AccountRole,
  { icon: typeof Crown; labelKey: string; className: string }
> = {
  owner: {
    icon: Crown,
    labelKey: "roleOwner",
    className: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  },
  admin: {
    icon: Shield,
    labelKey: "roleAdmin",
    className: "border-sky-500/40 bg-sky-500/15 text-sky-300",
  },
  agent: {
    icon: UserCog,
    labelKey: "roleAgent",
    className: "border-slate-600 bg-slate-800 text-slate-200",
  },
  viewer: {
    icon: User,
    labelKey: "roleViewer",
    className: "border-slate-700 bg-slate-900 text-slate-400",
  },
};

interface NavItem {
  href?: string;
  label: string;
  icon: typeof LayoutDashboard;
  badge?: string;
  disabled?: boolean;
  /** Optional minimum gate: only show when predicate is true. */
  visible?: (auth: {
    canManageMembers: boolean;
    canEditSettings: boolean;
    canSendMessages: boolean;
    isUnrestrictedAdmin: boolean;
  }) => boolean;
}

interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    id: "overview",
    label: "Overview",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/notifications", label: "Notifications", icon: Bell },
      {
        label: "Marketing Analytics",
        icon: BarChart3,
        badge: "Phase 7",
        disabled: true,
      },
    ],
  },
  {
    id: "leads",
    label: "Lead Management",
    items: [
      { href: "/leads", label: "All Leads", icon: ListFilter },
      { href: "/leads/pipeline", label: "Lead Pipeline", icon: Kanban },
      { href: "/contacts", label: "Customers", icon: Users },
      { label: "Vehicles", icon: Car, badge: "Phase 1D", disabled: true },
      {
        label: "Appointments",
        icon: CalendarClock,
        badge: "Phase 1E",
        disabled: true,
      },
      {
        label: "Follow-ups",
        icon: ClipboardCheck,
        badge: "Phase 1E",
        disabled: true,
      },
      { href: "/pipelines", label: "Deals", icon: GitBranch },
    ],
  },
  {
    id: "communication",
    label: "Communication",
    items: [
      { href: "/inbox", label: "WhatsApp Inbox", icon: MessageSquare },
      {
        label: "Call Management",
        icon: PhoneCall,
        badge: "Phase 3",
        disabled: true,
      },
      { href: "/broadcasts", label: "Broadcasts", icon: Radio },
    ],
  },
  {
    id: "marketing",
    label: "Marketing",
    items: [
      { label: "Google Ads", icon: Megaphone, badge: "Phase 4", disabled: true },
      { label: "Meta Ads", icon: Activity, badge: "Phase 5", disabled: true },
      {
        label: "Google Business Profile",
        icon: MapPin,
        badge: "Phase 6",
        disabled: true,
      },
      {
        label: "Website Analytics",
        icon: Globe,
        badge: "Phase 2",
        disabled: true,
      },
      { label: "Reviews", icon: Star, badge: "Phase 6", disabled: true },
    ],
  },
  {
    id: "automation",
    label: "Automation",
    items: [
      { href: "/agents", label: "AI Assistant", icon: Bot },
      { href: "/automations", label: "Automations", icon: Zap },
      { href: "/flows", label: "Visual Flows", icon: Workflow, badge: "Beta" },
      { href: "/settings?tab=ai", label: "Knowledge Base", icon: BookOpen },
    ],
  },
  {
    id: "administration",
    label: "Administration",
    items: [
      { href: "/branches", label: "Branches", icon: Building2 },
      {
        href: "/settings?tab=members",
        label: "Team Management",
        icon: UsersRound,
        visible: ({ canManageMembers }) => canManageMembers,
      },
      {
        label: "Reports",
        icon: FileBarChart2,
        badge: "Phase 7",
        disabled: true,
      },
      {
        label: "Integrations",
        icon: Plug,
        badge: "Phase 2+",
        disabled: true,
        visible: ({ canEditSettings }) => canEditSettings,
      },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

interface SidebarProps {
  open?: boolean;
  onClose?: () => void;
  unreadNotifications?: number;
}

export function Sidebar({ open = false, onClose, unreadNotifications = 0 }: SidebarProps) {
  const t = useTranslations("Sidebar");
  const pathname = usePathname();
  const {
    profile,
    profileLoading,
    account,
    accountRole,
    canManageMembers,
    canEditSettings,
    canSendMessages,
    isUnrestrictedAdmin,
    branchScopeRestricted,
    signOut,
  } = useAuth();
  const totalUnread = useTotalUnread();

  const [collapsed, setCollapsed] = useState(false);
  const [closedGroups, setClosedGroups] = useState<Record<string, boolean>>({
    marketing: true,
  });

  useEffect(() => {
    try {
      if (window.localStorage.getItem("ism_sidebar_collapsed") === "1") {
        setCollapsed(true);
      }
    } catch {
      // Ignore storage failures
    }
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("ism_sidebar_collapsed", next ? "1" : "0");
      } catch {
        // Ignore storage failures
      }
      return next;
    });
  };

  const toggleGroup = (id: string) => {
    setClosedGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const showAccountStrip =
    !profileLoading &&
    !!account?.name &&
    account.name !== profile?.full_name;

  useEffect(() => {
    onClose?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const roleFlags = {
    canManageMembers,
    canEditSettings,
    canSendMessages,
    isUnrestrictedAdmin,
  };

  return (
    <>
      <button
        type="button"
        aria-label={t("closeMenu")}
        onClick={onClose}
        className={cn(
          "fixed inset-0 z-30 bg-background/70 backdrop-blur-sm transition-opacity lg:hidden",
          open
            ? "pointer-events-auto opacity-100"
            : "pointer-events-none opacity-0",
        )}
      />

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex h-full flex-col border-r border-slate-800/90 bg-[#0B1220] text-slate-100",
          "transition-all duration-200 ease-out will-change-transform",
          open ? "translate-x-0" : "-translate-x-full",
          "lg:static lg:z-0 lg:translate-x-0",
          collapsed ? "w-64 lg:w-[68px]" : "w-64",
        )}
        aria-label={t("primaryNav")}
      >
        {/* Brand header (text-based temporary IS MOTORS CRM identity) */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-800/90 px-3">
          <Link
            href="/dashboard"
            className="flex min-w-0 items-center gap-2.5 rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
            title="IS MOTORS CRM — Ideal Sports Motor Private Limited"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-bold tracking-tight text-primary-foreground shadow-sm">
              ISM
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold tracking-tight text-white">
                  IS MOTORS CRM
                </p>
                <p className="truncate text-[10px] font-medium uppercase tracking-wider text-slate-400">
                  Pune Workshops
                </p>
              </div>
            )}
          </Link>

          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="hidden h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-800 hover:text-white lg:flex"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label={t("closeMenu")}
            className="flex h-9 w-9 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation groups */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3">
          <div className="space-y-4">
            {NAV_GROUPS.map((group) => {
              const visibleItems = group.items.filter((item) =>
                item.visible ? item.visible(roleFlags) : true,
              );
              if (visibleItems.length === 0) return null;
              const isGroupClosed = !collapsed && closedGroups[group.id] === true;

              return (
                <div key={group.id}>
                  {!collapsed && (
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.id)}
                      className="mb-1 flex w-full items-center justify-between px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 transition-colors hover:text-slate-200"
                    >
                      <span>{group.label}</span>
                      <ChevronDown
                        className={cn(
                          "h-3 w-3 transition-transform",
                          isGroupClosed && "-rotate-90",
                        )}
                      />
                    </button>
                  )}

                  {!isGroupClosed && (
                    <ul className="flex flex-col gap-0.5">
                      {visibleItems.map((item) => {
                        if (item.disabled || !item.href) {
                          return (
                            <li key={item.label}>
                              <div
                                aria-disabled="true"
                                title={
                                  collapsed
                                    ? `${item.label} (${item.badge ?? "Coming soon"})`
                                    : `${item.label} — scheduled for ${item.badge ?? "later phase"}`
                                }
                                className={cn(
                                  "flex cursor-not-allowed items-center gap-2.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-500/80",
                                  collapsed && "justify-center px-0 py-2",
                                )}
                              >
                                <item.icon className="h-4 w-4 shrink-0" />
                                {!collapsed && (
                                  <>
                                    <span className="flex-1 truncate">
                                      {item.label}
                                    </span>
                                    {item.badge && (
                                      <span className="rounded border border-slate-800 bg-slate-900/90 px-1.5 py-0.5 text-[9px] font-medium text-slate-500">
                                        {item.badge}
                                      </span>
                                    )}
                                  </>
                                )}
                              </div>
                            </li>
                          );
                        }

                        const basePath = item.href.split("?")[0];
                        const isActive =
                          item.href === "/leads"
                            ? pathname === "/leads" ||
                              (pathname.startsWith("/leads/") &&
                                !pathname.startsWith("/leads/pipeline"))
                            : item.href.includes("?")
                              ? false
                              : pathname === basePath ||
                                (basePath !== "/dashboard" &&
                                  basePath !== "/settings" &&
                                  pathname.startsWith(basePath)) ||
                                (basePath === "/settings" &&
                                  pathname === "/settings");

                        const showUnreadDot =
                          item.href === "/inbox" && totalUnread > 0 && !isActive;
                        const showNotificationBadge =
                          item.href === "/notifications" &&
                          unreadNotifications > 0;

                        return (
                          <li key={item.href + item.label}>
                            <Link
                              href={item.href}
                              title={collapsed ? item.label : undefined}
                              className={cn(
                                "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors",
                                collapsed && "justify-center px-0",
                                isActive
                                  ? "bg-primary/20 text-white shadow-xs ring-1 ring-primary/40"
                                  : "text-slate-300 hover:bg-slate-800/80 hover:text-white",
                              )}
                            >
                              <item.icon
                                className={cn(
                                  "h-4 w-4 shrink-0",
                                  isActive ? "text-primary" : "text-slate-400",
                                )}
                              />
                              {!collapsed && (
                                <span className="flex-1 truncate">
                                  {item.label}
                                </span>
                              )}
                              {!collapsed && item.badge && (
                                <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-amber-300">
                                  {item.badge}
                                </span>
                              )}
                              {showUnreadDot && (
                                <span
                                  aria-label={t("unreadConversations", {
                                    count: totalUnread,
                                  })}
                                  className="relative flex h-2 w-2 shrink-0"
                                >
                                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-75" />
                                  <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
                                </span>
                              )}
                              {showNotificationBadge && !collapsed && (
                                <span
                                  aria-label={t("unreadNotifications", {
                                    count: unreadNotifications,
                                  })}
                                  className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground"
                                >
                                  {unreadNotifications > 9
                                    ? "9+"
                                    : unreadNotifications}
                                </span>
                              )}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </nav>

        {/* Account & User Footer */}
        <div className="shrink-0 border-t border-slate-800/90 p-2.5">
          {!collapsed && showAccountStrip && account?.name ? (
            <div className="mb-2 flex items-center gap-2 px-2 text-xs text-slate-400">
              <UsersRound className="size-3.5 shrink-0" />
              <span className="truncate" title={account.name}>
                {account.name}
              </span>
              {accountRole ? (
                (() => {
                  const meta = ROLE_CHIP[accountRole];
                  const Icon = meta.icon;
                  return (
                    <span
                      className={`ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider ${meta.className}`}
                    >
                      <Icon className="size-2.5" />
                      {t(meta.labelKey as string)}
                    </span>
                  );
                })()
              ) : null}
            </div>
          ) : null}

          {!collapsed && branchScopeRestricted && (
            <div className="mb-2 rounded border border-slate-800 bg-slate-900/80 px-2 py-1 text-[10px] text-slate-400">
              Branch-scoped access
            </div>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger
              className={cn(
                "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-slate-800/80 focus:bg-slate-800/80 focus:outline-none",
                collapsed && "justify-center px-0",
              )}
            >
              <Avatar className="size-8 shrink-0">
                {profile?.avatar_url ? (
                  <AvatarImage
                    src={profile.avatar_url}
                    alt={profile.full_name ?? t("defaultAvatar")}
                  />
                ) : null}
                <AvatarFallback className="bg-primary/20 text-xs font-semibold text-primary">
                  {profile?.full_name?.charAt(0)?.toUpperCase() ??
                    profile?.email?.charAt(0)?.toUpperCase() ??
                    "U"}
                </AvatarFallback>
              </Avatar>
              {!collapsed && (
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-100">
                    {profile?.full_name ?? t("defaultUser")}
                  </p>
                  <p className="truncate text-xs text-slate-400">
                    {profile?.email ?? ""}
                  </p>
                </div>
              )}
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              side="top"
              sideOffset={6}
              className="min-w-56 bg-popover text-popover-foreground ring-border"
            >
              <DropdownMenuItem
                render={
                  <Link
                    href="/settings?tab=profile"
                    onClick={onClose}
                    className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                  />
                }
              >
                <User className="size-4" />
                {t("menuProfile")}
              </DropdownMenuItem>
              <DropdownMenuItem
                render={
                  <Link
                    href="/settings?tab=whatsapp"
                    onClick={onClose}
                    className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                  />
                }
              >
                <Settings className="size-4" />
                {t("menuSettings")}
              </DropdownMenuItem>
              <DropdownMenuSeparator className="bg-border" />
              <DropdownMenuItem
                onClick={signOut}
                className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
              >
                <LogOut className="size-4" />
                {t("menuSignOut")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </aside>
    </>
  );
}
