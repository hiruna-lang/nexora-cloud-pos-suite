import * as React from 'react';
import { formatCurrencyMinor } from '@nexora/money';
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
import { QuickForm } from '../../components/QuickForm';
import { useProductOptions } from '../../lib/useProductOptions';
import { BeautyProfiles } from './BeautyProfiles';

export function CosmeticsOpsPage(): React.JSX.Element {
  const { session, activeWarehouseId } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [search, setSearch] = React.useState('');
  const [specOpen, setSpecOpen] = React.useState(false);
  const { products: productOptions } = useProductOptions(specOpen);
  const [transferModal, setTransferModal] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );
  const [transferForm, setTransferForm] = React.useState({
    variantId: '',
    stockKind: 'TESTER',
    quantityDecimal: '1',
    notes: 'Counter display tester unit',
  });

  const catalogueQuery = useQuery({
    queryKey: ['cosmetics-catalogue', search],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          shadeName: string | null;
          shadeHex: string | null;
          fragranceFamily: string | null;
          skinType: string | null;
          paoMonths: number | null;
          product: { id: string; name: string; brand?: { name: string } | null };
          testerSummary: Array<{
            variantId: string;
            sku: string;
            sellableQty: number;
            nonSellableTesterQty: number;
            nonSellableSampleQty: number;
          }>;
        }>
      >(`/cosmetics/catalogue?query=${encodeURIComponent(search)}`),
  });

  const testersQuery = useQuery({
    queryKey: ['cosmetics-testers', activeWarehouseId],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          variantId: string;
          variantName: string;
          sku: string;
          shadeName: string | null;
          stockKind: string;
          quantityOnHand: string;
          consumedQty: string;
        }>
      >(`/cosmetics/testers?warehouseId=${activeWarehouseId ?? ''}`),
  });

  const reportsQuery = useQuery({
    queryKey: ['cosmetics-reports'],
    queryFn: () =>
      apiFetch<{
        brandProfitability: Array<{
          brandName: string;
          unitsSold: number;
          revenueMinor: number;
          grossProfitMinor: number;
        }>;
      }>('/cosmetics/reports/analytics'),
  });

  const productsQuery = useQuery({
    queryKey: ['cosmetics-variants'],
    queryFn: () =>
      apiFetch<{ items: Array<{ variants: Array<{ id: string; sku: string; name: string }> }> }>(
        '/products?pageSize=100',
      ),
    enabled: transferModal,
  });

  const transferMutation = useMutation({
    mutationFn: () =>
      apiFetch('/cosmetics/testers/transfer', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: generateIdempotencyKey('cos-tst'),
          warehouseId: activeWarehouseId,
          variantId: transferForm.variantId || productsQuery.data?.items[0]?.variants[0]?.id,
          stockKind: transferForm.stockKind,
          quantityDecimal: transferForm.quantityDecimal.trim(),
          notes: transferForm.notes.trim() || undefined,
        }),
      }),
    onSuccess: async () => {
      setTransferModal(false);
      setFeedback({
        tone: 'success',
        text: 'Units moved from sellable inventory into segregated non-sellable tester/sample stock.',
      });
      await qc.invalidateQueries({ queryKey: ['cosmetics-testers'] });
      await qc.invalidateQueries({ queryKey: ['cosmetics-catalogue'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const consumeMutation = useMutation({
    mutationFn: (payload: { variantId: string; stockKind: string }) =>
      apiFetch('/cosmetics/testers/consume', {
        method: 'POST',
        body: JSON.stringify({
          warehouseId: activeWarehouseId,
          variantId: payload.variantId,
          stockKind: payload.stockKind,
          quantityDecimal: '1',
          notes: 'Tester unit depleted at counter',
        }),
      }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Tester consumption logged.' });
      await qc.invalidateQueries({ queryKey: ['cosmetics-testers'] });
    },
  });

  const variants = (productsQuery.data?.items ?? []).flatMap((p) => p.variants);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            Cosmetics Shades, PAO &amp; Non-Sellable Tester Stock
          </h1>
          <p className="text-xs text-slate-600">
            Tester and sample stock is strictly segregated from sellable POS inventory. Reuses Fashion variants and Supermarket FEFO batches.
          </p>
        </div>
        <Button size="sm" onClick={() => setTransferModal(true)}>
          Transfer to Tester / Sample
        </Button>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle>Cosmetics Shade &amp; PAO Catalogue ({catalogueQuery.data?.length ?? 0})</CardTitle>
          <Input
            placeholder="Search shade, fragrance, product..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-64"
          />
          <QuickForm
            label="Set Shade Details"
            path="/cosmetics/specs"
            refreshKeys={['cosmetics-catalogue', 'cosmetics-reports']}
            onOpen={() => setSpecOpen(true)}
            fields={[
              { name: 'productId', label: 'Product', required: true, options: productOptions },
              { name: 'shade', label: 'Shade name' },
              { name: 'hex', label: 'Shade colour, such as #C2185B' },
              { name: 'fragrance', label: 'Fragrance family' },
              { name: 'skin', label: 'Skin type' },
              { name: 'pao', label: 'Months to use after opening' },
              { name: 'size', label: 'Pack size' },
            ]}
            toBody={(v) => ({
              productId: v['productId'],
              shadeName: v['shade'] || undefined,
              shadeHex: v['hex'] || undefined,
              fragranceFamily: v['fragrance'] || undefined,
              skinType: v['skin'] || undefined,
              paoMonths: v['pao'] ? Number(v['pao']) : undefined,
              packSizeLabel: v['size'] || undefined,
            })}
          />
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2 text-left">Product / Brand</th>
                <th className="px-3 py-2 text-left">Shade</th>
                <th className="px-3 py-2 text-left">Skin Type / PAO</th>
                <th className="px-3 py-2 text-right">Sellable</th>
                <th className="px-3 py-2 text-right">Non-Sellable Testers</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(catalogueQuery.data ?? []).map((item) => {
                const sellable = item.testerSummary.reduce((a, x) => a + x.sellableQty, 0);
                const testers = item.testerSummary.reduce(
                  (a, x) => a + x.nonSellableTesterQty + x.nonSellableSampleQty,
                  0,
                );
                return (
                  <tr key={item.id}>
                    <td className="px-3 py-2">
                      <div className="font-medium text-slate-900">{item.product.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {item.product.brand?.name ?? 'Standard Brand'}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <span className="inline-flex items-center gap-1.5">
                        {item.shadeHex ? (
                          <span
                            className="inline-block h-3 w-3 rounded border border-slate-300"
                            style={{ backgroundColor: item.shadeHex }}
                          />
                        ) : null}
                        {item.shadeName ?? item.fragranceFamily ?? 'Standard'}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      {item.skinType ?? 'All'} {item.paoMonths ? `• PAO ${item.paoMonths}M` : ''}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums font-medium">{sellable}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-amber-700">{testers}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Segregated Tester &amp; Sample Inventory</CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left">Item</th>
                  <th className="px-3 py-2 text-left">Kind</th>
                  <th className="px-3 py-2 text-right">On Hand</th>
                  <th className="px-3 py-2 text-right">Consumed</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {(testersQuery.data ?? []).map((t) => (
                  <tr key={t.id}>
                    <td className="px-3 py-2 font-medium">{t.variantName}</td>
                    <td className="px-3 py-2">
                      <Badge tone="warning">{t.stockKind}</Badge>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {Number(t.quantityOnHand)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{Number(t.consumedQty)}</td>
                    <td className="px-3 py-2 text-right">
                      {Number(t.quantityOnHand) >= 1 ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            consumeMutation.mutate({
                              variantId: t.variantId,
                              stockKind: t.stockKind,
                            })
                          }
                        >
                          Consume 1
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Brand Profitability</CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left">Brand</th>
                  <th className="px-3 py-2 text-right">Units</th>
                  <th className="px-3 py-2 text-right">Revenue</th>
                  <th className="px-3 py-2 text-right">Gross Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {(reportsQuery.data?.brandProfitability ?? []).map((b) => (
                  <tr key={b.brandName}>
                    <td className="px-3 py-2 font-medium">{b.brandName}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{b.unitsSold}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(b.revenueMinor, currency)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-emerald-700">
                      {formatCurrencyMinor(b.grossProfitMinor, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </div>

      <BeautyProfiles />

      <Modal
        open={transferModal}
        onClose={() => setTransferModal(false)}
        title="Move Sellable Units to Non-Sellable Tester / Sample Stock"
      >
        <div className="space-y-3">
          <div>
            <Label>Product Variant</Label>
            <select
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              value={transferForm.variantId}
              onChange={(e) => setTransferForm({ ...transferForm, variantId: e.target.value })}
            >
              <option value="">Select variant...</option>
              {variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.sku})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Non-Sellable Stock Kind</Label>
              <select
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                value={transferForm.stockKind}
                onChange={(e) => setTransferForm({ ...transferForm, stockKind: e.target.value })}
              >
                <option value="TESTER">TESTER</option>
                <option value="SAMPLE">SAMPLE</option>
              </select>
            </div>
            <div>
              <Label>Quantity</Label>
              <Input
                value={transferForm.quantityDecimal}
                onChange={(e) =>
                  setTransferForm({ ...transferForm, quantityDecimal: e.target.value })
                }
              />
            </div>
          </div>
          <div>
            <Label>Reason / Counter Notes</Label>
            <Input
              value={transferForm.notes}
              onChange={(e) => setTransferForm({ ...transferForm, notes: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setTransferModal(false)}>
              Cancel
            </Button>
            <Button size="sm" disabled={transferMutation.isPending} onClick={() => transferMutation.mutate()}>
              Transfer Out of Sellable Stock
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
