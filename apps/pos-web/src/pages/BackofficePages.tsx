import { BranchPayments } from './BranchPayments';
import * as React from 'react';
import { formatCurrencyMinor, parseMajorToMinor } from '@nexora/money';
import { PERMISSIONS } from '@nexora/permissions';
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
import { Plus, Printer, RotateCcw } from 'lucide-react';
import { useSession } from '../context/SessionContext';
import { DocumentPrintButton, DocumentTemplatesCard } from '../components/DocumentTemplates';
import { apiFetch, generateIdempotencyKey } from '../lib/api';
import { QuickForm } from '../components/QuickForm';
import { EditPriceButton, ScheduledPricesCard } from '../components/PriceManagement';
import {
  PurchaseOrdersAndSupplierPaymentsPanel,
  StockCountsAndTransfersPanel,
} from './CoreOpsPanels';

interface ProductListRow {
  id: string;
  name: string;
  itemType: string;
  category?: { name: string } | null;
  variants: Array<{
    id: string;
    sku: string;
    name: string;
    costMinor: number;
    sellingPriceMinor: number;
    balances: Array<{ quantityOnHand: string }>;
  }>;
}

export function ProductsPage(): React.JSX.Element {
  const { session, activeWarehouseId } = useSession();
  const qc = useQueryClient();
  const [search, setSearch] = React.useState('');
  const [modalOpen, setModalOpen] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );
  const [form, setForm] = React.useState({
    name: '',
    sku: '',
    barcode: '',
    costMajor: '500.00',
    priceMajor: '950.00',
    categoryId: '',
    unitOfMeasureId: '',
    taxRuleId: '',
    kitchenStation: 'KITCHEN' as 'KITCHEN' | 'BAR' | 'DESSERT' | 'COLD_PREP',
  });
  const currency = session?.tenant.currencyCode ?? 'LKR';

  const query = useQuery({
    queryKey: ['products-list', activeWarehouseId, search],
    queryFn: () =>
      apiFetch<{ items: ProductListRow[] }>(
        `/products?warehouseId=${activeWarehouseId ?? ''}&search=${encodeURIComponent(search)}`,
      ),
    enabled: Boolean(activeWarehouseId),
  });

  const taxoQuery = useQuery({
    queryKey: ['products-taxonomy'],
    queryFn: () =>
      apiFetch<{
        categories: Array<{ id: string; name: string }>;
        units: Array<{ id: string; code: string; name: string }>;
        taxRules: Array<{ id: string; code: string; name: string }>;
      }>('/products/taxonomy'),
    enabled: modalOpen,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/products', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          categoryId: form.categoryId || undefined,
          unitOfMeasureId: form.unitOfMeasureId || taxoQuery.data?.units[0]?.id,
          taxRuleId: form.taxRuleId || undefined,
          itemType: 'STOCK',
          kitchenStation: form.kitchenStation,
          variants: [
            {
              sku: form.sku.trim().toUpperCase(),
              name: form.name.trim(),
              barcodes: form.barcode.trim() ? [form.barcode.trim()] : [],
              costMinor: parseMajorToMinor(form.costMajor),
              sellingPriceMinor: parseMajorToMinor(form.priceMajor),
              reorderLevelDecimal: '5',
            },
          ],
        }),
      }),
    onSuccess: async () => {
      setModalOpen(false);
      setForm((f) => ({ ...f, name: '', sku: '', barcode: '' }));
      setFeedback({ tone: 'success', text: 'Product created in catalogue.' });
      await qc.invalidateQueries({ queryKey: ['products-list'] });
      await qc.invalidateQueries({ queryKey: ['pos-products'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-base font-bold text-slate-900">Product Catalogue</h1>
        <div className="flex items-center gap-2">
          <Input
            className="w-64"
            placeholder="Filter by SKU, barcode or name..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button variant="secondary" onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            New Product
          </Button>
        </div>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <DataTable>
        <thead className="bg-slate-50 border-b text-xs text-slate-600">
          <tr>
            <th className="px-3 py-2">SKU</th>
            <th className="px-3 py-2">Name</th>
            <th className="px-3 py-2">Category</th>
            <th className="px-3 py-2 text-right">Cost</th>
            <th className="px-3 py-2 text-right">Selling Price</th>
            <th className="px-3 py-2 text-right">On Hand</th>
            <th className="px-3 py-2 text-right">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y text-xs">
          {(query.data?.items ?? []).flatMap((p) =>
            p.variants.map((v) => (
              <tr key={v.id}>
                <td className="px-3 py-2 font-mono">{v.sku}</td>
                <td className="px-3 py-2 font-medium">{v.name}</td>
                <td className="px-3 py-2 text-slate-600">{p.category?.name ?? '—'}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {formatCurrencyMinor(v.costMinor, currency)}
                </td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">
                  {formatCurrencyMinor(v.sellingPriceMinor, currency)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {Number(v.balances[0]?.quantityOnHand ?? 0)}
                </td>
                <td className="px-3 py-2 text-right">
                  <EditPriceButton variant={v} />
                </td>
              </tr>
            )),
          )}
        </tbody>
      </DataTable>

      <ScheduledPricesCard />

      <Modal
        open={modalOpen}
        title="Add New Catalogue Item"
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={createMutation.isPending || !form.name.trim() || !form.sku.trim()}
              onClick={() => createMutation.mutate()}
            >
              {createMutation.isPending ? 'Saving...' : 'Create Product'}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="sm:col-span-2">
            <Label required>Product Name (English / Sinhala / Tamil UTF-8)</Label>
            <Input
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Seafood Fried Rice / සීෆුඩ් ෆ්‍රයිඩ් රයිස්"
            />
          </div>
          <div>
            <Label required>SKU Code</Label>
            <Input
              value={form.sku}
              onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))}
              placeholder="MNU-SEAFOOD-FR"
            />
          </div>
          <div>
            <Label>Barcode (Optional)</Label>
            <Input
              value={form.barcode}
              onChange={(e) => setForm((f) => ({ ...f, barcode: e.target.value }))}
              placeholder="8901001000099"
            />
          </div>
          <div>
            <Label required>Purchase Cost ({currency})</Label>
            <Input
              value={form.costMajor}
              onChange={(e) => setForm((f) => ({ ...f, costMajor: e.target.value }))}
            />
          </div>
          <div>
            <Label required>Selling Price ({currency})</Label>
            <Input
              value={form.priceMajor}
              onChange={(e) => setForm((f) => ({ ...f, priceMajor: e.target.value }))}
            />
          </div>
          <div>
            <Label>Category</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={form.categoryId}
              onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}
            >
              <option value="">Select category...</option>
              {(taxoQuery.data?.categories ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label required>Unit of Measure</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={form.unitOfMeasureId || taxoQuery.data?.units[0]?.id || ''}
              onChange={(e) => setForm((f) => ({ ...f, unitOfMeasureId: e.target.value }))}
            >
              {(taxoQuery.data?.units ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label>Tax Rule</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={form.taxRuleId}
              onChange={(e) => setForm((f) => ({ ...f, taxRuleId: e.target.value }))}
            >
              <option value="">No Tax / Exempt</option>
              {(taxoQuery.data?.taxRules ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label>Kitchen / Bar Station</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={form.kitchenStation}
              onChange={(e) =>
                setForm((f) => ({ ...f, kitchenStation: e.target.value as typeof form.kitchenStation }))
              }
            >
              <option value="KITCHEN">KITCHEN</option>
              <option value="BAR">BAR</option>
              <option value="DESSERT">DESSERT</option>
              <option value="COLD_PREP">COLD_PREP</option>
            </select>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function InventoryPage(): React.JSX.Element {
  const { session, activeWarehouseId } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [adjOpen, setAdjOpen] = React.useState(false);
  const [adjVariantId, setAdjVariantId] = React.useState('');
  const [adjDelta, setAdjDelta] = React.useState('10');
  const [adjType, setAdjType] = React.useState<'ADJUSTMENT' | 'WASTAGE' | 'OPENING'>('ADJUSTMENT');
  const [adjReason, setAdjReason] = React.useState('');
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const balancesQuery = useQuery({
    queryKey: ['inventory-balances', activeWarehouseId],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          variantId: string;
          quantityOnHand: string;
          weightedAvgCostMinor: number;
          warehouse: { code: string };
          variant: { id: string; sku: string; name: string; reorderLevel: string };
        }>;
      }>(`/inventory/balances?warehouseId=${activeWarehouseId ?? ''}`),
    enabled: Boolean(activeWarehouseId),
  });

  const movementsQuery = useQuery({
    queryKey: ['inventory-movements', activeWarehouseId],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          movementType: string;
          quantityDelta: string;
          balanceAfter: string;
          createdAt: string;
          notes?: string | null;
          variant: { sku: string; name: string };
        }>;
      }>(`/inventory/movements?warehouseId=${activeWarehouseId ?? ''}`),
    enabled: Boolean(activeWarehouseId),
  });

  const productsQuery = useQuery({
    queryKey: ['all-variants-for-adj', activeWarehouseId],
    queryFn: () => apiFetch<{ items: ProductListRow[] }>('/products?pageSize=100'),
    enabled: adjOpen,
  });

  const adjustMutation = useMutation({
    mutationFn: () =>
      apiFetch('/inventory/adjustments', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: generateIdempotencyKey('stock-adj'),
          warehouseId: activeWarehouseId,
          variantId: adjVariantId,
          quantityDeltaDecimal: adjDelta.trim(),
          movementType: adjType,
          reason: adjReason.trim(),
        }),
      }),
    onSuccess: async () => {
      setAdjOpen(false);
      setAdjReason('');
      setFeedback({ tone: 'success', text: 'Stock adjustment recorded in immutable inventory ledger.' });
      await qc.invalidateQueries({ queryKey: ['inventory-balances'] });
      await qc.invalidateQueries({ queryKey: ['inventory-movements'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-base font-bold text-slate-900">Auditable Inventory Ledger</h1>
        <Button variant="secondary" onClick={() => setAdjOpen(true)}>
          <Plus className="h-4 w-4" />
          Stock Adjustment
        </Button>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>Current Stock Balances (Weighted Average Costing)</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">SKU</th>
                <th className="px-3 py-2">Item</th>
                <th className="px-3 py-2 text-right">On Hand</th>
                <th className="px-3 py-2 text-right">Reorder Level</th>
                <th className="px-3 py-2 text-right">Weighted Avg Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(balancesQuery.data?.items ?? []).map((b) => (
                <tr key={b.id}>
                  <td className="px-3 py-2 font-mono">{b.variant.sku}</td>
                  <td className="px-3 py-2 font-medium">{b.variant.name}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">
                    {Number(b.quantityOnHand)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {Number(b.variant.reorderLevel)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCurrencyMinor(b.weightedAvgCostMinor, currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent Stock Movements (Immutable Ledger)</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Timestamp</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Item</th>
                <th className="px-3 py-2 text-right">Delta</th>
                <th className="px-3 py-2 text-right">Balance After</th>
                <th className="px-3 py-2">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(movementsQuery.data?.items ?? []).map((m) => (
                <tr key={m.id}>
                  <td className="px-3 py-2">{formatSriLankaDateTime(m.createdAt)}</td>
                  <td className="px-3 py-2">
                    <Badge>{m.movementType}</Badge>
                  </td>
                  <td className="px-3 py-2">{m.variant.name}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{Number(m.quantityDelta)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{Number(m.balanceAfter)}</td>
                  <td className="px-3 py-2 text-slate-500">{m.notes ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>

      <StockCountsAndTransfersPanel />

      <Modal
        open={adjOpen}
        title="Record Audited Stock Adjustment"
        onClose={() => setAdjOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setAdjOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={!adjVariantId || !adjReason.trim() || adjustMutation.isPending}
              onClick={() => adjustMutation.mutate()}
            >
              Commit Adjustment
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <Label required>Item / Variant</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={adjVariantId}
              onChange={(e) => setAdjVariantId(e.target.value)}
            >
              <option value="">Select item...</option>
              {(productsQuery.data?.items ?? []).flatMap((p) =>
                p.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.sku} — {v.name}
                  </option>
                )),
              )}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label required>Movement Type</Label>
              <select
                className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
                value={adjType}
                onChange={(e) => setAdjType(e.target.value as typeof adjType)}
              >
                <option value="ADJUSTMENT">ADJUSTMENT</option>
                <option value="OPENING">OPENING</option>
                <option value="WASTAGE">WASTAGE</option>
              </select>
            </div>
            <div>
              <Label required>Signed Quantity Delta (e.g. +10 or -2.5)</Label>
              <Input value={adjDelta} onChange={(e) => setAdjDelta(e.target.value)} />
            </div>
          </div>
          <div>
            <Label required>Audit Reason</Label>
            <Input
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="Physical cycle count correction / opening balance"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function PurchasingPage(): React.JSX.Element {
  const { session, activeWarehouseId } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [grnOpen, setGrnOpen] = React.useState(false);
  const [supplierId, setSupplierId] = React.useState('');
  const [variantId, setVariantId] = React.useState('');
  const [qty, setQty] = React.useState('10');
  const [unitCostMajor, setUnitCostMajor] = React.useState('650.00');
  const [invoiceRef, setInvoiceRef] = React.useState('');
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const grnsQuery = useQuery({
    queryKey: ['grns'],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          grnNumber: string;
          receivedAt: string;
          totalCostMinor: number;
          supplier: { name: string };
          warehouse: { code: string };
        }>;
      }>('/purchasing/grns'),
  });

  const suppliersQuery = useQuery({
    queryKey: ['suppliers'],
    queryFn: () => apiFetch<Array<{ id: string; code: string; name: string }>>('/purchasing/suppliers'),
    enabled: grnOpen,
  });

  const productsQuery = useQuery({
    queryKey: ['products-for-grn'],
    queryFn: () => apiFetch<{ items: ProductListRow[] }>('/products?pageSize=100'),
    enabled: grnOpen,
  });

  const receiveGrnMutation = useMutation({
    mutationFn: () =>
      apiFetch('/purchasing/grns', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: generateIdempotencyKey('grn'),
          supplierId: supplierId || suppliersQuery.data?.[0]?.id,
          warehouseId: activeWarehouseId,
          supplierInvoiceRef: invoiceRef.trim() || undefined,
          lines: [
            {
              variantId,
              quantityDecimal: qty.trim(),
              unitCostMinor: parseMajorToMinor(unitCostMajor),
            },
          ],
        }),
      }),
    onSuccess: async () => {
      setGrnOpen(false);
      setInvoiceRef('');
      setFeedback({
        tone: 'success',
        text: 'Goods Received Note posted — stock balance and weighted-average cost updated.',
      });
      await qc.invalidateQueries({ queryKey: ['grns'] });
      await qc.invalidateQueries({ queryKey: ['inventory-balances'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-base font-bold text-slate-900">Purchasing & Goods Received Notes (GRN)</h1>
        <Button variant="secondary" onClick={() => setGrnOpen(true)}>
          <Plus className="h-4 w-4" />
          Receive Goods (GRN)
        </Button>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <DataTable>
        <thead className="bg-slate-50 border-b text-xs text-slate-600">
          <tr>
            <th className="px-3 py-2">GRN #</th>
            <th className="px-3 py-2">Supplier</th>
            <th className="px-3 py-2">Warehouse</th>
            <th className="px-3 py-2">Received At</th>
            <th className="px-3 py-2 text-right">Total Cost</th>
          </tr>
        </thead>
        <tbody className="divide-y text-xs">
          {(grnsQuery.data?.items ?? []).map((g) => (
            <tr key={g.id}>
              <td className="px-3 py-2 font-mono">{g.grnNumber}</td>
              <td className="px-3 py-2 font-medium">{g.supplier.name}</td>
              <td className="px-3 py-2">{g.warehouse.code}</td>
              <td className="px-3 py-2">{formatSriLankaDateTime(g.receivedAt)}</td>
              <td className="px-3 py-2 text-right tabular-nums">
                {formatCurrencyMinor(g.totalCostMinor, currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </DataTable>

      <PurchaseOrdersAndSupplierPaymentsPanel />

      <Modal
        open={grnOpen}
        title="Receive Goods Note (Idempotent Stock Intake)"
        onClose={() => setGrnOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setGrnOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={!variantId || receiveGrnMutation.isPending}
              onClick={() => receiveGrnMutation.mutate()}
            >
              Post GRN & Update Stock
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <Label required>Supplier</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={supplierId || suppliersQuery.data?.[0]?.id || ''}
              onChange={(e) => setSupplierId(e.target.value)}
            >
              {(suppliersQuery.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label required>Product Variant</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={variantId}
              onChange={(e) => setVariantId(e.target.value)}
            >
              <option value="">Select item received...</option>
              {(productsQuery.data?.items ?? []).flatMap((p) =>
                p.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.sku} — {v.name}
                  </option>
                )),
              )}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label required>Quantity</Label>
              <Input value={qty} onChange={(e) => setQty(e.target.value)} />
            </div>
            <div>
              <Label required>Unit Cost ({currency})</Label>
              <Input value={unitCostMajor} onChange={(e) => setUnitCostMajor(e.target.value)} />
            </div>
            <div>
              <Label>Supplier Invoice #</Label>
              <Input
                value={invoiceRef}
                onChange={(e) => setInvoiceRef(e.target.value)}
                placeholder="SUP-INV-001"
              />
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

interface SaleHistoryRow {
  id: string;
  saleNumber: string;
  status: string;
  grandTotalMinor: number;
  completedAt?: string | null;
  cashier: { fullName: string };
  invoice?: { invoiceNumber: string } | null;
  lines: Array<{
    id: string;
    itemNameSnapshot: string;
    quantity: string;
    returnedQuantity: string;
    lineTotalMinor: number;
  }>;
}

export function SalesHistoryPage(): React.JSX.Element {
  const { session, activeBranch, activeWarehouseId } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [receiptModal, setReceiptModal] = React.useState<{
    invoiceNumber: string;
    html: string;
  } | null>(null);
  const [returnSale, setReturnSale] = React.useState<SaleHistoryRow | null>(null);
  const [returnLineId, setReturnLineId] = React.useState('');
  const [returnQty, setReturnQty] = React.useState('1');
  const [returnDisposition, setReturnDisposition] = React.useState<'RESTOCKABLE' | 'DAMAGED'>('RESTOCKABLE');
  const [returnReason, setReturnReason] = React.useState('Customer requested return');
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const query = useQuery({
    queryKey: ['sales-history', activeBranch?.id],
    queryFn: () =>
      apiFetch<{ items: SaleHistoryRow[] }>(`/sales?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const returnMutation = useMutation({
    mutationFn: () => {
      if (!returnSale) throw new Error('No sale selected');
      return apiFetch('/returns', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: generateIdempotencyKey('ret'),
          originalSaleId: returnSale.id,
          warehouseId: activeWarehouseId,
          reason: returnReason.trim(),
          refundMethod: 'CASH',
          lines: [
            {
              saleLineId: returnLineId || returnSale.lines[0]?.id,
              quantityDecimal: returnQty.trim(),
              disposition: returnDisposition,
            },
          ],
        }),
      });
    },
    onSuccess: async () => {
      setReturnSale(null);
      setFeedback({
        tone: 'success',
        text: 'Linked Sales Return & Credit Note issued (original invoice preserved immutably).',
      });
      await qc.invalidateQueries({ queryKey: ['sales-history'] });
      await qc.invalidateQueries({ queryKey: ['inventory-balances'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Return failed' }),
  });

  async function reprint(saleId: string): Promise<void> {
    try {
      const r = await apiFetch<{ invoiceNumber: string; html: string }>(
        `/sales/${saleId}/receipt?width=80mm&reprint=true`,
      );
      setReceiptModal(r);
    } catch (e) {
      setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Reprint failed' });
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-base font-bold text-slate-900">Sales & Posted Invoices</h1>
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <DataTable>
        <thead className="bg-slate-50 border-b text-xs text-slate-600">
          <tr>
            <th className="px-3 py-2">Invoice #</th>
            <th className="px-3 py-2">Status</th>
            <th className="px-3 py-2">Cashier</th>
            <th className="px-3 py-2">Completed</th>
            <th className="px-3 py-2 text-right">Grand Total</th>
            <th className="px-3 py-2 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y text-xs">
          {(query.data?.items ?? []).map((s) => (
            <tr key={s.id}>
              <td className="px-3 py-2 font-mono">{s.invoice?.invoiceNumber ?? s.saleNumber}</td>
              <td className="px-3 py-2">
                <Badge tone={s.status === 'COMPLETED' ? 'success' : 'warning'}>{s.status}</Badge>
              </td>
              <td className="px-3 py-2">{s.cashier.fullName}</td>
              <td className="px-3 py-2">
                {s.completedAt ? formatSriLankaDateTime(s.completedAt) : 'Held'}
              </td>
              <td className="px-3 py-2 text-right font-semibold tabular-nums">
                {formatCurrencyMinor(s.grandTotalMinor, currency)}
              </td>
              <td className="px-3 py-2 text-right space-x-1">
                {s.invoice ? (
                  <Button size="sm" variant="ghost" onClick={() => void reprint(s.id)}>
                    <Printer className="h-3.5 w-3.5" />
                    Reprint
                  </Button>
                ) : null}
                {s.invoice ? <DocumentPrintButton type="INVOICE" id={s.id} /> : null}
                {(s.status === 'COMPLETED' || s.status === 'PARTIALLY_RETURNED') &&
                s.lines.length > 0 ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setReturnSale(s);
                      setReturnLineId(s.lines[0]?.id ?? '');
                      setReturnQty('1');
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Return
                  </Button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </DataTable>

      <Modal
        open={Boolean(receiptModal)}
        title={`Invoice Reprint — ${receiptModal?.invoiceNumber ?? ''}`}
        onClose={() => setReceiptModal(null)}
      >
        {receiptModal ? (
          <iframe
            title="Reprint Preview"
            srcDoc={receiptModal.html}
            className="w-[320px] h-[420px] mx-auto border rounded bg-white"
          />
        ) : null}
      </Modal>

      <Modal
        open={Boolean(returnSale)}
        title={`Process Return / Credit Note — ${returnSale?.invoice?.invoiceNumber ?? ''}`}
        onClose={() => setReturnSale(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setReturnSale(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={returnMutation.isPending}
              onClick={() => returnMutation.mutate()}
            >
              Issue Credit Note & Refund
            </Button>
          </>
        }
      >
        {returnSale ? (
          <div className="space-y-3 text-xs">
            <div>
              <Label required>Invoice Line to Return</Label>
              <select
                className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
                value={returnLineId}
                onChange={(e) => setReturnLineId(e.target.value)}
              >
                {returnSale.lines.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.itemNameSnapshot} (Sold: {Number(l.quantity)}, Returned:{' '}
                    {Number(l.returnedQuantity)})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label required>Return Quantity</Label>
                <Input value={returnQty} onChange={(e) => setReturnQty(e.target.value)} />
              </div>
              <div>
                <Label required>Stock Disposition</Label>
                <select
                  className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
                  value={returnDisposition}
                  onChange={(e) =>
                    setReturnDisposition(e.target.value as 'RESTOCKABLE' | 'DAMAGED')
                  }
                >
                  <option value="RESTOCKABLE">RESTOCKABLE (Return to Inventory)</option>
                  <option value="DAMAGED">DAMAGED (Do Not Restock)</option>
                </select>
              </div>
            </div>
            <div>
              <Label required>Return Reason</Label>
              <Input value={returnReason} onChange={(e) => setReturnReason(e.target.value)} />
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

export function CustomersPage(): React.JSX.Element {
  const { session } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [modalOpen, setModalOpen] = React.useState(false);
  const [payCustomer, setPayCustomer] = React.useState<{ id: string; name: string } | null>(null);
  const [stmtCustomerId, setStmtCustomerId] = React.useState<string | null>(null);
  const [payAmountMajor, setPayAmountMajor] = React.useState('');
  const [name, setName] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [creditLimit, setCreditLimit] = React.useState('50000.00');
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const stmtQuery = useQuery({
    queryKey: ['customer-statement', stmtCustomerId],
    queryFn: () =>
      apiFetch<{
        customer: { name: string; code: string };
        totalCreditBilledMinor: number;
        totalSettledMinor: number;
        currentBalanceMinor: number;
        ageing: {
          current0To30Minor: number;
          days31To60Minor: number;
          days61To90Minor: number;
          over90DaysMinor: number;
        };
        entries: Array<{
          date: string;
          type: string;
          reference: string;
          debitMinor: number;
          creditMinor: number;
          runningBalanceMinor: number;
        }>;
      }>(`/customers/${stmtCustomerId}/statement`),
    enabled: Boolean(stmtCustomerId),
  });

  const query = useQuery({
    queryKey: ['customers'],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          code: string;
          name: string;
          phone: string;
          creditLimitMinor: number;
          balanceMinor: number;
        }>;
      }>('/customers'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/customers', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim(),
          creditLimitMinor: parseMajorToMinor(creditLimit),
        }),
      }),
    onSuccess: async () => {
      setModalOpen(false);
      setName('');
      setPhone('');
      setFeedback({ tone: 'success', text: 'Customer profile created.' });
      await qc.invalidateQueries({ queryKey: ['customers'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const payMutation = useMutation({
    mutationFn: () => {
      if (!payCustomer) throw new Error('Select customer');
      return apiFetch(`/customers/${payCustomer.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: generateIdempotencyKey('cpay'),
          amountMinor: parseMajorToMinor(payAmountMajor),
          method: 'CASH',
        }),
      });
    },
    onSuccess: async () => {
      setPayCustomer(null);
      setPayAmountMajor('');
      setFeedback({ tone: 'success', text: 'Customer payment allocated and credit balance updated.' });
      await qc.invalidateQueries({ queryKey: ['customers'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-base font-bold text-slate-900">Customers & Credit Accounts</h1>
        <Button variant="secondary" onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          New Customer
        </Button>
      </div>
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <DataTable>
        <thead className="bg-slate-50 border-b text-xs text-slate-600">
          <tr>
            <th className="px-3 py-2">Code</th>
            <th className="px-3 py-2">Name</th>
            <th className="px-3 py-2">Phone</th>
            <th className="px-3 py-2 text-right">Credit Limit</th>
            <th className="px-3 py-2 text-right">Outstanding</th>
            <th className="px-3 py-2 text-right">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y text-xs">
          {(query.data?.items ?? []).map((c) => (
            <tr key={c.id}>
              <td className="px-3 py-2 font-mono">{c.code}</td>
              <td className="px-3 py-2 font-medium">{c.name}</td>
              <td className="px-3 py-2">{c.phone}</td>
              <td className="px-3 py-2 text-right tabular-nums">
                {formatCurrencyMinor(c.creditLimitMinor, currency)}
              </td>
              <td className="px-3 py-2 text-right tabular-nums">
                {formatCurrencyMinor(c.balanceMinor, currency)}
              </td>
              <td className="px-3 py-2 text-right space-x-1">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setStmtCustomerId(c.id)}
                >
                  Statement
                </Button>
                {session?.user.permissions.includes(PERMISSIONS.LOYALTY_MANAGE) ? (
                  <QuickForm
                    label="Points"
                    title={`Adjust Loyalty Points — ${c.name}`}
                    variant="ghost"
                    path="/retail/loyalty/adjust"
                    refreshKeys={['customers']}
                    fields={[
                      { name: 'points', label: 'Points to add, or minus to remove', required: true },
                      { name: 'reason', label: 'Reason', required: true },
                    ]}
                    toBody={(v) => ({
                      customerId: c.id,
                      pointsDelta: Number(v['points']),
                      reason: v['reason'],
                    })}
                  />
                ) : null}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setPayCustomer({ id: c.id, name: c.name })}
                >
                  Receive Payment
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </DataTable>

      <Modal
        open={Boolean(payCustomer)}
        title={`Allocate Customer Credit Payment — ${payCustomer?.name ?? ''}`}
        onClose={() => setPayCustomer(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setPayCustomer(null)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={!payAmountMajor.trim() || payMutation.isPending}
              onClick={() => payMutation.mutate()}
            >
              Record Payment
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-xs">
          <Label required>Payment Received ({currency})</Label>
          <Input
            value={payAmountMajor}
            onChange={(e) => setPayAmountMajor(e.target.value)}
            placeholder="2500.00"
          />
        </div>
      </Modal>

      <Modal
        open={modalOpen}
        title="Register Customer Account"
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={!name.trim() || !phone.trim() || createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              Create Customer
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <Label required>Customer Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <Label required>Sri Lanka Phone</Label>
            <Input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="0771234567"
            />
          </div>
          <div>
            <Label>Credit Limit ({currency})</Label>
            <Input value={creditLimit} onChange={(e) => setCreditLimit(e.target.value)} />
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(stmtCustomerId)}
        title={`Customer Statement & Ageing — ${stmtQuery.data?.customer.name ?? ''}`}
        onClose={() => setStmtCustomerId(null)}
      >
        {stmtQuery.data ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-4 gap-2">
              <div className="border rounded p-2">
                <div className="text-slate-500">0–30 Days</div>
                <div className="font-bold tabular-nums">
                  {formatCurrencyMinor(stmtQuery.data.ageing.current0To30Minor, currency)}
                </div>
              </div>
              <div className="border rounded p-2">
                <div className="text-slate-500">31–60 Days</div>
                <div className="font-bold tabular-nums">
                  {formatCurrencyMinor(stmtQuery.data.ageing.days31To60Minor, currency)}
                </div>
              </div>
              <div className="border rounded p-2">
                <div className="text-slate-500">61–90 Days</div>
                <div className="font-bold tabular-nums">
                  {formatCurrencyMinor(stmtQuery.data.ageing.days61To90Minor, currency)}
                </div>
              </div>
              <div className="border rounded p-2">
                <div className="text-slate-500">90+ Days</div>
                <div className="font-bold text-red-700 tabular-nums">
                  {formatCurrencyMinor(stmtQuery.data.ageing.over90DaysMinor, currency)}
                </div>
              </div>
            </div>
            <DataTable>
              <thead className="bg-slate-50 border-b text-[11px] text-slate-600">
                <tr>
                  <th className="px-2 py-1.5">Date</th>
                  <th className="px-2 py-1.5">Ref</th>
                  <th className="px-2 py-1.5 text-right">Debit</th>
                  <th className="px-2 py-1.5 text-right">Credit</th>
                  <th className="px-2 py-1.5 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y text-[11px]">
                {stmtQuery.data.entries.map((e, i) => (
                  <tr key={`${e.reference}-${i}`}>
                    <td className="px-2 py-1.5">{formatSriLankaDateTime(e.date)}</td>
                    <td className="px-2 py-1.5 font-mono">{e.reference}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">
                      {e.debitMinor ? formatCurrencyMinor(e.debitMinor, currency) : '—'}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">
                      {e.creditMinor ? formatCurrencyMinor(e.creditMinor, currency) : '—'}
                    </td>
                    <td className="px-2 py-1.5 text-right font-semibold tabular-nums">
                      {formatCurrencyMinor(e.runningBalanceMinor, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </div>
        ) : (
          <div className="text-xs text-slate-500">Loading customer statement...</div>
        )}
      </Modal>
    </div>
  );
}

export function ReportsPage(): React.JSX.Element {
  const { session, activeBranch, activeWarehouseId } = useSession();
  const currency = session?.tenant.currencyCode ?? 'LKR';

  const summaryQuery = useQuery({
    queryKey: ['reports-sales', activeBranch?.id],
    queryFn: () =>
      apiFetch<{
        disclaimer: string;
        totals: {
          invoiceCount: number;
          grandTotalMinor: number;
          netSalesMinor: number;
          cogsMinor: number;
          grossProfitMinor: number;
          refundsMinor: number;
        };
        paymentBreakdown: Array<{
          method: string;
          verificationMode: string;
          count: number;
          totalMinor: number;
        }>;
        topProducts: Array<{
          variantId: string;
          sku: string;
          name: string;
          quantitySold: string;
          revenueMinor: number;
        }>;
      }>(`/reports/sales-summary?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const valQuery = useQuery({
    queryKey: ['reports-stock-valuation', activeWarehouseId],
    queryFn: () =>
      apiFetch<{
        costingMethod: string;
        totalCostValuationMinor: number;
        totalRetailValuationMinor: number;
        itemCount: number;
      }>(`/reports/stock-valuation?warehouseId=${activeWarehouseId ?? ''}`),
    enabled: Boolean(activeWarehouseId),
  });

  const totals = summaryQuery.data?.totals;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-base font-bold text-slate-900">Operational Reports (30 Days)</h1>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            const base = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:4000/api/v1';
            window.open(
              `${base}/reports/sales-export.csv?branchId=${activeBranch?.id ?? ''}`,
              '_blank',
            );
          }}
        >
          Export Sales CSV
        </Button>
      </div>

      {summaryQuery.data?.disclaimer ? (
        <Alert tone="info">{summaryQuery.data.disclaimer}</Alert>
      ) : null}

      {totals ? (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <Card>
            <CardContent className="p-3">
              <div className="text-xs text-slate-500">Invoices Posted</div>
              <div className="text-lg font-bold tabular-nums">{totals.invoiceCount}</div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3">
              <div className="text-xs text-slate-500">Net Sales</div>
              <div className="text-lg font-bold tabular-nums">
                {formatCurrencyMinor(totals.netSalesMinor, currency)}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3">
              <div className="text-xs text-slate-500">COGS</div>
              <div className="text-lg font-bold tabular-nums">
                {formatCurrencyMinor(totals.cogsMinor, currency)}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3">
              <div className="text-xs text-slate-500">Gross Profit</div>
              <div className="text-lg font-bold text-emerald-800 tabular-nums">
                {formatCurrencyMinor(totals.grossProfitMinor, currency)}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3">
              <div className="text-xs text-slate-500">Stock Valuation (Cost)</div>
              <div className="text-lg font-bold tabular-nums">
                {formatCurrencyMinor(valQuery.data?.totalCostValuationMinor ?? 0, currency)}
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Sales by Payment Method</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Method</th>
                  <th className="px-3 py-2">Verification</th>
                  <th className="px-3 py-2 text-right">Count</th>
                  <th className="px-3 py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(summaryQuery.data?.paymentBreakdown ?? []).map((p) => (
                  <tr key={`${p.method}-${p.verificationMode}`}>
                    <td className="px-3 py-2 font-medium">{p.method}</td>
                    <td className="px-3 py-2">
                      <Badge>{p.verificationMode}</Badge>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{p.count}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(p.totalMinor, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Top Selling Items</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">SKU</th>
                  <th className="px-3 py-2">Item</th>
                  <th className="px-3 py-2 text-right">Qty Sold</th>
                  <th className="px-3 py-2 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(summaryQuery.data?.topProducts ?? []).map((tp) => (
                  <tr key={tp.variantId}>
                    <td className="px-3 py-2 font-mono">{tp.sku}</td>
                    <td className="px-3 py-2 font-medium">{tp.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{Number(tp.quantitySold)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(tp.revenueMinor, currency)}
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

export function SettingsPage(): React.JSX.Element {
  const { session, activeBranch } = useSession();
  const qc = useQueryClient();
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const branchQuery = useQuery({
    queryKey: ['branches-settings'],
    queryFn: () =>
      apiFetch<{
        branches: Array<{
          id: string;
          code: string;
          name: string;
          address: string;
          phone: string;
          operatingHours?: string | null;
          receiptHeader?: string | null;
          receiptFooter?: string | null;
          serviceChargeBps?: number | null;
        }>;
        settings: {
          businessName: string;
          address: string;
          phone: string;
          taxRegistrationNo?: string | null;
          invoicePrefix: string;
          receiptFooter?: string | null;
          receiptPaperWidth: '58mm' | '80mm';
          defaultLocale: 'en-LK' | 'si-LK' | 'ta-LK';
          defaultServiceChargeBps: number;
          managerApprovalDiscountBps: number;
          allowNegativeStock: boolean;
          ingredientDeductionPolicy: 'ON_SALE' | 'ON_KITCHEN_PREP' | 'MANUAL_ONLY';
        };
      }>('/branches'),
  });

  const s = branchQuery.data?.settings;
  const currentBranch = branchQuery.data?.branches.find((b) => b.id === activeBranch?.id);

  const [tenantForm, setTenantForm] = React.useState({
    businessName: '',
    taxRegistrationNo: '',
    invoicePrefix: 'INV',
    receiptFooter: '',
    receiptPaperWidth: '80mm' as '58mm' | '80mm',
    defaultLocale: 'en-LK' as 'en-LK' | 'si-LK' | 'ta-LK',
    defaultServiceChargeBps: 1000,
    managerApprovalDiscountBps: 1500,
    allowNegativeStock: false,
    ingredientDeductionPolicy: 'ON_SALE' as 'ON_SALE' | 'ON_KITCHEN_PREP' | 'MANUAL_ONLY',
  });

  const [branchForm, setBranchForm] = React.useState({
    operatingHours: '',
    receiptHeader: '',
    receiptFooter: '',
    serviceChargeBps: '',
  });

  React.useEffect(() => {
    if (s) {
      setTenantForm({
        businessName: s.businessName,
        taxRegistrationNo: s.taxRegistrationNo ?? '',
        invoicePrefix: s.invoicePrefix,
        receiptFooter: s.receiptFooter ?? '',
        receiptPaperWidth: s.receiptPaperWidth,
        defaultLocale: s.defaultLocale,
        defaultServiceChargeBps: s.defaultServiceChargeBps,
        managerApprovalDiscountBps: s.managerApprovalDiscountBps,
        allowNegativeStock: s.allowNegativeStock,
        ingredientDeductionPolicy: s.ingredientDeductionPolicy,
      });
    }
  }, [s]);

  React.useEffect(() => {
    if (currentBranch) {
      setBranchForm({
        operatingHours: currentBranch.operatingHours ?? '',
        receiptHeader: currentBranch.receiptHeader ?? '',
        receiptFooter: currentBranch.receiptFooter ?? '',
        serviceChargeBps:
          currentBranch.serviceChargeBps !== null && currentBranch.serviceChargeBps !== undefined
            ? String(currentBranch.serviceChargeBps)
            : '',
      });
    }
  }, [currentBranch]);

  const saveTenantMutation = useMutation({
    mutationFn: () =>
      apiFetch('/branches/tenant-settings', {
        method: 'PATCH',
        body: JSON.stringify({
          ...tenantForm,
          taxRegistrationNo: tenantForm.taxRegistrationNo.trim() || undefined,
          receiptFooter: tenantForm.receiptFooter.trim() || undefined,
        }),
      }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Restaurant & receipt settings saved and audited.' });
      await qc.invalidateQueries({ queryKey: ['branches-settings'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const saveBranchMutation = useMutation({
    mutationFn: () => {
      if (!activeBranch) throw new Error('No branch selected');
      return apiFetch(`/branches/${activeBranch.id}/config`, {
        method: 'PATCH',
        body: JSON.stringify({
          operatingHours: branchForm.operatingHours.trim() || undefined,
          receiptHeader: branchForm.receiptHeader.trim() || undefined,
          receiptFooter: branchForm.receiptFooter.trim() || undefined,
          serviceChargeBps: branchForm.serviceChargeBps.trim()
            ? Number(branchForm.serviceChargeBps)
            : null,
        }),
      });
    },
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Branch-specific overrides saved.' });
      await qc.invalidateQueries({ queryKey: ['branches-settings'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  return (
    <div className="space-y-4 max-w-3xl">
      <h1 className="text-base font-bold text-slate-900">
        Restaurant Settings, Receipt Customisation & Branch Config
      </h1>
      {activeBranch && session?.user.permissions.includes('settings.update') && session.tenant.enabledModules.includes('core.pos') &&
        <BranchPayments key={activeBranch.id+':'+activeBranch.paymentVersion} branch={activeBranch}/>}
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>Business, Receipt & Restaurant Operational Policy</CardTitle>
          <Badge>{session?.tenant.productName}</Badge>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label required>Business Display Name</Label>
              <Input
                value={tenantForm.businessName}
                onChange={(e) => setTenantForm((f) => ({ ...f, businessName: e.target.value }))}
              />
            </div>
            <div>
              <Label>Tax / VAT Registration Number</Label>
              <Input
                value={tenantForm.taxRegistrationNo}
                onChange={(e) =>
                  setTenantForm((f) => ({ ...f, taxRegistrationNo: e.target.value }))
                }
                placeholder="Optional TIN / VAT Reg"
              />
            </div>
            <div>
              <Label>Invoice Number Prefix</Label>
              <Input
                value={tenantForm.invoicePrefix}
                onChange={(e) => setTenantForm((f) => ({ ...f, invoicePrefix: e.target.value }))}
              />
            </div>
            <div>
              <Label>Thermal Receipt Width</Label>
              <select
                className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
                value={tenantForm.receiptPaperWidth}
                onChange={(e) =>
                  setTenantForm((f) => ({
                    ...f,
                    receiptPaperWidth: e.target.value as '58mm' | '80mm',
                  }))
                }
              >
                <option value="80mm">80mm Standard Thermal</option>
                <option value="58mm">58mm Compact Thermal</option>
              </select>
            </div>
            <div>
              <Label>Default Service Charge (Basis Points — 1000 = 10%)</Label>
              <Input
                type="number"
                value={tenantForm.defaultServiceChargeBps}
                onChange={(e) =>
                  setTenantForm((f) => ({
                    ...f,
                    defaultServiceChargeBps: Number(e.target.value) || 0,
                  }))
                }
              />
            </div>
            <div>
              <Label>Ingredient Stock Deduction Policy (Single-Deduction Guard)</Label>
              <select
                className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
                value={tenantForm.ingredientDeductionPolicy}
                onChange={(e) =>
                  setTenantForm((f) => ({
                    ...f,
                    ingredientDeductionPolicy: e.target.value as typeof f.ingredientDeductionPolicy,
                  }))
                }
              >
                <option value="ON_SALE">Deduct on Sale Checkout (Recommended)</option>
                <option value="ON_KITCHEN_PREP">Deduct on Kitchen KOT Dispatch</option>
                <option value="MANUAL_ONLY">Manual Stock Deduction Only</option>
              </select>
            </div>
            <div>
              <Label>Default Language Locale</Label>
              <select
                className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
                value={tenantForm.defaultLocale}
                onChange={(e) =>
                  setTenantForm((f) => ({
                    ...f,
                    defaultLocale: e.target.value as 'en-LK' | 'si-LK' | 'ta-LK',
                  }))
                }
              >
                <option value="en-LK">English (Sri Lanka)</option>
                <option value="si-LK">සිංහල (Sinhala)</option>
                <option value="ta-LK">தமிழ் (Tamil)</option>
              </select>
            </div>
            <div>
              <Label>Manager Discount Approval Threshold (Bps — 1500 = 15%)</Label>
              <Input
                type="number"
                value={tenantForm.managerApprovalDiscountBps}
                onChange={(e) =>
                  setTenantForm((f) => ({
                    ...f,
                    managerApprovalDiscountBps: Number(e.target.value) || 0,
                  }))
                }
              />
            </div>
            <div className="sm:col-span-2">
              <Label>Receipt Footer Note</Label>
              <Input
                value={tenantForm.receiptFooter}
                onChange={(e) => setTenantForm((f) => ({ ...f, receiptFooter: e.target.value }))}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              checked={tenantForm.allowNegativeStock}
              onChange={(e) =>
                setTenantForm((f) => ({ ...f, allowNegativeStock: e.target.checked }))
              }
            />
            Allow negative stock exceptions (disabled by default for inventory integrity)
          </label>

          <div className="pt-2">
            <Button
              variant="secondary"
              disabled={saveTenantMutation.isPending}
              onClick={() => saveTenantMutation.mutate()}
            >
              Save Workspace & Receipt Settings
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Branch-Specific Overrides — {activeBranch?.name ?? ''}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Operating Hours</Label>
              <Input
                value={branchForm.operatingHours}
                onChange={(e) => setBranchForm((f) => ({ ...f, operatingHours: e.target.value }))}
                placeholder="Daily 11:00 AM – 11:00 PM"
              />
            </div>
            <div>
              <Label>Branch Service Charge Override (Bps, blank = use default)</Label>
              <Input
                value={branchForm.serviceChargeBps}
                onChange={(e) => setBranchForm((f) => ({ ...f, serviceChargeBps: e.target.value }))}
                placeholder="1000"
              />
            </div>
            <div>
              <Label>Branch Receipt Header</Label>
              <Input
                value={branchForm.receiptHeader}
                onChange={(e) => setBranchForm((f) => ({ ...f, receiptHeader: e.target.value }))}
              />
            </div>
            <div>
              <Label>Branch Receipt Footer</Label>
              <Input
                value={branchForm.receiptFooter}
                onChange={(e) => setBranchForm((f) => ({ ...f, receiptFooter: e.target.value }))}
              />
            </div>
          </div>
          <Button
            variant="outline"
            disabled={saveBranchMutation.isPending}
            onClick={() => saveBranchMutation.mutate()}
          >
            Save Branch Overrides
          </Button>
        </CardContent>
      </Card>

      <DocumentTemplatesCard />
    </div>
  );
}
