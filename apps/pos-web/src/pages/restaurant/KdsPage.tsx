import * as React from 'react';
import type { KitchenStation, KitchenTicketStatus } from '@nexora/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, EmptyState } from '@nexora/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { useSession } from '../../context/SessionContext';
import { apiFetch, getWsBaseUrl } from '../../lib/api';

interface KdsTicket {
  id: string;
  ticketNumber: string;
  station: KitchenStation;
  status: KitchenTicketStatus;
  dispatchedAt: string;
  notes?: string | null;
  order: {
    orderNumber: string;
    orderType: string;
    table?: { code: string; name: string } | null;
    waiter: { fullName: string };
  };
  items: Array<{
    id: string;
    quantity: string;
    orderItem: {
      itemNameSnapshot: string;
      courseNo: number;
      preparationNotes?: string | null;
      modifiers: Array<{ nameSnapshot: string }>;
    };
  }>;
}

export function KdsPage(): React.JSX.Element {
  const { session, activeBranch } = useSession();
  const queryClient = useQueryClient();
  const [stationFilter, setStationFilter] = React.useState<'ALL' | KitchenStation>('ALL');
  const [nowMs, setNowMs] = React.useState(Date.now());
  const [socketConnected, setSocketConnected] = React.useState(false);

  // Live prep timer tick (1s)
  React.useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Tenant + branch scoped Socket.IO subscription
  React.useEffect(() => {
    if (!session || !activeBranch) return;
    const socket = io(`${getWsBaseUrl()}/kds`, {
      withCredentials: true,
      auth: { tenantId: session.tenant.tenantId },
    });

    socket.on('connect', () => {
      setSocketConnected(true);
      socket.emit('kds:join', {
        tenantId: session.tenant.tenantId,
        branchId: activeBranch.id,
      });
    });
    socket.on('disconnect', () => setSocketConnected(false));
    socket.on('kot:dispatched', () => {
      void queryClient.invalidateQueries({ queryKey: ['kds-queue'] });
    });
    socket.on('kot:status_updated', () => {
      void queryClient.invalidateQueries({ queryKey: ['kds-queue'] });
    });

    return () => {
      socket.disconnect();
    };
  }, [session, activeBranch, queryClient]);

  const kdsQuery = useQuery({
    queryKey: ['kds-queue', activeBranch?.id, stationFilter],
    queryFn: () => {
      const stationParam = stationFilter === 'ALL' ? '' : `&station=${stationFilter}`;
      return apiFetch<KdsTicket[]>(
        `/restaurant/kds?branchId=${activeBranch?.id ?? ''}${stationParam}`,
      );
    },
    enabled: Boolean(activeBranch?.id),
    refetchInterval: 30_000,
  });

  const statusMutation = useMutation({
    mutationFn: ({ ticketId, status }: { ticketId: string; status: KitchenTicketStatus }) =>
      apiFetch(`/restaurant/kds/${ticketId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['kds-queue'] }),
  });

  function formatElapsed(isoUtc: string): string {
    const sec = Math.max(0, Math.floor((nowMs - new Date(isoUtc).getTime()) / 1000));
    const min = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(min).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-bold text-slate-900">Kitchen Display System (KDS)</h1>
          <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
            <span>Real-time KOT / BOT queue</span>
            <Badge tone={socketConnected ? 'success' : 'warning'}>
              {socketConnected ? 'LIVE SOCKET' : 'POLLING FALLBACK'}
            </Badge>
          </div>
        </div>

        <div className="flex gap-1.5">
          {(['ALL', 'KITCHEN', 'BAR', 'DESSERT'] as const).map((st) => (
            <Button
              key={st}
              size="sm"
              variant={stationFilter === st ? 'primary' : 'outline'}
              onClick={() => setStationFilter(st)}
            >
              {st}
            </Button>
          ))}
        </div>
      </div>

      {(kdsQuery.data ?? []).length === 0 ? (
        <EmptyState
          title="Kitchen queue is clear"
          description="Dispatched Kitchen Order Tickets (KOT) and Bar Order Tickets (BOT) will appear here in real time."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {(kdsQuery.data ?? []).map((ticket) => {
            const elapsedSec = (nowMs - new Date(ticket.dispatchedAt).getTime()) / 1000;
            const overdue = elapsedSec > 900; // > 15 min
            return (
              <Card
                key={ticket.id}
                className={overdue ? 'border-red-500 border-2' : 'border-slate-300'}
              >
                <CardHeader className="bg-slate-900 text-white">
                  <div>
                    <CardTitle className="text-white">
                      {ticket.ticketNumber} • {ticket.order.table?.code ?? ticket.order.orderType}
                    </CardTitle>
                    <div className="text-[11px] text-slate-300">
                      {ticket.station} • Waiter: {ticket.order.waiter.fullName}
                    </div>
                  </div>
                  <Badge tone={overdue ? 'danger' : 'info'}>{formatElapsed(ticket.dispatchedAt)}</Badge>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="divide-y divide-slate-200">
                    {ticket.items.map((item) => (
                      <div key={item.id} className="py-1.5">
                        <div className="text-sm font-bold text-slate-900">
                          {Number(item.quantity)} x {item.orderItem.itemNameSnapshot}
                        </div>
                        {item.orderItem.modifiers.length > 0 ? (
                          <div className="text-xs text-blue-800">
                            + {item.orderItem.modifiers.map((m) => m.nameSnapshot).join(', ')}
                          </div>
                        ) : null}
                        {item.orderItem.preparationNotes ? (
                          <div className="text-xs text-amber-800 font-medium">
                            Note: {item.orderItem.preparationNotes}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200">
                    <Badge
                      tone={
                        ticket.status === 'READY'
                          ? 'success'
                          : ticket.status === 'PREPARING'
                            ? 'warning'
                            : 'neutral'
                      }
                    >
                      {ticket.status}
                    </Badge>
                    <div className="flex gap-1.5">
                      {ticket.status === 'PENDING' ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            statusMutation.mutate({ ticketId: ticket.id, status: 'PREPARING' })
                          }
                        >
                          Start Prep
                        </Button>
                      ) : null}
                      {ticket.status === 'PREPARING' ? (
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() =>
                            statusMutation.mutate({ ticketId: ticket.id, status: 'READY' })
                          }
                        >
                          Mark Ready
                        </Button>
                      ) : null}
                      {ticket.status === 'READY' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            statusMutation.mutate({ ticketId: ticket.id, status: 'SERVED' })
                          }
                        >
                          Served
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
