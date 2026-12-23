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
import { Check, ClipboardCheck, Plus } from 'lucide-react';
import { useSession } from '../context/SessionContext';
import { apiFetch, generateIdempotencyKey } from '../lib/api';

interface SimpleVariant {
  id: string;
  sku: string;
  name: string;
}

export function StockCountsAndTransfersPanel(): React.JSX.Element {
  const { activeWarehouseId, branches } = useSession();
  const qc = useQueryClient();
  const [countModal, setCountModal] = React.useState(false);
  const [transferModal, setTransferModal] = React.useState(false);
  const [variantId, setVariantId] = React.useState('');
  const [countedQty, setCountedQty] = React.useState('10');
  const [countType, setCountType] = React.useState<'CYCLE' | 'FULL'>('CYCLE');
  const [toWarehouseId, setToWarehouseId] = React.useState('');
  const [transferQty, setTransferQty] = React.useState('1');
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const allWarehouses = branches.flatMap((b) => b.warehouses);

  const countsQuery = useQuery({
    queryKey: ['stock-counts', activeWarehouseId],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          countNumber: string;
          countType: string;
          status: string;
          countedAt: string;
          lines: Array<{ id: string; systemQty: string; countedQty: string; discrepancyQty: string }>;
        }>
      >(`/inventory/counts?warehouseId=${activeWarehouseId ?? ''}`),
    enabled: Boolean(activeWarehouseId),
  });

  const transfersQuery = useQuery({
    queryKey: ['stock-transfers'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          transferNumber: string;
          status: string;
          dispatchedAt: string;
          fromWarehouse: { code: string };
          toWarehouse: { code: string };
          lines: Array<{ id: string; quantity: string }>;
        }>
      >('/inventory/transfers'),
  });

  const variantsQuery = useQuery({
    queryKey: ['variants-for-ops'],
    queryFn: () =>
      apiFetch<{ items: Array<{ variants: SimpleVariant[] }> }>('/products?pageSize=100'),
    enabled: countModal || transferModal,
  });

  const variants = (variantsQuery.data?.items ?? []).flatMap((p) => p.variants);

  const submitCountMutation = useMutation({
    mutationFn: () =>
      apiFetch('/inventory/counts', {
        method: 'POST',
        body: JSON.stringify({
          warehouseId: activeWarehouseId,
          countType,
          lines: [{ variantId, countedQtyDecimal: countedQty.trim() }],
        }),
      }),
    onSuccess: async () => {
      setCountModal(false);
      setFeedback({ tone: 'success', text: 'Physical/cycle count submitted for manager approval.' });
      await qc.invalidateQueries({ queryKey: ['stock-counts'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const approveCountMutation = useMutation({
    mutationFn: (countId: string) =>
      apiFetch(`/inventory/counts/${countId}/approve`, { method: 'POST' }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Discrepancy approved and ledger updated.' });
      await qc.invalidateQueries({ queryKey: ['stock-counts'] });
      await qc.invalidateQueries({ queryKey: ['inventory-balances'] });
      await qc.invalidateQueries({ queryKey: ['inventory-movements'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const dispatchTransferMutation = useMutation({
    mutationFn: () =>
      apiFetch('/inventory/transfers', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: generateIdempotencyKey('trf'),
          fromWarehouseId: activeWarehouseId,
          toWarehouseId,
          lines: [{ variantId, quantityDecimal: transferQty.trim() }],
        }),
      }),
    onSuccess: async () => {
      setTransferModal(false);
      setFeedback({ tone: 'success', text: 'Stock transfer dispatched from source warehouse.' });
      await qc.invalidateQueries({ queryKey: ['stock-transfers'] });
      await qc.invalidateQueries({ queryKey: ['inventory-balances'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const receiveTransferMutation = useMutation({
    mutationFn: (transferId: string) =>
      apiFetch(`/inventory/transfers/${transferId}/receive`, { method: 'POST' }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Stock transfer received into destination warehouse.' });
      await qc.invalidateQueries({ queryKey: ['stock-transfers'] });
      await qc.invalidateQueries({ queryKey: ['inventory-balances'] });
    },
  });

  return (
    <div className="space-y-4">
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <ClipboardCheck className="h-4 w-4" />
              Physical & Cycle Stock Counts
            </CardTitle>
            <Button size="sm" variant="outline" onClick={() => setCountModal(true)}>
              <Plus className="h-3.5 w-3.5" />
              New Count
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Count #</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(countsQuery.data ?? []).map((c) => (
                  <tr key={c.id}>
                    <td className="px-3 py-2 font-mono">{c.countNumber}</td>
                    <td className="px-3 py-2">{c.countType}</td>
                    <td className="px-3 py-2">
                      <Badge tone={c.status === 'APPROVED' ? 'success' : 'warning'}>
                        {c.status}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {c.status === 'PENDING_APPROVAL' ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => approveCountMutation.mutate(c.id)}
                        >
                          <Check className="h-3.5 w-3.5" />
                          Approve
                        </Button>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Warehouse / Branch Stock Transfers</CardTitle>
            <Button
              size="sm"
              variant="outline"
              disabled={allWarehouses.length < 2}
              onClick={() => setTransferModal(true)}
            >
              + Transfer
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Transfer #</th>
                  <th className="px-3 py-2">Route</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(transfersQuery.data ?? []).map((t) => (
                  <tr key={t.id}>
                    <td className="px-3 py-2 font-mono">{t.transferNumber}</td>
                    <td className="px-3 py-2">
                      {t.fromWarehouse.code} → {t.toWarehouse.code}
                    </td>
                    <td className="px-3 py-2">
                      <Badge tone={t.status === 'RECEIVED' ? 'success' : 'info'}>{t.status}</Badge>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {t.status === 'DISPATCHED' ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => receiveTransferMutation.mutate(t.id)}
                        >
                          Receive
                        </Button>
                      ) : (
                        formatSriLankaDateTime(t.dispatchedAt)
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>
      </div>

      <Modal
        open={countModal}
        title="Submit Physical / Cycle Stock Count"
        onClose={() => setCountModal(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setCountModal(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={!variantId || submitCountMutation.isPending}
              onClick={() => submitCountMutation.mutate()}
            >
              Submit for Approval
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <Label required>Count Type</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={countType}
              onChange={(e) => setCountType(e.target.value as 'CYCLE' | 'FULL')}
            >
              <option value="CYCLE">Cycle Count</option>
              <option value="FULL">Full Physical Count</option>
            </select>
          </div>
          <div>
            <Label required>Item / Variant</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={variantId}
              onChange={(e) => setVariantId(e.target.value)}
            >
              <option value="">Select item...</option>
              {variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.sku} — {v.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label required>Counted Physical Quantity</Label>
            <Input value={countedQty} onChange={(e) => setCountedQty(e.target.value)} />
          </div>
        </div>
      </Modal>

      <Modal
        open={transferModal}
        title="Dispatch Warehouse Stock Transfer"
        onClose={() => setTransferModal(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setTransferModal(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={!variantId || !toWarehouseId || dispatchTransferMutation.isPending}
              onClick={() => dispatchTransferMutation.mutate()}
            >
              Dispatch Transfer
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <Label required>Destination Warehouse</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={toWarehouseId}
              onChange={(e) => setToWarehouseId(e.target.value)}
            >
              <option value="">Select destination...</option>
              {allWarehouses
                .filter((w) => w.id !== activeWarehouseId)
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <Label required>Item / Variant</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={variantId}
              onChange={(e) => setVariantId(e.target.value)}
            >
              <option value="">Select item...</option>
              {variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.sku} — {v.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label required>Quantity</Label>
            <Input value={transferQty} onChange={(e) => setTransferQty(e.target.value)} />
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function PurchaseOrdersAndSupplierPaymentsPanel(): React.JSX.Element {
  const { session } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [poOpen, setPoOpen] = React.useState(false);
  const [supModalOpen, setSupModalOpen] = React.useState(false);
  const [supForm, setSupForm] = React.useState({ name: '', contactName: '', phone: '' });
  const [stmtSupplierId, setStmtSupplierId] = React.useState<string | null>(null);
  const [paySupplier, setPaySupplier] = React.useState<{ id: string; name: string } | null>(null);
  const [supplierId, setSupplierId] = React.useState('');
  const [variantId, setVariantId] = React.useState('');
  const [qty, setQty] = React.useState('10');
  const [unitCostMajor, setUnitCostMajor] = React.useState('600.00');
  const [payMajor, setPayMajor] = React.useState('');
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const stmtQuery = useQuery({
    queryKey: ['supplier-statement', stmtSupplierId],
    queryFn: () =>
      apiFetch<{
        supplier: { name: string; code: string };
        totalInvoicedMinor: number;
        totalPaidMinor: number;
        currentBalanceMinor: number;
        entries: Array<{
          date: string;
          type: string;
          reference: string;
          notes?: string | null;
          debitMinor: number;
          creditMinor: number;
          runningBalanceMinor: number;
        }>;
      }>(`/purchasing/suppliers/${stmtSupplierId}/statement`),
    enabled: Boolean(stmtSupplierId),
  });

  const createSupplierMutation = useMutation({
    mutationFn: () =>
      apiFetch('/purchasing/suppliers', {
        method: 'POST',
        body: JSON.stringify({
          name: supForm.name.trim(),
          contactName: supForm.contactName.trim() || undefined,
          phone: supForm.phone.trim(),
        }),
      }),
    onSuccess: async () => {
      setSupModalOpen(false);
      setSupForm({ name: '', contactName: '', phone: '' });
      setFeedback({ tone: 'success', text: 'Supplier profile registered.' });
      await qc.invalidateQueries({ queryKey: ['suppliers-balances'] });
      await qc.invalidateQueries({ queryKey: ['suppliers'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const ordersQuery = useQuery({
    queryKey: ['purchase-orders'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          poNumber: string;
          status: string;
          totalMinor: number;
          supplier: { name: string };
        }>
      >('/purchasing/orders'),
  });

  const suppliersQuery = useQuery({
    queryKey: ['suppliers-balances'],
    queryFn: () =>
      apiFetch<Array<{ id: string; code: string; name: string; balanceMinor: number }>>(
        '/purchasing/suppliers',
      ),
  });

  const variantsQuery = useQuery({
    queryKey: ['variants-for-po'],
    queryFn: () =>
      apiFetch<{ items: Array<{ variants: SimpleVariant[] }> }>('/products?pageSize=100'),
    enabled: poOpen,
  });

  const createPoMutation = useMutation({
    mutationFn: () =>
      apiFetch('/purchasing/orders', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: supplierId || suppliersQuery.data?.[0]?.id,
          lines: [
            {
              variantId,
              orderedQtyDecimal: qty.trim(),
              unitCostMinor: parseMajorToMinor(unitCostMajor),
            },
          ],
        }),
      }),
    onSuccess: async () => {
      setPoOpen(false);
      setFeedback({ tone: 'success', text: 'Purchase Order created as DRAFT.' });
      await qc.invalidateQueries({ queryKey: ['purchase-orders'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const approvePoMutation = useMutation({
    mutationFn: (poId: string) => apiFetch(`/purchasing/orders/${poId}/approve`, { method: 'POST' }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Purchase Order approved for GRN receiving.' });
      await qc.invalidateQueries({ queryKey: ['purchase-orders'] });
    },
  });

  const paySupplierMutation = useMutation({
    mutationFn: () => {
      if (!paySupplier) throw new Error('Select supplier');
      return apiFetch(`/purchasing/suppliers/${paySupplier.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: generateIdempotencyKey('spay'),
          amountMinor: parseMajorToMinor(payMajor),
          method: 'BANK_TRANSFER',
        }),
      });
    },
    onSuccess: async () => {
      setPaySupplier(null);
      setPayMajor('');
      setFeedback({ tone: 'success', text: 'Supplier settlement payment recorded.' });
      await qc.invalidateQueries({ queryKey: ['suppliers-balances'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  return (
    <div className="space-y-4">
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Purchase Orders & Approvals</CardTitle>
            <Button size="sm" variant="outline" onClick={() => setPoOpen(true)}>
              + Create PO
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">PO #</th>
                  <th className="px-3 py-2">Supplier</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Total</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(ordersQuery.data ?? []).map((po) => (
                  <tr key={po.id}>
                    <td className="px-3 py-2 font-mono">{po.poNumber}</td>
                    <td className="px-3 py-2">{po.supplier.name}</td>
                    <td className="px-3 py-2">
                      <Badge tone={po.status === 'APPROVED' || po.status === 'RECEIVED' ? 'success' : 'warning'}>
                        {po.status}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(po.totalMinor, currency)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {po.status === 'DRAFT' ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => approvePoMutation.mutate(po.id)}
                        >
                          Approve
                        </Button>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Supplier Outstanding Balances</CardTitle>
            <Button size="sm" variant="outline" onClick={() => setSupModalOpen(true)}>
              + New Supplier
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Supplier</th>
                  <th className="px-3 py-2 text-right">Balance Payable</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(suppliersQuery.data ?? []).map((s) => (
                  <tr key={s.id}>
                    <td className="px-3 py-2 font-medium">{s.name}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">
                      {formatCurrencyMinor(s.balanceMinor, currency)}
                    </td>
                    <td className="px-3 py-2 text-right space-x-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setStmtSupplierId(s.id)}
                      >
                        Statement
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setPaySupplier({ id: s.id, name: s.name })}
                      >
                        Record Payment
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>
      </div>

      <Modal
        open={poOpen}
        title="Create Purchase Order (DRAFT)"
        onClose={() => setPoOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setPoOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={!variantId || createPoMutation.isPending}
              onClick={() => createPoMutation.mutate()}
            >
              Create PO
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
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label required>Item</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={variantId}
              onChange={(e) => setVariantId(e.target.value)}
            >
              <option value="">Select item...</option>
              {(variantsQuery.data?.items ?? [])
                .flatMap((p) => p.variants)
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.sku} — {v.name}
                  </option>
                ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label required>Ordered Qty</Label>
              <Input value={qty} onChange={(e) => setQty(e.target.value)} />
            </div>
            <div>
              <Label required>Unit Cost ({currency})</Label>
              <Input value={unitCostMajor} onChange={(e) => setUnitCostMajor(e.target.value)} />
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(paySupplier)}
        title={`Record Supplier Payment — ${paySupplier?.name ?? ''}`}
        onClose={() => setPaySupplier(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setPaySupplier(null)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={!payMajor.trim() || paySupplierMutation.isPending}
              onClick={() => paySupplierMutation.mutate()}
            >
              Confirm Payment
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-xs">
          <Label required>Payment Amount ({currency})</Label>
          <Input
            value={payMajor}
            onChange={(e) => setPayMajor(e.target.value)}
            placeholder="5000.00"
          />
        </div>
      </Modal>

      <Modal
        open={supModalOpen}
        title="Register New Supplier"
        onClose={() => setSupModalOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setSupModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={!supForm.name.trim() || !supForm.phone.trim() || createSupplierMutation.isPending}
              onClick={() => createSupplierMutation.mutate()}
            >
              Create Supplier
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <Label required>Supplier Name</Label>
            <Input
              value={supForm.name}
              onChange={(e) => setSupForm((s) => ({ ...s, name: e.target.value }))}
            />
          </div>
          <div>
            <Label>Contact Person</Label>
            <Input
              value={supForm.contactName}
              onChange={(e) => setSupForm((s) => ({ ...s, contactName: e.target.value }))}
            />
          </div>
          <div>
            <Label required>Sri Lanka Phone</Label>
            <Input
              placeholder="0771234567"
              value={supForm.phone}
              onChange={(e) => setSupForm((s) => ({ ...s, phone: e.target.value }))}
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(stmtSupplierId)}
        title={`Supplier Statement — ${stmtQuery.data?.supplier.name ?? ''}`}
        onClose={() => setStmtSupplierId(null)}
      >
        {stmtQuery.data ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-2">
              <div className="border rounded p-2">
                <div className="text-slate-500">Total Billed</div>
                <div className="font-bold tabular-nums">
                  {formatCurrencyMinor(stmtQuery.data.totalInvoicedMinor, currency)}
                </div>
              </div>
              <div className="border rounded p-2">
                <div className="text-slate-500">Total Paid</div>
                <div className="font-bold tabular-nums">
                  {formatCurrencyMinor(stmtQuery.data.totalPaidMinor, currency)}
                </div>
              </div>
              <div className="border rounded p-2">
                <div className="text-slate-500">Current Payable</div>
                <div className="font-bold tabular-nums">
                  {formatCurrencyMinor(stmtQuery.data.currentBalanceMinor, currency)}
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
          <div className="text-xs text-slate-500">Loading statement...</div>
        )}
      </Modal>
    </div>
  );
}
