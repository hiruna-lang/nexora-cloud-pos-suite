import * as React from 'react';
import { formatCurrencyMinor } from '@nexora/money';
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
} from '@nexora/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSaleQuote } from '../../lib/useSaleQuote';
import { useSession } from '../../context/SessionContext';
import { apiFetch, generateIdempotencyKey } from '../../lib/api';
import { StockActions } from './StockActions';

interface LaneLine {
  variantId: string;
  sku: string;
  name: string;
  quantityDecimal: string;
  unitPriceMinor: number;
  scanMode: string;
  fefoBatchNumber?: string;
}

export function SupermarketLanePage(): React.JSX.Element {
  const { session, activeBranch, activeWarehouseId, activeTerminalId } = useSession();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [scanCode, setScanCode] = React.useState('');
  const [lines, setLines] = React.useState<LaneLine[]>([]);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const shiftsQuery = useQuery({
    queryKey: ['sm-shifts', activeBranch?.id],
    queryFn: () =>
      apiFetch<Array<{ id: string; status: string; terminalId: string }>>(
        `/shifts?branchId=${activeBranch?.id ?? ''}`,
      ),
    enabled: Boolean(activeBranch?.id),
  });
  const openShift = shiftsQuery.data?.find(
    (s) => s.status === 'OPEN' && (!activeTerminalId || s.terminalId === activeTerminalId),
  );

  const scanMutation = useMutation({
    mutationFn: (code: string) =>
      apiFetch<{
        scanMode: string;
        quantityDecimal: string;
        variant: { id: string; sku: string; name: string; sellingPriceMinor: number };
        fefoBatch?: { batchNumber: string } | null;
      }>(`/supermarket/scan/${encodeURIComponent(code)}?warehouseId=${activeWarehouseId ?? ''}`),
    onSuccess: (res) => {
      setScanCode('');
      setFeedback(null);
      setLines((prev) => [
        ...prev,
        {
          variantId: res.variant.id,
          sku: res.variant.sku,
          name: res.variant.name,
          quantityDecimal: res.quantityDecimal,
          unitPriceMinor: res.variant.sellingPriceMinor,
          scanMode: res.scanMode,
          fefoBatchNumber: res.fefoBatch?.batchNumber,
        },
      ]);
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Item not found' }),
  });

  const saleLines = lines.map((l) => ({
    variantId: l.variantId,
    quantityDecimal: l.quantityDecimal,
    discount: { type: 'NONE' },
  }));
  const quote = useSaleQuote(
    lines.length > 0 && activeBranch ? { branchId: activeBranch.id, lines: saleLines } : null,
  );

  const checkoutMutation = useMutation({
    mutationFn: (holdOnly: boolean) => {
      if (!activeBranch || !activeWarehouseId || !activeTerminalId || !openShift) {
        throw new Error('Open a register shift first.');
      }
      if (!holdOnly && (!quote.totals || !quote.ready)) {
        throw new Error('Wait for the server total.');
      }
      const totalMinor = quote.totals?.grandTotalMinor ?? 0;
      return apiFetch('/sales/checkout', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: generateIdempotencyKey('sm-lane'),
          branchId: activeBranch.id,
          warehouseId: activeWarehouseId,
          terminalId: activeTerminalId,
          registerShiftId: openShift.id,
          applyPromotions: true,
          holdOnly,
          lines: saleLines,
          payments: holdOnly
            ? []
            : [{ method: 'CASH', amountMinor: totalMinor, tenderedMinor: totalMinor }],
        }),
      });
    },
    onSuccess: (_res, holdOnly) => {
      setLines([]);
      setFeedback({
        tone: 'success',
        text: holdOnly ? 'Transaction suspended (HELD).' : 'Supermarket checkout lane sale confirmed.',
      });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Checkout failed' }),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-base font-bold text-slate-900">
          Supermarket High-Speed Checkout Lane (PLU & Scale Barcodes)
        </h1>
        <Badge tone={openShift ? 'success' : 'warning'}>
          {openShift ? 'Lane Register OPEN' : 'Open Shift Required'}
        </Badge>
      </div>
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>Scan EAN-13 / Weight-Embedded (20...) / Price-Embedded (21...) / PLU</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (scanCode.trim()) scanMutation.mutate(scanCode.trim());
            }}
            className="flex gap-2"
          >
            <Input
              value={scanCode}
              onChange={(e) => setScanCode(e.target.value)}
              placeholder="Scan barcode, weighing-scale label, or enter PLU code & press Enter..."
              className="font-mono"
            />
            <Button type="submit" variant="secondary" disabled={scanMutation.isPending}>
              Scan / Add
            </Button>
          </form>

          <DataTable>
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">SKU</th>
                <th className="px-3 py-2">Item</th>
                <th className="px-3 py-2">Mode / FEFO</th>
                <th className="px-3 py-2 text-right">Qty / Weight</th>
                <th className="px-3 py-2 text-right">Unit Price</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {lines.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-slate-500">
                    Ready for continuous scanning. Decimal weights (kg) and price-embedded barcodes parse automatically.
                  </td>
                </tr>
              ) : (
                lines.map((l, idx) => (
                  <tr key={`${l.variantId}-${idx}`}>
                    <td className="px-3 py-2 font-mono">{l.sku}</td>
                    <td className="px-3 py-2 font-medium">{l.name}</td>
                    <td className="px-3 py-2">
                      <Badge>{l.scanMode}</Badge>{' '}
                      {l.fefoBatchNumber ? (
                        <span className="font-mono text-[11px] text-slate-500">
                          Batch: {l.fefoBatchNumber}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">{l.quantityDecimal}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(l.unitPriceMinor, currency)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </DataTable>

          {quote.error ? <Alert tone="danger">{quote.error.message}</Alert> : null}
          {quote.totals ? (
            <div className="flex justify-end gap-6 text-sm">
              <span>
                Tax{' '}
                <span className="tabular-nums">
                  {formatCurrencyMinor(quote.totals.taxTotalMinor, currency)}
                </span>
              </span>
              <span className="font-bold">
                TOTAL{' '}
                <span className="tabular-nums">
                  {formatCurrencyMinor(quote.totals.grandTotalMinor, currency)}
                </span>
              </span>
            </div>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              disabled={lines.length === 0 || !openShift}
              onClick={() => checkoutMutation.mutate(true)}
            >
              Suspend Bill
            </Button>
            <Button
              variant="secondary"
              disabled={
                lines.length === 0 || !openShift || !quote.ready || checkoutMutation.isPending
              }
              onClick={() => checkoutMutation.mutate(false)}
            >
              Complete Cash Checkout
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function SupermarketOpsPage(): React.JSX.Element {
  const { session, activeBranch, activeWarehouseId } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const batchesQuery = useQuery({
    queryKey: ['sm-batches', activeWarehouseId],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          batchNumber: string;
          expiryDate?: string | null;
          quantityOnHand: string;
          isExpired: boolean;
          isNearExpiry: boolean;
          isQuarantined: boolean;
          isRecalled: boolean;
          variant: { sku: string; name: string };
        }>
      >(`/supermarket/batches?warehouseId=${activeWarehouseId ?? ''}`),
    enabled: Boolean(activeWarehouseId),
  });

  const reorderQuery = useQuery({
    queryKey: ['sm-reorder', activeWarehouseId],
    queryFn: () =>
      apiFetch<
        Array<{
          variantId: string;
          sku: string;
          name: string;
          department: string;
          quantityOnHand: number;
          reorderLevel: number;
          suggestedOrderQty: number;
        }>
      >(`/supermarket/reorder-suggestions?warehouseId=${activeWarehouseId ?? ''}`),
    enabled: Boolean(activeWarehouseId),
  });

  const reportsQuery = useQuery({
    queryKey: ['sm-ops-reports', activeBranch?.id],
    queryFn: () =>
      apiFetch<{
        departments: Array<{
          department: string;
          unitsSold: number;
          revenueMinor: number;
          grossProfitMinor: number;
          marginPercent: number;
        }>;
        hourlySales: Array<{ hourColombo: number; invoiceCount: number; revenueMinor: number }>;
        cashierPerformance: Array<{
          cashierId: string;
          fullName: string;
          invoiceCount: number;
          itemsScanned: number;
          revenueMinor: number;
        }>;
      }>(`/supermarket/reports/operations?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const scaleQuery = useQuery({
    queryKey: ['sm-scale-cfg'],
    queryFn: () =>
      apiFetch<{ weightPrefix: string; pricePrefix: string; itemDigits: number; valueDigits: number }>(
        '/supermarket/scale-config',
      ),
  });

  const quarantineMutation = useMutation({
    mutationFn: ({ batchId, isQuarantined }: { batchId: string; isQuarantined: boolean }) =>
      apiFetch(`/supermarket/batches/${batchId}/restriction`, {
        method: 'PATCH',
        body: JSON.stringify({ isQuarantined }),
      }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Batch quarantine restriction updated.' });
      await qc.invalidateQueries({ queryKey: ['sm-batches'] });
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-base font-bold text-slate-900">
          Supermarket Operations — FEFO Batches, Expiry Alerts, Reorder & Analytics
        </h1>
        {scaleQuery.data ? (
          <Badge tone="info">
            Scale Format: Weight {scaleQuery.data.weightPrefix} / Price {scaleQuery.data.pricePrefix}
          </Badge>
        ) : null}
      </div>
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}
      <StockActions />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle>FEFO Batch Inventory & Expiry Restrictions</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Batch / Item</th>
                  <th className="px-3 py-2">Expiry</th>
                  <th className="px-3 py-2 text-right">Qty</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(batchesQuery.data ?? []).map((b) => (
                  <tr key={b.id}>
                    <td className="px-3 py-2">
                      <div className="font-mono font-semibold">{b.batchNumber}</div>
                      <div className="text-slate-600">{b.variant.name}</div>
                    </td>
                    <td className="px-3 py-2">{b.expiryDate ? formatSriLankaDate(b.expiryDate) : 'No Expiry'}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{Number(b.quantityOnHand)}</td>
                    <td className="px-3 py-2">
                      <Badge
                        tone={
                          b.isExpired || b.isQuarantined || b.isRecalled
                            ? 'danger'
                            : b.isNearExpiry
                              ? 'warning'
                              : 'success'
                        }
                      >
                        {b.isExpired
                          ? 'EXPIRED (BLOCKED)'
                          : b.isQuarantined
                            ? 'QUARANTINED'
                            : b.isNearExpiry
                              ? 'NEAR EXPIRY'
                              : 'SELLABLE'}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          quarantineMutation.mutate({ batchId: b.id, isQuarantined: !b.isQuarantined })
                        }
                      >
                        {b.isQuarantined ? 'Release' : 'Quarantine'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Automatic Reorder Suggestions (Below Reorder Level)</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">SKU / Item</th>
                  <th className="px-3 py-2 text-right">On Hand</th>
                  <th className="px-3 py-2 text-right">Reorder</th>
                  <th className="px-3 py-2 text-right">Suggested Qty</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(reorderQuery.data ?? []).map((r) => (
                  <tr key={r.variantId}>
                    <td className="px-3 py-2">
                      <div className="font-mono">{r.sku}</div>
                      <div className="text-slate-600">{r.name}</div>
                    </td>
                    <td className="px-3 py-2 text-right text-red-700 font-semibold tabular-nums">
                      {r.quantityOnHand}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.reorderLevel}</td>
                    <td className="px-3 py-2 text-right font-bold tabular-nums">{r.suggestedOrderQty}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card>
          <CardHeader><CardTitle>Department Profitability</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Dept</th>
                  <th className="px-3 py-2 text-right">Revenue</th>
                  <th className="px-3 py-2 text-right">Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(reportsQuery.data?.departments ?? []).map((d) => (
                  <tr key={d.department}>
                    <td className="px-3 py-2 font-medium">{d.department}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(d.revenueMinor, currency)}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{d.marginPercent}%</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Hourly Sales (Asia/Colombo)</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Hour</th>
                  <th className="px-3 py-2 text-right">Bills</th>
                  <th className="px-3 py-2 text-right">Sales</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(reportsQuery.data?.hourlySales ?? []).map((h) => (
                  <tr key={h.hourColombo}>
                    <td className="px-3 py-2 font-mono">
                      {String(h.hourColombo).padStart(2, '0')}:00
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{h.invoiceCount}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(h.revenueMinor, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Cashier Lane Performance</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Cashier</th>
                  <th className="px-3 py-2 text-right">Bills</th>
                  <th className="px-3 py-2 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(reportsQuery.data?.cashierPerformance ?? []).map((c) => (
                  <tr key={c.cashierId}>
                    <td className="px-3 py-2 font-medium">{c.fullName}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{c.invoiceCount}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(c.revenueMinor, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
