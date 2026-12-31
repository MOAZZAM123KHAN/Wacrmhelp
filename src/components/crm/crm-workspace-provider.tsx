'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from '@/hooks/use-auth';
import { crmFetch } from '@/lib/crm/client';
import type { Branch, ServiceCategory } from '@/lib/crm/types';
import type { EligibleAssignee } from '@/lib/crm/leads-service';

interface CrmWorkspaceContextValue {
  branches: Branch[];
  serviceCategories: ServiceCategory[];
  assignees: EligibleAssignee[];
  selectedBranchId: string | null;
  setSelectedBranchId: (branchId: string | null) => void;
  workspaceLoading: boolean;
  workspaceLoaded: boolean;
  workspaceError: string | null;
  refreshWorkspace: () => Promise<void>;
  createLeadOpen: boolean;
  setCreateLeadOpen: (open: boolean) => void;
  /** Bumped whenever any lead is created/mutated so active views can refresh cleanly. */
  crmVersion: number;
  notifyCrmChanged: () => void;
}

const CrmWorkspaceContext = createContext<CrmWorkspaceContextValue | null>(null);

export function CrmWorkspaceProvider({ children }: { children: ReactNode }) {
  const { user, accountId, accountStatus } = useAuth();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [serviceCategories, setServiceCategories] = useState<ServiceCategory[]>([]);
  const [assignees, setAssignees] = useState<EligibleAssignee[]>([]);
  const [selectedBranchId, setSelectedBranchIdState] = useState<string | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [workspaceLoaded, setWorkspaceLoaded] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [createLeadOpen, setCreateLeadOpen] = useState(false);
  const [crmVersion, setCrmVersion] = useState(0);

  const storageKey =
    accountId && user?.id ? `ism_crm_branch:${accountId}:${user.id}` : null;

  const refreshWorkspace = useCallback(async () => {
    if (!user?.id || !accountId || accountStatus !== 'ready') {
      setBranches([]);
      setServiceCategories([]);
      setAssignees([]);
      setSelectedBranchIdState(null);
      setWorkspaceError(null);
      return;
    }

    setWorkspaceLoading(true);
    setWorkspaceError(null);
    try {
      const [branchRes, catRes, assigneeRes] = await Promise.all([
        crmFetch<{ items: Branch[] }>('/api/crm/branches'),
        crmFetch<{ items: ServiceCategory[] }>('/api/crm/service-categories'),
        crmFetch<{ items: EligibleAssignee[] }>('/api/crm/assignees'),
      ]);

      const nextBranches = branchRes.items ?? [];
      setBranches(nextBranches);
      setServiceCategories(catRes.items ?? []);
      setAssignees(assigneeRes.items ?? []);

      setSelectedBranchIdState((prev) => {
        if (nextBranches.length === 0) return null;
        if (prev && nextBranches.some((b) => b.id === prev)) return prev;
        if (typeof window !== 'undefined' && storageKey) {
          const saved = window.sessionStorage.getItem(storageKey);
          if (saved && nextBranches.some((b) => b.id === saved)) return saved;
        }
        return nextBranches.length === 1 ? nextBranches[0].id : null;
      });
    } catch (err) {
      setWorkspaceError(
        err instanceof Error ? err.message : 'Unable to load workspace configuration',
      );
    } finally {
      setWorkspaceLoading(false);
      setWorkspaceLoaded(true);
    }
  }, [user?.id, accountId, accountStatus, storageKey]);

  useEffect(() => {
    if (!user || accountStatus !== 'ready') {
      setBranches([]);
      setServiceCategories([]);
      setAssignees([]);
      setSelectedBranchIdState(null);
      setCreateLeadOpen(false);
      setWorkspaceLoaded(false);
      return;
    }
    setWorkspaceLoaded(false);
    void refreshWorkspace();
  }, [user, accountId, accountStatus, refreshWorkspace]);

  const setSelectedBranchId = useCallback(
    (branchId: string | null) => {
      setSelectedBranchIdState(branchId);
      if (typeof window !== 'undefined' && storageKey) {
        if (branchId) {
          window.sessionStorage.setItem(storageKey, branchId);
        } else {
          window.sessionStorage.removeItem(storageKey);
        }
      }
    },
    [storageKey],
  );

  const notifyCrmChanged = useCallback(() => {
    setCrmVersion((v) => v + 1);
  }, []);

  return (
    <CrmWorkspaceContext.Provider
      value={{
        branches,
        serviceCategories,
        assignees,
        selectedBranchId,
        setSelectedBranchId,
        workspaceLoading,
        workspaceLoaded,
        workspaceError,
        refreshWorkspace,
        createLeadOpen,
        setCreateLeadOpen,
        crmVersion,
        notifyCrmChanged,
      }}
    >
      {children}
    </CrmWorkspaceContext.Provider>
  );
}

export function useCrmWorkspace(): CrmWorkspaceContextValue {
  const ctx = useContext(CrmWorkspaceContext);
  if (!ctx) {
    throw new Error('useCrmWorkspace must be used inside CrmWorkspaceProvider');
  }
  return ctx;
}
