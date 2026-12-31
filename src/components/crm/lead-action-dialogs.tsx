'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import {
  CrmClientError,
  crmFetch,
  LEAD_STAGE_META,
  PRIORITY_META,
} from '@/lib/crm/client';
import type { EligibleAssignee, HydratedLead } from '@/lib/crm/leads-service';
import type {
  ConversionType,
  LeadConversion,
  LeadPriority,
  LeadStatus,
} from '@/lib/crm/types';
import { CONVERSION_TYPES, LEAD_PRIORITIES } from '@/lib/crm/types';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useCrmWorkspace } from './crm-workspace-provider';

function makeKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/* -------------------------------------------------------------------------- */
/* 1. Status Reason Dialog (required when moving to Lost or reopening Lost)    */
/* -------------------------------------------------------------------------- */
export function StatusReasonDialog({
  open,
  onOpenChange,
  leadId,
  fromStatus,
  toStatus,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leadId: string;
  fromStatus: LeadStatus;
  toStatus: LeadStatus;
  onSuccess: (updated: HydratedLead) => void;
}) {
  const isLost = toStatus === 'lost';
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setReason('');
      setError(null);
    }
  }, [open, toStatus]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      setError(
        isLost
          ? 'Please enter why this lead was lost.'
          : 'Please enter why this lost lead is being reopened.',
      );
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const payload = isLost
        ? { status: toStatus, lost_reason: reason.trim(), reason: reason.trim() }
        : { status: toStatus, reason: reason.trim() };
      const updated = await crmFetch<HydratedLead>(
        `/api/crm/leads/${leadId}/status`,
        { method: 'POST', body: JSON.stringify(payload) },
      );
      toast.success(`Status updated to ${LEAD_STAGE_META[toStatus].label}`);
      onOpenChange(false);
      onSuccess(updated);
    } catch (err) {
      const msg =
        err instanceof CrmClientError ? err.message : 'Status update failed';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isLost ? 'Mark Lead as Lost' : 'Reopen Lost Lead'}
          </DialogTitle>
          <DialogDescription>
            Transitioning from{' '}
            <span className="font-medium text-foreground">
              {LEAD_STAGE_META[fromStatus].label}
            </span>{' '}
            to{' '}
            <span className="font-medium text-foreground">
              {LEAD_STAGE_META[toStatus].label}
            </span>{' '}
            requires an audit reason.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          {error && (
            <p className="rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
              {error}
            </p>
          )}
          <div className="space-y-1">
            <Label htmlFor="status-reason-input" className="text-xs">
              {isLost ? 'Lost Reason *' : 'Reopening Reason *'}
            </Label>
            <Textarea
              id="status-reason-input"
              rows={3}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                isLost
                  ? 'e.g. Customer visited dealer / Price not approved / Out of Pune'
                  : 'e.g. Customer called back to confirm slot'
              }
              className="text-xs"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant={isLost ? 'destructive' : 'default'}
              disabled={submitting}
            >
              {submitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Confirm Change
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. Conversion Recording Dialog (atomic revenue + transition to converted)  */
/* -------------------------------------------------------------------------- */
export function ConversionDialog({
  open,
  onOpenChange,
  lead,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lead: HydratedLead;
  onSuccess: () => void;
}) {
  const [conversionType, setConversionType] =
    useState<ConversionType>('invoice_paid');
  const [actualRevenue, setActualRevenue] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [convertedAt, setConvertedAt] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const idemRef = useRef<string>(makeKey('ui-conv'));

  useEffect(() => {
    if (open) {
      idemRef.current = makeKey('ui-conv');
      setConversionType('invoice_paid');
      setActualRevenue(
        lead.estimated_value !== null ? String(lead.estimated_value) : '',
      );
      setCurrency('INR');
      setInvoiceRef('');
      const now = new Date();
      now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
      setConvertedAt(now.toISOString().slice(0, 16));
      setNotes('');
      setError(null);
    }
  }, [open, lead.estimated_value]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const rev = Number(actualRevenue);
    if (!Number.isFinite(rev) || rev < 0) {
      setError('Enter a valid non-negative actual revenue amount.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await crmFetch<LeadConversion>(`/api/crm/leads/${lead.id}/convert`, {
        method: 'POST',
        headers: { 'Idempotency-Key': idemRef.current },
        body: JSON.stringify({
          conversion_type: conversionType,
          actual_revenue: rev,
          currency: currency.trim().toUpperCase() || 'INR',
          invoice_reference: invoiceRef.trim() || undefined,
          converted_at: convertedAt
            ? new Date(convertedAt).toISOString()
            : undefined,
          notes: notes.trim() || undefined,
        }),
      });
      toast.success('Lead converted and actual revenue recorded');
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      const msg =
        err instanceof CrmClientError
          ? err.message
          : 'Failed to record conversion';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Record Lead Conversion & Revenue</DialogTitle>
          <DialogDescription>
            Transitions this enquiry to <strong>Converted</strong> and records
            actual revenue separately from estimated quote values. Invoice
            references are manually verified entries (no external accounting sync).
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          {error && (
            <p className="rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
              {error}
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="conv-type" className="text-xs">
                Conversion Type *
              </Label>
              <select
                id="conv-type"
                value={conversionType}
                onChange={(e) =>
                  setConversionType(e.target.value as ConversionType)
                }
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                {CONVERSION_TYPES.map((ct) => (
                  <option key={ct} value={ct}>
                    {ct === 'invoice_paid'
                      ? 'Invoice Paid'
                      : ct === 'service_completed'
                        ? 'Service Completed'
                        : 'Other'}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="conv-currency" className="text-xs">
                Currency
              </Label>
              <Input
                id="conv-currency"
                maxLength={3}
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                className="h-8 text-xs uppercase"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="conv-revenue" className="text-xs">
                Verified Actual Revenue *
              </Label>
              <Input
                id="conv-revenue"
                type="number"
                required
                min={0}
                step="0.01"
                value={actualRevenue}
                onChange={(e) => setActualRevenue(e.target.value)}
                placeholder="18500"
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="conv-invoice" className="text-xs">
                Invoice Reference
              </Label>
              <Input
                id="conv-invoice"
                value={invoiceRef}
                onChange={(e) => setInvoiceRef(e.target.value)}
                placeholder="INV-2026-0042"
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="conv-date" className="text-xs">
              Conversion Date & Time
            </Label>
            <Input
              id="conv-date"
              type="datetime-local"
              value={convertedAt}
              onChange={(e) => setConvertedAt(e.target.value)}
              className="h-8 text-xs"
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="conv-notes" className="text-xs">
              Notes
            </Label>
            <Textarea
              id="conv-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Payment mode / final job notes"
              className="text-xs"
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Record Conversion
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. Conversion Revenue Adjustment Dialog (Admin / Owner only)               */
/* -------------------------------------------------------------------------- */
export function ConversionAdjustmentDialog({
  open,
  onOpenChange,
  leadId,
  parentConversionId,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leadId: string;
  parentConversionId: string;
  onSuccess: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const idemRef = useRef<string>(makeKey('ui-adj'));

  useEffect(() => {
    if (open) {
      idemRef.current = makeKey('ui-adj');
      setAmount('');
      setNotes('');
      setError(null);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!Number.isFinite(num) || num === 0) {
      setError('Adjustment amount must be non-zero (positive or negative).');
      return;
    }
    if (!notes.trim()) {
      setError('Audit notes explaining this revenue adjustment are required.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await crmFetch<LeadConversion>(
        `/api/crm/leads/${leadId}/conversion-adjustments`,
        {
          method: 'POST',
          headers: { 'Idempotency-Key': idemRef.current },
          body: JSON.stringify({
            parent_conversion_id: parentConversionId,
            adjustment_amount: num,
            notes: notes.trim(),
          }),
        },
      );
      toast.success('Conversion adjustment recorded');
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      const msg =
        err instanceof CrmClientError
          ? err.message
          : 'Failed to record adjustment';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Record Revenue Adjustment</DialogTitle>
          <DialogDescription>
            Creates a separate audited adjustment entry linked to the primary
            conversion (use negative values for discounts/refunds).
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          {error && (
            <p className="rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
              {error}
            </p>
          )}
          <div className="space-y-1">
            <Label htmlFor="adj-amount" className="text-xs">
              Adjustment Amount (INR) *
            </Label>
            <Input
              id="adj-amount"
              type="number"
              required
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="-500 or +1200"
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="adj-notes" className="text-xs">
              Audit Reason *
            </Label>
            <Textarea
              id="adj-notes"
              rows={2}
              required
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Goodwill discount applied on final bill"
              className="text-xs"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Save Adjustment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. Branch Transfer Dialog                                                  */
/* -------------------------------------------------------------------------- */
export function TransferBranchDialog({
  open,
  onOpenChange,
  lead,
  onTransferred,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lead: HydratedLead;
  onTransferred: (targetBranchId: string) => void;
}) {
  const { branches } = useCrmWorkspace();
  const [targetBranchId, setTargetBranchId] = useState('');
  const [newAssigneeId, setNewAssigneeId] = useState('');
  const [reason, setReason] = useState('');
  const [targetAssignees, setTargetAssignees] = useState<EligibleAssignee[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const availableTargets = branches.filter((b) => b.id !== lead.branch_id);

  useEffect(() => {
    if (open) {
      setTargetBranchId(availableTargets[0]?.id ?? '');
      setNewAssigneeId('');
      setReason('');
      setError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, lead.id]);

  useEffect(() => {
    if (!open || !targetBranchId) {
      setTargetAssignees([]);
      return;
    }
    let active = true;
    crmFetch<{ items: EligibleAssignee[] }>(
      `/api/crm/assignees?branch_id=${encodeURIComponent(targetBranchId)}`,
    )
      .then((res) => {
        if (active) setTargetAssignees(res.items ?? []);
      })
      .catch(() => {
        if (active) setTargetAssignees([]);
      });
    return () => {
      active = false;
    };
  }, [open, targetBranchId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetBranchId) {
      setError('Select a target branch.');
      return;
    }
    if (!reason.trim()) {
      setError('Transfer reason is required.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await crmFetch<HydratedLead>(`/api/crm/leads/${lead.id}/transfer`, {
        method: 'POST',
        body: JSON.stringify({
          target_branch_id: targetBranchId,
          reason: reason.trim(),
          new_assignee_user_id: newAssigneeId || null,
        }),
      });
      toast.success('Lead transferred atomically across branches');
      onOpenChange(false);
      onTransferred(targetBranchId);
    } catch (err) {
      const msg =
        err instanceof CrmClientError ? err.message : 'Branch transfer failed';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Transfer Lead to Another Branch</DialogTitle>
          <DialogDescription>
            Moves the enquiry along with pending follow-up tasks and open
            appointments to the target branch.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          {error && (
            <p className="rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
              {error}
            </p>
          )}
          <div className="space-y-1">
            <Label htmlFor="transfer-branch" className="text-xs">
              Target Branch *
            </Label>
            <select
              id="transfer-branch"
              value={targetBranchId}
              onChange={(e) => setTargetBranchId(e.target.value)}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              {availableTargets.length === 0 && (
                <option value="">No other authorized branches</option>
              )}
              {availableTargets.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="transfer-assignee" className="text-xs">
              Reassign Service Advisor (Optional)
            </Label>
            <select
              id="transfer-assignee"
              value={newAssigneeId}
              onChange={(e) => setNewAssigneeId(e.target.value)}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="">Keep eligible assignee or unassign</option>
              {targetAssignees.map((emp) => (
                <option key={emp.user_id} value={emp.user_id}>
                  {emp.full_name ?? 'Team Member'} ({emp.account_role})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="transfer-reason" className="text-xs">
              Transfer Reason *
            </Label>
            <Textarea
              id="transfer-reason"
              rows={2}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Customer requested closer workshop branch"
              className="text-xs"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submitting || availableTargets.length === 0}
            >
              {submitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Confirm Transfer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. Edit Lead Dialog (excludes immutable contact_id, status, branch_id)     */
/* -------------------------------------------------------------------------- */
export function EditLeadDialog({
  open,
  onOpenChange,
  lead,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lead: HydratedLead;
  onSuccess: (updated: HydratedLead) => void;
}) {
  const { serviceCategories } = useCrmWorkspace();
  const [title, setTitle] = useState(lead.title);
  const [requestedService, setRequestedService] = useState(
    lead.requested_service ?? '',
  );
  const [complaint, setComplaint] = useState(lead.customer_complaint ?? '');
  const [description, setDescription] = useState(lead.description ?? '');
  const [serviceCategoryId, setServiceCategoryId] = useState(
    lead.service_category_id ?? '',
  );
  const [priority, setPriority] = useState<LeadPriority>(lead.priority);
  const [leadScore, setLeadScore] = useState(String(lead.lead_score));
  const [estimatedValue, setEstimatedValue] = useState(
    lead.estimated_value !== null ? String(lead.estimated_value) : '',
  );
  const [pickupDrop, setPickupDrop] = useState(lead.pickup_drop_requested);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setTitle(lead.title);
      setRequestedService(lead.requested_service ?? '');
      setComplaint(lead.customer_complaint ?? '');
      setDescription(lead.description ?? '');
      setServiceCategoryId(lead.service_category_id ?? '');
      setPriority(lead.priority);
      setLeadScore(String(lead.lead_score));
      setEstimatedValue(
        lead.estimated_value !== null ? String(lead.estimated_value) : '',
      );
      setPickupDrop(lead.pickup_drop_requested);
      setError(null);
    }
  }, [open, lead]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Lead title cannot be empty.');
      return;
    }
    const scoreNum = Number(leadScore);
    if (!Number.isInteger(scoreNum) || scoreNum < 0 || scoreNum > 100) {
      setError('Lead score must be an integer between 0 and 100.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const updated = await crmFetch<HydratedLead>(`/api/crm/leads/${lead.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: title.trim(),
          requested_service: requestedService.trim() || null,
          customer_complaint: complaint.trim() || null,
          description: description.trim() || null,
          service_category_id: serviceCategoryId || null,
          priority,
          lead_score: scoreNum,
          estimated_value: estimatedValue.trim()
            ? Number(estimatedValue)
            : null,
          pickup_drop_requested: pickupDrop,
        }),
      });
      toast.success('Lead updated');
      onOpenChange(false);
      onSuccess(updated);
    } catch (err) {
      const msg =
        err instanceof CrmClientError ? err.message : 'Failed to update lead';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit Enquiry Details</DialogTitle>
          <DialogDescription>
            Updates enquiry requirements and quotation estimate. Use Status or
            Transfer actions to change pipeline stage or branch.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          {error && (
            <p className="rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
              {error}
            </p>
          )}
          <div className="space-y-1">
            <Label htmlFor="edit-lead-title" className="text-xs">
              Title *
            </Label>
            <Input
              id="edit-lead-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="h-8 text-xs"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="edit-lead-cat" className="text-xs">
                Service Category
              </Label>
              <select
                id="edit-lead-cat"
                value={serviceCategoryId}
                onChange={(e) => setServiceCategoryId(e.target.value)}
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="">General</option>
                {serviceCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-lead-req" className="text-xs">
                Requested Service
              </Label>
              <Input
                id="edit-lead-req"
                value={requestedService}
                onChange={(e) => setRequestedService(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-lead-prio" className="text-xs">
                Priority
              </Label>
              <select
                id="edit-lead-prio"
                value={priority}
                onChange={(e) => setPriority(e.target.value as LeadPriority)}
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                {LEAD_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_META[p].label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="edit-lead-score" className="text-xs">
                  Score (0-100)
                </Label>
                <Input
                  id="edit-lead-score"
                  type="number"
                  min={0}
                  max={100}
                  value={leadScore}
                  onChange={(e) => setLeadScore(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="edit-lead-est" className="text-xs">
                  Est. Value (INR)
                </Label>
                <Input
                  id="edit-lead-est"
                  type="number"
                  min={0}
                  step="0.01"
                  value={estimatedValue}
                  onChange={(e) => setEstimatedValue(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="edit-lead-complaint" className="text-xs">
              Customer Complaint
            </Label>
            <Textarea
              id="edit-lead-complaint"
              rows={2}
              value={complaint}
              onChange={(e) => setComplaint(e.target.value)}
              className="text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="edit-lead-desc" className="text-xs">
              Additional Description
            </Label>
            <Textarea
              id="edit-lead-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="text-xs"
            />
          </div>
          <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
            <Label htmlFor="edit-lead-pickup" className="text-xs font-medium">
              Pickup & Drop Requested
            </Label>
            <Switch
              id="edit-lead-pickup"
              checked={pickupDrop}
              onCheckedChange={setPickupDrop}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Save Changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
