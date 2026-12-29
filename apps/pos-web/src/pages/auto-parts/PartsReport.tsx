import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Card, CardContent, CardHeader, CardTitle } from '@nexora/ui';
import { formatCurrencyMinor } from '@nexora/money';
import { apiFetch } from '../../lib/api';
type Part = { oemNumber: string; productName: string };
type Report = {
  hasMore: boolean;
  profitability: Array<
    Part & { qtySold: string; revenueMinor: number; cogsMinor: number; grossProfitMinor: number }
  >;
  slowMoving: Array<Part & { stockOnHand: string; soldInWindow: string; shelfBin: string | null }>;
};
export function PartsReport({
  branchId,
  currency,
}: {
  branchId: string;
  currency: string;
}): React.JSX.Element {
  const [page, setPage] = React.useState(1);
  const [days, setDays] = React.useState('60');
  const [open, setOpen] = React.useState(false);
  const report = useQuery({
    queryKey: ['parts-report', branchId, days, page],
    enabled: open,
    queryFn: () =>
      apiFetch<Report>(
        '/auto-parts/reports/analytics?' +
          new URLSearchParams({ branchId, lookbackDays: days, page: String(page) }),
      ),
  });
  const money = (n: number) => formatCurrencyMinor(n, currency);
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Branch sales and slow-moving parts</CardTitle>
          <Button variant="outline" size="sm" onClick={() => setOpen(!open)}>
            {open ? 'Close report' : 'View report'}
          </Button>
        </div>
      </CardHeader>
      {open && (
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <select
              className="rounded border p-2"
              aria-label="Report period"
              value={days}
              onChange={(e) => {
                setPage(1);
                setDays(e.target.value);
              }}
            >
              {[7, 30, 60, 90, 180, 365].map((n) => (
                <option key={n} value={n}>
                  Last {n} days
                </option>
              ))}
            </select>
            <Button variant="outline" size="sm" onClick={() => void report.refetch()}>
              Refresh
            </Button>
            <span>Completed sale lines only. Margin excludes return adjustments.</span>
          </div>
          {report.isLoading && <p>Loading report?</p>}
          {report.error && <p role="alert">{report.error.message}</p>}
          {report.data && (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm tabular-nums">
                  <thead>
                    <tr>
                      <th scope="col" className="text-left">Part / OEM</th>
                      <th scope="col">Sold</th>
                      <th scope="col">Line total</th>
                      <th scope="col">Cost</th>
                      <th scope="col">Line margin</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.data.profitability.map((p, i) => (
                      <tr key={i} className="border-t">
                        <td className="py-2 text-left">
                          {p.productName} <span className="font-mono">{p.oemNumber}</span>
                        </td>
                        <td>{p.qtySold}</td>
                        <td>{money(p.revenueMinor)}</td>
                        <td>{money(p.cogsMinor)}</td>
                        <td>{money(p.grossProfitMinor)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!report.data.profitability.length && <p>No part specifications on this page.</p>}
              <h3 className="font-semibold">In stock with one or fewer units sold on this page</h3>
              {!report.data.slowMoving.length && <p>No slow-moving parts on this page.</p>}
              {report.data.slowMoving.map((p, i) => (
                <p key={i} className="text-sm">
                  {p.productName} ? {p.oemNumber} ? {p.stockOnHand} on hand ? {p.soldInWindow} sold
                  ? {p.shelfBin ?? 'Bin unassigned'}
                </p>
              ))}
            </>
          )}
          <div className="flex items-center gap-3 text-sm">
            <Button
              size="sm"
              variant="outline"
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </Button>
            Page {page}
            <Button
              size="sm"
              variant="outline"
              disabled={!report.data?.hasMore}
              onClick={() => setPage(page + 1)}
            >
              Next
            </Button>
          </div>
        </CardContent>
      )}
    </Card>
  );
}
