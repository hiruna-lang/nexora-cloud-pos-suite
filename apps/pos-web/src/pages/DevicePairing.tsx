import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Input, Card, CardHeader, CardContent, CardTitle } from '@nexora/ui';
import { formatSriLankaDateTime as date } from '@nexora/utilities';
import type { BranchInfo } from '../context/SessionContext';
import { apiFetch } from '../lib/api';

type Device = {
  id: string;
  name: string;
  terminalId: string;
  printerId: string | null;
  pairedAt: string | null;
  revokedAt: string | null;
  lastSeenAt: string | null;
  bridgeVersion: string | null;
  activity: Array<{ id: string; action: string; createdAt: string }>;
};
type Printer = { id: string; name: string; bridgeUrl: string; connectionType: string };
const path = '/printing/devices';
async function checkBridge(url: string) {
  const u = new URL(url);
  if (
    !['127.0.0.1', 'localhost'].includes(u.hostname) ||
    u.protocol !== 'http:' ||
    u.username ||
    u.password
  )
    throw new Error('Invalid bridge address');
  const response = await fetch(u.origin + '/health', {
    redirect: 'error',
    signal: AbortSignal.timeout(4000),
    credentials: 'omit',
  });
  const health = await response.json();
  if (
    !response.ok ||
    health.service !== 'nexora-local-print-bridge' ||
    health.status !== 'ok' ||
    !health.version
  )
    throw new Error('Unsupported bridge');
  return String(health.version);
}
export function DevicePairing({
  branch,
  printers,
  manage,
}: {
  branch: BranchInfo;
  printers: Printer[];
  manage: boolean;
}) {
  const [code, setCode] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [issued, setIssued] = React.useState<{ code: string; expires: string } | null>(null);
  const [message, setMessage] = React.useState('');
  const qc = useQueryClient();
  const devices = useQuery({
    queryKey: ['devices', branch.id, page],
    queryFn: () =>
      apiFetch<{ items: Device[]; total: number }>(
        path + '?branchId=' + branch.id + '&page=' + page,
      ),
  });
  React.useEffect(() => {
    if (!issued) return;
    const timer = setTimeout(
      () => setIssued(null),
      Math.max(0, Date.parse(issued.expires) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [issued]);
  const action = useMutation({
    gcTime: 0,
    mutationFn: async (input: { action: string; body?: Record<string, string> }) => {
      setIssued(null);
      setMessage('');
      const post = <T,>(suffix: string, data: Record<string, string> = {}) =>
        apiFetch<T>(path + suffix, {
          method: 'POST',
          body: JSON.stringify({ ...data, branchId: branch.id }),
        });
      if (input.action === 'register') {
        const registration = await post<{ code: string; expires: string }>('', input.body);
        setIssued(registration);
        setPage(1);
        return;
      }
      if (input.action === 'pair') {
        await post('/pair', { code: code.trim() });
        setCode('');
        setMessage('Browser paired.');
        return;
      }
      if (input.action === 'rotate') {
        await post('/rotate', {});
        setMessage('Credential rotated. Original pairing expiry retained.');
        return;
      }
      if (input.action === 'diagnose') {
        const printer = printers.find((p) => p.id === input.body?.printer);
        let version: string | undefined;
        if (printer && printer.connectionType !== 'BROWSER') {
          try {
            version = await checkBridge(printer.bridgeUrl);
          } catch {
            version = undefined;
          }
        }
        await post('/heartbeat', version ? { bridgeVersion: version } : {});
        setMessage(
          version
            ? 'Device authenticated. Bridge ' +
                version +
                ' responded. Printer output is unverified.'
            : printer
              ? 'Device authenticated. Local bridge unavailable or unsupported.'
              : 'Device authenticated. No bridge tested.',
        );
        return;
      }
      await post('/' + input.action + '/revoke');
      setMessage('Device credential revoked.');
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['devices', branch.id] });
    },
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Device pairing ? {branch.name}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p>
          Pair one browser per terminal. Codes expire in ten minutes. Pairing this browser replaces
          its previous device cookie. Staff sign-in is still required.
        </p>
        {manage && (
          <form
            className="grid gap-2 md:grid-cols-4"
            onSubmit={(e) => {
              e.preventDefault();
              const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
              if (!f.printerId) delete f.printerId;
              action.mutate({ action: 'register', body: f });
            }}
          >
            <Input
              aria-label="Device name"
              name="name"
              required
              minLength={2}
              maxLength={80}
              placeholder="Device name"
            />
            <select
              aria-label="Register terminal"
              required
              className="rounded border p-2"
              name="terminalId"
            >
              <option value="">Choose terminal</option>
              {branch.terminals.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <select aria-label="Assigned printer" className="rounded border p-2" name="printerId">
              <option value="">No assigned printer</option>
              {printers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <Button type="submit" disabled={action.isPending}>
              Create pairing code
            </Button>
          </form>
        )}
        {issued && (
          <div className="break-all rounded border p-3">
            Private pairing code <code data-testid="pairing-code">{issued.code}</code> ? Expires{' '}
            {date(issued.expires)}{' '}
            <Button size="sm" onClick={() => setIssued(null)}>
              Hide code
            </Button>
          </div>
        )}
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            action.mutate({ action: 'pair' });
          }}
        >
          <Input
            className="max-w-sm"
            type="password"
            autoComplete="off"
            aria-label="Pairing code"
            placeholder="Enter pairing code"
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <Button type="submit" disabled={action.isPending || code.trim().length !== 32}>
            Pair this browser
          </Button>
        </form>
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            action.mutate({
              action: 'diagnose',
              body: { printer: String(new FormData(e.currentTarget).get('printer')) },
            });
          }}
        >
          {manage && (
            <Button
              variant="outline"
              type="button"
              disabled={action.isPending}
              onClick={() => action.mutate({ action: 'rotate' })}
            >
              Rotate device credential
            </Button>
          )}
          <select name="printer" aria-label="Diagnostic target" className="rounded border p-2">
            <option value="">Browser only</option>
            {printers
              .filter((p) => p.connectionType !== 'BROWSER')
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
          <Button variant="outline" type="submit" disabled={action.isPending}>
            Check paired browser
          </Button>
        </form>
        {message && <p role="status">{message}</p>}
        {(action.error || devices.error) && (
          <p role="alert" className="text-red-700">
            {(action.error ?? devices.error)?.message}
          </p>
        )}
        {devices.isLoading && <p>Loading devices?</p>}
        {devices.data?.total === 0 && <p>No devices registered for this branch.</p>}
        {devices.data?.items.map((d) => (
          <div
            key={d.id}
            className="flex flex-wrap items-start justify-between gap-2 border-t pt-2"
          >
            <details>
              <summary className="cursor-pointer">
                {d.name} ?{' '}
                {branch.terminals.find((t) => t.id === d.terminalId)?.name ?? 'Inactive terminal'} ?{' '}
                {d.revokedAt ? 'Revoked' : d.pairedAt ? 'Paired' : 'Awaiting pairing'}
              </summary>
              <p>
                Printer: {printers.find((p) => p.id === d.printerId)?.name ?? 'None active'} ? Last
                seen: {d.lastSeenAt ? date(d.lastSeenAt) : 'Never'} ? Bridge:{' '}
                {d.bridgeVersion ?? 'Unverified'}
              </p>
              {d.activity.map((a) => (
                <p key={a.id}>
                  {date(a.createdAt)} ? {a.action}
                </p>
              ))}
            </details>
            {manage && !d.revokedAt && (
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  if (window.confirm('Revoke pairing for ' + d.name + '?'))
                    action.mutate({ action: d.id });
                }}
                disabled={action.isPending}
              >
                Revoke device
              </Button>
            )}
          </div>
        ))}
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
          >
            Previous devices
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={page * 20 >= (devices.data?.total ?? 0)}
            onClick={() => setPage(page + 1)}
          >
            Next devices
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
