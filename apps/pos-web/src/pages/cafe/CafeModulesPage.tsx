import * as React from 'react';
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
} from '@nexora/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../context/SessionContext';
import { apiFetch } from '../../lib/api';

export function CafeCounterPage(): React.JSX.Element {
  const { activeBranch } = useSession();
  const qc = useQueryClient();
  const [customerLabel, setCustomerLabel] = React.useState('');
  const [size, setSize] = React.useState<'Small' | 'Regular' | 'Large'>('Regular');
  const [ice, setIce] = React.useState<'No Ice' | 'Less Ice' | 'Regular Ice'>('Regular Ice');
  const [sugar, setSugar] = React.useState<'0%' | '50%' | '100%'>('50%');
  const [orderType, setOrderType] = React.useState<'TAKEAWAY' | 'DINE_IN' | 'DELIVERY'>('TAKEAWAY');
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const queueQuery = useQuery({
    queryKey: ['cafe-queue', activeBranch?.id],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          tokenNumber: string;
          orderType: string;
          station: string;
          customerLabel: string | null;
          modifiersSummary: string | null;
          status: string;
        }>
      >(`/cafe/queue?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
    refetchInterval: 8000,
  });

  const analyticsQuery = useQuery({
    queryKey: ['cafe-analytics', activeBranch?.id],
    queryFn: () =>
      apiFetch<{
        ordersQueued30d: number;
        averagePrepSeconds: number;
        peakHours: Array<{ hourLabel: string; orderCount: number; salesMinor: number }>;
      }>(`/cafe/reports/analytics?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const createQueueMutation = useMutation({
    mutationFn: () =>
      apiFetch('/cafe/queue', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranch?.id,
          orderType,
          station: 'BAR',
          customerLabel: customerLabel.trim() || undefined,
          modifiersSummary: `Size: ${size} | Ice: ${ice} | Sugar: ${sugar}`,
        }),
      }),
    onSuccess: async () => {
      setCustomerLabel('');
      setFeedback({ tone: 'success', text: 'Counter order queued without requiring table assignment.' });
      await qc.invalidateQueries({ queryKey: ['cafe-queue'] });
      await qc.invalidateQueries({ queryKey: ['cafe-analytics'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const updateStatusMutation = useMutation({
    mutationFn: (payload: { id: string; status: string }) =>
      apiFetch(`/cafe/queue/${payload.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: payload.status }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['cafe-queue'] });
      await qc.invalidateQueries({ queryKey: ['cafe-analytics'] });
    },
  });

  const preparing = (queueQuery.data ?? []).filter((q) => q.status === 'PREPARING');
  const ready = (queueQuery.data ?? []).filter((q) => q.status === 'READY');

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">
          Café Quick Counter Ordering &amp; Collection Display
        </h1>
        <p className="text-xs text-slate-600">
          Streamlined takeaway/dine-in counter queue with drink size, ice, and sugar preferences. No mandatory table assignment.
        </p>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Quick Counter Order Ticket</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <Label>Order Type</Label>
              <div className="mt-1 flex gap-1.5">
                {(['TAKEAWAY', 'DINE_IN', 'DELIVERY'] as const).map((t) => (
                  <Button
                    key={t}
                    size="sm"
                    variant={orderType === t ? 'primary' : 'secondary'}
                    onClick={() => setOrderType(t)}
                  >
                    {t}
                  </Button>
                ))}
              </div>
            </div>
            <div>
              <Label>Drink Size</Label>
              <div className="mt-1 flex gap-1.5">
                {(['Small', 'Regular', 'Large'] as const).map((s) => (
                  <Button
                    key={s}
                    size="sm"
                    variant={size === s ? 'primary' : 'secondary'}
                    onClick={() => setSize(s)}
                  >
                    {s}
                  </Button>
                ))}
              </div>
            </div>
            <div>
              <Label>Ice Preference</Label>
              <div className="mt-1 flex gap-1.5">
                {(['No Ice', 'Less Ice', 'Regular Ice'] as const).map((i) => (
                  <Button
                    key={i}
                    size="sm"
                    variant={ice === i ? 'primary' : 'secondary'}
                    onClick={() => setIce(i)}
                  >
                    {i}
                  </Button>
                ))}
              </div>
            </div>
            <div>
              <Label>Sugar Level</Label>
              <div className="mt-1 flex gap-1.5">
                {(['0%', '50%', '100%'] as const).map((sg) => (
                  <Button
                    key={sg}
                    size="sm"
                    variant={sugar === sg ? 'primary' : 'secondary'}
                    onClick={() => setSugar(sg)}
                  >
                    {sg}
                  </Button>
                ))}
              </div>
            </div>
            <div>
              <Label>Guest Name / Cup Label (Optional)</Label>
              <Input
                value={customerLabel}
                onChange={(e) => setCustomerLabel(e.target.value)}
                placeholder="e.g. Nimal"
              />
            </div>
            <Button
              className="w-full"
              disabled={createQueueMutation.isPending}
              onClick={() => createQueueMutation.mutate()}
            >
              Send to Barista / Kitchen Queue
            </Button>
            <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-200">
              30d Orders: <strong className="tabular-nums">{analyticsQuery.data?.ordersQueued30d ?? 0}</strong> •
              Avg Prep Time: <strong className="tabular-nums">{analyticsQuery.data?.averagePrepSeconds ?? 0}s</strong>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Preparing ({preparing.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {preparing.map((q) => (
              <div
                key={q.id}
                className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 p-2.5"
              >
                <div>
                  <div className="font-mono text-sm font-bold text-slate-900">
                    {q.tokenNumber} {q.customerLabel ? `• ${q.customerLabel}` : ''}
                  </div>
                  <div className="text-[11px] text-slate-600">{q.modifiersSummary ?? q.orderType}</div>
                </div>
                <Button
                  size="sm"
                  onClick={() => updateStatusMutation.mutate({ id: q.id, status: 'READY' })}
                >
                  Mark Ready
                </Button>
              </div>
            ))}
            {preparing.length === 0 ? (
              <div className="text-xs text-slate-500 py-4 text-center">No orders preparing.</div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Ready for Customer Collection ({ready.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {ready.map((q) => (
              <div
                key={q.id}
                className="flex items-center justify-between rounded border border-emerald-200 bg-emerald-50 p-2.5"
              >
                <div>
                  <div className="font-mono text-base font-bold text-emerald-900">
                    {q.tokenNumber}
                  </div>
                  <Badge tone="success">READY FOR PICKUP</Badge>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => updateStatusMutation.mutate({ id: q.id, status: 'COLLECTED' })}
                >
                  Collected
                </Button>
              </div>
            ))}
            {ready.length === 0 ? (
              <div className="text-xs text-slate-500 py-4 text-center">No orders awaiting pickup.</div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
