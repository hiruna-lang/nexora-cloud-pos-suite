import * as React from 'react';
import { ALL_PRODUCT_EDITIONS } from '@nexora/configuration';
import { formatCurrencyMinor, parseMajorToMinor } from '@nexora/money';
import type { ProductEditionCode } from '@nexora/types';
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
  EmptyState,
  Input,
  Label,
  Modal,
} from '@nexora/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminFetch, API_BASE } from '../lib/adminApi';

export type BillingPeriod = 'MONTHLY' | 'ANNUAL';

export interface Offering {
  id: string;
  code: string;
  kind: 'PLAN' | 'ADD_ON';
  name: string;
  description: string;
  productEditionId: string | null;
  isPublic: boolean;
  isActive: boolean;
  branchLimit: number | null;
  terminalLimit: number | null;
  userLimit: number | null;
  productEdition: { code: string; name: string; readinessStatus: string } | null;
  priceVersions: Array<{
    id: string;
    version: number;
    billingPeriod: BillingPeriod;
    setupFeeMinor: number;
    recurringFeeMinor: number;
    effectiveFrom: string;
  }>;
}

interface Quotation {
  id: string;
  quoteNumber: string;
  revision: number;
  clientId: string | null;
  leadId: string | null;
  customerName: string;
  billingPeriod: BillingPeriod;
  totalMinor: number;
  recurringMinor: number;
  status: 'DRAFT' | 'APPROVED' | 'ACCEPTED' | 'REJECTED' | 'SUPERSEDED';
  validUntil: string;
  productEdition: { code: string; name: string };
  contract: { contractRef: string } | null;
}

type Feedback = { tone: 'success' | 'danger'; text: string } | null;

const lkr = (minor: number) => formatCurrencyMinor(minor, 'LKR');
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Request failed');
export const SELECT_CLASS =
  'h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-600';
const HEAD_CLASS = 'bg-slate-50 border-b text-xs text-slate-600';

export function useOfferings() {
  return useQuery({
    queryKey: ['cp-offerings'],
    queryFn: () => adminFetch<Offering[]>('/control-plane/commercial/offerings'),
  });
}

function currentPrice(o: Offering, period: BillingPeriod) {
  const now = Date.now();
  return o.priceVersions
    .filter((p) => p.billingPeriod === period && new Date(p.effectiveFrom).getTime() <= now)
    .sort(
      (a, b) =>
        new Date(b.effectiveFrom).getTime() - new Date(a.effectiveFrom).getTime() ||
        b.version - a.version,
    )[0];
}

