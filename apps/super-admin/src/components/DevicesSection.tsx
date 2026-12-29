import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Input, Card, CardContent, Badge } from '@nexora/ui';
import { formatSriLankaDateTime as date } from '@nexora/utilities';
import { adminFetch } from '../lib/adminApi';
type Device = {
  id: string;
  tenantId: string;
  environment: string;
  branchId: string;
  terminalId: string;
  printerId: string | null;
  name: string;
  pairedAt: string | null;
  revokedAt: string | null;
  lastSeenAt: string | null;
  pairingExpiresAt: string | null;
  bridgeVersion: string | null;
  activity: Array<{ id: string; action: string; createdAt: string }>;
};
const path = '/control-plane/devices';
function status(d: Device) {
  if (d.revokedAt) return 'Revoked';
  if (!d.pairedAt)
    return d.pairingExpiresAt && Date.parse(d.pairingExpiresAt) > Date.now()
      ? 'Pending'
      : 'Code expired';
  if (Date.parse(d.pairedAt) + 30 * 86400000 < Date.now()) return 'Credential expired';
  return d.lastSeenAt && Date.now() - Date.parse(d.lastSeenAt) < 300000
    ? 'Seen within 5 min'
    : 'No recent check';
}
export function DevicesSection() {
  const [query, setQuery] = React.useState('');
  const [page, setPage] = React.useState(1);
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ['admin-devices', query, page],
    queryFn: () =>
      adminFetch<{ items: Device[]; total: number }>(
        path + '?' + new URLSearchParams({ query, page: String(page) }),
      ),
    refetchInterval: 60000,
  });
  const revoke = useMutation({
    mutationFn: (id: string) => adminFetch(path + '/' + id + '/revoke', { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-devices'] }),
  });
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Devices & Terminals</h1>
      <p className="text-sm">
        Registration takes place in branch printing settings. Last seen reflects browser pairing or
        a credential check. It does not confirm physical printer connectivity.
      </p>
      <div className="flex gap-2">
        <Input
          aria-label="Find devices"
          placeholder="Device name or exact tenant, branch or terminal ID"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(1);
          }}
        />
        <Button variant="outline" onClick={() => void list.refetch()}>
          Refresh
        </Button>
      </div>
      {(list.error || revoke.error) && (
        <p className="text-red-700" role="alert">
          {(list.error ?? revoke.error)?.message}
        </p>
      )}
      {list.isLoading && <p>Loading devices?</p>}
      {list.data?.total === 0 && <p>No matching devices.</p>}
      <Card>
        <CardContent className="divide-y p-4 text-sm">
          {list.data?.items.map((d) => (
            <div className="flex flex-wrap items-start justify-between gap-2 py-3" key={d.id}>
              <details className="min-w-0 flex-1 break-all">
                <summary className="cursor-pointer font-semibold">
                  {d.name} ? {d.environment}
                </summary>
                <p className="font-mono">
                  Tenant {d.tenantId} ? Branch {d.branchId}
                </p>
                <p className="font-mono">
                  Terminal {d.terminalId} ? Printer {d.printerId ?? 'Unassigned'}
                </p>
                <p>Last bridge version {d.bridgeVersion ?? 'Unverified'}</p>
                {d.activity.map((a) => (
                  <p key={a.id}>
                    {date(a.createdAt)} ? {a.action}
                  </p>
                ))}
              </details>
              <span>{d.lastSeenAt ? date(d.lastSeenAt) : 'Never seen'}</span>
              <Badge tone={d.revokedAt ? 'danger' : 'neutral'}>{status(d)}</Badge>
              {!d.revokedAt && (
                <Button
                  variant="danger"
                  size="sm"
                  disabled={revoke.isPending}
                  onClick={() => {
                    if (window.confirm('Revoke ' + d.name + ' in tenant ' + d.tenantId + '?'))
                      revoke.mutate(d.id);
                  }}
                >
                  Revoke
                </Button>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
      <div className="flex items-center gap-3 text-sm">
        <Button variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>
          Previous
        </Button>
        Page {page} ? {list.data?.total ?? 0} devices
        <Button
          variant="outline"
          disabled={page * 20 >= (list.data?.total ?? 0)}
          onClick={() => setPage(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
