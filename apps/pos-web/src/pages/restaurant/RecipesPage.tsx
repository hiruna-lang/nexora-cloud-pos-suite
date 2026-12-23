import * as React from 'react';
import { formatCurrencyMinor } from '@nexora/money';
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
import { useMutation, useQuery } from '@tanstack/react-query';
import { useSession } from '../../context/SessionContext';
import { apiFetch } from '../../lib/api';

interface RecipeRow {
  id: string;
  yieldQty: string;
  calculatedRecipeCostMinor: number;
  grossMarginMinor: number;
  variant: { id: string; sku: string; name: string; sellingPriceMinor: number };
  ingredients: Array<{
    id: string;
    quantityPerYield: string;
    ingredientVariant: { id: string; sku: string; name: string; costMinor: number };
  }>;
}

export function RecipesPage(): React.JSX.Element {
  const { session, activeBranch, activeWarehouseId } = useSession();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [variantId, setVariantId] = React.useState('');
  const [qty, setQty] = React.useState('1');
  const [reason, setReason] = React.useState('');
  const [msg, setMsg] = React.useState<string | null>(null);

  const recipesQuery = useQuery({
    queryKey: ['restaurant-recipes'],
    queryFn: () => apiFetch<RecipeRow[]>('/restaurant/recipes'),
  });

  const wastageMutation = useMutation({
    mutationFn: () =>
      apiFetch('/restaurant/wastage', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranch?.id,
          warehouseId: activeWarehouseId,
          variantId,
          quantityDecimal: qty,
          reason,
        }),
      }),
    onSuccess: () => {
      setMsg('Food wastage logged and deducted from inventory ledger.');
      setReason('');
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : 'Failed to log wastage'),
  });

  return (
    <div className="space-y-4">
      <h1 className="text-base font-bold text-slate-900">Recipe Costing & Food Wastage</h1>

      <Card>
        <CardHeader>
          <CardTitle>Menu Recipe Bills of Materials (BOM)</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Menu Item</th>
                <th className="px-3 py-2">Ingredients</th>
                <th className="px-3 py-2 text-right">Recipe Cost</th>
                <th className="px-3 py-2 text-right">Menu Price</th>
                <th className="px-3 py-2 text-right">Gross Margin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {(recipesQuery.data ?? []).map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2 font-semibold">{r.variant.name}</td>
                  <td className="px-3 py-2 text-slate-600">
                    {r.ingredients
                      .map((i) => `${Number(i.quantityPerYield)} x ${i.ingredientVariant.name}`)
                      .join(', ')}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCurrencyMinor(r.calculatedRecipeCostMinor, currency)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCurrencyMinor(r.variant.sellingPriceMinor, currency)}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold text-emerald-800 tabular-nums">
                    {formatCurrencyMinor(r.grossMarginMinor, currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Record Food / Ingredient Wastage</CardTitle>
        </CardHeader>
        <CardContent>
          {msg ? <Alert className="mb-3">{msg}</Alert> : null}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              wastageMutation.mutate();
            }}
            className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
          >
            <div>
              <Label htmlFor="wVar" required>
                Ingredient / Item Variant UUID
              </Label>
              <Input
                id="wVar"
                value={variantId}
                onChange={(e) => setVariantId(e.target.value)}
                required
              />
            </div>
            <div>
              <Label htmlFor="wQty" required>
                Quantity
              </Label>
              <Input id="wQty" value={qty} onChange={(e) => setQty(e.target.value)} required />
            </div>
            <div>
              <Label htmlFor="wReason" required>
                Wastage Reason
              </Label>
              <Input
                id="wReason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Spoilage / kitchen mistake"
                required
              />
            </div>
            <Button type="submit" disabled={wastageMutation.isPending}>
              Record Wastage
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
