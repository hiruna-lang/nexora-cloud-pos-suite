import * as React from 'react';
import { formatCurrencyMinor, parseMajorToMinor } from '@nexora/money';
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
import { DocumentPrintButton } from '../../components/DocumentTemplates';
import { useSession } from '../../context/SessionContext';
import { apiFetch, generateIdempotencyKey } from '../../lib/api';
import { QuickForm } from '../../components/QuickForm';
import { DeliveryActions, type TradeOrder } from './DeliveryActions';
import { Warranties } from './Warranties';

export function TradeOrdersPage(): React.JSX.Element {
  const { session, activeBranch, activeWarehouseId } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [qtModal, setQtModal] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );
  const emptyLine = {
    variantId: '',
    quantityDecimal: '1',
    unitCode: 'EA',
    conversionFactorDecimal: '1',
  };
  const [qtForm, setQtForm] = React.useState({ customerId: '', lines: [emptyLine] });
  const setLine = (index: number, change: Partial<typeof emptyLine>) =>
    setQtForm((f) => ({
      ...f,
      lines: f.lines.map((l, i) => (i === index ? { ...l, ...change } : l)),
    }));

  const quotationsQuery = useQuery({
    queryKey: ['trade-quotations', activeBranch?.id],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          quotationNumber: string;
          status: string;
          grandTotalMinor: number;
          validUntil: string;
          customer: { name: string };
          projectAccount?: { projectName: string } | null;
        }>
      >(`/trade/quotations?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const ordersQuery = useQuery({
    queryKey: ['trade-orders', activeBranch?.id],
    queryFn: () =>
      apiFetch<
        Array<
          TradeOrder & {
            customerPoRef?: string | null;
            grandTotalMinor: number;
            customer: { name: string };
          }
        >
      >(`/trade/orders?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const backordersQuery = useQuery({
    queryKey: ['trade-backorders', activeBranch?.id],
    queryFn: () =>
      apiFetch<
        Array<{
          salesOrderLineId: string;
          orderNumber: string;
          customerName: string;
          itemName: string;
          unitCode: string;
          orderedQty: number;
          deliveredQty: number;
          backorderQty: number;
        }>
      >(`/trade/orders/backorders?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const customersQuery = useQuery({
    queryKey: ['trade-customers'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; name: string }> }>('/customers?pageSize=100'),
    enabled: qtModal,
  });
  const productsQuery = useQuery({
    queryKey: ['trade-variants'],
    queryFn: () =>
      apiFetch<{ items: Array<{ variants: Array<{ id: string; sku: string; name: string }> }> }>(
        '/products?pageSize=100',
      ),
    enabled: qtModal,
  });

  const createQtMutation = useMutation({
    mutationFn: () =>
      apiFetch('/trade/quotations', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranch?.id,
          customerId: qtForm.customerId || customersQuery.data?.items[0]?.id,
          lines: qtForm.lines.map((l) => ({
            variantId: l.variantId,
            quantityDecimal: l.quantityDecimal.trim(),
            unitCode: l.unitCode.trim(),
            conversionFactorDecimal: l.conversionFactorDecimal.trim(),
          })),
        }),
      }),
    onSuccess: async () => {
      setQtModal(false);
      setQtForm({ customerId: '', lines: [emptyLine] });
      setFeedback({ tone: 'success', text: 'Quotation created with base-unit conversion factor.' });
      await qc.invalidateQueries({ queryKey: ['trade-quotations'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const approveQtMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/trade/quotations/${id}/approve`, { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['trade-quotations'] }),
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-base font-bold text-slate-900">
          Quotations, Sales Orders, Partial Deliveries & Backorders
        </h1>
        <Button size="sm" variant="secondary" onClick={() => setQtModal(true)}>
          + New Material / Trade Quotation
        </Button>
      </div>
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <div className="space-y-4">
        <Card>
          <CardHeader><CardTitle>Quotations (Approval → Sales Order)</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Quote #</th>
                  <th className="px-3 py-2">Customer</th>
                  <th className="px-3 py-2 text-right">Total</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(quotationsQuery.data ?? []).map((q) => (
                  <tr key={q.id}>
                    <td className="px-3 py-2 font-mono">{q.quotationNumber}</td>
                    <td className="px-3 py-2">{q.customer.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(q.grandTotalMinor, currency)}
                    </td>
                    <td className="px-3 py-2"><Badge>{q.status}</Badge></td>
                    <td className="px-3 py-2 text-right space-x-1">
                      <DocumentPrintButton type="QUOTATION" id={q.id} />
                      {q.status === 'DRAFT' ? (
                        <Button size="sm" variant="outline" onClick={() => approveQtMutation.mutate(q.id)}>
                          Approve
                        </Button>
                      ) : null}
                      {q.status === 'APPROVED' ? (
                        <QuickForm
                          label="Convert to SO"
                          title={`Create Sales Order — ${q.quotationNumber}`}
                          variant="secondary"
                          path={`/trade/quotations/${q.id}/convert`}
                          refreshKeys={['trade-quotations', 'trade-orders', 'trade-backorders']}
                          fields={[
                            { name: 'po', label: 'Customer PO number' },
                            { name: 'date', label: 'Deliver on', type: 'date' },
                            { name: 'route', label: 'Delivery route' },
                          ]}
                          toBody={(v) => ({
                            warehouseId: activeWarehouseId,
                            reserveStock: true,
                            customerPoRef: v['po'] || undefined,
                            deliveryDate: v['date']
                              ? new Date(`${v['date']}T00:00:00+05:30`).toISOString()
                              : undefined,
                            routeLabel: v['route'] || undefined,
                          })}
                        />
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Sales Orders & Dispatched Delivery Notes</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Order #</th>
                  <th className="px-3 py-2">Customer / PO</th>
                  <th className="px-3 py-2 text-right">Total</th>
                  <th className="px-3 py-2">Deliveries</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(ordersQuery.data ?? []).map((o) => (
                  <tr key={o.id}>
                    <td className="px-3 py-2 font-mono">{o.orderNumber}</td>
                    <td className="px-3 py-2">
                      <div>{o.customer.name}</div>
                      {o.customerPoRef ? <div className="text-[11px] text-slate-500">PO: {o.customerPoRef}</div> : null}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(o.grandTotalMinor, currency)}
                    </td>
                    <td className="px-3 py-2">
                      <DeliveryActions order={o} />
                    </td>
                    <td className="px-3 py-2"><Badge>{o.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Pending Backorders (Undelivered Quantities)</CardTitle></CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Order #</th>
                <th className="px-3 py-2">Account</th>
                <th className="px-3 py-2">Item</th>
                <th className="px-3 py-2 text-right">Ordered</th>
                <th className="px-3 py-2 text-right">Delivered</th>
                <th className="px-3 py-2 text-right">Backorder</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(backordersQuery.data ?? []).map((b) => (
                <tr key={b.salesOrderLineId}>
                  <td className="px-3 py-2 font-mono">{b.orderNumber}</td>
                  <td className="px-3 py-2">{b.customerName}</td>
                  <td className="px-3 py-2">{b.itemName}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{b.orderedQty} {b.unitCode}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{b.deliveredQty} {b.unitCode}</td>
                  <td className="px-3 py-2 text-right font-bold text-amber-800 tabular-nums">
                    {b.backorderQty} {b.unitCode}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>

      <Modal open={qtModal} title="Create Hardware / Wholesale Quotation" onClose={() => setQtModal(false)} footer={<><Button variant="outline" onClick={() => setQtModal(false)}>Cancel</Button><Button variant="secondary" disabled={createQtMutation.isPending || qtForm.lines.some((l) => !l.variantId)} onClick={() => createQtMutation.mutate()}>Create Quotation</Button></>}>
        <div className="space-y-3 text-xs">
          <div>
            <Label required>Contractor / Trade Customer</Label>
            <select className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white" value={qtForm.customerId || customersQuery.data?.items[0]?.id || ''} onChange={(e) => setQtForm((f) => ({ ...f, customerId: e.target.value }))}>
              {(customersQuery.data?.items ?? []).map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
            </select>
          </div>
          {qtForm.lines.map((line, i) => (
            <div key={i} className="space-y-2 border-t border-slate-200 pt-2">
              <Label htmlFor={`qt-item-${i}`} required>
                Item {i + 1}
              </Label>
              <select
                id={`qt-item-${i}`}
                className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
                value={line.variantId}
                onChange={(e) => setLine(i, { variantId: e.target.value })}
              >
                <option value="">Select item...</option>
                {(productsQuery.data?.items ?? [])
                  .flatMap((p) => p.variants)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.sku} — {v.name}
                    </option>
                  ))}
              </select>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <Label htmlFor={`qt-qty-${i}`} required>
                    Quantity
                  </Label>
                  <Input
                    id={`qt-qty-${i}`}
                    value={line.quantityDecimal}
                    onChange={(e) => setLine(i, { quantityDecimal: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor={`qt-unit-${i}`} required>
                    Unit (EA/BOX/BAG/M)
                  </Label>
                  <Input
                    id={`qt-unit-${i}`}
                    value={line.unitCode}
                    onChange={(e) => setLine(i, { unitCode: e.target.value.toUpperCase() })}
                  />
                </div>
                <div>
                  <Label htmlFor={`qt-factor-${i}`} required>
                    Stock units in one
                  </Label>
                  <Input
                    id={`qt-factor-${i}`}
                    value={line.conversionFactorDecimal}
                    onChange={(e) => setLine(i, { conversionFactorDecimal: e.target.value })}
                  />
                </div>
              </div>
              {qtForm.lines.length > 1 ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setQtForm((f) => ({ ...f, lines: f.lines.filter((_, x) => x !== i) }))
                  }
                >
                  Remove item
                </Button>
              ) : null}
            </div>
          ))}
          <Button
            size="sm"
            variant="outline"
            onClick={() => setQtForm((f) => ({ ...f, lines: [...f.lines, emptyLine] }))}
          >
            + Add item
          </Button>
        </div>
      </Modal>
    </div>
  );
}

export function TradeAccountsPage(): React.JSX.Element {
  const { session, activeBranch } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [advModal, setAdvModal] = React.useState(false);
  const [advForm, setAdvForm] = React.useState({ customerId: '', amountMajor: '25000.00' });
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const projectsQuery = useQuery({
    queryKey: ['trade-projects'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          code: string;
          projectName: string;
          balanceMinor: number;
          creditLimitMinor: number;
          customer: { name: string };
        }>
      >('/trade/projects'),
  });
  const chequesQuery = useQuery({
    queryKey: ['trade-cheques'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          bankName: string;
          chequeNumber: string;
          amountMinor: number;
          chequeDate: string;
          status: string;
          customer: { name: string };
        }>
      >('/trade/cheques'),
  });
  const advancesQuery = useQuery({
    queryKey: ['trade-advances'],
    queryFn: () =>
      apiFetch<
        Array<{ id: string; receiptNumber: string; amountMinor: number; remainingMinor: number; customer: { name: string } }>
      >('/trade/advances'),
  });
  const profitQuery = useQuery({
    queryKey: ['trade-profitability', activeBranch?.id],
    queryFn: () =>
      apiFetch<{
        customerProfitability: Array<{
          customerId: string;
          name: string;
          invoiceCount: number;
          revenueMinor: number;
          grossProfitMinor: number;
        }>;
      }>(`/trade/reports/profitability?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });
  const customersQuery = useQuery({
    queryKey: ['trade-customers-adv'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; name: string }> }>('/customers?pageSize=100'),
  });

  const recordAdvanceMutation = useMutation({
    mutationFn: () =>
      apiFetch('/trade/advances', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: generateIdempotencyKey('adv'),
          customerId: advForm.customerId || customersQuery.data?.items[0]?.id,
          amountMinor: parseMajorToMinor(advForm.amountMajor),
          method: 'BANK_TRANSFER',
        }),
      }),
    onSuccess: async () => {
      setAdvModal(false);
      setFeedback({ tone: 'success', text: 'Customer advance deposit recorded.' });
      await qc.invalidateQueries({ queryKey: ['trade-advances'] });
    },
  });

  const chequeStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'CLEARED' | 'BOUNCED' }) =>
      apiFetch(`/trade/cheques/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['trade-cheques'] }),
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const customerOptions = (customersQuery.data?.items ?? []).map((c) => ({
    value: c.id,
    label: c.name,
  }));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-base font-bold text-slate-900">
          Contractor Projects, Customer Advances, Cheques & B2B Profitability
        </h1>
        <Button size="sm" variant="secondary" onClick={() => setAdvModal(true)}>
          + Record Customer Advance
        </Button>
      </div>
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Contractor & Project Accounts</CardTitle>
            <QuickForm
              label="New Project"
              path="/trade/projects"
              refreshKeys={['trade-projects']}
              fields={[
                { name: 'customerId', label: 'Contractor', required: true, options: customerOptions },
                { name: 'name', label: 'Project name', required: true },
                { name: 'site', label: 'Site address' },
                { name: 'limit', label: `Credit limit (${currency})`, required: true, initial: '0.00' },
              ]}
              toBody={(v) => ({
                customerId: v['customerId'],
                projectName: v['name'],
                siteAddress: v['site'] || undefined,
                creditLimitMinor: parseMajorToMinor(v['limit'] ?? ''),
              })}
            />
          </CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Code / Project</th>
                  <th className="px-3 py-2">Contractor</th>
                  <th className="px-3 py-2 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(projectsQuery.data ?? []).map((p) => (
                  <tr key={p.id}>
                    <td className="px-3 py-2 font-medium">{p.code} — {p.projectName}</td>
                    <td className="px-3 py-2">{p.customer.name}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">
                      {formatCurrencyMinor(p.balanceMinor, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Cheque Register (Post-Dated & Settlement Tracking)</CardTitle>
            <QuickForm
              label="Record Cheque"
              path="/trade/cheques"
              refreshKeys={['trade-cheques']}
              fields={[
                { name: 'customerId', label: 'Customer', required: true, options: customerOptions },
                { name: 'bank', label: 'Bank', required: true },
                { name: 'number', label: 'Cheque number', required: true },
                { name: 'amount', label: `Amount (${currency})`, required: true },
                { name: 'date', label: 'Cheque date', type: 'date', required: true },
              ]}
              toBody={(v) => ({
                customerId: v['customerId'],
                bankName: v['bank'],
                chequeNumber: v['number'],
                amountMinor: parseMajorToMinor(v['amount'] ?? ''),
                chequeDate: new Date(`${v['date']}T00:00:00+05:30`).toISOString(),
              })}
            />
          </CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Bank / Cheque #</th>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(chequesQuery.data ?? []).map((c) => (
                  <tr key={c.id}>
                    <td className="px-3 py-2">{c.bankName} ({c.chequeNumber})</td>
                    <td className="px-3 py-2">{formatSriLankaDate(c.chequeDate)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(c.amountMinor, currency)}
                    </td>
                    <td className="px-3 py-2"><Badge>{c.status}</Badge></td>
                    <td className="px-3 py-2 text-right">
                      {c.status === 'RECEIVED' || c.status === 'DEPOSITED' ? (
                        <Button size="sm" variant="outline" onClick={() => chequeStatusMutation.mutate({ id: c.id, status: 'CLEARED' })}>
                          Mark Cleared
                        </Button>
                      ) : null}
                      {c.status !== 'BOUNCED' ? (
                        <Button size="sm" variant="ghost" onClick={() => chequeStatusMutation.mutate({ id: c.id, status: 'BOUNCED' })}>
                          Bounced
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle>Unallocated Customer Advances</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Receipt #</th>
                  <th className="px-3 py-2">Customer</th>
                  <th className="px-3 py-2 text-right">Remaining</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(advancesQuery.data ?? []).map((a) => (
                  <tr key={a.id}>
                    <td className="px-3 py-2 font-mono">{a.receiptNumber}</td>
                    <td className="px-3 py-2">{a.customer.name}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">
                      {formatCurrencyMinor(a.remainingMinor, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Wholesale & Contractor Customer Profitability</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Customer</th>
                  <th className="px-3 py-2 text-right">Invoices</th>
                  <th className="px-3 py-2 text-right">Revenue</th>
                  <th className="px-3 py-2 text-right">Gross Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(profitQuery.data?.customerProfitability ?? []).map((cp) => (
                  <tr key={cp.customerId}>
                    <td className="px-3 py-2 font-medium">{cp.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{cp.invoiceCount}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(cp.revenueMinor, currency)}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold text-emerald-800 tabular-nums">
                      {formatCurrencyMinor(cp.grossProfitMinor, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>
      </div>

      <Warranties />

      <Modal open={advModal} title="Record Customer Advance Deposit" onClose={() => setAdvModal(false)} footer={<><Button variant="outline" onClick={() => setAdvModal(false)}>Cancel</Button><Button variant="secondary" onClick={() => recordAdvanceMutation.mutate()}>Save Advance</Button></>}>
        <div className="space-y-3 text-xs">
          <div>
            <Label required>Customer</Label>
            <select className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white" value={advForm.customerId || customersQuery.data?.items[0]?.id || ''} onChange={(e) => setAdvForm((f) => ({ ...f, customerId: e.target.value }))}>
              {(customersQuery.data?.items ?? []).map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
            </select>
          </div>
          <div><Label required>Advance Amount ({currency})</Label><Input value={advForm.amountMajor} onChange={(e) => setAdvForm((f) => ({ ...f, amountMajor: e.target.value }))} /></div>
        </div>
      </Modal>
    </div>
  );
}
