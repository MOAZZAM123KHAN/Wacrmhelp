"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  Bell,
  Building2,
  ChevronRight,
  LogOut,
  Menu,
  Plus,
  Settings as SettingsIcon,
  User,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useCrmWorkspace } from "@/components/crm/crm-workspace-provider";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ModeToggle } from "@/components/layout/mode-toggle";

interface RouteMeta {
  title: string;
  breadcrumbs: { label: string; href?: string }[];
}

function resolveRouteMeta(pathname: string): RouteMeta {
  if (pathname === "/leads") {
    return {
      title: "All Leads",
      breadcrumbs: [
        { label: "IS MOTORS CRM", href: "/dashboard" },
        { label: "All Leads" },
      ],
    };
  }
  if (pathname === "/leads/pipeline") {
    return {
      title: "Lead Pipeline",
      breadcrumbs: [
        { label: "IS MOTORS CRM", href: "/dashboard" },
        { label: "All Leads", href: "/leads" },
        { label: "Lead Pipeline" },
      ],
    };
  }
  if (pathname.startsWith("/leads/")) {
    return {
      title: "Lead Details",
      breadcrumbs: [
        { label: "IS MOTORS CRM", href: "/dashboard" },
        { label: "All Leads", href: "/leads" },
        { label: "Lead Details" },
      ],
    };
  }
  if (pathname.startsWith("/branches")) {
    return {
      title: "Branches & Service Catalogue",
      breadcrumbs: [
        { label: "Administration", href: "/settings" },
        { label: "Branches" },
      ],
    };
  }
  if (pathname.startsWith("/inbox")) {
    return {
      title: "WhatsApp Inbox",
      breadcrumbs: [
        { label: "Communication", href: "/inbox" },
        { label: "WhatsApp Inbox" },
      ],
    };
  }
  if (pathname.startsWith("/contacts")) {
    return {
      title: "Customers",
      breadcrumbs: [
        { label: "Lead Management", href: "/leads" },
        { label: "Customers" },
      ],
    };
  }
  if (pathname.startsWith("/pipelines")) {
    return {
      title: "Deals",
      breadcrumbs: [
        { label: "Lead Management", href: "/leads" },
        { label: "Deals" },
      ],
    };
  }
  if (pathname.startsWith("/broadcasts")) {
    return {
      title: "Broadcasts",
      breadcrumbs: [{ label: "Communication" }, { label: "Broadcasts" }],
    };
  }
  if (pathname.startsWith("/automations")) {
    return {
      title: "Automations",
      breadcrumbs: [{ label: "Automation" }, { label: "Automations" }],
    };
  }
  if (pathname.startsWith("/flows")) {
    return {
      title: "Visual Flows",
      breadcrumbs: [{ label: "Automation" }, { label: "Visual Flows" }],
    };
  }
  if (pathname.startsWith("/agents")) {
    return {
      title: "AI Assistant",
      breadcrumbs: [{ label: "Automation" }, { label: "AI Assistant" }],
    };
  }
  if (pathname.startsWith("/notifications")) {
    return {
      title: "Notifications",
      breadcrumbs: [{ label: "Overview", href: "/dashboard" }, { label: "Notifications" }],
    };
  }
  if (pathname.startsWith("/settings")) {
    return {
      title: "Settings",
      breadcrumbs: [{ label: "Administration" }, { label: "Settings" }],
    };
  }
  return {
    title: "Dashboard",
    breadcrumbs: [{ label: "Overview" }, { label: "Dashboard" }],
  };
}

interface HeaderProps {
  onOpenSidebar?: () => void;
  unreadNotifications?: number;
}

