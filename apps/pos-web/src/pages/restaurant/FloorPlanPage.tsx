import * as React from 'react';
import { formatCurrencyMinor } from '@nexora/money';
import type { PaymentMethod } from '@nexora/types';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  Label,
  Modal,
} from '@nexora/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, ChefHat, CreditCard, Plus, Printer, Split, UtensilsCrossed } from 'lucide-react';
import { useSaleQuote } from '../../lib/useSaleQuote';
import { useSession } from '../../context/SessionContext';
import { apiFetch, generateIdempotencyKey } from '../../lib/api';

interface RestaurantOrderItem {
  id: string;
  variantId: string;
  itemNameSnapshot: string;
  quantity: string;
  unitPriceMinor: number;
  kotSent: boolean;
  preparationNotes?: string | null;
  modifiers: Array<{ nameSnapshot: string; priceDeltaMinor: number }>;
}

interface RestaurantOrder {
  id: string;
  orderNumber: string;
  status: string;
  guestCount: number;
  version: number;
  serviceChargeBps: number;
  waiter: { fullName: string };
  items: RestaurantOrderItem[];
}

interface TableInfo {
  id: string;
  code: string;
  name: string;
  capacity: number;
  status: 'AVAILABLE' | 'OCCUPIED' | 'RESERVED' | 'CLEANING';
  orders: RestaurantOrder[];
}

interface DiningArea {
  id: string;
  name: string;
  tables: TableInfo[];
}

interface ModifierOption {
  id: string;
  name: string;
  priceDeltaMinor: number;
}

interface MenuItem {
  id: string;
  name: string;
  variants: Array<{ id: string; name: string; sellingPriceMinor: number }>;
  modifierGroups: Array<{
    modifierGroup: {
      id: string;
      name: string;
      modifiers: ModifierOption[];
    };
  }>;
}

interface DraftOrderLine {
  variantId: string;
  name: string;
  priceMinor: number;
  qty: number;
  modifierIds: string[];
  availableModifiers: ModifierOption[];
  notes: string;
}

