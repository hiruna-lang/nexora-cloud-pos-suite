import * as React from 'react';
import { formatCurrencyMinor, parseMajorToMinor } from '@nexora/money';
import { PERMISSIONS } from '@nexora/permissions';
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
} from '@nexora/ui';
import { formatSriLankaDate } from '@nexora/utilities';
import {
  REPORT_DIMENSIONS,
  REPORT_METRICS,
  type ReportDimension,
  type ReportMetric,
} from '@nexora/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../context/SessionContext';
import { apiFetch, generateIdempotencyKey } from '../../lib/api';

const HEAD = 'bg-slate-50 border-b text-xs text-slate-600';
const SELECT = 'h-9 w-full rounded border border-slate-300 bg-white px-2 text-sm';
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Request failed');
const colomboToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
const rangeOf = (from: string, to: string) => ({
  from: new Date(`${from}T00:00:00+05:30`).toISOString(),
  to: new Date(`${to}T23:59:59.999+05:30`).toISOString(),
});

function useMoney() {
  const { session } = useSession();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  return (minor: number) => formatCurrencyMinor(minor, currency);
}

function DateRange({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}): React.JSX.Element {
  return (
    <div className="flex gap-2">
      <div>
        <Label htmlFor="range-from">From</Label>
        <Input
          id="range-from"
          type="date"
          required
          value={from}
          onChange={(e) => onChange(e.target.value, to)}
        />
      </div>
      <div>
        <Label htmlFor="range-to">To</Label>
        <Input
          id="range-to"
          type="date"
          required
          value={to}
          onChange={(e) => onChange(from, e.target.value)}
        />
      </div>
    </div>
  );
}

interface Account {
  id: string;
  code: string;
  name: string;
  balanceMinor: number;
  overLimit?: boolean;
  ageing: {
    days0To30Minor: number;
    days31To60Minor: number;
    days61To90Minor: number;
    over90DaysMinor: number;
    unattributedMinor: number;
  };
}