export function Header({ onOpenSidebar, unreadNotifications = 0 }: HeaderProps) {
  const t = useTranslations("Header");
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { profile, signOut, canSendMessages } = useAuth();
  const {
    branches,
    selectedBranchId,
    setSelectedBranchId,
    setCreateLeadOpen,
  } = useCrmWorkspace();

  const meta = resolveRouteMeta(pathname);

  const initial =
    profile?.full_name?.charAt(0)?.toUpperCase() ??
    profile?.email?.charAt(0)?.toUpperCase() ??
    "U";

  const handleBranchChange = (nextValue: string) => {
    const nextBranch = nextValue === "all" ? null : nextValue;
    setSelectedBranchId(nextBranch);
    if (pathname === "/leads" || pathname === "/leads/pipeline") {
      const nextParams = new URLSearchParams(searchParams.toString());
      if (nextBranch) {
        nextParams.set("branch_id", nextBranch);
      } else {
        nextParams.delete("branch_id");
      }
      if (pathname === "/leads") nextParams.delete("page");
      const qs = nextParams.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }
  };

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-background px-3 sm:px-4 lg:px-6">
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={onOpenSidebar}
          aria-label={t("openMenu")}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="min-w-0">
          <nav
            aria-label="Breadcrumb"
            className="hidden items-center gap-1 text-[11px] text-muted-foreground sm:flex"
          >
            {meta.breadcrumbs.map((crumb, idx) => (
              <span key={crumb.label + idx} className="flex items-center gap-1">
                {idx > 0 && <ChevronRight className="h-3 w-3 shrink-0" />}
                {crumb.href ? (
                  <Link
                    href={crumb.href}
                    className="truncate transition-colors hover:text-foreground"
                  >
                    {crumb.label}
                  </Link>
                ) : (
                  <span className="truncate font-medium text-foreground/80">
                    {crumb.label}
                  </span>
                )}
              </span>
            ))}
          </nav>
          <h1 className="truncate text-sm font-semibold text-foreground sm:text-base">
            {meta.title}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2">
        {/* Authorized branch selector (UI convenience; server/RLS enforces access) */}
        {branches.length > 0 && (
          <div className="hidden items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 md:flex">
            <Building2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <label htmlFor="header-branch-select" className="sr-only">
              Authorized branch filter
            </label>
            <select
              id="header-branch-select"
              value={selectedBranchId ?? "all"}
              onChange={(e) => handleBranchChange(e.target.value)}
              disabled={branches.length === 1 && selectedBranchId === branches[0].id}
              className="max-w-[170px] bg-transparent text-xs font-medium text-foreground focus:outline-none disabled:opacity-80"
            >
              {branches.length > 1 && (
                <option value="all" className="bg-popover text-popover-foreground">
                  All Authorized Branches
                </option>
              )}
              {branches.map((b) => (
                <option
                  key={b.id}
                  value={b.id}
                  className="bg-popover text-popover-foreground"
                >
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Quick Create Lead action (agent+) */}
        {canSendMessages && (
          <Button
            type="button"
            size="sm"
            onClick={() => setCreateLeadOpen(true)}
            className="h-8 gap-1.5 px-2.5 text-xs font-medium"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">New Lead</span>
          </Button>
        )}

        {/* Notifications bell */}
        <Link
          href="/notifications"
          aria-label="Notifications"
          className="relative flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Bell className="h-4 w-4" />
          {unreadNotifications > 0 && (
            <span className="absolute right-1 top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-0.5 text-[9px] font-bold text-primary-foreground">
              {unreadNotifications > 9 ? "9+" : unreadNotifications}
            </span>
          )}
        </Link>

        <ModeToggle />

        <DropdownMenu>
          <DropdownMenuTrigger
            className="flex items-center gap-2 rounded-md px-1 py-1 transition-colors hover:bg-muted/70 focus:bg-muted/70 focus:outline-none data-popup-open:bg-muted/70 sm:gap-2.5 sm:pl-1 sm:pr-2.5"
            aria-label={t("openAccountMenu")}
          >
            <Avatar className="size-8">
              {profile?.avatar_url ? (
                <AvatarImage
                  src={profile.avatar_url}
                  alt={profile.full_name ?? t("defaultAvatar")}
                />
              ) : null}
              <AvatarFallback className="bg-primary/10 text-sm font-medium text-primary">
                {initial}
              </AvatarFallback>
            </Avatar>
            <span className="hidden max-w-[120px] truncate text-sm font-medium text-foreground xl:inline">
              {profile?.full_name ?? t("defaultUser")}
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            sideOffset={6}
            className="min-w-56 bg-popover text-popover-foreground ring-border"
          >
            <div className="px-2 py-1.5">
              <p className="truncate text-sm font-medium text-foreground">
                {profile?.full_name ?? t("defaultUser")}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {profile?.email ?? ""}
              </p>
            </div>
            <DropdownMenuSeparator className="bg-border" />
            <DropdownMenuItem
              render={
                <Link
                  href="/settings?tab=profile"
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
                  href="/settings"
                  className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                />
              }
            >
              <SettingsIcon className="size-4" />
              Account Settings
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
    </header>
  );
}
