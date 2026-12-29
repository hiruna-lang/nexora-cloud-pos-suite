import * as React from 'react';
import { formatCurrencyMinor, formatMinorToDecimal, parseMajorToMinor } from '@nexora/money';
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
  Input,
  Label,
  Modal,
} from '@nexora/ui';
import { formatSriLankaDateTime } from '@nexora/utilities';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../context/SessionContext';
import { apiFetch } from '../lib/api';

const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Request failed');
/** datetime-local has no zone: business times are always Colombo time */
const colomboIso = (local: string) => new Date(`${local}:00+05:30`).toISOString();

type PriceMode = 'NOW' | 'SCHEDULE' | 'CUSTOMER' | 'TIER';

interface EditableVariant {
  id: string;
  name: string;
  sellingPriceMinor: number;
}

/** Change an item's price now, or schedule one for this branch or every branch (POS-12, POS-13). */
export function EditPriceButton({
  variant,
}: {
  variant: EditableVariant;
}): React.JSX.Element | null {
  const { session, activeBranch } = useSession();
  const qc = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [form, setForm] = React.useState({
    price: '',
    mode: 'NOW' as PriceMode,
    customerId: '',
    tierName: '',
    minQty: '10',
    scope: 'BRANCH' as 'BRANCH' | 'ALL',
    startsAt: '',
    endsAt: '',
  });
  const save = useMutation({
    mutationFn: async () => {
      const priceMinor = parseMajorToMinor(form.price);
      if (form.mode === 'CUSTOMER') {
        return apiFetch('/retail/customer-prices', {
          method: 'POST',
          body: JSON.stringify({ customerId: form.customerId, variantId: variant.id, priceMinor }),
        });
      }
      if (form.mode === 'TIER') {
        return apiFetch('/trade/price-tiers', {
          method: 'POST',
          body: JSON.stringify({
            variantId: variant.id,
            tierName: form.tierName.trim(),
            minQtyDecimal: form.minQty.trim(),
            unitPriceMinor: priceMinor,
          }),
        });
      }
      return form.mode === 'NOW'
        ? apiFetch(`/products/variants/${variant.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ sellingPriceMinor: priceMinor }),
          })
        : apiFetch('/products/scheduled-prices', {
            method: 'POST',
            body: JSON.stringify({
              variantId: variant.id,
              branchId: form.scope === 'BRANCH' ? activeBranch?.id : undefined,
              priceMinor,
              startsAt: colomboIso(form.startsAt),
              endsAt: form.endsAt ? colomboIso(form.endsAt) : undefined,
            }),
          });
    },
    onSuccess: async () => {
      setOpen(false);
      await Promise.all(
        ['products-list', 'pos-products', 'scheduled-prices'].map((key) =>
          qc.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
  const customers = useQuery({
    queryKey: ['price-customers'],
    queryFn: () =>
      apiFetch<{ items: Array<{ id: string; code: string; name: string }> }>(
        '/customers?pageSize=100',
      ),
    enabled: open && form.mode === 'CUSTOMER',
  });
  if (!session?.user.permissions.includes(PERMISSIONS.PRODUCT_WRITE)) return null;

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          save.reset();
          setForm((f) => ({
            ...f,
            mode: 'NOW',
            price: formatMinorToDecimal(variant.sellingPriceMinor),
          }));
          setOpen(true);
        }}
      >
        Price
      </Button>
      <Modal
        open={open}
        title={`Price — ${variant.name}`}
        onClose={() => setOpen(false)}
        footer={
          <Button
            variant="secondary"
            disabled={
              save.isPending || !form.price || 
              (form.mode === 'SCHEDULE' && !form.startsAt) ||
              (form.mode === 'CUSTOMER' && !form.customerId) ||
              (form.mode === 'TIER' && (form.tierName.trim().length < 2 || !form.minQty.trim()))
            }
            onClick={() => save.mutate()}
          >
            Save Price
          </Button>
        }
      >
        <div className="grid grid-cols-2 gap-3 text-left text-xs">
          {save.isError ? (
            <div className="col-span-2">
              <Alert tone="danger">{errorText(save.error)}</Alert>
            </div>
          ) : null}
          <div>
            <Label htmlFor="price-value" required>
              Selling price ({session.tenant.currencyCode})
            </Label>
            <Input
              id="price-value"
              value={form.price}
              onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
            />
          </div>
          <div>
            <Label htmlFor="price-mode">When</Label>
            <select
              id="price-mode"
              className="h-9 w-full rounded border border-slate-300 bg-white px-2 text-sm"
              value={form.mode}
              onChange={(e) =>
                setForm((f) => ({ ...f, mode: e.target.value as PriceMode }))
              }
            >
              <option value="NOW">Change the base price now</option>
              <option value="SCHEDULE">Schedule or set a branch price</option>
              {session.user.permissions.includes(PERMISSIONS.PROMOTION_MANAGE) ? (
                <option value="CUSTOMER">Special price for one customer</option>
              ) : null}
              {session.tenant.enabledModules.includes('hardware.quotations') ? (
                <option value="TIER">Quantity price for trade orders</option>
              ) : null}
            </select>
          </div>
          {form.mode === 'CUSTOMER' ? (
            <div className="col-span-2">
              <Label htmlFor="price-customer" required>
                Customer
              </Label>
              <select
                id="price-customer"
                className="h-9 w-full rounded border border-slate-300 bg-white px-2 text-sm"
                value={form.customerId}
                onChange={(e) => setForm((f) => ({ ...f, customerId: e.target.value }))}
              >
                <option value="">Select…</option>
                {(customers.data?.items ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {form.mode === 'TIER' ? (
            <>
              <div>
                <Label htmlFor="price-tier" required>
                  Tier name
                </Label>
                <Input
                  id="price-tier"
                  value={form.tierName}
                  onChange={(e) => setForm((f) => ({ ...f, tierName: e.target.value }))}
                />
              </div>
              <div>
                <Label htmlFor="price-min" required>
                  From quantity
                </Label>
                <Input
                  id="price-min"
                  value={form.minQty}
                  onChange={(e) => setForm((f) => ({ ...f, minQty: e.target.value }))}
                />
              </div>
            </>
          ) : null}
          {form.mode === 'SCHEDULE' ? (
            <>
              <div className="col-span-2">
                <Label htmlFor="price-scope">Where</Label>
                <select
                  id="price-scope"
                  className="h-9 w-full rounded border border-slate-300 bg-white px-2 text-sm"
                  value={form.scope}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, scope: e.target.value as 'BRANCH' | 'ALL' }))
                  }
                >
                  <option value="BRANCH">{activeBranch?.name} only</option>
                  <option value="ALL">All branches</option>
                </select>
              </div>
              <div>
                <Label htmlFor="price-start" required>
                  Starts
                </Label>
                <Input
                  id="price-start"
                  type="datetime-local"
                  value={form.startsAt}
                  onChange={(e) => setForm((f) => ({ ...f, startsAt: e.target.value }))}
                />
              </div>
              <div>
                <Label htmlFor="price-end">Ends (blank for no end)</Label>
                <Input
                  id="price-end"
                  type="datetime-local"
                  value={form.endsAt}
                  onChange={(e) => setForm((f) => ({ ...f, endsAt: e.target.value }))}
                />
              </div>
            </>
          ) : null}
        </div>
      </Modal>
    </>
  );
}

export function ScheduledPricesCard(): React.JSX.Element | null {
  const { session } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const canWrite = session?.user.permissions.includes(PERMISSIONS.PRODUCT_WRITE) ?? false;
  const query = useQuery({
    queryKey: ['scheduled-prices'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          priceMinor: number;
          startsAt: string;
          endsAt: string | null;
          variant: { sku: string; name: string };
          branch: { name: string } | null;
        }>
      >('/products/scheduled-prices'),
  });
  const cancel = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/products/scheduled-prices/${id}/cancel`, { method: 'POST' }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['scheduled-prices'] });
      await qc.invalidateQueries({ queryKey: ['products-list'] });
      await qc.invalidateQueries({ queryKey: ['pos-products'] });
    },
  });
  const error = query.error ?? cancel.error;
  if (!error && (query.data ?? []).length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Branch & Scheduled Prices</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {error ? <Alert tone="danger">{errorText(error)}</Alert> : null}
        <DataTable className="border-0 rounded-none">
          <thead className="bg-slate-50 border-b text-xs text-slate-600">
            <tr>
              <th className="px-3 py-2">SKU</th>
              <th className="px-3 py-2">Item</th>
              <th className="px-3 py-2">Where</th>
              <th className="px-3 py-2">From</th>
              <th className="px-3 py-2">To</th>
              <th className="px-3 py-2 text-right">Price</th>
              <th className="px-3 py-2 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y text-xs">
            {(query.data ?? []).map((p) => (
              <tr key={p.id}>
                <td className="px-3 py-2 font-mono">{p.variant.sku}</td>
                <td className="px-3 py-2">{p.variant.name}</td>
                <td className="px-3 py-2">{p.branch?.name ?? 'All branches'}</td>
                <td className="px-3 py-2">
                  {formatSriLankaDateTime(p.startsAt)}{' '}
                  {new Date(p.startsAt) <= new Date() ? <Badge tone="success">Active</Badge> : null}
                </td>
                <td className="px-3 py-2">
                  {p.endsAt ? formatSriLankaDateTime(p.endsAt) : 'No end'}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {formatCurrencyMinor(p.priceMinor, currency)}
                </td>
                <td className="px-3 py-2 text-right">
                  {canWrite ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={cancel.isPending}
                      onClick={() => cancel.mutate(p.id)}
                    >
                      Cancel
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      </CardContent>
    </Card>
  );
}
