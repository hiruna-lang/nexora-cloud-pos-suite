import * as React from 'react';
import { formatCurrencyMinor, formatMinorToDecimal, parseMajorToMinor } from '@nexora/money';
import { formatSriLankaDate } from '@nexora/utilities';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DataTable,
  Input,
  Label,
  Modal,
} from '@nexora/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminFetch } from '../lib/adminApi';
import { CreditInvoiceButton, LifecycleSweepButton, SubscriptionActions } from './CommercialActions';

interface ClientSummary {
  id: string;
  referenceCode: string;
  businessName: string;
}

export function SubscriptionsAndContractsSection(): React.JSX.Element {
  const qc = useQueryClient();
  const [subModal, setSubModal] = React.useState(false);
  const [contractModal, setContractModal] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );
  const [subForm, setSubForm] = React.useState({
    clientId: '',
    planName: 'Commercial Annual Hosting & Maintenance',
    setupMajor: '0.00',
    hostingMajor: '60000.00',
    maintMajor: '30000.00',
    renewalDays: '365',
  });
  const [conForm, setConForm] = React.useState({
    clientId: '',
    contractRef: '',
    documentUrl: '',
    termsSummary: '',
  });

  const clientsQuery = useQuery({
    queryKey: ['cp-clients-dropdown'],
    queryFn: () => adminFetch<{ items: ClientSummary[] }>('/control-plane/clients?pageSize=100'),
  });
  const subsQuery = useQuery({
    queryKey: ['cp-subscriptions'],
    queryFn: () =>
      adminFetch<
        Array<{
          id: string;
          planName: string;
          setupFeeMinor: number;
          annualHostingMinor: number;
          annualMaintMinor: number;
          recurringFeeMinor: number | null;
          billingPeriod: 'MONTHLY' | 'ANNUAL';
          renewalDate: string;
          gracePeriodDays: number;
          status: string;
          client: { referenceCode: string; businessName: string };
        }>
      >('/control-plane/subscriptions'),
  });
  const contractsQuery = useQuery({
    queryKey: ['cp-contracts'],
    queryFn: () =>
      adminFetch<
        Array<{
          id: string;
          contractRef: string;
          version: number;
          status: string;
          effectiveFrom: string;
          documentUrl?: string | null;
          termsSummary?: string | null;
          client: { referenceCode: string; businessName: string };
        }>
      >('/control-plane/contracts'),
  });

  const createSubMutation = useMutation({
    mutationFn: () => {
      const now = new Date();
      const days = Math.max(30, Number(subForm.renewalDays) || 365);
      const end = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
      return adminFetch('/control-plane/subscriptions', {
        method: 'POST',
        body: JSON.stringify({
          clientId: subForm.clientId || clientsQuery.data?.items[0]?.id,
          planName: subForm.planName.trim(),
          setupFeeMinor: parseMajorToMinor(subForm.setupMajor),
          annualHostingMinor: parseMajorToMinor(subForm.hostingMajor),
          annualMaintMinor: parseMajorToMinor(subForm.maintMajor),
          startDate: now.toISOString(),
          expiryDate: end.toISOString(),
          renewalDate: end.toISOString(),
        }),
      });
    },
    onSuccess: async () => {
      setSubModal(false);
      setFeedback({ tone: 'success', text: 'Subscription & annual renewal schedule recorded.' });
      await qc.invalidateQueries({ queryKey: ['cp-subscriptions'] });
      await qc.invalidateQueries({ queryKey: ['cp-overview'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const createContractMutation = useMutation({
    mutationFn: () =>
      adminFetch('/control-plane/contracts', {
        method: 'POST',
        body: JSON.stringify({
          clientId: conForm.clientId || clientsQuery.data?.items[0]?.id,
          contractRef: conForm.contractRef.trim(),
          documentUrl: conForm.documentUrl.trim() || undefined,
          effectiveFrom: new Date().toISOString(),
          termsSummary: conForm.termsSummary.trim() || undefined,
        }),
      }),
    onSuccess: async () => {
      setContractModal(false);
      setConForm({ clientId: '', contractRef: '', documentUrl: '', termsSummary: '' });
      setFeedback({ tone: 'success', text: 'Commercial agreement registered.' });
      await qc.invalidateQueries({ queryKey: ['cp-contracts'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-base font-bold text-slate-900">Subscriptions, Annual Renewals & Contracts</h1>
        <div className="flex items-center gap-2">
          <LifecycleSweepButton />
          <Button size="sm" variant="outline" onClick={() => setContractModal(true)}>
            + Register Contract
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setSubModal(true)}>
            + New Subscription
          </Button>
        </div>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}
      <Alert tone="info">
        Contract Continuity Policy: Expired subscriptions transition to RENEWAL_DUE / GRACE_PERIOD
        — client databases are never automatically deleted upon contract expiry.
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle>Active & Upcoming Client Subscriptions</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Client</th>
                <th className="px-3 py-2">Plan</th>
                <th className="px-3 py-2 text-right">Setup</th>
                <th className="px-3 py-2 text-right">Recurring Fee</th>
                <th className="px-3 py-2">Renewal Date</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(subsQuery.data ?? []).map((s) => (
                <tr key={s.id}>
                  <td className="px-3 py-2 font-medium">
                    {s.client.referenceCode} — {s.client.businessName}
                  </td>
                  <td className="px-3 py-2">{s.planName}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCurrencyMinor(s.setupFeeMinor, 'LKR')}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">
                    {formatCurrencyMinor(
                      s.recurringFeeMinor ?? s.annualHostingMinor + s.annualMaintMinor,
                      'LKR',
                    )}{' '}
                    / {s.billingPeriod === 'MONTHLY' ? 'month' : 'year'}
                  </td>
                  <td className="px-3 py-2">{formatSriLankaDate(s.renewalDate)}</td>
                  <td className="px-3 py-2">
                    <Badge tone={s.status === 'ACTIVE' ? 'success' : 'warning'}>{s.status}</Badge>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <SubscriptionActions sub={s} />
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Signed Client Contracts & Attachments</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Contract Ref</th>
                <th className="px-3 py-2">Client</th>
                <th className="px-3 py-2">Version</th>
                <th className="px-3 py-2">Effective</th>
                <th className="px-3 py-2">Summary / Document</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(contractsQuery.data ?? []).map((c) => (
                <tr key={c.id}>
                  <td className="px-3 py-2 font-mono">{c.contractRef}</td>
                  <td className="px-3 py-2 font-medium">{c.client.businessName}</td>
                  <td className="px-3 py-2">
                    v{c.version}{' '}
                    <Badge tone={c.status === 'ACTIVE' ? 'success' : 'neutral'}>{c.status}</Badge>
                  </td>
                  <td className="px-3 py-2">{formatSriLankaDate(c.effectiveFrom)}</td>
                  <td className="px-3 py-2">
                    {c.termsSummary ?? '—'}{' '}
                    {c.documentUrl ? (
                      <a
                        href={c.documentUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-blue-700 underline ml-1"
                      >
                        View Doc
                      </a>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>

      <Modal
        open={subModal}
        title="Add Client Subscription Plan"
        onClose={() => setSubModal(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setSubModal(false)}>Cancel</Button>
            <Button variant="secondary" onClick={() => createSubMutation.mutate()}>Save Subscription</Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <Label required>Client</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={subForm.clientId || clientsQuery.data?.items[0]?.id || ''}
              onChange={(e) => setSubForm((f) => ({ ...f, clientId: e.target.value }))}
            >
              {(clientsQuery.data?.items ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.referenceCode} — {c.businessName}</option>
              ))}
            </select>
          </div>
          <div>
            <Label required>Plan Name</Label>
            <Input value={subForm.planName} onChange={(e) => setSubForm((f) => ({ ...f, planName: e.target.value }))} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label>Setup (LKR)</Label>
              <Input value={subForm.setupMajor} onChange={(e) => setSubForm((f) => ({ ...f, setupMajor: e.target.value }))} />
            </div>
            <div>
              <Label>Annual Hosting</Label>
              <Input value={subForm.hostingMajor} onChange={(e) => setSubForm((f) => ({ ...f, hostingMajor: e.target.value }))} />
            </div>
            <div>
              <Label>Annual Maint.</Label>
              <Input value={subForm.maintMajor} onChange={(e) => setSubForm((f) => ({ ...f, maintMajor: e.target.value }))} />
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={contractModal}
        title="Register Commercial Contract"
        onClose={() => setContractModal(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setContractModal(false)}>Cancel</Button>
            <Button variant="secondary" disabled={!conForm.contractRef.trim()} onClick={() => createContractMutation.mutate()}>Save Contract</Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <Label required>Client</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={conForm.clientId || clientsQuery.data?.items[0]?.id || ''}
              onChange={(e) => setConForm((f) => ({ ...f, clientId: e.target.value }))}
            >
              {(clientsQuery.data?.items ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.referenceCode} — {c.businessName}</option>
              ))}
            </select>
          </div>
          <div>
            <Label required>Contract Reference #</Label>
            <Input placeholder="NX-CON-2026-001" value={conForm.contractRef} onChange={(e) => setConForm((f) => ({ ...f, contractRef: e.target.value }))} />
          </div>
          <div>
            <Label>Signed Document URL (Optional)</Label>
            <Input placeholder="https://docs.nexorapos.lk/contracts/..." value={conForm.documentUrl} onChange={(e) => setConForm((f) => ({ ...f, documentUrl: e.target.value }))} />
          </div>
          <div>
            <Label>Commercial Terms Summary</Label>
            <Input value={conForm.termsSummary} onChange={(e) => setConForm((f) => ({ ...f, termsSummary: e.target.value }))} />
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function NexoraInvoicesSection(): React.JSX.Element {
  const qc = useQueryClient();
  const [invModal, setInvModal] = React.useState(false);
  const [payInv, setPayInv] = React.useState<{
    id: string;
    invoiceNumber: string;
    remainingMinor: number;
    idempotencyKey: string;
  } | null>(null);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [invForm, setInvForm] = React.useState({ clientId: '', description: '', amountMajor: '60000.00', dueDays: '14' });
  const [payForm, setPayForm] = React.useState({ amountMajor: '', method: 'BANK_TRANSFER' as const, referenceNo: '' });

  const clientsQuery = useQuery({
    queryKey: ['cp-clients-dropdown'],
    queryFn: () => adminFetch<{ items: ClientSummary[] }>('/control-plane/clients?pageSize=100'),
  });
  const invoicesQuery = useQuery({
    queryKey: ['cp-invoices'],
    queryFn: () =>
      adminFetch<
        Array<{
          id: string;
          invoiceNumber: string;
          description: string;
          amountMinor: number;
          paidMinor: number;
          creditedMinor: number;
          dueDate: string;
          status: string;
          client: { referenceCode: string; businessName: string };
          payments: Array<{ id: string; amountMinor: number; method: string; referenceNo?: string | null }>;
        }>
      >('/control-plane/invoices'),
  });

  const createInvMutation = useMutation({
    mutationFn: () => {
      const due = new Date(Date.now() + (Number(invForm.dueDays) || 14) * 24 * 60 * 60 * 1000);
      return adminFetch('/control-plane/invoices', {
        method: 'POST',
        body: JSON.stringify({
          clientId: invForm.clientId || clientsQuery.data?.items[0]?.id,
          description: invForm.description.trim(),
          amountMinor: parseMajorToMinor(invForm.amountMajor),
          dueDate: due.toISOString(),
        }),
      });
    },
    onSuccess: async () => {
      setInvModal(false);
      setInvForm((f) => ({ ...f, description: '' }));
      setFeedback({ tone: 'success', text: 'Nexora billing invoice issued.' });
      await qc.invalidateQueries({ queryKey: ['cp-invoices'] });
      await qc.invalidateQueries({ queryKey: ['cp-overview'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const payMutation = useMutation({
    mutationFn: () => {
      if (!payInv) throw new Error('No invoice selected');
      return adminFetch(`/control-plane/invoices/${payInv.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amountMinor: parseMajorToMinor(payForm.amountMajor),
          method: payForm.method,
          referenceNo: payForm.referenceNo.trim() || undefined,
          idempotencyKey: payInv.idempotencyKey,
        }),
      });
    },
    onSuccess: async () => {
      setPayInv(null);
      setPayForm({ amountMajor: '', method: 'BANK_TRANSFER', referenceNo: '' });
      setFeedback({ tone: 'success', text: 'Payment recorded and invoice balance updated.' });
      await qc.invalidateQueries({ queryKey: ['cp-invoices'] });
      await qc.invalidateQueries({ queryKey: ['cp-overview'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-base font-bold text-slate-900">Nexora Invoices & Payment Collections</h1>
        <Button size="sm" variant="secondary" onClick={() => setInvModal(true)}>
          + Issue Nexora Invoice
        </Button>
      </div>
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <DataTable>
        <thead className="bg-slate-50 border-b text-xs text-slate-600">
          <tr>
            <th className="px-3 py-2">Invoice #</th>
            <th className="px-3 py-2">Client</th>
            <th className="px-3 py-2">Description</th>
            <th className="px-3 py-2 text-right">Amount</th>
            <th className="px-3 py-2 text-right">Paid</th>
            <th className="px-3 py-2 text-right">Credited</th>
            <th className="px-3 py-2">Due</th>
            <th className="px-3 py-2">Status</th>
            <th className="px-3 py-2 text-right">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y text-xs">
          {(invoicesQuery.data ?? []).map((inv) => {
            const rem = inv.amountMinor - inv.paidMinor - inv.creditedMinor;
            return (
              <tr key={inv.id}>
                <td className="px-3 py-2 font-mono">{inv.invoiceNumber}</td>
                <td className="px-3 py-2 font-medium">{inv.client.businessName}</td>
                <td className="px-3 py-2">{inv.description}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {formatCurrencyMinor(inv.amountMinor, 'LKR')}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {formatCurrencyMinor(inv.paidMinor, 'LKR')}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {formatCurrencyMinor(inv.creditedMinor, 'LKR')}
                </td>
                <td className="px-3 py-2">{formatSriLankaDate(inv.dueDate)}</td>
                <td className="px-3 py-2">
                  <Badge tone={inv.status === 'PAID' ? 'success' : 'warning'}>{inv.status}</Badge>
                </td>
                <td className="px-3 py-2 text-right">
                  {rem > 0 && inv.status !== 'VOIDED' ? (
                    <span className="space-x-1 whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setPayInv({
                            id: inv.id,
                            invoiceNumber: inv.invoiceNumber,
                            remainingMinor: rem,
                            idempotencyKey: `pay-${crypto.randomUUID()}`,
                          });
                          setPayForm((p) => ({ ...p, amountMajor: formatMinorToDecimal(rem) }));
                        }}
                      >
                        Record Payment
                      </Button>
                      <CreditInvoiceButton invoiceId={inv.id} outstandingMinor={rem} />
                    </span>
                  ) : (
                    'Settled'
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </DataTable>

      <Modal
        open={invModal}
        title="Issue Nexora Client Invoice"
        onClose={() => setInvModal(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setInvModal(false)}>Cancel</Button>
            <Button variant="secondary" disabled={!invForm.description.trim()} onClick={() => createInvMutation.mutate()}>Issue Invoice</Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <Label required>Client</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={invForm.clientId || clientsQuery.data?.items[0]?.id || ''}
              onChange={(e) => setInvForm((f) => ({ ...f, clientId: e.target.value }))}
            >
              {(clientsQuery.data?.items ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.referenceCode} — {c.businessName}</option>
              ))}
            </select>
          </div>
          <div>
            <Label required>Billing Description</Label>
            <Input placeholder="Setup fee & Year-1 Cloud Hosting" value={invForm.description} onChange={(e) => setInvForm((f) => ({ ...f, description: e.target.value }))} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label required>Amount (LKR)</Label>
              <Input value={invForm.amountMajor} onChange={(e) => setInvForm((f) => ({ ...f, amountMajor: e.target.value }))} />
            </div>
            <div>
              <Label>Due In (Days)</Label>
              <Input value={invForm.dueDays} onChange={(e) => setInvForm((f) => ({ ...f, dueDays: e.target.value }))} />
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(payInv)}
        title={`Record Collection — ${payInv?.invoiceNumber ?? ''}`}
        onClose={() => setPayInv(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setPayInv(null)}>Cancel</Button>
            <Button variant="secondary" onClick={() => payMutation.mutate()}>Confirm Payment</Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <Label required>Amount Received (LKR)</Label>
            <Input value={payForm.amountMajor} onChange={(e) => setPayForm((p) => ({ ...p, amountMajor: e.target.value }))} />
          </div>
          <div>
            <Label>Reference # (Bank Slip / Cheque)</Label>
            <Input value={payForm.referenceNo} onChange={(e) => setPayForm((p) => ({ ...p, referenceNo: e.target.value }))} />
          </div>
        </div>
      </Modal>
    </div>
  );
}
