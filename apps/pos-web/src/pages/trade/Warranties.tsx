import * as React from 'react';
import { Alert, Badge, Card, CardContent, CardHeader, CardTitle, DataTable } from '@nexora/ui';
import { formatSriLankaDate } from '@nexora/utilities';
import { useQuery } from '@tanstack/react-query';
import { QuickForm } from '../../components/QuickForm';
import { useSession } from '../../context/SessionContext';
import { apiFetch } from '../../lib/api';

/** Warranties issued against an invoiced item (HDW-04). */
export function Warranties(): React.JSX.Element {
  const { activeBranch } = useSession();
  const [choosing, setChoosing] = React.useState(false);
  const warranties = useQuery({
    queryKey: ['trade-warranties'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          warrantyNumber: string;
          serialOrRef: string | null;
          expiresAt: string;
          status: string;
        }>
      >('/trade/warranties'),
  });
  const sales = useQuery({
    queryKey: ['warranty-sales', activeBranch?.id],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          saleNumber: string;
          customerId: string | null;
          invoice: { invoiceNumber: string } | null;
          lines: Array<{ id: string; variantId: string; itemNameSnapshot: string }>;
        }>;
      }>(`/sales?branchId=${activeBranch!.id}&status=COMPLETED&pageSize=50`),
    enabled: choosing && Boolean(activeBranch),
  });
  const soldLines = (sales.data?.items ?? []).flatMap((sale) =>
    sale.lines.map((line) => ({ sale, line })),
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle>Warranties</CardTitle>
        <QuickForm
          label="Issue Warranty"
          path="/trade/warranties"
          refreshKeys={['trade-warranties']}
          onOpen={() => setChoosing(true)}
          fields={[
            {
              name: 'lineId',
              label: 'Sold item (latest 50 invoices)',
              required: true,
              options: soldLines.map(({ sale, line }) => ({
                value: line.id,
                label: `${sale.invoice?.invoiceNumber ?? sale.saleNumber} — ${line.itemNameSnapshot}`,
              })),
            },
            { name: 'serial', label: 'Serial or batch number' },
            { name: 'months', label: 'Months', required: true, initial: '12' },
          ]}
          toBody={(v) => {
            const sold = soldLines.find(({ line }) => line.id === v['lineId']);
            if (!sold) throw new Error('Choose the sold item.');
            return {
              saleId: sold.sale.id,
              variantId: sold.line.variantId,
              customerId: sold.sale.customerId ?? undefined,
              serialOrRef: v['serial'] || undefined,
              durationMonths: Number(v['months']),
            };
          }}
        />
      </CardHeader>
      <CardContent className="p-0">
        {warranties.isError ? <Alert tone="danger">{warranties.error.message}</Alert> : null}
        <DataTable className="border-0 rounded-none">
          <thead className="border-b bg-slate-50 text-xs text-slate-600">
            <tr>
              <th className="px-3 py-2">Warranty #</th>
              <th className="px-3 py-2">Serial / batch</th>
              <th className="px-3 py-2">Expires</th>
              <th className="px-3 py-2">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y text-xs">
            {(warranties.data ?? []).map((w) => (
              <tr key={w.id}>
                <td className="px-3 py-2 font-mono">{w.warrantyNumber}</td>
                <td className="px-3 py-2">{w.serialOrRef}</td>
                <td className="px-3 py-2">{formatSriLankaDate(w.expiresAt)}</td>
                <td className="px-3 py-2">
                  <Badge>{w.status}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      </CardContent>
    </Card>
  );
}