export function FloorPlanPage(): React.JSX.Element {
  const { session, activeBranch, activeWarehouseId, activeTerminalId } = useSession();
  const queryClient = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';

  const [selectedTable, setSelectedTable] = React.useState<TableInfo | null>(null);
  const [guestCount, setGuestCount] = React.useState(2);
  const [draftItems, setDraftItems] = React.useState<DraftOrderLine[]>([]);
  const [transferOrder, setTransferOrder] = React.useState<{
    orderId: string;
    orderNumber: string;
    fromCode: string;
    version: number;
  } | null>(null);
  const [targetTableId, setTargetTableId] = React.useState('');
  const [mergeSource, setMergeSource] = React.useState<{
    orderId: string;
    orderNumber: string;
    tableCode: string;
    version: number;
  } | null>(null);
  const [mergeTargetOrderId, setMergeTargetOrderId] = React.useState('');
  const [settleContext, setSettleContext] = React.useState<{
    tableCode: string;
    order: RestaurantOrder;
  } | null>(null);
  const [settleMethod, setSettleMethod] = React.useState<PaymentMethod>('CASH');
  const [receiptModal, setReceiptModal] = React.useState<{
    invoiceNumber: string;
    html: string;
  } | null>(null);
  const [splitPreview, setSplitPreview] = React.useState<{
    grandTotalMinor: number;
    shares: Array<{ shareIndex: number; amountMinor: number }>;
  } | null>(null);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const floorQuery = useQuery({
    queryKey: ['restaurant-floor', activeBranch?.id],
    queryFn: () =>
      apiFetch<DiningArea[]>(`/restaurant/floor-plan?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
    refetchInterval: 15_000,
  });

  const shiftsQuery = useQuery({
    queryKey: ['shifts', activeBranch?.id],
    queryFn: () =>
      apiFetch<Array<{ id: string; status: 'OPEN' | 'CLOSED'; terminalId: string }>>(
        `/shifts?branchId=${activeBranch?.id ?? ''}`,
      ),
    enabled: Boolean(activeBranch?.id),
  });
  const openShift = shiftsQuery.data?.find((s) => s.status === 'OPEN');

  const menuQuery = useQuery({
    queryKey: ['restaurant-menu', activeWarehouseId],
    queryFn: () =>
      apiFetch<{ items: MenuItem[] }>(
        `/products?warehouseId=${activeWarehouseId ?? ''}&pageSize=50`,
      ),
    enabled: Boolean(selectedTable && activeWarehouseId),
  });

  const availableTables = React.useMemo(
    () =>
      (floorQuery.data ?? [])
        .flatMap((a) => a.tables)
        .filter((t) => t.status === 'AVAILABLE'),
    [floorQuery.data],
  );

  const occupiedOrders = React.useMemo(
    () =>
      (floorQuery.data ?? [])
        .flatMap((a) => a.tables)
        .filter((t) => t.orders[0])
        .map((t) => ({ tableCode: t.code, order: t.orders[0]! })),
    [floorQuery.data],
  );

  const mergeMutation = useMutation({
    mutationFn: async () => {
      if (!mergeSource || !mergeTargetOrderId) return;
      const targetEntry = occupiedOrders.find((o) => o.order.id === mergeTargetOrderId);
      if (!targetEntry) throw new Error('Target open order not found');
      return apiFetch('/restaurant/orders/merge', {
        method: 'POST',
        body: JSON.stringify({
          sourceOrderId: mergeSource.orderId,
          targetOrderId: targetEntry.order.id,
          sourceExpectedVersion: mergeSource.version,
          targetExpectedVersion: targetEntry.order.version,
        }),
      });
    },
    onSuccess: async () => {
      setMergeSource(null);
      setMergeTargetOrderId('');
      setFeedback({ tone: 'success', text: 'Table bills merged cleanly and source table freed.' });
      await queryClient.invalidateQueries({ queryKey: ['restaurant-floor'] });
    },
    onError: (err) => {
      setFeedback({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Bill merge failed',
      });
    },
  });

  const activeOrder = selectedTable?.orders[0] ?? null;

  const saveOrderMutation = useMutation({
    mutationFn: async () => {
      if (!selectedTable || !activeBranch || draftItems.length === 0) return;
      const payloadItems = draftItems.map((d) => ({
        variantId: d.variantId,
        quantityDecimal: String(d.qty),
        courseNo: 1,
        preparationNotes: d.notes || undefined,
        modifierIds: d.modifierIds,
      }));

      if (activeOrder) {
        return apiFetch(`/restaurant/orders/${activeOrder.id}/items`, {
          method: 'POST',
          body: JSON.stringify({
            expectedVersion: activeOrder.version,
            items: payloadItems,
          }),
        });
      }

      return apiFetch('/restaurant/orders', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranch.id,
          orderType: 'DINE_IN',
          tableId: selectedTable.id,
          guestCount,
          items: payloadItems,
        }),
      });
    },
    onSuccess: async () => {
      setDraftItems([]);
      setFeedback({ tone: 'success', text: 'Order saved to table. Ready to dispatch KOT.' });
      await queryClient.invalidateQueries({ queryKey: ['restaurant-floor'] });
      setSelectedTable(null);
    },
    onError: (err) => {
      setFeedback({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to save table order',
      });
    },
  });

  const sendKotMutation = useMutation({
    mutationFn: async (orderId: string) =>
      apiFetch(`/restaurant/orders/${orderId}/kot?warehouseId=${activeWarehouseId ?? ''}`, {
        method: 'POST',
        body: JSON.stringify({ idempotencyKey: generateIdempotencyKey('kot') }),
      }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'KOT / BOT dispatched to kitchen & KDS.' });
      await queryClient.invalidateQueries({ queryKey: ['restaurant-floor'] });
    },
    onError: (err) => {
      setFeedback({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to dispatch KOT',
      });
    },
  });

  const transferMutation = useMutation({
    mutationFn: async () => {
      if (!transferOrder || !targetTableId) return;
      return apiFetch(`/restaurant/orders/${transferOrder.orderId}/transfer-table`, {
        method: 'POST',
        body: JSON.stringify({
          targetTableId,
          expectedVersion: transferOrder.version,
        }),
      });
    },
    onSuccess: async () => {
      setTransferOrder(null);
      setTargetTableId('');
      setFeedback({ tone: 'success', text: 'Table transferred safely.' });
      await queryClient.invalidateQueries({ queryKey: ['restaurant-floor'] });
    },
    onError: (err) => {
      setFeedback({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Table transfer failed',
      });
    },
  });

  const settleLines = (settleContext?.order.items ?? []).map((i) => ({
    variantId: i.variantId,
    quantityDecimal: i.quantity,
  }));
  const settleQuote = useSaleQuote(
    settleContext && activeBranch
      ? {
          branchId: activeBranch.id,
          restaurantOrderId: settleContext.order.id,
          serviceChargeBps: settleContext.order.serviceChargeBps,
          lines: settleLines,
        }
      : null,
  );
  const settleTotals = settleQuote.totals;

  const settleTableMutation = useMutation({
    mutationFn: async () => {
      if (!settleContext || !activeBranch || !activeWarehouseId || !activeTerminalId || !openShift) {
        throw new Error('Open a cash register shift first to settle table bills.');
      }
      if (!settleTotals || !settleQuote.ready) throw new Error('Wait for the server total.');
      return apiFetch<{
        data: { id: string; invoice?: { invoiceNumber: string } };
      }>('/sales/checkout', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: generateIdempotencyKey(`settle-${settleContext.order.id}`),
          branchId: activeBranch.id,
          warehouseId: activeWarehouseId,
          terminalId: activeTerminalId,
          registerShiftId: openShift.id,
          restaurantOrderId: settleContext.order.id,
          serviceChargeBps: settleContext.order.serviceChargeBps,
          lines: settleLines,
          payments: [
            {
              method: settleMethod,
              amountMinor: settleTotals.grandTotalMinor,
              tenderedMinor: settleMethod === 'CASH' ? settleTotals.grandTotalMinor : undefined,
            },
          ],
        }),
      });
    },
    onSuccess: async (res) => {
      setSettleContext(null);
      setFeedback({ tone: 'success', text: 'Table bill settled and table released to AVAILABLE.' });
      await queryClient.invalidateQueries({ queryKey: ['restaurant-floor'] });
      await queryClient.invalidateQueries({ queryKey: ['shifts'] });
      if (res.data?.id) {
        try {
          const receipt = await apiFetch<{ invoiceNumber: string; html: string }>(
            `/sales/${res.data.id}/receipt?width=80mm`,
          );
          setReceiptModal(receipt);
        } catch {
          // non-blocking receipt fetch
        }
      }
    },
    onError: (err) => {
      setFeedback({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Table settlement failed',
      });
    },
  });

  const splitMutation = useMutation({
    mutationFn: async (params: { orderId: string; partCount: number }) =>
      apiFetch<{
        grandTotalMinor: number;
        shares: Array<{ shareIndex: number; amountMinor: number }>;
      }>(`/restaurant/orders/${params.orderId}/split-preview`, {
        method: 'POST',
        body: JSON.stringify({ mode: 'BY_EQUAL_PARTS', partCount: params.partCount }),
      }),
    onSuccess: (data) => setSplitPreview(data),
    onError: (err) =>
      setFeedback({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Split preview failed',
      }),
  });

  function toggleModifier(variantId: string, modId: string): void {
    setDraftItems((prev) =>
      prev.map((d) => {
        if (d.variantId !== variantId) return d;
        const exists = d.modifierIds.includes(modId);
        return {
          ...d,
          modifierIds: exists
            ? d.modifierIds.filter((id) => id !== modId)
            : [...d.modifierIds, modId],
        };
      }),
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-base font-bold text-slate-900">Restaurant Floor Plan & Tables</h1>
          <p className="text-xs text-slate-500">
            Open table orders with modifiers, dispatch idempotent KOT/BOTs, transfer tables, split bills, or settle directly.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void floorQuery.refetch()}>
          Refresh Floor
        </Button>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      {(floorQuery.data ?? []).length === 0 && !floorQuery.isLoading ? (
        <EmptyState
          title="No dining areas configured"
          description="Seed or configure dining areas and tables for this branch."
        />
      ) : null}

      {(floorQuery.data ?? []).map((area) => (
        <Card key={area.id}>
          <CardHeader>
            <CardTitle>{area.name}</CardTitle>
            <span className="text-xs text-slate-500">{area.tables.length} tables</span>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {area.tables.map((table) => {
                const ord = table.orders[0];
                const unsentCount = ord?.items.filter((i) => !i.kotSent).length ?? 0;
                const runningTotal =
                  ord?.items.reduce(
                    (sum, i) => sum + i.unitPriceMinor * Number(i.quantity),
                    0,
                  ) ?? 0;
                const statusTone =
                  table.status === 'AVAILABLE'
                    ? 'success'
                    : table.status === 'OCCUPIED'
                      ? 'warning'
                      : 'neutral';

                return (
                  <div
                    key={table.id}
                    className={`rounded border p-3 ${
                      table.status === 'OCCUPIED'
                        ? 'border-amber-400 bg-amber-50/40'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-slate-900">
                        {table.code} — {table.name}
                      </span>
                      <Badge tone={statusTone}>{table.status}</Badge>
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      Seats: {table.capacity} {ord ? `• Guests: ${ord.guestCount}` : ''}
                    </div>

                    {ord ? (
                      <div className="mt-2 border-t border-slate-200 pt-2 text-xs space-y-1">
                        <div className="flex justify-between">
                          <span className="text-slate-600">{ord.orderNumber}</span>
                          <span className="font-bold tabular-nums">
                            {formatCurrencyMinor(runningTotal, currency)}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Waiter: {ord.waiter.fullName} • {ord.items.length} line(s)
                        </div>
                        <div className="pt-1.5 flex flex-wrap gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setSelectedTable(table);
                              setDraftItems([]);
                            }}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add
                          </Button>
                          {unsentCount > 0 ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={sendKotMutation.isPending}
                              onClick={() => sendKotMutation.mutate(ord.id)}
                            >
                              <ChefHat className="h-3.5 w-3.5" />
                              Send KOT ({unsentCount})
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => splitMutation.mutate({ orderId: ord.id, partCount: 2 })}
                          >
                            <Split className="h-3.5 w-3.5" />
                            Split
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setTransferOrder({
                                orderId: ord.id,
                                orderNumber: ord.orderNumber,
                                fromCode: table.code,
                                version: ord.version,
                              });
                              setTargetTableId(availableTables[0]?.id ?? '');
                            }}
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                            Move
                          </Button>
                          {occupiedOrders.length >= 2 ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setMergeSource({
                                  orderId: ord.id,
                                  orderNumber: ord.orderNumber,
                                  tableCode: table.code,
                                  version: ord.version,
                                });
                                const other = occupiedOrders.find((o) => o.order.id !== ord.id);
                                setMergeTargetOrderId(other?.order.id ?? '');
                              }}
                            >
                              Merge
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => setSettleContext({ tableCode: table.code, order: ord })}
                          >
                            <CreditCard className="h-3.5 w-3.5" />
                            Settle
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3">
                        <Button
                          size="sm"
                          variant="primary"
                          className="w-full"
                          onClick={() => {
                            setSelectedTable(table);
                            setGuestCount(Math.min(2, table.capacity));
                            setDraftItems([]);
                          }}
                        >
                          <UtensilsCrossed className="h-3.5 w-3.5" />
                          Open Table Order
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      ))}

      {/* Table Order Entry Modal with Modifiers */}
      <Modal
        open={Boolean(selectedTable)}
        title={
          selectedTable
            ? `${activeOrder ? `Add Items (${activeOrder.orderNumber})` : 'New Dine-In Order'} — ${selectedTable.code}`
            : ''
        }
        onClose={() => setSelectedTable(null)}
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setSelectedTable(null)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={draftItems.length === 0 || saveOrderMutation.isPending}
              onClick={() => saveOrderMutation.mutate()}
            >
              {saveOrderMutation.isPending ? 'Saving...' : `Save ${draftItems.length} Line(s)`}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {!activeOrder ? (
            <div className="max-w-[140px]">
              <Label htmlFor="guests">Guest Count</Label>
              <Input
                id="guests"
                type="number"
                min={1}
                max={selectedTable?.capacity ?? 20}
                value={guestCount}
                onChange={(e) => setGuestCount(Number(e.target.value) || 1)}
              />
            </div>
          ) : null}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-52 overflow-y-auto border border-slate-200 rounded p-2">
            {(menuQuery.data?.items ?? []).flatMap((item) => {
              const mods = item.modifierGroups.flatMap((mg) => mg.modifierGroup.modifiers);
              return item.variants.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() =>
                    setDraftItems((prev) => {
                      const existing = prev.find((d) => d.variantId === v.id);
                      if (existing) {
                        return prev.map((d) =>
                          d.variantId === v.id ? { ...d, qty: d.qty + 1 } : d,
                        );
                      }
                      return [
                        ...prev,
                        {
                          variantId: v.id,
                          name: v.name,
                          priceMinor: v.sellingPriceMinor,
                          qty: 1,
                          modifierIds: [],
                          availableModifiers: mods,
                          notes: '',
                        },
                      ];
                    })
                  }
                  className="text-left rounded border border-slate-200 p-2 hover:border-blue-600"
                >
                  <div className="text-xs font-semibold truncate">{v.name}</div>
                  <div className="text-xs text-slate-600 tabular-nums">
                    {formatCurrencyMinor(v.sellingPriceMinor, currency)}
                  </div>
                </button>
              ));
            })}
          </div>

          {draftItems.length > 0 ? (
            <div className="border border-slate-200 rounded divide-y divide-slate-200">
              {draftItems.map((d) => (
                <div key={d.variantId} className="p-2.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold flex-1">{d.name}</div>
                    <Input
                      className="h-7 w-40 text-xs"
                      placeholder="Kitchen prep note"
                      value={d.notes}
                      onChange={(e) =>
                        setDraftItems((prev) =>
                          prev.map((x) =>
                            x.variantId === d.variantId ? { ...x, notes: e.target.value } : x,
                          ),
                        )
                      }
                    />
                    <span className="font-bold w-8 text-center">x{d.qty}</span>
                  </div>
                  {d.availableModifiers.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {d.availableModifiers.map((m) => {
                        const selected = d.modifierIds.includes(m.id);
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => toggleModifier(d.variantId, m.id)}
                            className={`rounded border px-2 py-0.5 text-[11px] ${
                              selected
                                ? 'border-blue-700 bg-blue-50 text-blue-900 font-semibold'
                                : 'border-slate-300 bg-white text-slate-600'
                            }`}
                          >
                            {m.name}
                            {m.priceDeltaMinor > 0
                              ? ` (+${formatCurrencyMinor(m.priceDeltaMinor, currency)})`
                              : ''}
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </Modal>

      {/* Transfer Table Modal */}
      <Modal
        open={Boolean(transferOrder)}
        title={`Transfer Order ${transferOrder?.orderNumber ?? ''} from ${transferOrder?.fromCode ?? ''}`}
        onClose={() => setTransferOrder(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setTransferOrder(null)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={!targetTableId || transferMutation.isPending}
              onClick={() => transferMutation.mutate()}
            >
              Confirm Table Transfer
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-xs">
          <Label required>Destination Available Table</Label>
          <select
            className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
            value={targetTableId}
            onChange={(e) => setTargetTableId(e.target.value)}
          >
            {availableTables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.code} — {t.name} (Seats {t.capacity})
              </option>
            ))}
          </select>
        </div>
      </Modal>

      {/* Direct Settle Table Bill Modal */}
      <Modal
        open={Boolean(settleContext)}
        title={`Settle Table ${settleContext?.tableCode ?? ''} (${settleContext?.order.orderNumber ?? ''})`}
        onClose={() => setSettleContext(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setSettleContext(null)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={!openShift || !settleQuote.ready || settleTableMutation.isPending}
              onClick={() => settleTableMutation.mutate()}
            >
              {settleTableMutation.isPending ? 'Settling...' : 'Confirm Settlement & Free Table'}
            </Button>
          </>
        }
      >
        {!openShift ? (
          <Alert tone="warning" className="mb-3">
            Open a shift under Cash Register before settling table bills.
          </Alert>
        ) : null}
        {settleQuote.error ? <Alert tone="danger">{settleQuote.error.message}</Alert> : null}
        {settleContext && settleTotals ? (
          <div className="space-y-3 text-xs">
            <div className="border rounded divide-y">
              {settleContext.order.items.map((item) => (
                <div key={item.id} className="px-3 py-1.5 flex justify-between">
                  <span>
                    {Number(item.quantity)} x {item.itemNameSnapshot}
                  </span>
                  <span className="tabular-nums font-medium">
                    {formatCurrencyMinor(item.unitPriceMinor * Number(item.quantity), currency)}
                  </span>
                </div>
              ))}
            </div>
            <div className="rounded bg-slate-50 border p-2.5 space-y-1">
              <div className="flex justify-between">
                <span>Items Subtotal</span>
                <span className="tabular-nums">
                  {formatCurrencyMinor(settleTotals.grossSubtotalMinor, currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Dine-In Service Charge ({settleContext.order.serviceChargeBps / 100}%)</span>
                <span className="tabular-nums">
                  {formatCurrencyMinor(settleTotals.serviceChargeMinor, currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Tax</span>
                <span className="tabular-nums">
                  {formatCurrencyMinor(settleTotals.taxTotalMinor, currency)}
                </span>
              </div>
              {settleTotals.totalDiscountMinor > 0 ? (
                <div className="flex justify-between">
                  <span>Discounts & promotions</span>
                  <span className="tabular-nums">
                    -{formatCurrencyMinor(settleTotals.totalDiscountMinor, currency)}
                  </span>
                </div>
              ) : null}
              <div className="flex justify-between border-t pt-1 text-sm font-bold">
                <span>TOTAL</span>
                <span className="tabular-nums">
                  {formatCurrencyMinor(settleTotals.grandTotalMinor, currency)}
                </span>
              </div>
            </div>
            <div>
              <Label>Payment Method</Label>
              <div className="grid grid-cols-4 gap-1.5">
                {(['CASH', 'CARD', 'LANKA_QR', 'BANK_TRANSFER'] as PaymentMethod[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setSettleMethod(m)}
                    className={`rounded border px-2 py-2 text-xs font-semibold ${
                      settleMethod === m
                        ? 'border-blue-700 bg-blue-50 text-blue-900'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    {m.replace('_', ' ')}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Receipt Preview Modal */}
      <Modal
        open={Boolean(receiptModal)}
        title={`Table Invoice — ${receiptModal?.invoiceNumber ?? ''}`}
        onClose={() => setReceiptModal(null)}
        footer={
          <Button
            variant="primary"
            onClick={() => {
              if (!receiptModal) return;
              const w = window.open('', '_blank', 'width=360,height=640');
              if (w) {
                w.document.write(receiptModal.html);
                w.document.close();
                w.print();
              }
            }}
          >
            <Printer className="h-4 w-4" />
            Print 80mm Receipt
          </Button>
        }
      >
        {receiptModal ? (
          <iframe
            title="Table Receipt"
            srcDoc={receiptModal.html}
            className="w-[320px] h-[420px] mx-auto border rounded bg-white"
          />
        ) : null}
      </Modal>

      {/* Merge Bills Modal */}
      <Modal
        open={Boolean(mergeSource)}
        title={`Merge ${mergeSource?.tableCode ?? ''} (${mergeSource?.orderNumber ?? ''}) into Another Bill`}
        onClose={() => setMergeSource(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setMergeSource(null)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={!mergeTargetOrderId || mergeMutation.isPending}
              onClick={() => mergeMutation.mutate()}
            >
              Confirm Bill Merge
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-xs">
          <Label required>Destination Open Table Order</Label>
          <select
            className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
            value={mergeTargetOrderId}
            onChange={(e) => setMergeTargetOrderId(e.target.value)}
          >
            {occupiedOrders
              .filter((o) => o.order.id !== mergeSource?.orderId)
              .map((o) => (
                <option key={o.order.id} value={o.order.id}>
                  {o.tableCode} — {o.order.orderNumber} ({o.order.items.length} items)
                </option>
              ))}
          </select>
        </div>
      </Modal>

      {/* Split Bill Preview Modal */}
      <Modal
        open={Boolean(splitPreview)}
        title="Split Bill Calculation (Exact Minor-Unit Allocation)"
        onClose={() => setSplitPreview(null)}
      >
        {splitPreview ? (
          <div className="space-y-2 text-sm">
            <div className="flex justify-between font-bold border-b pb-2">
              <span>Order Total (incl. Tax & Service Charge)</span>
              <span className="tabular-nums">
                {formatCurrencyMinor(splitPreview.grandTotalMinor, currency)}
              </span>
            </div>
            {splitPreview.shares.map((s) => (
              <div key={s.shareIndex} className="flex justify-between">
                <span>Split Share #{s.shareIndex}</span>
                <span className="font-semibold tabular-nums">
                  {formatCurrencyMinor(s.amountMinor, currency)}
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
