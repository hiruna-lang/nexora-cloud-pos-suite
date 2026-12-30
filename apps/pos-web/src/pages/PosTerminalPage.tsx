import * as React from 'react';
import {
  calculateCashChangeMinor,
  calculateSaleTotals,
  formatCurrencyMinor,
  parseMajorToMinor,
} from '@nexora/money';
import type { PaymentMethod } from '@nexora/types';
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
import { Barcode, CreditCard, Pause, Printer, Search, Trash2 } from 'lucide-react';
import { HeldBillsButton } from '../components/HeldBills';
import { useSaleQuote } from '../lib/useSaleQuote';
import { useSession } from '../context/SessionContext';
import { apiFetch, ApiError, generateIdempotencyKey } from '../lib/api';
import { checkoutMethods } from './BranchPayments';

interface ProductVariantRow {
  id: string;
  sku: string;
  name: string;
  sellingPriceMinor: number;
  barcodes: Array<{ barcode: string }>;
  balances: Array<{ quantityOnHand: string }>;
}

interface ProductItem {
  id: string;
  name: string;
  category?: { id: string; name: string } | null;
  taxRule?: { rateBps: number; isInclusive: boolean } | null;
  variants: ProductVariantRow[];
}

interface CartLine {
  variantId: string;
  sku: string;
  name: string;
  unitPriceMinor: number;
  quantity: number;
  discountPercentBps: number;
  taxRateBps: number;
  taxInclusive: boolean;
}

interface RegisterShiftSummary {
  id: string;
  status: 'OPEN' | 'CLOSED';
  terminalId: string;
}