function limitsText(o: Offering): string {
  const parts = [
    o.branchLimit ? `${o.branchLimit} branches` : null,
    o.terminalLimit ? `${o.terminalLimit} terminals` : null,
    o.userLimit ? `${o.userLimit} users` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'No limit set';
}

export function PlansSection(): React.JSX.Element {
  const qc = useQueryClient();
  const offerings = useOfferings();
  const [feedback, setFeedback] = React.useState<Feedback>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [priceFor, setPriceFor] = React.useState<Offering | null>(null);
  const [form, setForm] = React.useState({
    code: '',
    kind: 'PLAN' as Offering['kind'],
    name: '',
    description: '',
    edition: 'retail' as ProductEditionCode | '',
    branches: '1',
    terminals: '2',
    users: '10',
  });
  const [price, setPrice] = React.useState({
    period: 'ANNUAL' as BillingPeriod,
    setup: '0.00',
    recurring: '',
  });

  const done = async (text: string) => {
    setFeedback({ tone: 'success', text });
    await qc.invalidateQueries({ queryKey: ['cp-offerings'] });
  };
  const fail = (e: unknown) => setFeedback({ tone: 'danger', text: errorText(e) });
  const priceBody = () => ({
    billingPeriod: price.period,
    setupFeeMinor: parseMajorToMinor(price.setup || '0'),
    recurringFeeMinor: parseMajorToMinor(price.recurring),
  });
  const optionalLimit = (v: string) => (v.trim() ? Number(v) : undefined);

  const create = useMutation({
    mutationFn: async () =>
      adminFetch('/control-plane/commercial/offerings', {
        method: 'POST',
        body: JSON.stringify({
          code: form.code,
          kind: form.kind,
          name: form.name,
          description: form.description,
          productEditionCode: form.edition || undefined,
          branchLimit: optionalLimit(form.branches),
          terminalLimit: optionalLimit(form.terminals),
          userLimit: optionalLimit(form.users),
          prices: [priceBody()],
        }),
      }),
    onSuccess: async () => {
      setCreateOpen(false);
      await done('Offering created with its first price version.');
    },
    onError: fail,
  });
  const addPrice = useMutation({
    mutationFn: async () =>
      adminFetch(`/control-plane/commercial/offerings/${priceFor!.id}/prices`, {
        method: 'POST',
        body: JSON.stringify(priceBody()),
      }),
    onSuccess: async () => {
      setPriceFor(null);
      await done('New price version added. Existing quotations keep their price.');
    },
    onError: fail,
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; isPublic?: boolean; isActive?: boolean }) =>
      adminFetch(`/control-plane/commercial/offerings/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    onSuccess: () => done('Offering updated.'),
    onError: fail,
  });

  const priceFields = (
    <div className="grid grid-cols-3 gap-2">
      <div>
        <Label htmlFor="price-period">Billing period</Label>
        <select
          id="price-period"
          className={SELECT_CLASS}
          value={price.period}
          onChange={(e) => setPrice((p) => ({ ...p, period: e.target.value as BillingPeriod }))}
        >
          <option value="ANNUAL">Annual</option>
          <option value="MONTHLY">Monthly</option>
        </select>
      </div>
      <div>
        <Label htmlFor="price-setup">Setup (LKR)</Label>
        <Input
          id="price-setup"
          value={price.setup}
          onChange={(e) => setPrice((p) => ({ ...p, setup: e.target.value }))}
        />
      </div>
      <div>
        <Label htmlFor="price-recurring" required>
          Recurring (LKR)
        </Label>
        <Input
          id="price-recurring"
          value={price.recurring}
          onChange={(e) => setPrice((p) => ({ ...p, recurring: e.target.value }))}
        />
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-base font-bold text-slate-900">Plans, Add-ons & Price Versions</h1>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            setPrice({ period: 'ANNUAL', setup: '0.00', recurring: '' });
            setCreateOpen(true);
          }}
        >
          + New Offering
        </Button>
      </div>
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}
      {offerings.isError ? <Alert tone="danger">{errorText(offerings.error)}</Alert> : null}
      {offerings.isLoading ? <p className="text-xs text-slate-500">Loading offerings…</p> : null}
      {offerings.data?.length === 0 ? (
        <EmptyState
          title="No plans yet"
          description="Create a plan with an approved price to start quoting clients."
        />
      ) : null}
      {offerings.data && offerings.data.length > 0 ? (
        <DataTable>
          <thead className={HEAD_CLASS}>
            <tr>
              <th className="px-3 py-2">Code</th>
              <th className="px-3 py-2">Offering</th>
              <th className="px-3 py-2">Edition</th>
              <th className="px-3 py-2">Limits</th>
              <th className="px-3 py-2 text-right">Annual</th>
              <th className="px-3 py-2 text-right">Monthly</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y text-xs">
            {offerings.data.map((o) => {
              const annual = currentPrice(o, 'ANNUAL');
              const monthly = currentPrice(o, 'MONTHLY');
              return (
                <tr key={o.id}>
                  <td className="px-3 py-2 font-mono">{o.code}</td>
                  <td className="px-3 py-2">
                    <div className="font-medium">{o.name}</div>
                    <div className="text-slate-500">{o.kind === 'PLAN' ? 'Plan' : 'Add-on'}</div>
                  </td>
                  <td className="px-3 py-2">{o.productEdition?.name ?? 'All editions'}</td>
                  <td className="px-3 py-2">{limitsText(o)}</td>
                  {[annual, monthly].map((p, i) => (
                    <td key={i} className="px-3 py-2 text-right tabular-nums">
                      {p ? `${lkr(p.recurringFeeMinor)} (v${p.version})` : '—'}
                    </td>
                  ))}
                  <td className="px-3 py-2 space-x-1">
                    <Badge tone={o.isActive ? 'success' : 'neutral'}>
                      {o.isActive ? 'Active' : 'Inactive'}
                    </Badge>
                    {o.isPublic ? <Badge tone="info">Public</Badge> : null}
                  </td>
                  <td className="px-3 py-2 text-right space-x-1 whitespace-nowrap">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setPrice({ period: 'ANNUAL', setup: '0.00', recurring: '' });
                        setPriceFor(o);
                      }}
                    >
                      New Price
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => update.mutate({ id: o.id, isPublic: !o.isPublic })}
                    >
                      {o.isPublic ? 'Unpublish' : 'Publish'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => update.mutate({ id: o.id, isActive: !o.isActive })}
                    >
                      {o.isActive ? 'Deactivate' : 'Activate'}
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </DataTable>
      ) : null}

      <Modal
        open={createOpen}
        title="New Plan or Add-on"
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={create.isPending || !form.code || !form.name || !price.recurring}
              onClick={() => create.mutate()}
            >
              Create Offering
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          {feedback?.tone === 'danger' ? <Alert tone="danger">{feedback.text}</Alert> : null}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="offer-kind">Type</Label>
              <select
                id="offer-kind"
                className={SELECT_CLASS}
                value={form.kind}
                onChange={(e) => {
                  const kind = e.target.value as Offering['kind'];
                  setForm((f) => ({
                    ...f,
                    kind,
                    ...(kind === 'PLAN'
                      ? { edition: f.edition || 'retail' }
                      : { edition: '', branches: '', terminals: '', users: '' }),
                  }));
                }}
              >
                <option value="PLAN">Plan</option>
                <option value="ADD_ON">Add-on</option>
              </select>
            </div>
            <div>
              <Label htmlFor="offer-edition">Product edition</Label>
              <select
                id="offer-edition"
                className={SELECT_CLASS}
                value={form.edition}
                onChange={(e) =>
                  setForm((f) => ({ ...f, edition: e.target.value as ProductEditionCode | '' }))
                }
              >
                {form.kind === 'ADD_ON' ? <option value="">All editions</option> : null}
                {ALL_PRODUCT_EDITIONS.filter((p) => !p.requiresHealthcareBoundary).map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="offer-code" required>
                Code
              </Label>
              <Input
                id="offer-code"
                placeholder="RETAIL-STANDARD"
                value={form.code}
                onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
              />
            </div>
            <div>
              <Label htmlFor="offer-name" required>
                Name
              </Label>
              <Input
                id="offer-name"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="offer-description" required>
              Description
            </Label>
            <Input
              id="offer-description"
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(['branches', 'terminals', 'users'] as const).map((key) => (
              <div key={key}>
                <Label htmlFor={`offer-${key}`}>
                  {form.kind === 'PLAN' ? `Max ${key}` : `Extra ${key}`}
                </Label>
                <Input
                  id={`offer-${key}`}
                  inputMode="numeric"
                  value={form[key]}
                  onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                />
              </div>
            ))}
          </div>
          {priceFields}
        </div>
      </Modal>

      <Modal
        open={Boolean(priceFor)}
        title={`New Price — ${priceFor?.name ?? ''}`}
        onClose={() => setPriceFor(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setPriceFor(null)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={addPrice.isPending || !price.recurring}
              onClick={() => addPrice.mutate()}
            >
              Add Price Version
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          {feedback?.tone === 'danger' ? <Alert tone="danger">{feedback.text}</Alert> : null}
          {priceFields}
        </div>
      </Modal>
    </div>
  );
}

interface QuoteForm {
  customer: string;
  planId: string;
  period: BillingPeriod;
  addOns: Record<string, string>;
  extraText: string;
  extraKind: 'SETUP' | 'HARDWARE' | 'SERVICE';
  extraQty: string;
  extraPrice: string;
  extras: Array<{
    kind: 'SETUP' | 'HARDWARE' | 'SERVICE';
    description: string;
    quantity: number;
    unitPriceMinor: number;
  }>;
  discount: string;
  validDays: string;
}

const EMPTY_QUOTE: QuoteForm = {
  customer: '',
  planId: '',
  period: 'ANNUAL',
  addOns: {},
  extraText: '',
  extraKind: 'HARDWARE',
  extraQty: '1',
  extraPrice: '',
  extras: [],
  discount: '0.00',
  validDays: '14',
};

export function QuotationsSection(): React.JSX.Element {
  const qc = useQueryClient();
  const offerings = useOfferings();
  const [feedback, setFeedback] = React.useState<Feedback>(null);
  const [form, setForm] = React.useState<QuoteForm | null>(null);
  const [revising, setRevising] = React.useState<Quotation | null>(null);
  const [accepting, setAccepting] = React.useState<Quotation | null>(null);
  const [accept, setAccept] = React.useState({ contractRef: '', clientId: '', terms: '' });

  const quotes = useQuery({
    queryKey: ['cp-quotations'],
    queryFn: () => adminFetch<Quotation[]>('/control-plane/commercial/quotations'),
  });
  const clients = useQuery({
    queryKey: ['cp-clients-dropdown'],
    queryFn: () =>
      adminFetch<
        {
          items: Array<{
            id: string;
            referenceCode: string;
            businessName: string;
            productEditionId: string;
          }>;
        }
      >('/control-plane/clients?pageSize=100'),
  });
  const leads = useQuery({
    queryKey: ['cp-leads', 'quote'],
    queryFn: () =>
      adminFetch<Array<{ id: string; businessName: string; status: string }>>(
        '/control-plane/leads',
      ),
  });

  const refresh = async (text: string) => {
    setFeedback({ tone: 'success', text });
    await Promise.all(
      ['cp-quotations', 'cp-subscriptions', 'cp-contracts', 'cp-invoices', 'cp-overview'].map(
        (key) => qc.invalidateQueries({ queryKey: [key] }),
      ),
    );
  };
  const fail = (e: unknown) => setFeedback({ tone: 'danger', text: errorText(e) });

  const save = useMutation({
    mutationFn: async () => {
      if (!form) throw new Error('Nothing to save');
      const [kind, customerId] = form.customer.split(':');
      return adminFetch('/control-plane/commercial/quotations', {
        method: 'POST',
        body: JSON.stringify({
          ...(kind === 'lead' ? { leadId: customerId } : { clientId: customerId }),
          planOfferingId: form.planId,
          billingPeriod: form.period,
          addOns: Object.entries(form.addOns)
            .filter(([, qty]) => Number(qty) > 0)
            .map(([offeringId, qty]) => ({ offeringId, quantity: Number(qty) })),
          extraLines: form.extras,
          discountMinor: parseMajorToMinor(form.discount || '0'),
          validUntil: new Date(Date.now() + Number(form.validDays) * 86400000).toISOString(),
          revisesQuotationId: revising?.id,
        }),
      });
    },
    onSuccess: async () => {
      setForm(null);
      setRevising(null);
      await refresh('Quotation saved. The server calculated its totals.');
    },
    onError: fail,
  });
  const decide = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'approve' | 'reject' }) =>
      adminFetch(`/control-plane/commercial/quotations/${id}/${action}`, { method: 'POST' }),
    onSuccess: () => refresh('Quotation decision recorded.'),
    onError: fail,
  });
  const acceptMutation = useMutation({
    mutationFn: async () =>
      adminFetch(`/control-plane/commercial/quotations/${accepting!.id}/accept`, {
        method: 'POST',
        body: JSON.stringify({
          contractRef: accept.contractRef,
          clientId: accepting!.clientId ? undefined : accept.clientId || undefined,
          termsSummary: accept.terms || undefined,
          effectiveFrom: new Date().toISOString(),
        }),
      }),
    onSuccess: async () => {
      setAccepting(null);
      await refresh('Contract, subscription and first invoice created.');
    },
    onError: fail,
  });

  // A client can only be quoted a plan of its own edition; healthcare is not for sale yet
  const chosenClient = clients.data?.items.find((c) => form?.customer === `client:${c.id}`);
  const blocked = new Set<string>(
    ALL_PRODUCT_EDITIONS.filter((p) => p.requiresHealthcareBoundary).map((p) => p.code),
  );
  const plans = (offerings.data ?? []).filter(
    (o) =>
      o.kind === 'PLAN' &&
      o.isActive &&
      !blocked.has(o.productEdition?.code ?? '') &&
      (!chosenClient || o.productEditionId === chosenClient.productEditionId),
  );
  const selectedPlan = plans.find((p) => p.id === form?.planId);
  const addOns = (offerings.data ?? []).filter(
    (o) =>
      o.kind === 'ADD_ON' &&
      o.isActive &&
      (!o.productEditionId || o.productEditionId === selectedPlan?.productEditionId),
  );
  const patch = (next: Partial<QuoteForm>) => setForm((f) => (f ? { ...f, ...next } : f));
  const tone = (s: Quotation['status']) =>
    s === 'ACCEPTED' ? 'success' : s === 'APPROVED' ? 'info' : s === 'DRAFT' ? 'warning' : 'neutral';

  const addExtra = () => {
    if (!form) return;
    try {
      const quantity = Number(form.extraQty);
      if (!Number.isInteger(quantity) || quantity < 1) throw new Error('Enter a whole quantity');
      patch({
        extras: [
          ...form.extras,
          {
            kind: form.extraKind,
            description: form.extraText.trim(),
            quantity,
            unitPriceMinor: parseMajorToMinor(form.extraPrice),
          },
        ],
        extraText: '',
        extraPrice: '',
        extraQty: '1',
      });
      setFeedback(null);
    } catch (e) {
      fail(e);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-base font-bold text-slate-900">Quotations</h1>
        <Button size="sm" variant="secondary" onClick={() => setForm(EMPTY_QUOTE)}>
          + New Quotation
        </Button>
      </div>
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}
      {quotes.isError ? <Alert tone="danger">{errorText(quotes.error)}</Alert> : null}
      {quotes.isLoading ? <p className="text-xs text-slate-500">Loading quotations…</p> : null}
      {quotes.data?.length === 0 ? (
        <EmptyState title="No quotations yet" description="Quote a client or a lead from a plan." />
      ) : null}
      {quotes.data && quotes.data.length > 0 ? (
        <DataTable>
          <thead className={HEAD_CLASS}>
            <tr>
              <th className="px-3 py-2">Quotation</th>
              <th className="px-3 py-2">Customer</th>
              <th className="px-3 py-2">Edition</th>
              <th className="px-3 py-2 text-right">First invoice</th>
              <th className="px-3 py-2 text-right">Recurring</th>
              <th className="px-3 py-2">Valid until</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y text-xs">
            {quotes.data.map((q) => (
              <tr key={q.id}>
                <td className="px-3 py-2 font-mono">
                  {q.quoteNumber} R{q.revision}
                </td>
                <td className="px-3 py-2 font-medium">{q.customerName}</td>
                <td className="px-3 py-2">{q.productEdition.name}</td>
                <td className="px-3 py-2 text-right tabular-nums">{lkr(q.totalMinor)}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {lkr(q.recurringMinor)} / {q.billingPeriod === 'ANNUAL' ? 'year' : 'month'}
                </td>
                <td className="px-3 py-2">{formatSriLankaDate(q.validUntil)}</td>
                <td className="px-3 py-2">
                  <Badge tone={tone(q.status)}>{q.contract?.contractRef ?? q.status}</Badge>
                </td>
                <td className="px-3 py-2 text-right space-x-1 whitespace-nowrap">
                  <a
                    className="text-blue-700 underline"
                    href={`${API_BASE}/control-plane/commercial/quotations/${q.id}/export.csv`}
                  >
                    CSV
                  </a>
                  {q.status === 'DRAFT' ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => decide.mutate({ id: q.id, action: 'approve' })}
                    >
                      Approve
                    </Button>
                  ) : null}
                  {q.status === 'APPROVED' ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setAccept({ contractRef: '', clientId: '', terms: '' });
                        setAccepting(q);
                      }}
                    >
                      Accept
                    </Button>
                  ) : null}
                  {q.status === 'DRAFT' || q.status === 'APPROVED' ? (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setRevising(q);
                          setForm({
                            ...EMPTY_QUOTE,
                            period: q.billingPeriod,
                            customer: q.clientId ? `client:${q.clientId}` : `lead:${q.leadId}`,
                          });
                        }}
                      >
                        Revise
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => decide.mutate({ id: q.id, action: 'reject' })}
                      >
                        Reject
                      </Button>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      ) : null}

      <Modal
        open={Boolean(form)}
        title={revising ? `Revise ${revising.quoteNumber}` : 'New Quotation'}
        maxWidthClass="max-w-2xl"
        onClose={() => {
          setForm(null);
          setRevising(null);
        }}
        footer={
          <Button
            variant="secondary"
            disabled={save.isPending || !form?.customer || !form.planId}
            onClick={() => save.mutate()}
          >
            Save Quotation
          </Button>
        }
      >
        {form ? (
          <div className="space-y-3 text-xs">
            {feedback?.tone === 'danger' ? <Alert tone="danger">{feedback.text}</Alert> : null}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label htmlFor="quote-customer" required>
                  Client or lead
                </Label>
                <select
                  id="quote-customer"
                  className={SELECT_CLASS}
                  value={form.customer}
                  disabled={Boolean(revising)}
                  onChange={(e) => patch({ customer: e.target.value, planId: '', addOns: {} })}
                >
                  <option value="">Select…</option>
                  <optgroup label="Clients">
                    {(clients.data?.items ?? []).map((c) => (
                      <option key={c.id} value={`client:${c.id}`}>
                        {c.referenceCode} — {c.businessName}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Open leads">
                    {(leads.data ?? [])
                      .filter((l) => !['CONVERTED', 'CLOSED'].includes(l.status))
                      .map((l) => (
                        <option key={l.id} value={`lead:${l.id}`}>
                          {l.businessName}
                        </option>
                      ))}
                  </optgroup>
                </select>
              </div>
              <div>
                <Label htmlFor="quote-plan" required>
                  Plan
                </Label>
                <select
                  id="quote-plan"
                  className={SELECT_CLASS}
                  value={form.planId}
                  onChange={(e) => patch({ planId: e.target.value, addOns: {} })}
                >
                  <option value="">
                    {form.customer && plans.length === 0 ? 'No plan for this edition' : 'Select…'}
                  </option>
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.productEdition?.name} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor="quote-period">Billing period</Label>
                <select
                  id="quote-period"
                  className={SELECT_CLASS}
                  value={form.period}
                  onChange={(e) => patch({ period: e.target.value as BillingPeriod })}
                >
                  <option value="ANNUAL">Annual</option>
                  <option value="MONTHLY">Monthly</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="quote-discount">Discount (LKR)</Label>
                  <Input
                    id="quote-discount"
                    value={form.discount}
                    onChange={(e) => patch({ discount: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor="quote-days">Valid (days)</Label>
                  <Input
                    id="quote-days"
                    inputMode="numeric"
                    value={form.validDays}
                    onChange={(e) => patch({ validDays: e.target.value })}
                  />
                </div>
              </div>
            </div>
            {selectedPlan && addOns.length > 0 ? (
              <fieldset className="space-y-1">
                <legend className="text-xs font-semibold text-slate-700">Add-on quantities</legend>
                {addOns.map((a) => (
                  <label key={a.id} className="flex items-center justify-between gap-2">
                    <span>{a.name}</span>
                    <Input
                      className="w-20"
                      inputMode="numeric"
                      placeholder="0"
                      value={form.addOns[a.id] ?? ''}
                      onChange={(e) => patch({ addOns: { ...form.addOns, [a.id]: e.target.value } })}
                    />
                  </label>
                ))}
              </fieldset>
            ) : null}
            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-slate-700">One-off items</legend>
              {form.extras.map((x, i) => (
                <div key={i} className="flex items-center justify-between">
                  <span>
                    {x.quantity} × {x.description}
                  </span>
                  <span className="tabular-nums">
                    {lkr(x.unitPriceMinor)} each{' '}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => patch({ extras: form.extras.filter((_, j) => j !== i) })}
                    >
                      Remove
                    </Button>
                  </span>
                </div>
              ))}
              <div className="grid grid-cols-[7rem_1fr_4rem_7rem_auto] gap-2">
                <select
                  aria-label="Item type"
                  className={SELECT_CLASS}
                  value={form.extraKind}
                  onChange={(e) => patch({ extraKind: e.target.value as QuoteForm['extraKind'] })}
                >
                  <option value="HARDWARE">Hardware</option>
                  <option value="SETUP">Setup</option>
                  <option value="SERVICE">Service</option>
                </select>
                <Input
                  aria-label="Item description"
                  placeholder="Description"
                  value={form.extraText}
                  onChange={(e) => patch({ extraText: e.target.value })}
                />
                <Input
                  aria-label="Item quantity"
                  value={form.extraQty}
                  onChange={(e) => patch({ extraQty: e.target.value })}
                />
                <Input
                  aria-label="Unit price in LKR"
                  placeholder="Unit price"
                  value={form.extraPrice}
                  onChange={(e) => patch({ extraPrice: e.target.value })}
                />
                <Button
                  variant="outline"
                  disabled={form.extraText.trim().length < 3 || !form.extraPrice}
                  onClick={addExtra}
                >
                  Add
                </Button>
              </div>
            </fieldset>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(accepting)}
        title={`Accept ${accepting?.quoteNumber ?? ''}`}
        onClose={() => setAccepting(null)}
        footer={
          <Button
            variant="secondary"
            disabled={
              acceptMutation.isPending ||
              accept.contractRef.trim().length < 3 ||
              (!accepting?.clientId && !accept.clientId)
            }
            onClick={() => acceptMutation.mutate()}
          >
            Create Contract & Subscription
          </Button>
        }
      >
        <div className="space-y-3 text-xs">
          {feedback?.tone === 'danger' ? <Alert tone="danger">{feedback.text}</Alert> : null}
          <Alert tone="info">
            This issues an invoice for {lkr(accepting?.totalMinor ?? 0)} and replaces the
            client&apos;s current subscription.
          </Alert>
          {accepting && !accepting.clientId ? (
            <div>
              <Label htmlFor="accept-client" required>
                Registered client
              </Label>
              <select
                id="accept-client"
                className={SELECT_CLASS}
                value={accept.clientId}
                onChange={(e) => setAccept((a) => ({ ...a, clientId: e.target.value }))}
              >
                <option value="">Select…</option>
                {(clients.data?.items ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.referenceCode} — {c.businessName}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div>
            <Label htmlFor="accept-ref" required>
              Contract reference
            </Label>
            <Input
              id="accept-ref"
              value={accept.contractRef}
              onChange={(e) => setAccept((a) => ({ ...a, contractRef: e.target.value }))}
            />
          </div>
          <div>
            <Label htmlFor="accept-terms">Terms summary</Label>
            <Input
              id="accept-terms"
              value={accept.terms}
              onChange={(e) => setAccept((a) => ({ ...a, terms: e.target.value }))}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}

interface CommercialReport {
  scope: string;
  invoicedMinor: number;
  invoiceCount: number;
  collectedMinor: number;
  paymentCount: number;
  creditedMinor: number;
  outstandingMinor: number;
  annualRecurringMinor: number;
  activeSubscriptions: number;
  ageing: {
    notDueMinor: number;
    days1To30Minor: number;
    days31To60Minor: number;
    over60Minor: number;
  };
  renewalsNext90Days: Array<{
    id: string;
    client: string;
    planName: string;
    renewalDate: string;
    status: string;
    feeMinor: number;
  }>;
  funnel: Record<'leads' | 'trials' | 'quotations', Record<string, number>>;
}

export function CommercialReportsSection(): React.JSX.Element {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
  const [from, setFrom] = React.useState(`${today.slice(0, 4)}-01-01`);
  const [to, setTo] = React.useState(today);
  const range = new URLSearchParams({
    from: `${from}T00:00:00+05:30`,
    to: `${to}T23:59:59.999+05:30`,
  }).toString();
  const report = useQuery({
    queryKey: ['cp-commercial-report', from, to],
    queryFn: () => adminFetch<CommercialReport>(`/control-plane/commercial/reports?${range}`),
    enabled: Boolean(from && to),
  });
  const r = report.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="text-base font-bold text-slate-900">Commercial Reports</h1>
        <div className="flex items-end gap-2">
          <div>
            <Label htmlFor="report-from">From</Label>
            <Input
              id="report-from"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="report-to">To</Label>
            <Input id="report-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <a
            className="inline-flex h-9 items-center rounded border border-slate-300 bg-white px-3 text-sm"
            href={`${API_BASE}/control-plane/commercial/reports/invoices.csv?${range}`}
          >
            Export CSV
          </a>
        </div>
      </div>
      {report.isError ? <Alert tone="danger">{errorText(report.error)}</Alert> : null}
      {report.isLoading ? <p className="text-xs text-slate-500">Loading report…</p> : null}
      {r ? (
        <>
          <Alert tone="info">{r.scope}</Alert>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              [`Invoiced (${r.invoiceCount})`, r.invoicedMinor],
              [`Collected (${r.paymentCount})`, r.collectedMinor],
              ['Credited', r.creditedMinor],
              ['Outstanding today', r.outstandingMinor],
              [`Annual recurring (${r.activeSubscriptions})`, r.annualRecurringMinor],
            ].map(([label, value]) => (
              <Card key={label}>
                <CardContent className="p-3">
                  <div className="text-xs text-slate-500">{label}</div>
                  <div className="text-lg font-bold tabular-nums">{lkr(Number(value))}</div>
                </CardContent>
              </Card>
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card>
              <CardHeader>
                <CardTitle>Outstanding by age</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-xs">
                {[
                  ['Not yet due', r.ageing.notDueMinor],
                  ['1–30 days overdue', r.ageing.days1To30Minor],
                  ['31–60 days overdue', r.ageing.days31To60Minor],
                  ['Over 60 days overdue', r.ageing.over60Minor],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between">
                    <span>{label}</span>
                    <span className="tabular-nums">{lkr(Number(value))}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Conversion funnel</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {(['leads', 'trials', 'quotations'] as const).map((stage) => (
                  <div key={stage}>
                    <span className="font-semibold capitalize">{stage}: </span>
                    {Object.entries(r.funnel[stage])
                      .map(([status, count]) => `${status} ${count}`)
                      .join(', ') || 'None in this period'}
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Renewals due within 90 days</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {r.renewalsNext90Days.length === 0 ? (
                <p className="p-4 text-xs text-slate-500">No renewals fall due in this period.</p>
              ) : (
              <DataTable className="border-0 rounded-none">
                <thead className={HEAD_CLASS}>
                  <tr>
                    <th className="px-3 py-2">Client</th>
                    <th className="px-3 py-2">Plan</th>
                    <th className="px-3 py-2">Renewal</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Fee</th>
                  </tr>
                </thead>
                <tbody className="divide-y text-xs">
                  {r.renewalsNext90Days.map((s) => (
                    <tr key={s.id}>
                      <td className="px-3 py-2 font-medium">{s.client}</td>
                      <td className="px-3 py-2">{s.planName}</td>
                      <td className="px-3 py-2">{formatSriLankaDate(s.renewalDate)}</td>
                      <td className="px-3 py-2">
                        <Badge tone={s.status === 'ACTIVE' ? 'success' : 'warning'}>{s.status}</Badge>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{lkr(s.feeMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
