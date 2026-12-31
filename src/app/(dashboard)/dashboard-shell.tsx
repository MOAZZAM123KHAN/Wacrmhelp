"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { AccountAccessAlert } from "@/components/layout/account-access-alert";
import { PresenceHeartbeat } from "@/components/presence/presence-heartbeat";
import { BrowserNotificationsListener } from "@/components/notifications/browser-notifications-listener";
import { CrmWorkspaceProvider } from "@/components/crm/crm-workspace-provider";
import { CreateLeadDrawer } from "@/components/crm/create-lead-drawer";
import { useUnreadNotifications } from "@/hooks/use-unread-notifications";

function DashboardShellInner({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const t = useTranslations("DashboardShell");
  const unreadNotifications = useUnreadNotifications();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);

  useEffect(() => {
    if (!loading && !user) {
      router.push("/login");
    }
  }, [user, loading, router]);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-sm text-muted-foreground">{t("loading")}</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  return (
    <CrmWorkspaceProvider>
      <div className="flex h-screen overflow-hidden bg-background">
        <PresenceHeartbeat />
        <BrowserNotificationsListener />
        <Sidebar open={sidebarOpen} onClose={closeSidebar} unreadNotifications={unreadNotifications} />
        <div className="flex flex-1 flex-col overflow-hidden">
          <Suspense
            fallback={
              <div className="h-14 shrink-0 border-b border-border bg-background" />
            }
          >
            <Header onOpenSidebar={() => setSidebarOpen(true)} unreadNotifications={unreadNotifications} />
          </Suspense>
          <main className="flex-1 overflow-y-auto p-4 sm:p-6">
            <AccountAccessAlert />
            {children}
          </main>
        </div>
        <CreateLeadDrawer />
      </div>
    </CrmWorkspaceProvider>
  );
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <DashboardShellInner>{children}</DashboardShellInner>
    </AuthProvider>
  );
}