export function PosTerminalPage(): React.JSX.Element {
  const { session, activeBranch, activeWarehouseId, activeTerminalId } = useSession();
  const queryClient = useQueryClient();
  const barcodeRef = React.useRef<HTMLInputElement>(null);

  const [search, setSearch] = React.useState('');
  const [barcodeInput, setBarcodeInput] = React.useState('');
  const [cart, setCart] = React.useState<CartLine[]>([]);
  const [serviceChargeBps, setServiceChargeBps] = React.useState(0);
  const [customerId, setCustomerId] = React.useState('');
  const [couponCode, setCouponCode] = React.useState('');
  const [voucherCode, setVoucherCode] = React.useState('');
  const [payModalOpen, setPayModalOpen] = React.useState(false);
  const [chosenPaymentMethod, setPaymentMethod] = React.useState<PaymentMethod>('CASH');
  const availablePaymentMethods = checkoutMethods.filter(
    (m) => !activeBranch?.paymentMethods || activeBranch.paymentMethods.includes(m),
  );
  const paymentMethod = availablePaymentMethods.includes(chosenPaymentMethod)
    ? chosenPaymentMethod
    : availablePaymentMethods[0];
  React.useEffect(() => {
    setPaymentMethod('CASH');
    setTenderedMajor('');
    setVoucherCode('');
  }, [activeBranch?.id, activeBranch?.paymentVersion]);
  const [tenderedMajor, setTenderedMajor] = React.useState('');
  const [paymentRef, setPaymentRef] = React.useState('');
  const [errorBanner, setErrorBanner] = React.useState<string | null>(null);
  const [receiptPreview, setReceiptPreview] = React.useState<{
    invoiceNumber: string;
    html: string;
  } | null>(null);

  // Active idempotency key per cart session to prevent duplicate checkout on double-click / retry
  const [checkoutIdemKey, setCheckoutIdemKey] = React.useState(() =>
    generateIdempotencyKey('pos-sale'),
  );

  const shiftsQuery = useQuery({
    queryKey: ['shifts', activeBranch?.id],
    queryFn: () =>
      apiFetch<RegisterShiftSummary[]>(`/shifts?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const openShift = shiftsQuery.data?.find(
    (s) => s.status === 'OPEN' && (!activeTerminalId || s.terminalId === activeTerminalId),
  );

  const productsQuery = useQuery({
    queryKey: ['pos-products', activeWarehouseId, search],
    queryFn: () =>
      apiFetch<{ items: ProductItem[] }>(
        `/products?warehouseId=${activeWarehouseId ?? ''}&search=${encodeURIComponent(search)}&pageSize=30`,
      ),
    enabled: Boolean(activeWarehouseId),
  });

  const customersQuery = useQuery({
    queryKey: ['pos-customers-picker'],
    queryFn: () =>
      apiFetch<{
        items: Array<{ id: string; name: string; phone: string; loyaltyPoints: number }>;
      }>('/customers?pageSize=50'),
    enabled: Boolean(session?.tenant.enabledModules.includes('core.customers')),
  });

  const addVariantToCart = React.useCallback((product: ProductItem, variant: ProductVariantRow) => {
    setErrorBanner(null);
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.variantId === variant.id);
      if (idx >= 0) {
        return prev.map((c, i) => (i === idx ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [
        ...prev,
        {
          variantId: variant.id,
          sku: variant.sku,
          name: variant.name,
          unitPriceMinor: variant.sellingPriceMinor,
          quantity: 1,
          discountPercentBps: 0,
          taxRateBps: product.taxRule?.rateBps ?? 0,
          taxInclusive: product.taxRule?.isInclusive ?? false,
        },
      ];
    });
  }, []);

  const handleBarcodeScan = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;
    setErrorBanner(null);
    try {
      const variant = await apiFetch<
        ProductVariantRow & { product: ProductItem }
      >(`/products/barcode/${encodeURIComponent(code)}?warehouseId=${activeWarehouseId ?? ''}`);
      addVariantToCart(variant.product, variant);
      setBarcodeInput('');
    } catch (err) {
      setErrorBanner(err instanceof ApiError ? err.message : 'Barcode lookup failed');
    }
  };

  // Keyboard-first shortcuts: F2 focus barcode, F8 open settlement modal
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        barcodeRef.current?.focus();
      } else if (e.key === 'F8' && cart.length > 0 && openShift) {
        e.preventDefault();
        setPayModalOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cart.length, openShift]);

  const listTotals = React.useMemo(
    () =>
      calculateSaleTotals({
        lines: cart.map((line) => ({
          lineId: line.variantId,
          unitPriceMinor: line.unitPriceMinor,
          quantityDecimal: String(line.quantity),
          discount:
            line.discountPercentBps > 0
              ? { type: 'PERCENT_BPS', rateBps: line.discountPercentBps }
              : { type: 'NONE' },
          tax: { rateBps: line.taxRateBps, isInclusive: line.taxInclusive },
        })),
        serviceChargeBps,
      }),
    [cart, serviceChargeBps],
  );

  const [heldSaleId, setHeldSaleId] = React.useState<string | null>(null);
  const [split, setSplit] = React.useState({ method: '' as PaymentMethod | '', amount: '', ref: '' });
  React.useEffect(() => {
    // An emptied cart is no longer the resumed bill
    if (cart.length === 0) setHeldSaleId(null);
  }, [cart.length]);

  const cartLines = cart.map((line) => ({
    variantId: line.variantId,
    quantityDecimal: String(line.quantity),
    discount:
      line.discountPercentBps > 0
        ? { type: 'PERCENT_BPS', rateBps: line.discountPercentBps }
        : { type: 'NONE' },
  }));
  // The server owns the total: promotions and customer prices are not known to the browser
  const quote = useSaleQuote(
    cart.length > 0 && activeBranch
      ? {
          branchId: activeBranch.id,
          customerId: customerId || undefined,
          couponCode: couponCode.trim() || undefined,
          serviceChargeBps,
          lines: cartLines,
        }
      : null,
  );
  const totals = quote.totals ?? listTotals;

  const splitMinor = React.useMemo(() => {
    if (!split.method || !split.amount.trim()) return 0;
    try {
      return parseMajorToMinor(split.amount);
    } catch {
      return -1;
    }
  }, [split]);
  const splitValid =
    !split.method ||
    (splitMinor > 0 && splitMinor < totals.grandTotalMinor && split.method !== paymentMethod);
  const dueMinor = totals.grandTotalMinor - Math.max(0, splitMinor);

  const checkoutMutation = useMutation({
    mutationFn: async (opts: { holdOnly: boolean }) => {
      if (!activeBranch || !activeWarehouseId || !activeTerminalId || !openShift) {
        throw new Error('Open a cash register shift before completing checkout.');
      }
      if (!opts.holdOnly && !paymentMethod) {
        throw new Error('No authorized payment method available for this branch.');
      }
      const tenderedMinor =
        paymentMethod === 'CASH' && tenderedMajor.trim()
          ? parseMajorToMinor(tenderedMajor)
          : totals.grandTotalMinor - splitMinor;

      return apiFetch<{
        replayed: boolean;
        data: { id: string; saleNumber: string; invoice?: { invoiceNumber: string } };
      }>('/sales/checkout', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: checkoutIdemKey,
          branchId: activeBranch.id,
          warehouseId: activeWarehouseId,
          terminalId: activeTerminalId,
          registerShiftId: openShift.id,
          customerId: customerId || undefined,
          couponCode: couponCode.trim() || undefined,
          applyPromotions: true,
          holdOnly: opts.holdOnly,
          resumesHeldSaleId: heldSaleId ?? undefined,
          serviceChargeBps,
          lines: cartLines,
          payments: opts.holdOnly
            ? []
            : [
                {
                  method: paymentMethod,
                  amountMinor: totals.grandTotalMinor - splitMinor,
                  tenderedMinor: paymentMethod === 'CASH' ? tenderedMinor : undefined,
                  referenceNo: paymentRef.trim() || undefined,
                  voucherCode: paymentMethod === 'GIFT_VOUCHER' ? voucherCode.trim() || undefined : undefined,
                },
                ...(split.method && splitMinor > 0
                  ? [
                      {
                        method: split.method,
                        amountMinor: splitMinor,
                        referenceNo: split.ref.trim() || undefined,
                      },
                    ]
                  : []),
              ],
        }),
      });
    },
    onSuccess: async (res, vars) => {
      setErrorBanner(null);
      setCart([]);
      setSplit({ method: '', amount: '', ref: '' });
      setTenderedMajor('');
      setPaymentRef('');
      setCouponCode('');
      setVoucherCode('');
      setPayModalOpen(false);
      setCheckoutIdemKey(generateIdempotencyKey('pos-sale'));
      await queryClient.invalidateQueries({ queryKey: ['pos-products'] });

      if (!vars.holdOnly && res.data?.id) {
        try {
          const receipt = await apiFetch<{ invoiceNumber: string; html: string }>(
            `/sales/${res.data.id}/receipt?width=80mm`,
          );
          setReceiptPreview(receipt);
        } catch {
          // Non-blocking: sale succeeded on server even if receipt preview fetch fails
        }
      }
    },
    onError: (err) => {
      setErrorBanner(err instanceof Error ? err.message : 'Checkout failed. Sale NOT confirmed.');
      void quote.refetch();
    },
  });

  const currency = session?.tenant.currencyCode ?? 'LKR';
  const parsedTendered = React.useMemo(() => {
    try {
      return tenderedMajor.trim() ? parseMajorToMinor(tenderedMajor) : dueMinor;
    } catch {
      return 0;
    }
  }, [tenderedMajor, dueMinor]);

  const cashChangeMinor =
    paymentMethod === 'CASH'
      ? calculateCashChangeMinor(parsedTendered, dueMinor)
      : 0;

  return (
    <div className="h-full flex flex-col gap-3">
      {!openShift ? (
        <Alert tone="warning" title="No Open Cash Register Shift">
          Open a register shift under <strong>Cash Register</strong> before processing sales.
        </Alert>
      ) : null}

      {errorBanner ? <Alert tone="danger">{errorBanner}</Alert> : null}
      {quote.error ? (
        <Alert tone="danger">
          The server could not confirm the total: {quote.error.message}
        </Alert>
      ) : null}

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-3 min-h-0">
        {/* Left 7 Cols: Barcode + Catalogue Grid */}
        <div className="lg:col-span-7 flex flex-col gap-3 min-h-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <form onSubmit={(e) => void handleBarcodeScan(e)} className="flex gap-1.5">
              <div className="relative flex-1">
                <Barcode className="h-4 w-4 text-slate-400 absolute left-2.5 top-2.5" />
                <Input
                  ref={barcodeRef}
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  placeholder="Scan barcode [F2] & press Enter"
                  className="pl-8"
                />
              </div>
              <Button type="submit" variant="outline" size="md">
                Add
              </Button>
            </form>

            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-2.5 top-2.5" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search item name or SKU..."
                className="pl-8"
              />
            </div>
          </div>

          <Card className="flex-1 overflow-hidden flex flex-col">
            <CardHeader>
              <CardTitle>
                {session?.tenant.terminology.itemPlural ?? 'Catalogue'} (
                {productsQuery.data?.items.length ?? 0})
              </CardTitle>
              <span className="text-xs text-slate-500">F2: Scan • F8: Settle</span>
            </CardHeader>
            <CardContent className="flex-1 overflow-y-auto p-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {(productsQuery.data?.items ?? []).flatMap((product) =>
                  product.variants.map((variant) => {
                    const stock = variant.balances[0]?.quantityOnHand ?? '0';
                    return (
                      <button
                        key={variant.id}
                        type="button"
                        onClick={() => addVariantToCart(product, variant)}
                        className="text-left rounded border border-slate-200 bg-white p-2.5 hover:border-blue-600 hover:bg-blue-50/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                      >
                        <div className="text-xs font-semibold text-slate-900 line-clamp-2">
                          {variant.name}
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                          <span>{variant.sku}</span>
                          <span>Qty: {Number(stock)}</span>
                        </div>
                        <div className="mt-1.5 text-sm font-bold text-slate-900 tabular-nums">
                          {formatCurrencyMinor(variant.sellingPriceMinor, currency)}
                        </div>
                      </button>
                    );
                  }),
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right 5 Cols: Active Bill Cart & Authoritative Totals */}
        <Card className="lg:col-span-5 flex flex-col min-h-0">
          <CardHeader>
            <CardTitle>Active Bill ({cart.length} items)</CardTitle>
            <HeldBillsButton
              disabled={cart.length > 0}
              onResume={(sale) => {
                setHeldSaleId(sale.id);
                setCustomerId(sale.customerId ?? '');
                setCart(
                  sale.lines.map((l) => ({
                    variantId: l.variantId,
                    sku: l.skuSnapshot,
                    name: l.itemNameSnapshot,
                    unitPriceMinor: l.unitPriceMinor,
                    quantity: Number(l.quantity),
                    discountPercentBps: 0,
                    taxRateBps: 0,
                    taxInclusive: false,
                  })),
                );
              }}
            />
            {cart.length > 0 ? (
              <Button variant="ghost" size="sm" onClick={() => setCart([])}>
                Clear
              </Button>
            ) : null}
          </CardHeader>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
            {cart.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Scan a barcode or select an item to begin billing.
              </div>
            ) : (
              cart.map((line) => (
                <div key={line.variantId} className="px-3 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-900 truncate">{line.name}</div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {formatCurrencyMinor(line.unitPriceMinor, currency)}
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setCart((prev) =>
                          prev
                            .map((c) =>
                              c.variantId === line.variantId
                                ? { ...c, quantity: c.quantity - 1 }
                                : c,
                            )
                            .filter((c) => c.quantity > 0),
                        )
                      }
                    >
                      -
                    </Button>
                    <span className="w-8 text-center text-xs font-semibold tabular-nums">
                      {line.quantity}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setCart((prev) =>
                          prev.map((c) =>
                            c.variantId === line.variantId
                              ? { ...c, quantity: c.quantity + 1 }
                              : c,
                          ),
                        )
                      }
                    >
                      +
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label="Remove line"
                      onClick={() =>
                        setCart((prev) => prev.filter((c) => c.variantId !== line.variantId))
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5 text-red-600" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="border-t border-slate-200 bg-slate-50 p-3 space-y-1.5 text-xs">
            <div className="grid grid-cols-2 gap-1.5 pb-1">
              <select
                aria-label="Customer account"
                className="h-8 rounded border border-slate-300 bg-white px-2 text-xs"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
              >
                <option value="">Walk-in Customer</option>
                {(customersQuery.data?.items ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.loyaltyPoints} pts)
                  </option>
                ))}
              </select>
              <Input
                className="h-8 text-xs"
                placeholder="Coupon code (optional)"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value)}
              />
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Subtotal</span>
              <span className="font-medium tabular-nums">
                {formatCurrencyMinor(totals.grossSubtotalMinor, currency)}
              </span>
            </div>
            {totals.totalDiscountMinor > 0 ? (
              <div className="flex justify-between">
                <span className="text-slate-600">Discounts & promotions</span>
                <span className="font-medium tabular-nums">
                  -{formatCurrencyMinor(totals.totalDiscountMinor, currency)}
                </span>
              </div>
            ) : null}
            <div className="flex justify-between">
              <span className="text-slate-600">Tax</span>
              <span className="font-medium tabular-nums">
                {formatCurrencyMinor(totals.taxTotalMinor, currency)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 text-slate-600">
                <input
                  type="checkbox"
                  checked={serviceChargeBps === 1000}
                  onChange={(e) => setServiceChargeBps(e.target.checked ? 1000 : 0)}
                />
                Service Charge (10%)
              </label>
              <span className="font-medium tabular-nums">
                {formatCurrencyMinor(totals.serviceChargeMinor, currency)}
              </span>
            </div>
            <div className="flex justify-between border-t border-slate-300 pt-2 text-base font-bold text-slate-900">
              <span>TOTAL</span>
              <span className="tabular-nums">
                {formatCurrencyMinor(totals.grandTotalMinor, currency)}
              </span>
            </div>

            <div className="pt-2 grid grid-cols-3 gap-2">
              <Button
                variant="outline"
                size="touch"
                disabled={cart.length === 0 || !openShift || checkoutMutation.isPending}
                onClick={() => checkoutMutation.mutate({ holdOnly: true })}
              >
                <Pause className="h-4 w-4" />
                Hold
              </Button>
              <Button
                variant="secondary"
                size="touch"
                className="col-span-2"
                disabled={cart.length === 0 || !openShift}
                onClick={() => setPayModalOpen(true)}
              >
                <CreditCard className="h-4 w-4" />
                {session?.tenant.terminology.saleActionLabel ?? 'Settle'} [F8]
              </Button>
            </div>
          </div>
        </Card>
      </div>

      {/* Settlement Modal */}
      <Modal
        open={payModalOpen}
        title="Confirm Payment & Issue Invoice"
        onClose={() => setPayModalOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setPayModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={checkoutMutation.isPending || !quote.ready || !splitValid || !paymentMethod}
              onClick={() => checkoutMutation.mutate({ holdOnly: false })}
            >
              {checkoutMutation.isPending ? 'Confirming on Server...' : 'Confirm & Complete Sale'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded bg-slate-900 text-white p-3 flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider text-slate-300">Amount Due</span>
            <span className="text-xl font-bold tabular-nums">
              {formatCurrencyMinor(totals.grandTotalMinor, currency)}
            </span>
          </div>

          <div>
            <Label>Payment Method</Label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {availablePaymentMethods.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPaymentMethod(m)}
                  className={`rounded border px-2 py-2 text-xs font-semibold ${
                    paymentMethod === m
                      ? 'border-blue-700 bg-blue-50 text-blue-900'
                      : 'border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  {m.replace('_', ' ')}
                </button>
              ))}
            </div>
            {paymentMethod === 'GIFT_VOUCHER' ? (
              <div className="mt-2">
                <Label htmlFor="voucherCode" required>Gift Voucher Code</Label>
                <Input
                  id="voucherCode"
                  value={voucherCode}
                  onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                  placeholder="GV-XXXX-1234"
                />
              </div>
            ) : null}
            {paymentMethod === 'CARD' ||
            paymentMethod === 'LANKA_QR' ||
            paymentMethod === 'BANK_TRANSFER' ? (
              <div className="mt-1.5 text-[11px] text-amber-800">
                Recorded as manual external confirmation (verify terminal/QR slip before confirming).
              </div>
            ) : null}
          </div>

          {paymentMethod === 'CASH' ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="tendered">Cash Tendered ({currency})</Label>
                <Input
                  id="tendered"
                  placeholder="Exact amount"
                  value={tenderedMajor}
                  onChange={(e) => setTenderedMajor(e.target.value)}
                />
              </div>
              <div>
                <Label>Change Due</Label>
                <div className="h-9 rounded border border-emerald-200 bg-emerald-50 px-3 flex items-center text-sm font-bold text-emerald-900 tabular-nums">
                  {formatCurrencyMinor(cashChangeMinor, currency)}
                </div>
              </div>
            </div>
          ) : (
            <div>
              <Label htmlFor="payRef">External Slip / Reference Number</Label>
              <Input
                id="payRef"
                value={paymentRef}
                onChange={(e) => setPaymentRef(e.target.value)}
                placeholder="Approval code / QR ref"
              />
            </div>
          )}

          <div className="grid grid-cols-3 gap-2 border-t border-slate-200 pt-3">
            <div>
              <Label htmlFor="splitMethod">Split with</Label>
              <select
                id="splitMethod"
                className="h-9 w-full rounded border border-slate-300 bg-white px-2 text-sm"
                value={split.method}
                onChange={(e) =>
                  setSplit((s) => ({ ...s, method: e.target.value as PaymentMethod | '' }))
                }
              >
                <option value="">No split</option>
                {(['CASH', 'CARD', 'LANKA_QR', 'BANK_TRANSFER'] as PaymentMethod[])
                  .filter((m) => m !== paymentMethod && availablePaymentMethods.includes(m))
                  .map((m) => (
                    <option key={m} value={m}>
                      {m.replace('_', ' ')}
                    </option>
                  ))}
              </select>
            </div>
            {split.method ? (
              <>
                <div>
                  <Label htmlFor="splitAmount">Amount ({currency})</Label>
                  <Input
                    id="splitAmount"
                    value={split.amount}
                    onChange={(e) => setSplit((s) => ({ ...s, amount: e.target.value }))}
                  />
                </div>
                <div>
                  <Label htmlFor="splitRef">Reference</Label>
                  <Input
                    id="splitRef"
                    value={split.ref}
                    onChange={(e) => setSplit((s) => ({ ...s, ref: e.target.value }))}
                  />
                </div>
                <p className="col-span-3 text-xs text-slate-600">
                  {splitValid && paymentMethod
                    ? `${paymentMethod.replace('_', ' ')} pays ${formatCurrencyMinor(dueMinor, currency)}`
                    : 'Enter a split amount below the total, with a different payment method.'}
                </p>
              </>
            ) : null}
          </div>
        </div>
      </Modal>

      {/* Receipt Preview & Browser Print Dialog */}
      <Modal
        open={Boolean(receiptPreview)}
        title={`Invoice Confirmed — ${receiptPreview?.invoiceNumber ?? ''}`}
        onClose={() => setReceiptPreview(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setReceiptPreview(null)}>
              Close
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                if (!receiptPreview) return;
                const w = window.open('', '_blank', 'width=360,height=640');
                if (w) {
                  w.document.write(receiptPreview.html);
                  w.document.close();
                  w.print();
                }
              }}
            >
              <Printer className="h-4 w-4" />
              Print 80mm Receipt
            </Button>
          </>
        }
      >
        {receiptPreview ? (
          <div className="flex flex-col items-center gap-2">
            <Badge tone="success">Server-Confirmed Transaction</Badge>
            <iframe
              title="Receipt Preview"
              srcDoc={receiptPreview.html}
              className="w-[320px] h-[420px] border border-slate-300 rounded bg-white"
            />
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
