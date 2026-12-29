import * as React from 'react';
import { formatCurrencyMinor, parseMajorToMinor } from '@nexora/money';
import { formatSriLankaDate, formatSriLankaDateTime } from '@nexora/utilities';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Modal,
} from '@nexora/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../context/SessionContext';
import { apiFetch, generateIdempotencyKey } from '../../lib/api';

export function BakeryProductionPage(): React.JSX.Element {
  const { session, activeBranch, activeWarehouseId } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [batchModal, setBatchModal] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );
  const [form, setForm] = React.useState({
    finishedVariantId: '',
    plannedQtyDecimal: '20',
    actualQtyDecimal: '19',
    lossQtyDecimal: '1',
    shelfLifeDays: '3',
    notes: 'Morning bake batch',
  });

  const batchesQuery = useQuery({
    queryKey: ['bakery-batches', activeBranch?.id],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          batchNumber: string;
          finishedProductName: string;
          sku: string;
          plannedQty: string;
          actualQty: string;
          lossQty: string;
          ingredientCostMinor: number;
          unitBatchCostMinor: number;
          mfgDate: string;
          expiryDate: string | null;
          status: string;
        }>
      >(`/bakery/batches?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const summaryQuery = useQuery({
    queryKey: ['bakery-summary', activeBranch?.id],
    queryFn: () =>
      apiFetch<{
        totalBatches: number;
        totalIngredientCostMinor: number;
        totalActualUnitsProduced: number;
        averageYieldPct: number;
      }>(`/bakery/reports/summary?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const leftoversQuery = useQuery({
    queryKey: ['bakery-leftovers', activeWarehouseId],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          batchNumber: string;
          variantName: string;
          quantityOnHand: number;
          expiryDate: string | null;
          isExpired: boolean;
          hoursToExpiry: number | null;
        }>
      >(`/bakery/leftovers?warehouseId=${activeWarehouseId ?? ''}`),
    enabled: Boolean(activeWarehouseId),
  });

  const [planResult, setPlanResult] = React.useState<{
    allIngredientsAvailable: boolean;
    requirements: Array<{
      ingredientVariantId: string;
      name: string;
      requiredQty: number;
      availableQty: number;
      shortageQty: number;
      feasible: boolean;
    }>;
  } | null>(null);

  const planMutation = useMutation({
    mutationFn: () =>
      apiFetch<{
        allIngredientsAvailable: boolean;
        requirements: Array<{
          ingredientVariantId: string;
          name: string;
          requiredQty: number;
          availableQty: number;
          shortageQty: number;
          feasible: boolean;
        }>;
      }>('/bakery/planner/calculate', {
        method: 'POST',
        body: JSON.stringify({
          warehouseId: activeWarehouseId,
          targets: [
            {
              finishedVariantId:
                form.finishedVariantId || productsQuery.data?.items[0]?.variants[0]?.id,
              plannedQtyDecimal: form.plannedQtyDecimal.trim() || '10',
            },
          ],
        }),
      }),
    onSuccess: (res) => setPlanResult(res),
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Plan failed' }),
  });

  const productsQuery = useQuery({
    queryKey: ['bakery-variants'],
    queryFn: () =>
      apiFetch<{ items: Array<{ variants: Array<{ id: string; sku: string; name: string }> }> }>(
        '/products?pageSize=100',
      ),
    enabled: batchModal,
  });

  const runBatchMutation = useMutation({
    mutationFn: () =>
      apiFetch('/bakery/batches/execute', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: generateIdempotencyKey('bak-prd'),
          branchId: activeBranch?.id,
          warehouseId: activeWarehouseId,
          finishedVariantId:
            form.finishedVariantId || productsQuery.data?.items[0]?.variants[0]?.id,
          plannedQtyDecimal: form.plannedQtyDecimal.trim(),
          actualQtyDecimal: form.actualQtyDecimal.trim(),
          lossQtyDecimal: form.lossQtyDecimal.trim(),
          shelfLifeDays: Number(form.shelfLifeDays) || 3,
          notes: form.notes.trim() || undefined,
        }),
      }),
    onSuccess: async () => {
      setBatchModal(false);
      setFeedback({
        tone: 'success',
        text: 'Production batch completed: raw ingredients deducted once and finished stock + shelf-life batch created.',
      });
      await qc.invalidateQueries({ queryKey: ['bakery-batches'] });
      await qc.invalidateQueries({ queryKey: ['bakery-summary'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const variants = (productsQuery.data?.items ?? []).flatMap((p) => p.variants);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            Bakery Production Batches, Yield &amp; Shelf Life
          </h1>
          <p className="text-xs text-slate-600">
            Atomic BOM consumption converts raw materials into daily finished batches. Retail counter sales deduct finished stock only — never deducting raw ingredients twice.
          </p>
        </div>
        <Button size="sm" onClick={() => setBatchModal(true)}>
          Execute Production Batch
        </Button>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-3">
            <div className="text-[11px] text-slate-500 uppercase">Production Batches</div>
            <div className="text-lg font-bold tabular-nums">{summaryQuery.data?.totalBatches ?? 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="text-[11px] text-slate-500 uppercase">Units Produced</div>
            <div className="text-lg font-bold tabular-nums">
              {summaryQuery.data?.totalActualUnitsProduced ?? 0}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="text-[11px] text-slate-500 uppercase">Average Yield</div>
            <div className="text-lg font-bold tabular-nums text-emerald-700">
              {summaryQuery.data?.averageYieldPct ?? 100}%
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="text-[11px] text-slate-500 uppercase">Total Ingredient Cost</div>
            <div className="text-lg font-bold tabular-nums">
              {formatCurrencyMinor(summaryQuery.data?.totalIngredientCostMinor ?? 0, currency)}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Completed Production Batches ({batchesQuery.data?.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2 text-left">Batch #</th>
                <th className="px-3 py-2 text-left">Finished Good</th>
                <th className="px-3 py-2 text-right">Planned / Actual / Loss</th>
                <th className="px-3 py-2 text-right">Unit Cost</th>
                <th className="px-3 py-2 text-left">Mfg / Best Before</th>
                <th className="px-3 py-2 text-left">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(batchesQuery.data ?? []).map((b) => (
                <tr key={b.id}>
                  <td className="px-3 py-2 font-mono font-medium">{b.batchNumber}</td>
                  <td className="px-3 py-2 font-medium">{b.finishedProductName}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {Number(b.plannedQty)} / {Number(b.actualQty)} / {Number(b.lossQty)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCurrencyMinor(b.unitBatchCostMinor, currency)}
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {formatSriLankaDate(b.mfgDate)} →{' '}
                    {b.expiryDate ? formatSriLankaDate(b.expiryDate) : '—'}
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone="success">{b.status}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle>BAK-01 — BOM Production Planner (Non-Deducting Check)</CardTitle>
            <Button
              size="sm"
              variant="outline"
              disabled={planMutation.isPending}
              onClick={() => planMutation.mutate()}
            >
              Calculate Ingredients
            </Button>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {planResult ? (
              <>
                <Alert tone={planResult.allIngredientsAvailable ? 'success' : 'warning'}>
                  {planResult.allIngredientsAvailable
                    ? 'All BOM ingredients are in stock for planned batch.'
                    : 'Ingredient shortage detected before baking.'}
                </Alert>
                {planResult.requirements.map((r) => (
                  <div
                    key={r.ingredientVariantId}
                    className="flex items-center justify-between border-b border-slate-100 py-1"
                  >
                    <span className="font-medium">{r.name}</span>
                    <span className="tabular-nums">
                      Req {r.requiredQty} / Avail {r.availableQty}
                      {r.shortageQty > 0 ? ` (Short ${r.shortageQty})` : ''}
                    </span>
                  </div>
                ))}
              </>
            ) : (
              <div className="text-slate-500">
                Click Calculate Ingredients to check warehouse raw material readiness against BOM
                recipes without triggering premature stock deductions.
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>BAK-04 — Outlet / Leftover &amp; Shelf-Life Batch Trace ({leftoversQuery.data?.length ?? 0})</CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left">Batch #</th>
                  <th className="px-3 py-2 text-left">Item</th>
                  <th className="px-3 py-2 text-right">On Hand</th>
                  <th className="px-3 py-2 text-left">Expiry Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {(leftoversQuery.data ?? []).slice(0, 10).map((l) => (
                  <tr key={l.id}>
                    <td className="px-3 py-2 font-mono">{l.batchNumber}</td>
                    <td className="px-3 py-2 font-medium">{l.variantName}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{l.quantityOnHand}</td>
                    <td className="px-3 py-2">
                      <Badge tone={l.isExpired ? 'danger' : 'warning'}>
                        {l.isExpired
                          ? 'EXPIRED'
                          : l.hoursToExpiry !== null
                            ? `${l.hoursToExpiry}h left`
                            : 'Active'}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </div>

      <Modal open={batchModal} onClose={() => setBatchModal(false)} title="Execute BOM Production Batch">
        <div className="space-y-3">
          <div>
            <Label>Finished Bakery Product (Must have BOM Recipe configured)</Label>
            <select
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              value={form.finishedVariantId}
              onChange={(e) => setForm({ ...form, finishedVariantId: e.target.value })}
            >
              <option value="">Select finished product...</option>
              {variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.sku})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label>Planned Qty</Label>
              <Input
                value={form.plannedQtyDecimal}
                onChange={(e) => setForm({ ...form, plannedQtyDecimal: e.target.value })}
              />
            </div>
            <div>
              <Label>Actual Yield</Label>
              <Input
                value={form.actualQtyDecimal}
                onChange={(e) => setForm({ ...form, actualQtyDecimal: e.target.value })}
              />
            </div>
            <div>
              <Label>Loss Qty</Label>
              <Input
                value={form.lossQtyDecimal}
                onChange={(e) => setForm({ ...form, lossQtyDecimal: e.target.value })}
              />
            </div>
          </div>
          <div>
            <Label>Shelf Life (Days)</Label>
            <Input
              value={form.shelfLifeDays}
              onChange={(e) => setForm({ ...form, shelfLifeDays: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setBatchModal(false)}>
              Cancel
            </Button>
            <Button size="sm" disabled={runBatchMutation.isPending} onClick={() => runBatchMutation.mutate()}>
              Run Production Batch
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function BakeryCustomCakesPage(): React.JSX.Element {
  const { session, activeBranch } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [modal, setModal] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );
  const [form, setForm] = React.useState({
    customerId: '',
    cakeDescription: '2kg Chocolate Ribbon Birthday Cake',
    sizeLabel: '2kg / 10-inch',
    flavour: 'Belgian Chocolate',
    decorationNotes: 'Gold drip with fresh berries',
    customMessage: 'Happy Birthday!',
    totalMajor: '12500.00',
    depositMajor: '5000.00',
  });

  const cakesQuery = useQuery({
    queryKey: ['bakery-cakes', activeBranch?.id],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          orderNumber: string;
          customerName: string;
          cakeDescription: string;
          sizeLabel: string;
          flavour: string;
          collectionAt: string;
          totalMinor: number;
          paidTotalMinor: number;
          balanceDueMinor: number;
          status: string;
        }>
      >(`/bakery/cakes?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const customersQuery = useQuery({
    queryKey: ['bakery-customers'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; name: string }> }>('/customers?pageSize=100'),
    enabled: modal,
  });

  const createCakeMutation = useMutation({
    mutationFn: () =>
      apiFetch('/bakery/cakes', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranch?.id,
          customerId: form.customerId || customersQuery.data?.items[0]?.id,
          cakeDescription: form.cakeDescription.trim(),
          sizeLabel: form.sizeLabel.trim(),
          flavour: form.flavour.trim(),
          decorationNotes: form.decorationNotes.trim() || undefined,
          customMessage: form.customMessage.trim() || undefined,
          collectionAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
          totalMinor: parseMajorToMinor(form.totalMajor),
          advanceDepositMinor: parseMajorToMinor(form.depositMajor),
        }),
      }),
    onSuccess: async () => {
      setModal(false);
      setFeedback({ tone: 'success', text: 'Custom cake order added to production calendar.' });
      await qc.invalidateQueries({ queryKey: ['bakery-cakes'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            Custom Cake Orders &amp; Production Calendar
          </h1>
          <p className="text-xs text-slate-600">
            Track bespoke cake flavours, inscription messages, advance deposits, and scheduled collection dates.
          </p>
        </div>
        <Button size="sm" onClick={() => setModal(true)}>
          New Custom Cake Order
        </Button>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>Scheduled Cake Orders ({cakesQuery.data?.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2 text-left">Order #</th>
                <th className="px-3 py-2 text-left">Customer</th>
                <th className="px-3 py-2 text-left">Cake / Flavour / Size</th>
                <th className="px-3 py-2 text-left">Collection</th>
                <th className="px-3 py-2 text-right">Total / Paid / Due</th>
                <th className="px-3 py-2 text-left">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(cakesQuery.data ?? []).map((c) => (
                <tr key={c.id}>
                  <td className="px-3 py-2 font-mono">{c.orderNumber}</td>
                  <td className="px-3 py-2 font-medium">{c.customerName}</td>
                  <td className="px-3 py-2">
                    <div className="font-medium">{c.cakeDescription}</div>
                    <div className="text-[11px] text-slate-500">
                      {c.flavour} • {c.sizeLabel}
                    </div>
                  </td>
                  <td className="px-3 py-2 tabular-nums">{formatSriLankaDateTime(c.collectionAt)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCurrencyMinor(c.totalMinor, currency)} /{' '}
                    {formatCurrencyMinor(c.paidTotalMinor, currency)} /{' '}
                    <span className="font-semibold text-amber-700">
                      {formatCurrencyMinor(c.balanceDueMinor, currency)}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={c.status === 'COLLECTED' ? 'success' : 'warning'}>{c.status}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Modal open={modal} onClose={() => setModal(false)} title="Create Custom Cake Order">
        <div className="space-y-3">
          <div>
            <Label>Customer</Label>
            <select
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              value={form.customerId}
              onChange={(e) => setForm({ ...form, customerId: e.target.value })}
            >
              <option value="">Select customer...</option>
              {(customersQuery.data?.items ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label>Cake Description</Label>
            <Input
              value={form.cakeDescription}
              onChange={(e) => setForm({ ...form, cakeDescription: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Size</Label>
              <Input
                value={form.sizeLabel}
                onChange={(e) => setForm({ ...form, sizeLabel: e.target.value })}
              />
            </div>
            <div>
              <Label>Flavour</Label>
              <Input
                value={form.flavour}
                onChange={(e) => setForm({ ...form, flavour: e.target.value })}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Total ({currency})</Label>
              <Input
                value={form.totalMajor}
                onChange={(e) => setForm({ ...form, totalMajor: e.target.value })}
              />
            </div>
            <div>
              <Label>Advance Deposit ({currency})</Label>
              <Input
                value={form.depositMajor}
                onChange={(e) => setForm({ ...form, depositMajor: e.target.value })}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setModal(false)}>
              Cancel
            </Button>
            <Button size="sm" disabled={createCakeMutation.isPending} onClick={() => createCakeMutation.mutate()}>
              Save Cake Order
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
