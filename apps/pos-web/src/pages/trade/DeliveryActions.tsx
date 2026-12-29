import * as React from 'react';
import { formatCurrencyMinor, parseMajorToMinor } from '@nexora/money';
import { PERMISSIONS } from '@nexora/permissions';
import { Alert, Button, Input, Label, Modal } from '@nexora/ui';
import { formatSriLankaDate } from '@nexora/utilities';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DocumentPrintButton } from '../../components/DocumentTemplates';
import { useSession } from '../../context/SessionContext';
import { apiFetch, generateIdempotencyKey } from '../../lib/api';

export interface TradeOrder {
  id: string;
  orderNumber: string;
  customerId: string;
  status: string;
  deliveryDate: string | null;
  routeLabel: string | null;
  lines: Array<{
    id: string;
    itemNameSnapshot: string;
    orderedQty: string;
    deliveredQty: string;
    unitCode: string;
  }>;
  deliveryNotes: Array<{ id: string; deliveryNumber: string; invoicedSaleId?: string | null }>;
}

const SELECT = 'h-9 w-full rounded border border-slate-300 bg-white px-2 text-sm';

/** Dispatch part or all of an order, then invoice each delivery once (HDW-04, WHO-02 to WHO-04). */
export function DeliveryActions({ order }: { order: TradeOrder }): React.JSX.Element {
  const { session, activeBranch, activeTerminalId } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const permissions = session?.user.permissions ?? [];
  const [dispatchKey, setDispatchKey] = React.useState<string | null>(null);
  const [quantities, setQuantities] = React.useState<Record<string, string>>({});
  const [vehicle, setVehicle] = React.useState('');
  const [driver, setDriver] = React.useState('');
  const [invoice, setInvoice] = React.useState<{ noteId: string; key: string } | null>(null);
  const [payment, setPayment] = React.useState({
    method: 'CREDIT',
    amount: '',
    reference: '',
    advanceId: '',
  });

  const open = order.lines
    .map((l) => ({ ...l, remaining: Number(l.orderedQty) - Number(l.deliveredQty) }))
    .filter((l) => l.remaining > 0);
  const shifts = useQuery({
    queryKey: ['shifts', activeBranch?.id],
    queryFn: () =>
      apiFetch<Array<{ id: string; status: string; terminalId: string }>>(
        `/shifts?branchId=${activeBranch!.id}`,
      ),
    enabled: invoice !== null && Boolean(activeBranch),
  });
  const shift = shifts.data?.find(
    (s) => s.status === 'OPEN' && (!activeTerminalId || s.terminalId === activeTerminalId),
  );
  const advances = useQuery({
    queryKey: ['trade-advances'],
    queryFn: () =>
      apiFetch<
        Array<{ id: string; receiptNumber: string; remainingMinor: number; customerId: string }>
      >('/trade/advances'),
    enabled: invoice !== null,
  });

  const refresh = async () => {
    await Promise.all(
      ['trade-orders', 'trade-backorders', 'trade-advances', 'shifts'].map((key) =>
        qc.invalidateQueries({ queryKey: [key] }),
      ),
    );
  };
  const dispatch = useMutation({
    mutationFn: () =>
      apiFetch('/trade/deliveries', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: dispatchKey,
          salesOrderId: order.id,
          vehicleRef: vehicle.trim() || undefined,
          driverName: driver.trim() || undefined,
          lines: open
            .filter((l) => Number(quantities[l.id]) > 0)
            .map((l) => ({ salesOrderLineId: l.id, quantityDecimal: quantities[l.id] })),
        }),
      }),
    onSuccess: async () => {
      setDispatchKey(null);
      await refresh();
    },
  });
  const issue = useMutation({
    mutationFn: async () => {
      if (!invoice || !shift) throw new Error('Open a register shift before invoicing.');
      const amountMinor =
        payment.method === 'CREDIT' || !payment.amount ? 0 : parseMajorToMinor(payment.amount);
      return apiFetch('/trade/deliveries/invoice', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: invoice.key,
          deliveryNoteId: invoice.noteId,
          terminalId: shift.terminalId,
          registerShiftId: shift.id,
          applyAdvanceId: payment.advanceId || undefined,
          payments:
            amountMinor > 0
              ? [
                  {
                    method: payment.method,
                    amountMinor,
                    referenceNo: payment.reference.trim() || undefined,
                  },
                ]
              : [],
        }),
      });
    },
    onSuccess: async () => {
      setInvoice(null);
      await refresh();
    },
  });

  return (
    <div className="space-y-1">
      {order.deliveryDate ? (
        <div className="text-[11px] text-slate-600">
          Due {formatSriLankaDate(order.deliveryDate)}
          {order.routeLabel ? `, ${order.routeLabel}` : ''}
        </div>
      ) : null}
      {open.length > 0 ? (
        <DocumentPrintButton type="picking-lists" id={order.id} label="Picking List" />
      ) : null}
      {order.deliveryNotes.map((d) => (
        <div key={d.id} className="flex items-center gap-1 whitespace-nowrap">
          <DocumentPrintButton type="DELIVERY_NOTE" id={d.id} label={d.deliveryNumber} />
          {d.invoicedSaleId ? (
            <DocumentPrintButton type="INVOICE" id={d.invoicedSaleId} label="Invoice A4" />
          ) : permissions.includes(PERMISSIONS.POS_SELL) ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                issue.reset();
                setPayment({ method: 'CREDIT', amount: '', reference: '', advanceId: '' });
                setInvoice({ noteId: d.id, key: generateIdempotencyKey('trade-invoice') });
              }}
            >
              Create Invoice
            </Button>
          ) : null}
        </div>
      ))}
      {open.length > 0 &&
      order.status !== 'CANCELLED' &&
      permissions.includes(PERMISSIONS.INVENTORY_ADJUST) ? (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            dispatch.reset();
            setQuantities(Object.fromEntries(open.map((l) => [l.id, String(l.remaining)])));
            setDispatchKey(generateIdempotencyKey('delivery'));
          }}
        >
          Dispatch
        </Button>
      ) : null}

      <Modal
        open={dispatchKey !== null}
        title={`Dispatch — ${order.orderNumber}`}
        onClose={() => setDispatchKey(null)}
        footer={
          <Button
            variant="secondary"
            disabled={dispatch.isPending || !open.some((l) => Number(quantities[l.id]) > 0)}
            onClick={() => dispatch.mutate()}
          >
            Dispatch & Deduct Stock
          </Button>
        }
      >
        <div className="space-y-3 text-xs">
          {dispatch.isError ? <Alert tone="danger">{dispatch.error.message}</Alert> : null}
          {open.map((l) => (
            <div key={l.id} className="flex items-center justify-between gap-2">
              <Label htmlFor={`qty-${l.id}`}>
                {l.itemNameSnapshot} ({l.remaining} {l.unitCode} left)
              </Label>
              <Input
                id={`qty-${l.id}`}
                className="w-28"
                inputMode="decimal"
                value={quantities[l.id] ?? ''}
                onChange={(e) => setQuantities((q) => ({ ...q, [l.id]: e.target.value }))}
              />
            </div>
          ))}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="dispatch-vehicle">Vehicle</Label>
              <Input
                id="dispatch-vehicle"
                value={vehicle}
                onChange={(e) => setVehicle(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="dispatch-driver">Driver</Label>
              <Input
                id="dispatch-driver"
                value={driver}
                onChange={(e) => setDriver(e.target.value)}
              />
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={invoice !== null}
        title="Invoice Delivery"
        onClose={() => setInvoice(null)}
        footer={
          <Button
            variant="secondary"
            disabled={issue.isPending || !shift}
            onClick={() => issue.mutate()}
          >
            Issue Invoice
          </Button>
        }
      >
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="col-span-2 space-y-2">
            {issue.isError ? <Alert tone="danger">{issue.error.message}</Alert> : null}
            {shifts.isSuccess && !shift ? (
              <Alert tone="warning">Open a register shift on this terminal first.</Alert>
            ) : null}
            <p>Anything not paid now is added to the customer&apos;s credit account.</p>
          </div>
          <div>
            <Label htmlFor="invoice-method">Payment now</Label>
            <select
              id="invoice-method"
              className={SELECT}
              value={payment.method}
              onChange={(e) => setPayment((p) => ({ ...p, method: e.target.value }))}
            >
              <option value="CREDIT">None: all on credit</option>
              {['CASH', 'CARD', 'BANK_TRANSFER', 'CHEQUE'].map((m) => (
                <option key={m} value={m}>
                  {m.replace('_', ' ')}
                </option>
              ))}
            </select>
          </div>
          {payment.method !== 'CREDIT' ? (
            <>
              <div>
                <Label htmlFor="invoice-amount">Amount ({currency})</Label>
                <Input
                  id="invoice-amount"
                  value={payment.amount}
                  onChange={(e) => setPayment((p) => ({ ...p, amount: e.target.value }))}
                />
              </div>
              <div>
                <Label htmlFor="invoice-ref">Reference</Label>
                <Input
                  id="invoice-ref"
                  value={payment.reference}
                  onChange={(e) => setPayment((p) => ({ ...p, reference: e.target.value }))}
                />
              </div>
            </>
          ) : null}
          <div>
            <Label htmlFor="invoice-advance">Use customer advance</Label>
            <select
              id="invoice-advance"
              className={SELECT}
              value={payment.advanceId}
              onChange={(e) => setPayment((p) => ({ ...p, advanceId: e.target.value }))}
            >
              <option value="">None</option>
              {(advances.data ?? [])
                .filter((a) => a.customerId === order.customerId && a.remainingMinor > 0)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.receiptNumber} ({formatCurrencyMinor(a.remainingMinor, currency)})
                  </option>
                ))}
            </select>
          </div>
        </div>
      </Modal>
    </div>
  );
}