function BalancesTab(): React.JSX.Element {
  const money = useMoney();
  const query = useQuery({
    queryKey: ['finance-balances'],
    queryFn: () =>
      apiFetch<{
        scope: string;
        receivableMinor: number;
        payableMinor: number;
        receivables: Account[];
        payables: Account[];
      }>('/finance/balances'),
  });
  if (query.isError) return <Alert tone="danger">{errorText(query.error)}</Alert>;
  if (!query.data) return <p className="text-xs text-slate-500">Loading balances…</p>;
  const d = query.data;
  const table = (title: string, total: number, rows: Account[], empty: string) => (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <span className="text-sm font-bold tabular-nums">{money(total)}</span>
      </CardHeader>
      <CardContent className="p-0">
        {rows.length === 0 ? (
          <p className="p-4 text-xs text-slate-500">{empty}</p>
        ) : (
          <DataTable className="border-0 rounded-none">
            <thead className={HEAD}>
              <tr>
                <th className="px-3 py-2">Account</th>
                {['0–30 days', '31–60', '61–90', 'Over 90', 'No source record', 'Balance'].map((h) => (
                  <th key={h} className="px-3 py-2 text-right">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {rows.map((a) => (
                <tr key={a.id}>
                  <td className="px-3 py-2">
                    <span className="font-mono">{a.code}</span> {a.name}{' '}
                    {a.overLimit ? <Badge tone="danger">Over limit</Badge> : null}
                  </td>
                  {[
                    a.ageing.days0To30Minor,
                    a.ageing.days31To60Minor,
                    a.ageing.days61To90Minor,
                    a.ageing.over90DaysMinor,
                    a.ageing.unattributedMinor,
                    a.balanceMinor,
                  ].map((v, i) => (
                    <td
                      key={i}
                      className={`px-3 py-2 text-right tabular-nums ${i === 5 ? 'font-semibold' : ''}`}
                    >
                      {money(v)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </CardContent>
    </Card>
  );
  return (
    <div className="space-y-4">
      <Alert tone="info">{d.scope}</Alert>
      {table('Customers owe us', d.receivableMinor, d.receivables, 'No customer balances are open.')}
      {table('We owe suppliers', d.payableMinor, d.payables, 'No supplier balances are open.')}
    </div>
  );
}

function CashFlowTab(): React.JSX.Element {
  const money = useMoney();
  const { activeBranch } = useSession();
  const [range, setRange] = React.useState(() => {
    const to = colomboToday();
    return { from: `${to.slice(0, 7)}-01`, to };
  });
  const valid = Boolean(range.from && range.to);
  const query = useQuery({
    queryKey: ['finance-cash-flow', activeBranch?.id, range],
    queryFn: () =>
      apiFetch<{
        disclaimer: string;
        branch: {
          salesReceipts: Array<{ method: string; amountMinor: number }>;
          refundsMinor: number;
          expensesMinor: number;
          netMinor: number;
        };
        allBranches: { customerCollectionsMinor: number; supplierPaymentsMinor: number };
        margin: { netSalesMinor: number; cogsMinor: number; grossProfitMinor: number };
      }>(
        `/finance/cash-flow?${new URLSearchParams({
          branchId: activeBranch!.id,
          ...rangeOf(range.from, range.to),
        }).toString()}`,
      ),
    enabled: Boolean(activeBranch) && valid,
  });
  const d = query.data;
  const rows = (items: Array<[string, number]>) =>
    items.map(([label, value]) => (
      <div key={label} className="flex justify-between text-xs">
        <span>{label}</span>
        <span className="tabular-nums">{money(value)}</span>
      </div>
    ));
  return (
    <div className="space-y-4">
      <DateRange {...range} onChange={(from, to) => setRange({ from, to })} />
      {query.isError ? <Alert tone="danger">{errorText(query.error)}</Alert> : null}
      {query.isLoading ? <p className="text-xs text-slate-500">Loading cash flow…</p> : null}
      {d ? (
        <>
          <Alert tone="info">{d.disclaimer}</Alert>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Card>
              <CardHeader>
                <CardTitle>{activeBranch?.name}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1">
                {rows([
                  ...d.branch.salesReceipts.map(
                    (s) => [`Sales — ${s.method}`, s.amountMinor] as [string, number],
                  ),
                  ['Refunds', -d.branch.refundsMinor],
                  ['Approved expenses', -d.branch.expensesMinor],
                ])}
                <div className="flex justify-between border-t pt-1 text-sm font-bold">
                  <span>Net</span>
                  <span className="tabular-nums">{money(d.branch.netMinor)}</span>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>All branches: account payments</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1">
                {rows([
                  ['Collected from customers', d.allBranches.customerCollectionsMinor],
                  ['Paid to suppliers', -d.allBranches.supplierPaymentsMinor],
                ])}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Gross margin</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1">
                {rows([
                  ['Net sales', d.margin.netSalesMinor],
                  ['Cost of goods sold', -d.margin.cogsMinor],
                  ['Gross profit', d.margin.grossProfitMinor],
                ])}
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}

type SettlementStatus = 'MATCHED' | 'AMOUNT_MISMATCH' | 'UNMATCHED' | 'RESOLVED';

/** One statement line per row: reference, then amount, separated by a comma or tab. */
function parseStatement(text: string) {
  return text
    .split('\n')
    .map((row) => row.trim())
    .filter(Boolean)
    .map((row, i) => {
      const [referenceNo, amount, ...rest] = row.split(/[,\t]/).map((v) => v.trim());
      if (!referenceNo || !amount || rest.length > 0) {
        throw new Error(`Row ${i + 1}: use "reference, amount" without thousands separators`);
      }
      return { referenceNo, amountMinor: parseMajorToMinor(amount) };
    });
}

function SettlementTab(): React.JSX.Element {
  const money = useMoney();
  const qc = useQueryClient();
  const { session, activeBranch } = useSession();
  const canReconcile = session?.user.permissions.includes(PERMISSIONS.FINANCE_RECONCILE) ?? false;
  const [form, setForm] = React.useState({
    batchRef: '',
    method: 'CARD',
    date: colomboToday(),
    fee: '0.00',
    text: '',
  });
  const [requestKey, setRequestKey] = React.useState(() => generateIdempotencyKey('settlement'));
  const [notes, setNotes] = React.useState<Record<string, string>>({});
  const query = useQuery({
    queryKey: ['finance-settlements', activeBranch?.id],
    queryFn: () =>
      apiFetch<{
        batches: Array<{
          id: string;
          batchRef: string;
          method: string;
          statementDate: string;
          feeMinor: number;
          lines: Array<{
            id: string;
            referenceNo: string;
            amountMinor: number;
            status: SettlementStatus;
            resolutionNote: string | null;
          }>;
        }>;
        unsettledPayments: Array<{
          id: string;
          method: string;
          amountMinor: number;
          referenceNo: string | null;
          recordedAt: string;
          verificationMode: string;
          sale: { saleNumber: string };
        }>;
      }>(`/finance/settlements?branchId=${activeBranch!.id}`),
    enabled: Boolean(activeBranch),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['finance-settlements'] });
  const create = useMutation({
    mutationFn: async () =>
      apiFetch('/finance/settlements', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: requestKey,
          branchId: activeBranch!.id,
          batchRef: form.batchRef,
          method: form.method,
          statementDate: new Date(`${form.date}T12:00:00+05:30`).toISOString(),
          feeMinor: parseMajorToMinor(form.fee || '0'),
          lines: parseStatement(form.text),
        }),
      }),
    onSuccess: async () => {
      setForm((f) => ({ ...f, batchRef: '', text: '', fee: '0.00' }));
      setRequestKey(generateIdempotencyKey('settlement'));
      await refresh();
    },
  });
  const resolve = useMutation({
    mutationFn: (lineId: string) =>
      apiFetch(`/finance/settlements/lines/${lineId}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ note: notes[lineId] }),
      }),
    onSuccess: refresh,
  });
  const error = query.error ?? create.error ?? resolve.error;
  const tone = (s: SettlementStatus) =>
    s === 'MATCHED' ? 'success' : s === 'RESOLVED' ? 'info' : 'danger';

  return (
    <div className="space-y-4">
      <Alert tone="info">
        A match confirms that the statement and the sale agree. The payment itself stays marked as
        manually recorded until a payment provider verifies it.
      </Alert>
      {error ? <Alert tone="danger">{errorText(error)}</Alert> : null}
      {canReconcile ? (
        <Card>
          <CardHeader>
            <CardTitle>Match a Bank or Provider Statement</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                create.mutate();
              }}
            >
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <Label htmlFor="settle-ref" required>
                    Statement reference
                  </Label>
                  <Input
                    id="settle-ref"
                    required
                    value={form.batchRef}
                    onChange={(e) => setForm((f) => ({ ...f, batchRef: e.target.value }))}
                  />
                </div>
                <div>
                  <Label htmlFor="settle-method">Payment method</Label>
                  <select
                    id="settle-method"
                    className={SELECT}
                    value={form.method}
                    onChange={(e) => setForm((f) => ({ ...f, method: e.target.value }))}
                  >
                    {['CARD', 'LANKA_QR', 'BANK_TRANSFER', 'CHEQUE'].map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label htmlFor="settle-date">Statement date</Label>
                  <Input
                    id="settle-date"
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                  />
                </div>
                <div>
                  <Label htmlFor="settle-fee">Provider fee</Label>
                  <Input
                    id="settle-fee"
                    value={form.fee}
                    onChange={(e) => setForm((f) => ({ ...f, fee: e.target.value }))}
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="settle-lines" required>
                  Statement lines (reference, amount)
                </Label>
                <textarea
                  id="settle-lines"
                  required
                  rows={4}
                  className="w-full rounded border border-slate-300 p-2 font-mono text-xs"
                  placeholder={'TXN-1001, 2500.00\nTXN-1002, 990.00'}
                  value={form.text}
                  onChange={(e) => setForm((f) => ({ ...f, text: e.target.value }))}
                />
              </div>
              <Button type="submit" variant="secondary" disabled={create.isPending}>
                Match Statement
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {(query.data?.batches ?? []).map((b) => (
        <Card key={b.id}>
          <CardHeader>
            <CardTitle>
              {b.batchRef} — {b.method}, {formatSriLankaDate(b.statementDate)}
            </CardTitle>
            <span className="text-xs">Fee {money(b.feeMinor)}</span>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <tbody className="divide-y text-xs">
                {b.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="px-3 py-2 font-mono">{l.referenceNo}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(l.amountMinor)}</td>
                    <td className="px-3 py-2">
                      <Badge tone={tone(l.status)}>{l.status}</Badge>
                    </td>
                    <td className="px-3 py-2">
                      {l.resolutionNote ??
                        (canReconcile && l.status !== 'MATCHED' ? (
                          <div className="flex gap-2">
                            <Input
                              aria-label={`Resolution for ${l.referenceNo}`}
                              placeholder="How was this resolved?"
                              value={notes[l.id] ?? ''}
                              onChange={(e) =>
                                setNotes((n) => ({ ...n, [l.id]: e.target.value }))
                              }
                            />
                            <Button
                              variant="outline"
                              disabled={(notes[l.id] ?? '').trim().length < 5 || resolve.isPending}
                              onClick={() => resolve.mutate(l.id)}
                            >
                              Resolve
                            </Button>
                          </div>
                        ) : null)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>
      ))}

      <Card>
        <CardHeader>
          <CardTitle>Payments not yet settled</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {query.data?.unsettledPayments.length === 0 ? (
            <p className="p-4 text-xs text-slate-500">Every non-cash payment is settled.</p>
          ) : (
            <DataTable className="border-0 rounded-none">
              <thead className={HEAD}>
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Sale</th>
                  <th className="px-3 py-2">Method</th>
                  <th className="px-3 py-2">Reference</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(query.data?.unsettledPayments ?? []).map((p) => (
                  <tr key={p.id}>
                    <td className="px-3 py-2">{formatSriLankaDate(p.recordedAt)}</td>
                    <td className="px-3 py-2 font-mono">{p.sale.saleNumber}</td>
                    <td className="px-3 py-2">
                      {p.method} <Badge>{p.verificationMode}</Badge>
                    </td>
                    <td className="px-3 py-2 font-mono">{p.referenceNo ?? 'None'}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(p.amountMinor)}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

const DIMENSION_LABELS: Record<ReportDimension, string> = {
  day: 'Day',
  month: 'Month',
  branch: 'Branch',
  cashier: 'Cashier',
  category: 'Category',
  product: 'Product',
};
const METRIC_LABELS: Record<ReportMetric, string> = {
  invoiceCount: 'Invoices',
  quantity: 'Quantity',
  netSalesMinor: 'Net sales',
  taxMinor: 'Tax',
  discountMinor: 'Line discounts',
  cogsMinor: 'COGS',
  grossProfitMinor: 'Gross profit',
};

interface Definition {
  dimensions: ReportDimension[];
  metrics: ReportMetric[];
  branchId?: string;
  from: string;
  to: string;
}

function ReportBuilderTab(): React.JSX.Element {
  const money = useMoney();
  const qc = useQueryClient();
  const { session, activeBranch } = useSession();
  const canExport = session?.user.permissions.includes(PERMISSIONS.REPORTS_EXPORT) ?? false;
  const [range, setRange] = React.useState(() => {
    const to = colomboToday();
    return { from: `${to.slice(0, 7)}-01`, to };
  });
  const [dimensions, setDimensions] = React.useState<ReportDimension[]>(['category']);
  const [metrics, setMetrics] = React.useState<ReportMetric[]>(['quantity', 'netSalesMinor']);
  const [allBranches, setAllBranches] = React.useState(false);
  const [name, setName] = React.useState('');

  const definition = (): Definition => ({
    dimensions,
    metrics,
    branchId: allBranches ? undefined : activeBranch?.id,
    ...rangeOf(range.from, range.to),
  });
  const run = useMutation({
    mutationFn: async () =>
      apiFetch<{
        basis: string;
        dimensions: ReportDimension[];
        metrics: ReportMetric[];
        truncated: boolean;
        rows: Array<Record<string, string | number>>;
      }>('/finance/report-builder/run', { method: 'POST', body: JSON.stringify(definition()) }),
  });
  const saved = useQuery({
    queryKey: ['saved-reports'],
    queryFn: () =>
      apiFetch<Array<{ id: string; name: string; definition: Definition }>>(
        '/finance/saved-reports',
      ),
  });
  const save = useMutation({
    mutationFn: async () =>
      apiFetch('/finance/saved-reports', {
        method: 'POST',
        body: JSON.stringify({ name, definition: definition() }),
      }),
    onSuccess: async () => {
      setName('');
      await qc.invalidateQueries({ queryKey: ['saved-reports'] });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiFetch(`/finance/saved-reports/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['saved-reports'] }),
  });
  const exportCsv = useMutation({
    mutationFn: async () => {
      const csv = await apiFetch<string>('/finance/report-builder/export.csv', {
        method: 'POST',
        body: JSON.stringify(definition()),
      });
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `nexora-report-${range.from}-${range.to}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    },
  });
  const toggle = <T,>(list: T[], item: T) =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
  const error = run.error ?? save.error ?? remove.error ?? exportCsv.error;
  const localDate = (iso: string) =>
    new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
  const ready = dimensions.length > 0 && metrics.length > 0 && Boolean(range.from && range.to);

  return (
    <div className="space-y-4">
      {error ? <Alert tone="danger">{errorText(error)}</Alert> : null}
      <Card>
        <CardContent className="space-y-3 text-xs">
          <div className="flex flex-wrap items-end gap-4">
            <DateRange {...range} onChange={(from, to) => setRange({ from, to })} />
            <label className="flex h-9 items-center gap-2">
              <input
                type="checkbox"
                checked={allBranches}
                onChange={(e) => setAllBranches(e.target.checked)}
              />
              All my branches
            </label>
          </div>
          <fieldset className="flex flex-wrap gap-3">
            <legend className="font-semibold text-slate-700">Group by (up to 3)</legend>
            {REPORT_DIMENSIONS.map((d) => (
              <label key={d} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={dimensions.includes(d)}
                  disabled={!dimensions.includes(d) && dimensions.length >= 3}
                  onChange={() => setDimensions((x) => toggle(x, d))}
                />
                {DIMENSION_LABELS[d]}
              </label>
            ))}
          </fieldset>
          <fieldset className="flex flex-wrap gap-3">
            <legend className="font-semibold text-slate-700">Show</legend>
            {REPORT_METRICS.map((m) => (
              <label key={m} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={metrics.includes(m)}
                  onChange={() => setMetrics((x) => toggle(x, m))}
                />
                {METRIC_LABELS[m]}
              </label>
            ))}
          </fieldset>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              disabled={!ready || run.isPending}
              onClick={() => run.mutate()}
            >
              Run Report
            </Button>
            {canExport ? (
              <Button
                variant="outline"
                disabled={!ready || exportCsv.isPending}
                onClick={() => exportCsv.mutate()}
              >
                Export CSV
              </Button>
            ) : null}
            <Input
              className="w-48"
              aria-label="Report name"
              placeholder="Report name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Button
              variant="outline"
              disabled={!ready || name.trim().length < 3 || save.isPending}
              onClick={() => save.mutate()}
            >
              Save Report
            </Button>
          </div>
          {(saved.data ?? []).map((r) => (
            <span key={r.id} className="mr-3 inline-flex items-center gap-1">
              <button
                type="button"
                className="text-blue-700 underline"
                onClick={() => {
                  setDimensions(r.definition.dimensions);
                  setMetrics(r.definition.metrics);
                  setAllBranches(!r.definition.branchId);
                  setRange({ from: localDate(r.definition.from), to: localDate(r.definition.to) });
                }}
              >
                {r.name}
              </button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Delete ${r.name}`}
                onClick={() => remove.mutate(r.id)}
              >
                Delete
              </Button>
            </span>
          ))}
        </CardContent>
      </Card>
      {run.data ? (
        <>
          <p className="text-xs text-slate-600">
            {run.data.basis}
            {run.data.truncated ? ' Only the first rows are shown; narrow the report.' : ''}
          </p>
          {run.data.rows.length === 0 ? (
            <EmptyState title="No sales found" description="Try a wider date range." />
          ) : (
            <DataTable>
              <thead className={HEAD}>
                <tr>
                  {run.data.dimensions.map((d) => (
                    <th key={d} className="px-3 py-2">
                      {DIMENSION_LABELS[d]}
                    </th>
                  ))}
                  {run.data.metrics.map((m) => (
                    <th key={m} className="px-3 py-2 text-right">
                      {METRIC_LABELS[m]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {run.data.rows.map((row, i) => (
                  <tr key={i}>
                    {run.data.dimensions.map((d) => (
                      <td key={d} className="px-3 py-2">
                        {row[d]}
                      </td>
                    ))}
                    {run.data.metrics.map((m) => (
                      <td key={m} className="px-3 py-2 text-right tabular-nums">
                        {m.endsWith('Minor') ? money(Number(row[m])) : row[m]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </DataTable>
          )}
        </>
      ) : null}
    </div>
  );
}

const TABS = [
  { key: 'balances', label: 'Receivables & Payables', view: BalancesTab },
  { key: 'cash-flow', label: 'Cash Flow & Margin', view: CashFlowTab },
  { key: 'settlement', label: 'Payment Settlement', view: SettlementTab },
  { key: 'builder', label: 'Report Builder', view: ReportBuilderTab },
] as const;

export function FinancePage(): React.JSX.Element {
  const [tab, setTab] = React.useState<(typeof TABS)[number]['key']>('balances');
  const View = TABS.find((t) => t.key === tab)!.view;
  return (
    <div className="space-y-4">
      <h1 className="text-base font-bold text-slate-900">Finance & Settlement</h1>
      <div className="flex flex-wrap gap-2" role="tablist">
        {TABS.map((t) => (
          <Button
            key={t.key}
            size="sm"
            role="tab"
            aria-selected={tab === t.key}
            variant={tab === t.key ? 'secondary' : 'outline'}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </Button>
        ))}
      </div>
      <View />
    </div>
  );
}
