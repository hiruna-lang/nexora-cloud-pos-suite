import * as React from 'react';
import { formatCurrencyMinor, parseMajorToMinor } from '@nexora/money';
import { formatSriLankaDateTime } from '@nexora/utilities';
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
import { useSession } from '../../context/SessionContext';
import { apiFetch, generateIdempotencyKey } from '../../lib/api';
import { QuickForm } from '../../components/QuickForm';

export function FashionMatrixPage(): React.JSX.Element {
  const { session, activeWarehouseId } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [colModal, setColModal] = React.useState(false);
  const [matModal, setMatModal] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );
  const [cForm, setCForm] = React.useState({ code: '', name: '', season: 'Avurudu 2026', markdownBps: '0' });
  const [mForm, setMForm] = React.useState({
    styleName: '',
    skuPrefix: '',
    brandName: '',
    collectionId: '',
    material: '100% Cotton',
    costMajor: '1500.00',
    priceMajor: '3200.00',
    sizes: 'S, M, L, XL',
    colours: 'Navy, White',
    openingQty: '5',
  });

  const collectionsQuery = useQuery({
    queryKey: ['fashion-collections'],
    queryFn: () =>
      apiFetch<
        Array<{ id: string; code: string; name: string; season: string; markdownBps: number; isClearance: boolean }>
      >('/fashion/collections'),
  });
  const matrixQuery = useQuery({
    queryKey: ['fashion-matrix', activeWarehouseId],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          name: string;
          brand?: { name: string } | null;
          collection?: { name: string; season: string } | null;
          variants: Array<{
            id: string;
            sku: string;
            sellingPriceMinor: number;
            attributes: Record<string, string>;
            balances: Array<{ quantityOnHand: string; quantityReserved: string }>;
          }>;
        }>
      >(`/fashion/matrix/availability?warehouseId=${activeWarehouseId ?? ''}`),
    enabled: Boolean(activeWarehouseId),
  });
  const analyticsQuery = useQuery({
    queryKey: ['fashion-sell-through', activeWarehouseId],
    queryFn: () =>
      apiFetch<{
        collections: Array<{
          id: string;
          name: string;
          season: string;
          ageDays: number;
          soldUnits: number;
          remainingUnits: number;
          sellThroughPercent: number;
        }>;
        bestSellingSizes: Array<{ size: string; qtySold: number; revenueMinor: number }>;
        bestSellingColours: Array<{ colour: string; qtySold: number; revenueMinor: number }>;
      }>(`/fashion/reports/sell-through?warehouseId=${activeWarehouseId ?? ''}`),
    enabled: Boolean(activeWarehouseId),
  });
  const taxoQuery = useQuery({
    queryKey: ['fashion-taxo'],
    queryFn: () => apiFetch<{ units: Array<{ id: string }> }>('/products/taxonomy'),
    enabled: matModal,
  });

  const createColMutation = useMutation({
    mutationFn: () =>
      apiFetch('/fashion/collections', {
        method: 'POST',
        body: JSON.stringify({
          code: cForm.code.trim().toUpperCase(),
          name: cForm.name.trim(),
          season: cForm.season.trim(),
          markdownBps: Number(cForm.markdownBps) || 0,
        }),
      }),
    onSuccess: async () => {
      setColModal(false);
      setFeedback({ tone: 'success', text: 'Seasonal collection created.' });
      await qc.invalidateQueries({ queryKey: ['fashion-collections'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const createMatrixMutation = useMutation({
    mutationFn: () =>
      apiFetch('/fashion/matrix', {
        method: 'POST',
        body: JSON.stringify({
          styleName: mForm.styleName.trim(),
          skuPrefix: mForm.skuPrefix.trim().toUpperCase(),
          brandName: mForm.brandName.trim() || undefined,
          collectionId: mForm.collectionId || undefined,
          material: mForm.material.trim() || undefined,
          unitOfMeasureId: taxoQuery.data?.units[0]?.id,
          warehouseId: activeWarehouseId,
          costMinor: parseMajorToMinor(mForm.costMajor),
          sellingPriceMinor: parseMajorToMinor(mForm.priceMajor),
          sizes: mForm.sizes.split(',').map((s) => s.trim()).filter(Boolean),
          colours: mForm.colours.split(',').map((c) => c.trim()).filter(Boolean),
          openingQtyPerVariant: mForm.openingQty.trim(),
        }),
      }),
    onSuccess: async () => {
      setMatModal(false);
      setFeedback({
        tone: 'success',
        text: 'Parent style and independent Size × Colour variants created with unique SKUs & barcodes.',
      });
      await qc.invalidateQueries({ queryKey: ['fashion-matrix'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-base font-bold text-slate-900">
          Clothing & Fashion — Variant Matrix, Collections & Sell-Through
        </h1>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setColModal(true)}>+ New Collection</Button>
          <Button size="sm" variant="secondary" onClick={() => setMatModal(true)}>+ Create Size × Colour Style</Button>
        </div>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <Card>
        <CardHeader><CardTitle>Variant-Level Stock Matrix (Never Parent-Only Quantity)</CardTitle></CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">SKU</th>
                <th className="px-3 py-2">Style / Collection</th>
                <th className="px-3 py-2">Size / Colour</th>
                <th className="px-3 py-2 text-right">Price</th>
                <th className="px-3 py-2 text-right">On Hand / Reserved</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(matrixQuery.data ?? []).flatMap((p) =>
                p.variants.map((v) => {
                  const onHand = Number(v.balances[0]?.quantityOnHand ?? 0);
                  const resv = Number(v.balances[0]?.quantityReserved ?? 0);
                  return (
                    <tr key={v.id}>
                      <td className="px-3 py-2 font-mono">{v.sku}</td>
                      <td className="px-3 py-2">
                        <div className="font-medium">{p.name}</div>
                        <div className="text-[11px] text-slate-500">{p.collection?.name ?? p.brand?.name ?? 'Standard'}</div>
                      </td>
                      <td className="px-3 py-2">
                        {v.attributes['size'] ?? '—'} / {v.attributes['colour'] ?? '—'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatCurrencyMinor(v.sellingPriceMinor, currency)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">
                        {onHand} {resv > 0 ? `(Resv: ${resv})` : ''}
                      </td>
                    </tr>
                  );
                }),
              )}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle>Collection Sell-Through & Stock Ageing</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Collection</th>
                  <th className="px-3 py-2 text-right">Age (d)</th>
                  <th className="px-3 py-2 text-right">Sold / Rem</th>
                  <th className="px-3 py-2 text-right">Sell-Through</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(analyticsQuery.data?.collections ?? []).map((c) => (
                  <tr key={c.id}>
                    <td className="px-3 py-2 font-medium">
                      {c.name} ({c.season})
                      <QuickForm
                        label="Markdown"
                        title={`Markdown — ${c.name}`}
                        variant="ghost"
                        method="PATCH"
                        path={`/fashion/collections/${c.id}/markdown`}
                        refreshKeys={['fashion-collections', 'fashion-sell-through', 'fashion-products']}
                        fields={[
                          { name: 'percent', label: 'Percent off (0 to 90)', required: true },
                          {
                            name: 'clearance',
                            label: 'Clearance',
                            required: true,
                            initial: 'no',
                            options: [
                              { value: 'no', label: 'No' },
                              { value: 'yes', label: 'Yes' },
                            ],
                          },
                        ]}
                        toBody={(v) => ({
                          markdownBps: Math.round(Number(v['percent']) * 100),
                          isClearance: v['clearance'] === 'yes',
                        })}
                      />
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{c.ageDays}d</td>
                    <td className="px-3 py-2 text-right tabular-nums">{c.soldUnits} / {c.remainingUnits}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{c.sellThroughPercent}%</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Best-Selling Sizes & Colours</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="font-semibold mb-1">Top Sizes</div>
              {(analyticsQuery.data?.bestSellingSizes ?? []).slice(0, 6).map((s) => (
                <div key={s.size} className="flex justify-between py-0.5 border-b">
                  <span>{s.size}</span>
                  <span className="tabular-nums font-medium">{s.qtySold} pcs</span>
                </div>
              ))}
            </div>
            <div>
              <div className="font-semibold mb-1">Top Colours</div>
              {(analyticsQuery.data?.bestSellingColours ?? []).slice(0, 6).map((c) => (
                <div key={c.colour} className="flex justify-between py-0.5 border-b">
                  <span>{c.colour}</span>
                  <span className="tabular-nums font-medium">{c.qtySold} pcs</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      <Modal open={colModal} title="Create Seasonal Collection" onClose={() => setColModal(false)} footer={<><Button variant="outline" onClick={() => setColModal(false)}>Cancel</Button><Button variant="secondary" onClick={() => createColMutation.mutate()}>Create</Button></>}>
        <div className="space-y-3 text-xs">
          <div><Label required>Code</Label><Input value={cForm.code} onChange={(e) => setCForm((f) => ({ ...f, code: e.target.value }))} placeholder="AVR26" /></div>
          <div><Label required>Name</Label><Input value={cForm.name} onChange={(e) => setCForm((f) => ({ ...f, name: e.target.value }))} placeholder="Avurudu Linen Collection" /></div>
          <div><Label required>Season</Label><Input value={cForm.season} onChange={(e) => setCForm((f) => ({ ...f, season: e.target.value }))} /></div>
          <div><Label>Markdown (Bps: 1500 = 15%)</Label><Input value={cForm.markdownBps} onChange={(e) => setCForm((f) => ({ ...f, markdownBps: e.target.value }))} /></div>
        </div>
      </Modal>

      <Modal open={matModal} title="Generate Size × Colour Variant Matrix" onClose={() => setMatModal(false)} footer={<><Button variant="outline" onClick={() => setMatModal(false)}>Cancel</Button><Button variant="secondary" disabled={!mForm.styleName.trim() || !mForm.skuPrefix.trim()} onClick={() => createMatrixMutation.mutate()}>Generate Variants</Button></>}>
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div><Label required>Parent Style Name</Label><Input value={mForm.styleName} onChange={(e) => setMForm((f) => ({ ...f, styleName: e.target.value }))} placeholder="Colombo Linen Shirt" /></div>
          <div><Label required>SKU Prefix</Label><Input value={mForm.skuPrefix} onChange={(e) => setMForm((f) => ({ ...f, skuPrefix: e.target.value }))} placeholder="LIN-SHRT" /></div>
          <div><Label>Brand</Label><Input value={mForm.brandName} onChange={(e) => setMForm((f) => ({ ...f, brandName: e.target.value }))} /></div>
          <div>
            <Label>Collection</Label>
            <select className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white" value={mForm.collectionId} onChange={(e) => setMForm((f) => ({ ...f, collectionId: e.target.value }))}>
              <option value="">None</option>
              {(collectionsQuery.data ?? []).map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
            </select>
          </div>
          <div><Label required>Sizes (Comma-separated)</Label><Input value={mForm.sizes} onChange={(e) => setMForm((f) => ({ ...f, sizes: e.target.value }))} /></div>
          <div><Label required>Colours (Comma-separated)</Label><Input value={mForm.colours} onChange={(e) => setMForm((f) => ({ ...f, colours: e.target.value }))} /></div>
          <div><Label required>Cost ({currency})</Label><Input value={mForm.costMajor} onChange={(e) => setMForm((f) => ({ ...f, costMajor: e.target.value }))} /></div>
          <div><Label required>Selling Price ({currency})</Label><Input value={mForm.priceMajor} onChange={(e) => setMForm((f) => ({ ...f, priceMajor: e.target.value }))} /></div>
          <div><Label>Opening Qty / Variant</Label><Input value={mForm.openingQty} onChange={(e) => setMForm((f) => ({ ...f, openingQty: e.target.value }))} /></div>
          <div><Label>Material</Label><Input value={mForm.material} onChange={(e) => setMForm((f) => ({ ...f, material: e.target.value }))} /></div>
        </div>
      </Modal>
    </div>
  );
}

export function FashionExchangesPage(): React.JSX.Element {
  const { session, activeBranch, activeWarehouseId } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [exForm, setExForm] = React.useState({
    originalSaleId: '',
    returnedSaleLineId: '',
    replacementVariantId: '',
    quantityDecimal: '1',
    settlementMethod: 'CASH' as 'CASH' | 'CARD' | 'STORE_CREDIT',
    reason: 'Size exchange',
  });
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const reservationsQuery = useQuery({
    queryKey: ['fashion-reservations', activeBranch?.id],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          reservationNumber: string;
          quantity: string;
          depositMinor: number;
          totalMinor: number;
          expiresAt: string;
          status: string;
          customer: { name: string; phone: string };
        }>
      >(`/fashion/reservations?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const commissionsQuery = useQuery({
    queryKey: ['fashion-commissions'],
    queryFn: () =>
      apiFetch<
        Array<{ id: string; saleId: string; rateBps: number; commissionMinor: number; status: string; createdAt: string }>
      >('/fashion/commissions'),
  });

  const exchangeMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ exchangeNumber: string; priceDiffMinor: number }>('/fashion/exchanges', {
        method: 'POST',
        body: JSON.stringify({
          ...exForm,
          idempotencyKey: generateIdempotencyKey('fex'),
          warehouseId: activeWarehouseId,
        }),
      }),
    onSuccess: (res) => {
      setFeedback({
        tone: 'success',
        text: `Exchange ${res.exchangeNumber} posted — price difference: ${formatCurrencyMinor(res.priceDiffMinor, currency)}.`,
      });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Exchange failed' }),
  });

  const releaseHoldMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'COMPLETED' | 'CANCELLED' }) =>
      apiFetch(`/fashion/reservations/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['fashion-reservations'] }),
  });

  const settleHoldMutation = useMutation({
    mutationFn: ({ id, balanceDue }: { id: string; balanceDue: number }) =>
      apiFetch(`/fashion/reservations/${id}/settle`, {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: generateIdempotencyKey('lay-settle'),
          paymentMethod: 'CASH',
          balancePaidMinor: Math.max(0, balanceDue),
        }),
      }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Layaway settled — balance collected and stock deducted.' });
      await qc.invalidateQueries({ queryKey: ['fashion-reservations'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Settlement failed' }),
  });

  return (
    <div className="space-y-4">
      <h1 className="text-base font-bold text-slate-900">
        Size & Colour Exchanges, Layaway Reservations & Staff Commissions
      </h1>
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <Card>
        <CardHeader><CardTitle>Process Variant Exchange (Restock Returned & Deduct Replacement Atomically)</CardTitle></CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div><Label required>Original Sale ID</Label><Input value={exForm.originalSaleId} onChange={(e) => setExForm((f) => ({ ...f, originalSaleId: e.target.value }))} /></div>
          <div><Label required>Returned Sale Line ID</Label><Input value={exForm.returnedSaleLineId} onChange={(e) => setExForm((f) => ({ ...f, returnedSaleLineId: e.target.value }))} /></div>
          <div><Label required>Replacement Variant ID</Label><Input value={exForm.replacementVariantId} onChange={(e) => setExForm((f) => ({ ...f, replacementVariantId: e.target.value }))} /></div>
          <div><Label required>Qty</Label><Input value={exForm.quantityDecimal} onChange={(e) => setExForm((f) => ({ ...f, quantityDecimal: e.target.value }))} /></div>
          <div>
            <Label>Settlement Method</Label>
            <select className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white" value={exForm.settlementMethod} onChange={(e) => setExForm((f) => ({ ...f, settlementMethod: e.target.value as typeof f.settlementMethod }))}>
              <option value="CASH">Cash</option>
              <option value="CARD">Card (Recorded)</option>
              <option value="STORE_CREDIT">Store Credit</option>
            </select>
          </div>
          <div className="flex items-end">
            <Button variant="secondary" disabled={!exForm.originalSaleId || !exForm.replacementVariantId} onClick={() => exchangeMutation.mutate()}>
              Commit Variant Exchange
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle>Product Reservations & Layaway Holds</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Hold #</th>
                  <th className="px-3 py-2">Customer</th>
                  <th className="px-3 py-2 text-right">Deposit / Total</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(reservationsQuery.data ?? []).map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-mono">{r.reservationNumber}</td>
                    <td className="px-3 py-2">{r.customer.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(r.depositMinor, currency)} / {formatCurrencyMinor(r.totalMinor, currency)}
                    </td>
                    <td className="px-3 py-2"><Badge>{r.status}</Badge></td>
                    <td className="px-3 py-2 text-right space-x-1">
                      {r.status === 'RESERVED' ? (
                        <>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              settleHoldMutation.mutate({
                                id: r.id,
                                balanceDue: r.totalMinor - r.depositMinor,
                              })
                            }
                          >
                            Settle Balance
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => releaseHoldMutation.mutate({ id: r.id, status: 'CANCELLED' })}
                          >
                            Release
                          </Button>
                        </>
                      ) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Salesperson Commissions & Refund Reversals</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Rate</th>
                  <th className="px-3 py-2 text-right">Commission</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(commissionsQuery.data ?? []).map((c) => (
                  <tr key={c.id}>
                    <td className="px-3 py-2">{formatSriLankaDateTime(c.createdAt)}</td>
                    <td className="px-3 py-2 tabular-nums">{(c.rateBps / 100).toFixed(2)}%</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">
                      {formatCurrencyMinor(c.commissionMinor, currency)}
                    </td>
                    <td className="px-3 py-2"><Badge tone={c.status === 'REVERSED' ? 'danger' : 'success'}>{c.status}</Badge></td>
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
