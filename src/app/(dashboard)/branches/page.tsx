'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Building2,
  Check,
  Loader2,
  Plus,
  Sparkles,
  Tag,
  Trash2,
  Users,
} from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { useCrmWorkspace } from '@/components/crm/crm-workspace-provider';
import { CrmClientError, crmFetch } from '@/lib/crm/client';
import type { Branch, BranchMemberGrant, ServiceCategory } from '@/lib/crm/types';
import type { AccountMember } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

export default function BranchesSetupPage() {
  const { isUnrestrictedAdmin } = useAuth();
  const { refreshWorkspace } = useCrmWorkspace();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [accountMembers, setAccountMembers] = useState<AccountMember[]>([]);
  const [selectedBranchForMembers, setSelectedBranchForMembers] = useState<string>('');
  const [branchMembers, setBranchMembers] = useState<BranchMemberGrant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create branch form
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState('Pune');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [creatingBranch, setCreatingBranch] = useState(false);

  // Service category form
  const [catSlug, setCatSlug] = useState('');
  const [catName, setCatName] = useState('');
  const [creatingCat, setCreatingCat] = useState(false);
  const [provisioning, setProvisioning] = useState(false);

  // Member grant state
  const [grantUserId, setGrantUserId] = useState('');
  const [granting, setGranting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [bRes, cRes] = await Promise.all([
        crmFetch<{ items: Branch[] }>('/api/crm/branches?include_inactive=true'),
        crmFetch<{ items: ServiceCategory[] }>(
          '/api/crm/service-categories?include_inactive=true',
        ),
      ]);
      const loadedBranches = bRes.items ?? [];
      setBranches(loadedBranches);
      setCategories(cRes.items ?? []);
      setSelectedBranchForMembers((prev) =>
        prev && loadedBranches.some((b) => b.id === prev)
          ? prev
          : (loadedBranches[0]?.id ?? ''),
      );

      if (isUnrestrictedAdmin) {
        const mRes = await fetch('/api/account/members', { cache: 'no-store' });
        if (mRes.ok) {
          const json = (await mRes.json()) as { members?: AccountMember[] };
          setAccountMembers(json.members ?? []);
        }
      }
    } catch (err) {
      setError(
        err instanceof CrmClientError ? err.message : 'Unable to load setup data.',
      );
    } finally {
      setLoading(false);
    }
  }, [isUnrestrictedAdmin]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const loadBranchMembers = useCallback(async (branchId: string) => {
    if (!branchId || !isUnrestrictedAdmin) {
      setBranchMembers([]);
      return;
    }
    try {
      const res = await crmFetch<{ items: BranchMemberGrant[] }>(
        `/api/crm/branches/${branchId}/members`,
      );
      setBranchMembers(res.items ?? []);
    } catch {
      setBranchMembers([]);
    }
  }, [isUnrestrictedAdmin]);

  useEffect(() => {
    void loadBranchMembers(selectedBranchForMembers);
  }, [selectedBranchForMembers, loadBranchMembers]);

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isUnrestrictedAdmin || creatingBranch) return;
    setCreatingBranch(true);
    try {
      await crmFetch<Branch>('/api/crm/branches', {
        method: 'POST',
        body: JSON.stringify({
          code: code.trim().toUpperCase(),
          name: name.trim(),
          city: city.trim() || 'Pune',
          address: address.trim() || null,
          phone: phone.trim() || null,
          is_default: isDefault,
        }),
      });
      toast.success('Branch created');
      setCode('');
      setName('');
      setAddress('');
      setPhone('');
      setIsDefault(false);
      await loadData();
      await refreshWorkspace();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create branch');
    } finally {
      setCreatingBranch(false);
    }
  };

  const toggleBranchActive = async (branch: Branch) => {
    if (!isUnrestrictedAdmin) return;
    try {
      await crmFetch<Branch>(`/api/crm/branches/${branch.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !branch.is_active }),
      });
      toast.success(
        branch.is_active ? `${branch.name} deactivated` : `${branch.name} activated`,
      );
      await loadData();
      await refreshWorkspace();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update branch');
    }
  };

  const handleProvisionCatalogue = async () => {
    if (!isUnrestrictedAdmin || provisioning) return;
    setProvisioning(true);
    try {
      const res = await crmFetch<{ provisioned: number; categories: ServiceCategory[] }>(
        '/api/crm/service-categories/provision',
        { method: 'POST' },
      );
      toast.success(
        res.provisioned > 0
          ? `Provisioned ${res.provisioned} IS MOTORS service categories`
          : 'All 20 canonical service categories are already active',
      );
      await loadData();
      await refreshWorkspace();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Failed to provision service catalogue',
      );
    } finally {
      setProvisioning(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isUnrestrictedAdmin || creatingCat) return;
    setCreatingCat(true);
    try {
      await crmFetch<ServiceCategory>('/api/crm/service-categories', {
        method: 'POST',
        body: JSON.stringify({
          slug: catSlug.trim().toLowerCase(),
          name: catName.trim(),
        }),
      });
      toast.success('Service category created');
      setCatSlug('');
      setCatName('');
      await loadData();
      await refreshWorkspace();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create category');
    } finally {
      setCreatingCat(false);
    }
  };

  const toggleCategoryActive = async (cat: ServiceCategory) => {
    if (!isUnrestrictedAdmin) return;
    try {
      await crmFetch<ServiceCategory>(`/api/crm/service-categories/${cat.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !cat.is_active }),
      });
      await loadData();
      await refreshWorkspace();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update category');
    }
  };

  const handleGrantMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBranchForMembers || !grantUserId || granting) return;
    setGranting(true);
    try {
      await crmFetch(`/api/crm/branches/${selectedBranchForMembers}/members`, {
        method: 'POST',
        body: JSON.stringify({ user_id: grantUserId }),
      });
      toast.success('Branch access granted');
      setGrantUserId('');
      await loadBranchMembers(selectedBranchForMembers);
      await refreshWorkspace();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to grant access');
    } finally {
      setGranting(false);
    }
  };

  const handleRevokeMember = async (userId: string) => {
    if (!selectedBranchForMembers) return;
    try {
      await crmFetch(
        `/api/crm/branches/${selectedBranchForMembers}/members?user_id=${encodeURIComponent(userId)}`,
        { method: 'DELETE' },
      );
      toast.success('Branch access revoked');
      await loadBranchMembers(selectedBranchForMembers);
      await refreshWorkspace();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to revoke access');
    }
  };

  if (loading) {
    return <div className="h-96 animate-pulse rounded-xl bg-muted" />;
  }

  if (error) {
    return (
      <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-8 text-center">
        <p className="text-sm text-destructive">{error}</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => void loadData()}>
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Decision D-04 Verification Notice */}
      <div className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="font-semibold">Branch Master Data Verification Notice (D-04)</p>
          <p className="mt-0.5 leading-relaxed">
            No workshop branches are pre-seeded automatically. Verify official names,
            codes, addresses, and phone numbers for Mohammedwadi, Handewadi, and Wanwadi
            before creating production branch records.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Branches List & Creation */}
        <section className="space-y-4 rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Building2 className="h-4 w-4 text-primary" />
              Workshop Branches ({branches.length})
            </h2>
          </div>

          {branches.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">
              No branches configured yet for this workspace.
            </p>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border text-xs">
              {branches.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between gap-3 p-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">
                      {b.name}{' '}
                      <span className="font-mono text-[11px] text-muted-foreground">
                        ({b.code})
                      </span>
                      {b.is_default && (
                        <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                          Default
                        </span>
                      )}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {[b.city, b.address, b.phone].filter(Boolean).join(' · ') || 'No address'}
                    </p>
                  </div>
                  {isUnrestrictedAdmin && (
                    <div className="flex items-center gap-2 shrink-0">
                      <Switch
                        aria-label={`Toggle ${b.name} active`}
                        checked={b.is_active}
                        onCheckedChange={() => void toggleBranchActive(b)}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {isUnrestrictedAdmin && (
            <form
              onSubmit={handleCreateBranch}
              className="space-y-3 border-t border-border pt-4"
            >
              <p className="text-xs font-semibold text-foreground">Add Branch</p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="br-code" className="text-xs">
                    Branch Code *
                  </Label>
                  <Input
                    id="br-code"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="ISM-MW"
                    className="h-8 text-xs uppercase"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="br-name" className="text-xs">
                    Branch Name *
                  </Label>
                  <Input
                    id="br-name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Mohammedwadi Workshop"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="br-city" className="text-xs">
                    City
                  </Label>
                  <Input
                    id="br-city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="br-phone" className="text-xs">
                    Phone
                  </Label>
                  <Input
                    id="br-phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="br-addr" className="text-xs">
                  Address
                </Label>
                <Input
                  id="br-addr"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs">
                  <Switch checked={isDefault} onCheckedChange={setIsDefault} />
                  <span>Set as default branch</span>
                </label>
                <Button type="submit" size="sm" disabled={creatingBranch} className="h-8 text-xs">
                  {creatingBranch ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Create Branch
                </Button>
              </div>
            </form>
          )}
        </section>

        {/* Service Categories & Catalogue Provisioning */}
        <section className="space-y-4 rounded-xl border border-border bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Tag className="h-4 w-4 text-primary" />
              Service Categories ({categories.length})
            </h2>
            {isUnrestrictedAdmin && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={provisioning}
                onClick={() => void handleProvisionCatalogue()}
                className="h-8 gap-1.5 text-xs"
              >
                {provisioning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                )}
                Provision IS MOTORS Catalogue (20)
              </Button>
            )}
          </div>

          {categories.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">
              No service categories configured yet. Unrestricted administrators can
              provision the 20 standard IS MOTORS service categories in one click.
            </div>
          ) : (
            <div className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border text-xs">
              {categories.map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between gap-2 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{cat.name}</p>
                    <p className="truncate font-mono text-[10px] text-muted-foreground">
                      {cat.slug}
                    </p>
                  </div>
                  {isUnrestrictedAdmin ? (
                    <Switch
                      aria-label={`Toggle ${cat.name}`}
                      checked={cat.is_active}
                      onCheckedChange={() => void toggleCategoryActive(cat)}
                    />
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-500">
                      <Check className="h-3 w-3" /> Active
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {isUnrestrictedAdmin && (
            <form
              onSubmit={handleCreateCategory}
              className="space-y-3 border-t border-border pt-4"
            >
              <p className="text-xs font-semibold text-foreground">
                Add Custom Category
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <Input
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="Category Name"
                  aria-label="Category Name"
                  className="h-8 text-xs"
                />
                <Input
                  required
                  value={catSlug}
                  onChange={(e) => setCatSlug(e.target.value.toLowerCase())}
                  placeholder="slug_identifier"
                  aria-label="Category Slug"
                  className="h-8 text-xs"
                />
              </div>
              <div className="flex justify-end">
                <Button type="submit" size="sm" disabled={creatingCat} className="h-8 text-xs">
                  {creatingCat && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                  Add Category
                </Button>
              </div>
            </form>
          )}
        </section>
      </div>

      {/* Employee Branch Access Management (unrestricted admin/owner only) */}
      {isUnrestrictedAdmin && branches.length > 0 && (
        <section className="space-y-4 rounded-xl border border-border bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Users className="h-4 w-4 text-primary" />
              Branch Member Access
            </h2>
            <select
              aria-label="Select branch for member access"
              value={selectedBranchForMembers}
              onChange={(e) => setSelectedBranchForMembers(e.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </div>

          <form onSubmit={handleGrantMember} className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select team member to grant branch access"
              value={grantUserId}
              onChange={(e) => setGrantUserId(e.target.value)}
              className="h-8 min-w-[220px] rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="">Select team member...</option>
              {accountMembers.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.full_name || m.email || m.user_id} ({m.role})
                </option>
              ))}
            </select>
            <Button
              type="submit"
              size="sm"
              disabled={!grantUserId || granting}
              className="h-8 text-xs"
            >
              Grant Branch Access
            </Button>
          </form>

          {branchMembers.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No explicit member grants assigned to this branch yet. (Owners and
              unrestricted admins already have access to all branches.)
            </p>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border text-xs">
              {branchMembers.map((m) => (
                <div
                  key={m.user_id}
                  className="flex items-center justify-between gap-2 px-3 py-2"
                >
                  <div>
                    <p className="font-medium text-foreground">
                      {m.full_name ?? m.email ?? m.user_id}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Role: {m.account_role}
                      {m.branch_scope_restricted ? ' · Restricted Admin' : ''}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-destructive hover:bg-destructive/10"
                    onClick={() => void handleRevokeMember(m.user_id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
