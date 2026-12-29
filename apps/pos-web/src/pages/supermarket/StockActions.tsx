import * as React from 'react';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DataTable,
  Input,
  Label,
} from '@nexora/ui';
import { formatSriLankaDateTime } from '@nexora/utilities';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../context/SessionContext';
import { QuickForm } from '../../components/QuickForm';
import { useProductOptions } from '../../lib/useProductOptions';
import { apiFetch, generateIdempotencyKey } from '../../lib/api';

const SELECT = 'h-9 w-full rounded border border-slate-300 bg-white px-2 text-sm';

/** Shrinkage and opening packs into units (SUP-01, SUP-02). */
export function StockActions(): React.JSX.Element {
  const { activeWarehouseId } = useSession();
  const qc = useQueryClient();
  const [configOpen, setConfigOpen] = React.useState(false);
  const { products: productOptions } = useProductOptions(configOpen);
  const [loss, setLoss] = React.useState({
    variantId: '',
    category: 'DAMAGED',
    quantity: '',
    reason: '',
    key: generateIdempotencyKey('shrinkage'),
  });
  const [pack, setPack] = React.useState({
    packVariantId: '',
    unitVariantId: '',
    packs: '1',
    unitsPerPack: '12',
    key: generateIdempotencyKey('pack'),
  });
  const products = useQuery({
    queryKey: ['sm-variants', activeWarehouseId],
    queryFn: () =>
      apiFetch<{ items: Array<{ variants: Array<{ id: string; sku: string; name: string }> }> }>(
        `/products?warehouseId=${activeWarehouseId}&pageSize=100`,
      ),
    enabled: Boolean(activeWarehouseId),
  });
  const history = useQuery({
    queryKey: ['sm-shrinkage', activeWarehouseId],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          category: string;
          quantity: string;
          reason: string;
          recordedAt: string;
          variantName: string;
        }>
      >(`/supermarket/shrinkage?warehouseId=${activeWarehouseId}`),
    enabled: Boolean(activeWarehouseId),
  });
  const refresh = () =>
    Promise.all(
      ['sm-shrinkage', 'sm-batches', 'sm-reorder'].map((key) =>
        qc.invalidateQueries({ queryKey: [key] }),
      ),
    );
  const saveLoss = useMutation({
    mutationFn: () =>
      apiFetch('/supermarket/shrinkage', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: loss.key,
          warehouseId: activeWarehouseId,
          variantId: loss.variantId,
          category: loss.category,
          quantityDecimal: loss.quantity.trim(),
          reason: loss.reason.trim(),
        }),
      }),
    onSuccess: async () => {
      setLoss((l) => ({ ...l, quantity: '', reason: '', key: generateIdempotencyKey('shrinkage') }));
      await refresh();
    },
  });
  const savePack = useMutation({
    mutationFn: () =>
      apiFetch('/supermarket/pack-convert', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: pack.key,
          warehouseId: activeWarehouseId,
          packVariantId: pack.packVariantId,
          unitVariantId: pack.unitVariantId,
          packsToOpenDecimal: pack.packs.trim(),
          unitsPerPack: Number(pack.unitsPerPack),
        }),
      }),
    onSuccess: async () => {
      setPack((p) => ({ ...p, packs: '1', key: generateIdempotencyKey('pack') }));
      await refresh();
    },
  });
  const variants = (products.data?.items ?? []).flatMap((p) => p.variants);
  const picker = (id: string, label: string, value: string, onChange: (id: string) => void) => (
    <div>
      <Label htmlFor={id} required>
        {label}
      </Label>
      <select
        id={id}
        required
        className={SELECT}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Select…</option>
        {variants.map((v) => (
          <option key={v.id} value={v.id}>
            {v.sku} — {v.name}
          </option>
        ))}
      </select>
    </div>
  );
  const field = (
    id: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
  ) => (
    <div>
      <Label htmlFor={id} required>
        {label}
      </Label>
      <Input id={id} required value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Record Stock Loss</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          {saveLoss.isError ? <Alert tone="danger">{saveLoss.error.message}</Alert> : null}
          {saveLoss.isSuccess ? <Alert tone="success">Stock loss recorded.</Alert> : null}
          <form
            className="grid grid-cols-2 items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              saveLoss.mutate();
            }}
          >
            {picker('loss-item', 'Item', loss.variantId, (variantId) =>
              setLoss((l) => ({ ...l, variantId })),
            )}
            <div>
              <Label htmlFor="loss-type">Type</Label>
              <select
                id="loss-type"
                className={SELECT}
                value={loss.category}
                onChange={(e) => setLoss((l) => ({ ...l, category: e.target.value }))}
              >
                {['DAMAGED', 'EXPIRED', 'THEFT', 'SPOILAGE', 'COUNT_LOSS'].map((c) => (
                  <option key={c} value={c}>
                    {c.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </div>
            {field('loss-qty', 'Quantity', loss.quantity, (quantity) =>
              setLoss((l) => ({ ...l, quantity })),
            )}
            {field('loss-reason', 'Reason', loss.reason, (reason) =>
              setLoss((l) => ({ ...l, reason })),
            )}
            <Button type="submit" variant="secondary" disabled={saveLoss.isPending}>
              Record Loss
            </Button>
          </form>
          <DataTable>
            <tbody className="divide-y">
              {(history.data ?? []).slice(0, 10).map((h) => (
                <tr key={h.id}>
                  <td className="px-2 py-1">{formatSriLankaDateTime(h.recordedAt)}</td>
                  <td className="px-2 py-1">{h.variantName}</td>
                  <td className="px-2 py-1">{h.category.replace('_', ' ')}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{Number(h.quantity)}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Open Packs into Units</CardTitle>
          <QuickForm
            label="Set PLU & Department"
            method="PATCH"
            path={(v) => `/supermarket/products/${v['productId']}/config`}
            refreshKeys={['sm-reorder', 'sm-reports']}
            onOpen={() => setConfigOpen(true)}
            fields={[
              { name: 'productId', label: 'Product', required: true, options: productOptions },
              { name: 'plu', label: 'PLU code' },
              { name: 'department', label: 'Department' },
              {
                name: 'weighted',
                label: 'Sold by weight',
                options: [
                  { value: 'yes', label: 'Yes' },
                  { value: 'no', label: 'No' },
                ],
              },
              { name: 'pack', label: 'Units in one pack' },
            ]}
            toBody={(v) => ({
              pluCode: v['plu'] || undefined,
              department: v['department'] || undefined,
              isWeighted: v['weighted'] ? v['weighted'] === 'yes' : undefined,
              packUnitCount: v['pack'] ? Number(v['pack']) : undefined,
            })}
          />
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          {savePack.isError ? <Alert tone="danger">{savePack.error.message}</Alert> : null}
          {savePack.isSuccess ? <Alert tone="success">Packs opened into units.</Alert> : null}
          <form
            className="grid grid-cols-2 items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              savePack.mutate();
            }}
          >
            {picker('pack-item', 'Pack item', pack.packVariantId, (packVariantId) =>
              setPack((p) => ({ ...p, packVariantId })),
            )}
            {picker('unit-item', 'Unit item', pack.unitVariantId, (unitVariantId) =>
              setPack((p) => ({ ...p, unitVariantId })),
            )}
            {field('pack-count', 'Packs to open', pack.packs, (packs) =>
              setPack((p) => ({ ...p, packs })),
            )}
            {field('pack-units', 'Units in each pack', pack.unitsPerPack, (unitsPerPack) =>
              setPack((p) => ({ ...p, unitsPerPack })),
            )}
            <Button type="submit" variant="secondary" disabled={savePack.isPending}>
              Open Packs
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
