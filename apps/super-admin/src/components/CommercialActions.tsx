import * as React from 'react';
import { formatCurrencyMinor, parseMajorToMinor } from '@nexora/money';
import { formatSriLankaDateTime } from '@nexora/utilities';
import { Alert, Button, Input, Label, Modal } from '@nexora/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminFetch } from '../lib/adminApi';
import { SELECT_CLASS, useOfferings, type BillingPeriod } from './CommercialSection';

const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Request failed');

export interface SubscriptionRow {
  id: string;
  planName: string;
  renewalDate: string;
  status: string;
}

/** Renew, change plan or cancel one subscription (SA-14). */
export function SubscriptionActions({ sub }: { sub: SubscriptionRow }): React.JSX.Element | null {
  const qc = useQueryClient();
  const offerings = useOfferings();
  const [mode, setMode] = React.useState<'renew' | 'change' | 'cancel' | null>(null);
  const [offeringId, setOfferingId] = React.useState('');
  const [period, setPeriod] = React.useState<BillingPeriod>('ANNUAL');
  const [reason, setReason] = React.useState('');

  const run = useMutation({
    mutationFn: async () => {
      const base = `/control-plane/commercial/subscriptions/${sub.id}`;
      const [path, body] =
        mode === 'renew'
          ? ['renew', { expectedRenewalDate: sub.renewalDate }]
          : mode === 'change'
            ? ['change-plan', { offeringId, billingPeriod: period, reason }]
            : ['cancel', { reason }];
      return adminFetch(`${base}/${path as string}`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    onSuccess: async () => {
      setMode(null);
      await Promise.all(
        ['cp-subscriptions', 'cp-contracts', 'cp-invoices', 'cp-overview'].map((key) =>
          qc.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
  if (sub.status === 'CANCELLED') return null;
  const open = (next: 'renew' | 'change' | 'cancel') => {
    run.reset();
    setReason('');
    setMode(next);
  };
  const title = { renew: 'Renew', change: 'Change Plan', cancel: 'Cancel Subscription' };
  const ready =
    mode === 'renew' ||
    (mode === 'change' && offeringId && reason.trim().length >= 3) ||
    (mode === 'cancel' && reason.trim().length >= 5);

  return (
    <>
      <span className="space-x-1 whitespace-nowrap">
        <Button size="sm" variant="outline" onClick={() => open('renew')}>
          Renew
        </Button>
        <Button size="sm" variant="ghost" onClick={() => open('change')}>
          Change Plan
        </Button>
        <Button size="sm" variant="ghost" onClick={() => open('cancel')}>
          Cancel
        </Button>
      </span>
      <Modal
        open={mode !== null}
        title={`${mode ? title[mode] : ''} — ${sub.planName}`}
        onClose={() => setMode(null)}
        footer={
          <Button
            variant={mode === 'cancel' ? 'danger' : 'secondary'}
            disabled={!ready || run.isPending}
            onClick={() => run.mutate()}
          >
            Confirm
          </Button>
        }
      >
        <div className="space-y-3 text-left text-xs">
          {run.isError ? <Alert tone="danger">{errorText(run.error)}</Alert> : null}
          {mode === 'renew' ? (
            <p>This extends one billing period and issues its invoice at the contracted fee.</p>
          ) : null}
          {mode === 'cancel' ? (
            <p>The client&apos;s data is kept. A cancelled subscription needs a new quotation.</p>
          ) : null}
          {mode === 'change' ? (
            <>
              <p>Limits and modules change now. The new fee starts at the next renewal.</p>
              <div>
                <Label htmlFor="change-plan" required>
                  New plan
                </Label>
                <select
                  id="change-plan"
                  className={SELECT_CLASS}
                  value={offeringId}
                  onChange={(e) => setOfferingId(e.target.value)}
                >
                  <option value="">Select…</option>
                  {(offerings.data ?? [])
                    .filter((o) => o.kind === 'PLAN' && o.isActive)
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.productEdition?.name} — {o.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <Label htmlFor="change-period">Billing period</Label>
                <select
                  id="change-period"
                  className={SELECT_CLASS}
                  value={period}
                  onChange={(e) => setPeriod(e.target.value as BillingPeriod)}
                >
                  <option value="ANNUAL">Annual</option>
                  <option value="MONTHLY">Monthly</option>
                </select>
              </div>
            </>
          ) : null}
          {mode === 'change' || mode === 'cancel' ? (
            <div>
              <Label htmlFor="sub-reason" required>
                Reason
              </Label>
              <Input id="sub-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
          ) : null}
        </div>
      </Modal>
    </>
  );
}

export function LifecycleSweepButton(): React.JSX.Element {
  const qc = useQueryClient();
  const sweep = useMutation({
    mutationFn: () =>
      adminFetch<{ subscriptionsChanged: number; invoicesOverdue: number }>(
        '/control-plane/commercial/subscriptions/lifecycle-sweep',
        { method: 'POST' },
      ),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['cp-subscriptions'] });
      await qc.invalidateQueries({ queryKey: ['cp-invoices'] });
    },
  });
  return (
    <span className="flex items-center gap-2 text-xs">
      {sweep.data
        ? `${sweep.data.subscriptionsChanged} subscriptions updated, ${sweep.data.invoicesOverdue} invoices overdue`
        : null}
      {sweep.isError ? <span className="text-red-800">{errorText(sweep.error)}</span> : null}
      <Button size="sm" variant="outline" disabled={sweep.isPending} onClick={() => sweep.mutate()}>
        Update Due Statuses
      </Button>
    </span>
  );
}

/** Credit part or all of an invoice's open balance (SA-15). */
export function CreditInvoiceButton({
  invoiceId,
  outstandingMinor,
}: {
  invoiceId: string;
  outstandingMinor: number;
}): React.JSX.Element {
  const qc = useQueryClient();
  const [requestKey, setRequestKey] = React.useState<string | null>(null);
  const [amount, setAmount] = React.useState('');
  const [reason, setReason] = React.useState('');
  const credit = useMutation({
    mutationFn: async () =>
      adminFetch(`/control-plane/commercial/invoices/${invoiceId}/credits`, {
        method: 'POST',
        body: JSON.stringify({
          amountMinor: parseMajorToMinor(amount),
          reason,
          idempotencyKey: requestKey,
        }),
      }),
    onSuccess: async () => {
      setRequestKey(null);
      await qc.invalidateQueries({ queryKey: ['cp-invoices'] });
      await qc.invalidateQueries({ queryKey: ['cp-overview'] });
    },
  });
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          credit.reset();
          setAmount('');
          setReason('');
          setRequestKey(`credit-${crypto.randomUUID()}`);
        }}
      >
        Credit
      </Button>
      <Modal
        open={requestKey !== null}
        title="Issue Credit Note"
        onClose={() => setRequestKey(null)}
        footer={
          <Button
            variant="secondary"
            disabled={credit.isPending || !amount || reason.trim().length < 5}
            onClick={() => credit.mutate()}
          >
            Issue Credit
          </Button>
        }
      >
        <div className="space-y-3 text-left text-xs">
          {credit.isError ? <Alert tone="danger">{errorText(credit.error)}</Alert> : null}
          <p>Open balance: {formatCurrencyMinor(outstandingMinor, 'LKR')}</p>
          <div>
            <Label htmlFor="credit-amount" required>
              Amount (LKR)
            </Label>
            <Input id="credit-amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="credit-reason" required>
              Reason
            </Label>
            <Input id="credit-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        </div>
      </Modal>
    </>
  );
}

export interface LeadRow {
  id: string;
  businessName: string;
  status: string;
  assignedToId?: string | null;
  followUpAt?: string | null;
}

/** Assignment, follow-up date and contact history for one lead (SA-11). */
export function LeadFollowUpButton({ lead }: { lead: LeadRow }): React.JSX.Element {
  const qc = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [assignee, setAssignee] = React.useState('');
  const [followUp, setFollowUp] = React.useState('');
  const [status, setStatus] = React.useState(lead.status);
  const [type, setType] = React.useState('CALL');
  const [note, setNote] = React.useState('');
  const admins = useQuery({
    queryKey: ['cp-admins'],
    queryFn: () =>
      adminFetch<Array<{ id: string; fullName: string; isActive: boolean }>>(
        '/control-plane/admins',
      ),
    enabled: open,
  });
  const history = useQuery({
    queryKey: ['cp-lead-activities', lead.id],
    queryFn: () =>
      adminFetch<Array<{ id: string; type: string; note: string; createdAt: string }>>(
        `/control-plane/commercial/leads/${lead.id}/activities`,
      ),
    enabled: open,
  });
  const save = useMutation({
    mutationFn: async () =>
      adminFetch(`/control-plane/commercial/leads/${lead.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          assignedToId: assignee || null,
          followUpAt: followUp ? new Date(`${followUp}T09:00:00+05:30`).toISOString() : null,
        }),
      }),
    onSuccess: async () => {
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ['cp-leads'] });
    },
  });
  const addNote = useMutation({
    mutationFn: () =>
      adminFetch(`/control-plane/commercial/leads/${lead.id}/activities`, {
        method: 'POST',
        body: JSON.stringify({ type, note }),
      }),
    onSuccess: async () => {
      setNote('');
      if (status === 'NEW' && type !== 'NOTE') setStatus('CONTACTED');
      await qc.invalidateQueries({ queryKey: ['cp-lead-activities', lead.id] });
      await qc.invalidateQueries({ queryKey: ['cp-leads'] });
    },
  });
  const error = save.error ?? addNote.error;

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setAssignee(lead.assignedToId ?? '');
          setFollowUp(
            lead.followUpAt
              ? new Date(lead.followUpAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' })
              : '',
          );
          setStatus(lead.status);
          setOpen(true);
        }}
      >
        Follow Up
      </Button>
      <Modal
        open={open}
        title={`Lead — ${lead.businessName}`}
        onClose={() => setOpen(false)}
        footer={
          <Button variant="secondary" disabled={save.isPending} onClick={() => save.mutate()}>
            Save Lead
          </Button>
        }
      >
        <div className="space-y-3 text-left text-xs">
          {error ? <Alert tone="danger">{errorText(error)}</Alert> : null}
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label htmlFor="lead-status">Status</Label>
              <select
                id="lead-status"
                className={SELECT_CLASS}
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                {['NEW', 'CONTACTED', 'TRIAL_PROVISIONED', 'CONVERTED', 'CLOSED'].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="lead-assignee">Assigned to</Label>
              <select
                id="lead-assignee"
                className={SELECT_CLASS}
                value={assignee}
                onChange={(e) => setAssignee(e.target.value)}
              >
                <option value="">Unassigned</option>
                {(admins.data ?? [])
                  .filter((a) => a.isActive)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.fullName}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <Label htmlFor="lead-date">Follow up on</Label>
              <Input
                id="lead-date"
                type="date"
                value={followUp}
                onChange={(e) => setFollowUp(e.target.value)}
              />
            </div>
          </div>
          <div className="grid grid-cols-[7rem_1fr_auto] gap-2">
            <select
              aria-label="Contact type"
              className={SELECT_CLASS}
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              {['CALL', 'EMAIL', 'MEETING', 'NOTE'].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <Input
              aria-label="Contact note"
              placeholder="What was discussed?"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <Button
              variant="outline"
              disabled={note.trim().length < 3 || addNote.isPending}
              onClick={() => addNote.mutate()}
            >
              Add
            </Button>
          </div>
          <ul className="divide-y">
            {(history.data ?? []).map((a) => (
              <li key={a.id} className="py-1.5">
                <span className="font-semibold">{a.type}</span>{' '}
                <span className="text-slate-500">{formatSriLankaDateTime(a.createdAt)}</span>
                <div>{a.note}</div>
              </li>
            ))}
          </ul>
        </div>
      </Modal>
    </>
  );
}
