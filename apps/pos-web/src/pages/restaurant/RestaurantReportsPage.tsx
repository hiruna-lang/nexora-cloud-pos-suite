import * as React from 'react';
import { formatCurrencyMinor } from '@nexora/money';
import { Badge, Card, CardContent, CardHeader, CardTitle, DataTable } from '@nexora/ui';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '../../context/SessionContext';
import { apiFetch } from '../../lib/api';

export function RestaurantReportsPage(): React.JSX.Element {
  const { session, activeBranch } = useSession();
  const currency = session?.tenant.currencyCode ?? 'LKR';

  const waiterQuery = useQuery({
    queryKey: ['rest-rpt-waiter', activeBranch?.id],
    queryFn: () =>
      apiFetch<{
        waiters: Array<{
          waiterId: string;
          waiterName: string;
          ordersHandled: number;
          paidOrders: number;
          totalItems: number;
          grossSalesMinor: number;
          tipsMinor: number;
          averageBillMinor: number;
        }>;
      }>(`/restaurant/reports/waiter-performance?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const turnoverQuery = useQuery({
    queryKey: ['rest-rpt-turnover', activeBranch?.id],
    queryFn: () =>
      apiFetch<{
        tables: Array<{
          tableId: string;
          tableCode: string;
          areaName: string;
          capacity: number;
          completedTurns: number;
          avgDurationMinutes: number;
          avgGuestsPerTurn: number;
          revenueMinor: number;
        }>;
      }>(`/restaurant/reports/table-turnover?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const kdsQuery = useQuery({
    queryKey: ['rest-rpt-kds', activeBranch?.id],
    queryFn: () =>
      apiFetch<{
        stations: Array<{
          station: string;
          totalTickets: number;
          completedTickets: number;
          cancelledTickets: number;
          overdueTickets: number;
          avgWaitToStartSeconds: number;
          avgPrepSeconds: number;
          avgTotalSeconds: number;
        }>;
      }>(`/restaurant/reports/kitchen-prep-time?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  return (
    <div className="space-y-4">
      <h1 className="text-base font-bold text-slate-900">
        Restaurant Operational Analytics (Last 30 Days)
      </h1>

      <Card>
        <CardHeader>
          <CardTitle>Waiter Sales & Performance Report</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Waiter</th>
                <th className="px-3 py-2 text-right">Orders</th>
                <th className="px-3 py-2 text-right">Paid</th>
                <th className="px-3 py-2 text-right">Items</th>
                <th className="px-3 py-2 text-right">Avg Bill</th>
                <th className="px-3 py-2 text-right">Gross Sales</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(waiterQuery.data?.waiters ?? []).map((w) => (
                <tr key={w.waiterId}>
                  <td className="px-3 py-2 font-medium">{w.waiterName}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{w.ordersHandled}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{w.paidOrders}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{w.totalItems}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCurrencyMinor(w.averageBillMinor, currency)}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">
                    {formatCurrencyMinor(w.grossSalesMinor, currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Table Turnover & Dining Duration</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Table</th>
                  <th className="px-3 py-2">Area</th>
                  <th className="px-3 py-2 text-right">Turns</th>
                  <th className="px-3 py-2 text-right">Avg Mins</th>
                  <th className="px-3 py-2 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(turnoverQuery.data?.tables ?? []).map((t) => (
                  <tr key={t.tableId}>
                    <td className="px-3 py-2 font-semibold">{t.tableCode}</td>
                    <td className="px-3 py-2 text-slate-600">{t.areaName}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{t.completedTurns}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{t.avgDurationMinutes}m</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(t.revenueMinor, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Kitchen / Bar Preparation Time by Station</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Station</th>
                  <th className="px-3 py-2 text-right">Tickets</th>
                  <th className="px-3 py-2 text-right">Avg Wait</th>
                  <th className="px-3 py-2 text-right">Avg Total</th>
                  <th className="px-3 py-2 text-right">Overdue (&gt;15m)</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(kdsQuery.data?.stations ?? []).map((s) => (
                  <tr key={s.station}>
                    <td className="px-3 py-2 font-semibold">
                      <Badge>{s.station}</Badge>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{s.totalTickets}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{s.avgWaitToStartSeconds}s</td>
                    <td className="px-3 py-2 text-right tabular-nums">{s.avgTotalSeconds}s</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      <Badge tone={s.overdueTickets > 0 ? 'danger' : 'success'}>
                        {s.overdueTickets}
                      </Badge>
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
