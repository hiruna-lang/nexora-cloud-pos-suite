import * as React from 'react';
import { Button, Badge, Input, Card, CardContent } from '@nexora/ui';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { formatSriLankaDateTime as date } from '@nexora/utilities';
import { adminFetch } from '../lib/adminApi';

type Server = {
  id: string;
  hostname: string;
  environment: string;
  deploymentLimit: number | null;
  updatedAt: string;
  isHealthy: boolean;
  lastHeartbeatAt: string | null;
  _count: { deployments: number };
};
type Job = {
  id: string;
  status: string;
  updatedAt: string;
  retryCount: number;
  targetVersion: string;
  templateName: string;
  client: { businessName: string; environment: string };
  server: { hostname: string } | null;
};
type EventRow = {
  id: string;
  kind: string;
  severity: string;
  status: string;
  title: string;
  description: string;
  version: number;
  server: { hostname: string };
  startsAt: string | null;
  endsAt: string | null;
  actions: string[];
  updatedAt: string;
};
type History = {
  id: string;
  createdAt: string;
  adminUserId: string;
  metadata: { note?: string; status: string };
};
const field =
  'rounded border border-slate-300 bg-white px-2 py-2 text-sm focus:ring-2 focus:ring-blue-600';
const path = '/control-plane/';
const titles = {
  events: 'Incidents & Maintenance',
  allocation: 'Tenant Allocation',
  jobs: 'Provisioning Jobs',
};
const events = [
  'OPEN',
  'INVESTIGATING',
  'MITIGATED',
  'RESOLVED',
  'SCHEDULED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
];
const jobs = [
  'QUEUED',
  'PROVISIONING_DB',
  'MIGRATING',
  'HEALTH_CHECKING',
  'ACTIVE',
  'FAILED',
  'ROLLED_BACK',
];

export function Operations({ mode }: { mode: keyof typeof titles }): React.JSX.Element {
  const qc = useQueryClient();
  const [query, setQuery] = React.useState('');
  const [status, setStatus] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [selected, setSelected] = React.useState('');
  const [kind, setKind] = React.useState('INCIDENT');
  const [creating, setCreating] = React.useState(false);
  const requestId = React.useRef('');
  const params = new URLSearchParams({ page: String(page) });
  if (query.trim()) params.set('query', query.trim());
  if (status) params.set('status', status);
  const servers = useQuery({
    queryKey: ['cp-servers'],
    queryFn: () => adminFetch<Server[]>(path + 'servers'),
  });
  const queue = useQuery({
    queryKey: ['cp-deployments'],
    queryFn: () => adminFetch<Job[]>(path + 'deployments'),
    enabled: mode !== 'events',
  });
  const records = useQuery({
    queryKey: ['operations', params.toString()],
    queryFn: () => adminFetch<{ items: EventRow[]; total: number }>(path + 'operations?' + params),
    enabled: mode === 'events',
  });
  const history = useQuery({
    queryKey: ['event-history', selected],
    queryFn: () => adminFetch<History[]>(path + 'operations/' + selected + '/history'),
    enabled: mode === 'events' && !!selected,
  });
  const save = useMutation({
    mutationFn: ({ url, data }: { url: string; data: unknown }) =>
      adminFetch(path + url, {
        method: url === 'operations' ? 'POST' : 'PATCH',
        body: JSON.stringify(data),
      }),
    onSuccess: async () => {
      setCreating(false);
      setSelected('');
      await Promise.all(
        ['cp-servers', 'cp-deployments', 'operations', 'event-history', 'cp-overview'].map((key) =>
          qc.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
  function submit(url: string, data: unknown) {
    if (window.confirm('Confirm this change to the control-plane record?'))
      save.mutate({ url, data });
  }
  const filtered = (queue.data ?? []).filter(
    (j) =>
      (!status || j.status === status) &&
      (mode === 'jobs' || j.status === 'QUEUED') &&
      [j.id, j.client.businessName, j.server?.hostname].some((v) =>
        v?.toLowerCase().includes(query.trim().toLowerCase()),
      ),
  );
  const total = mode === 'events' ? (records.data?.total ?? 0) : filtered.length;
  const rows =
    mode === 'events' ? (records.data?.items ?? []) : filtered.slice((page - 1) * 20, page * 20);
  const active = mode === 'events' ? records : queue;
  const issue = save.error ?? servers.error ?? active.error ?? history.error;
  const options = (servers.data ?? []).map((s) => (
    <option key={s.id} value={s.id}>
      {s.hostname} ? {s.environment}
    </option>
  ));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">{titles[mode]}</h1>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => {
              void servers.refetch();
              void active.refetch();
            }}
          >
            Refresh
          </Button>
          {mode === 'events' && (
            <Button
              onClick={() => {
                setCreating(!creating);
                requestId.current = crypto.randomUUID();
                save.reset();
              }}
            >
              {creating ? 'Cancel' : 'New event'}
            </Button>
          )}
        </div>
      </div>
      {issue && (
        <p className="text-red-700" role="alert">
          {issue.message}
        </p>
      )}
      {save.isSuccess && (
        <p role="status" className="text-green-800">
          Control-plane record updated.
        </p>
      )}
      {creating && (
        <Card>
          <CardContent className="p-4">
            <form
              className="grid gap-3 md:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const values = Object.fromEntries(f);
                if (kind === 'MAINTENANCE')
                  for (const k of ['startsAt', 'endsAt'])
                    values[k] = new Date(String(values[k])).toISOString();
                submit('operations', { ...values, kind, requestId: requestId.current });
              }}
            >
              <select
                className={field}
                aria-label="Event type"
                value={kind}
                onChange={(e) => setKind(e.target.value)}
              >
                <option>INCIDENT</option>
                <option>MAINTENANCE</option>
              </select>
              <select className={field} required aria-label="Affected server" name="serverId">
                <option value="">Select affected server</option>
                {options}
              </select>
              <Input
                required
                minLength={4}
                maxLength={120}
                name="title"
                aria-label="Title"
                placeholder="Event title"
              />
              <select required className={field} aria-label="Severity" name="severity">
                <option value="">Choose severity</option>
                {['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              {kind === 'MAINTENANCE' && (
                <>
                  <label>
                    Start (local time)
                    <Input name="startsAt" required type="datetime-local" />
                  </label>
                  <label>
                    End (local time)
                    <Input name="endsAt" required type="datetime-local" />
                  </label>
                </>
              )}
              <textarea
                className={field + ' md:col-span-2'}
                required
                name="description"
                minLength={10}
                maxLength={1000}
                aria-label="Impact"
                placeholder="Impact and response plan. Exclude credentials and customer data."
              />
              <Button type="submit" disabled={save.isPending}>
                Record event
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
      {mode === 'allocation' && (
        <Card>
          <CardContent className="space-y-3 p-4">
            <h2 className="font-semibold">Deployment limits</h2>
            <p className="text-sm">
              Set limits from measured capacity. Assignment requires healthy telemetry within 15
              minutes and a matching environment.
            </p>
            {servers.data?.length === 0 && (
              <p>Register a server in Servers, Backups & Releases first.</p>
            )}
            {servers.data?.map((s) => (
              <form
                key={s.id + s.updatedAt}
                className="flex flex-wrap items-center gap-3 border-t pt-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  submit('servers/' + s.id + '/limit', {
                    limit: Number(new FormData(e.currentTarget).get('limit')),
                    updatedAt: s.updatedAt,
                  });
                }}
              >
                <div className="flex-1 text-sm">
                  <strong>{s.hostname}</strong> ? {s.environment} ? {s._count.deployments} /{' '}
                  {s.deploymentLimit ?? 'unset'}
                  <p>
                    {s.isHealthy ? 'Healthy' : 'Unhealthy'} ?{' '}
                    {s.lastHeartbeatAt ? date(s.lastHeartbeatAt) : 'No heartbeat'}
                  </p>
                </div>
                <input
                  className={field}
                  type="number"
                  min={1}
                  max={10000}
                  required
                  name="limit"
                  aria-label={'Limit for ' + s.hostname}
                  defaultValue={s.deploymentLimit ?? ''}
                />
                <Button variant="outline" type="submit" disabled={save.isPending}>
                  Set limit
                </Button>
              </form>
            ))}
          </CardContent>
        </Card>
      )}
      {mode !== 'events' && (
        <p className="text-sm text-slate-600">
          Latest 150 jobs. Assignment and retry only update the queue. No infrastructure is
          provisioned here.
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Input
          aria-label="Search records"
          className="max-w-sm"
          placeholder={mode === 'events' ? 'Title or hostname' : 'Client, job ID or hostname'}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(1);
            setSelected('');
          }}
        />
        {mode !== 'allocation' && (
          <select
            aria-label="Filter by status"
            className={field}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
              setSelected('');
            }}
          >
            <option value="">All statuses</option>
            {(mode === 'events' ? events : jobs).map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        )}
      </div>
      <Card>
        <CardContent className="divide-y p-4">
          {active.isLoading ? (
            <p>Loading records?</p>
          ) : !active.error && !rows.length ? (
            <p>No matching records.</p>
          ) : null}
          {rows.map((r) => (
            <div key={r.id} className="py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1 break-words">
                  <strong>{'title' in r ? r.title : r.client.businessName}</strong>
                  <p className="text-slate-600">
                    {'kind' in r
                      ? r.kind + ' ? ' + r.severity
                      : r.targetVersion + ' ? ' + r.client.environment}{' '}
                    ? {r.server?.hostname ?? 'Unassigned'} ? {date(r.updatedAt)}
                  </p>
                </div>
                <Badge
                  tone={
                    ['OPEN', 'FAILED'].includes(r.status)
                      ? 'danger'
                      : ['ACTIVE', 'COMPLETED', 'RESOLVED'].includes(r.status)
                        ? 'success'
                        : 'warning'
                  }
                >
                  {r.status}
                </Badge>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSelected(selected === r.id ? '' : r.id);
                    save.reset();
                  }}
                >
                  {selected === r.id ? 'Close' : 'Details'}
                </Button>
              </div>
              {selected === r.id && (
                <div className="mt-3 space-y-3 bg-slate-50 p-3">
                  <p className="break-all font-mono">{r.id}</p>
                  {'kind' in r ? (
                    <>
                      <p className="break-words">{r.description}</p>
                      {r.startsAt && r.endsAt && (
                        <p>
                          {date(r.startsAt)} ? {date(r.endsAt)}
                        </p>
                      )}
                      {r.actions.length > 0 && (
                        <form
                          className="flex flex-wrap gap-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            submit('operations/' + r.id, {
                              ...Object.fromEntries(new FormData(e.currentTarget)),
                              version: r.version,
                            });
                          }}
                        >
                          <select required className={field} name="status" aria-label="New status">
                            <option value="">Select action</option>
                            {r.actions.map((x) => (
                              <option key={x}>{x}</option>
                            ))}
                          </select>
                          <Input
                            name="note"
                            required
                            minLength={8}
                            maxLength={500}
                            placeholder="Action taken and reason"
                            aria-label="Action note"
                          />
                          <Button type="submit" disabled={save.isPending}>
                            Update status
                          </Button>
                        </form>
                      )}
                      <h3 className="font-semibold">Audit history</h3>
                      {history.isLoading && <p>Loading history?</p>}
                      {history.data?.map((h) => (
                        <p className="break-words" key={h.id}>
                          {date(h.createdAt)} ? {h.metadata.status} ?{' '}
                          <span className="font-mono">{h.adminUserId}</span> {h.metadata.note}
                        </p>
                      ))}
                    </>
                  ) : (
                    <>
                      <p>
                        {r.templateName} ? Retries {r.retryCount}
                      </p>
                      {['QUEUED', 'FAILED'].includes(r.status) && (
                        <form
                          className="flex flex-wrap gap-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            submit('deployments/' + r.id + '/allocation', {
                              ...Object.fromEntries(new FormData(e.currentTarget)),
                              updatedAt: r.updatedAt,
                            });
                          }}
                        >
                          <select
                            className={field}
                            name="serverId"
                            required
                            aria-label="Destination server"
                          >
                            <option value="">Choose destination</option>
                            {servers.data
                              ?.filter((s) => s.environment === r.client.environment)
                              .map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.hostname} ? {s._count.deployments}/
                                  {s.deploymentLimit ?? 'unset'}
                                </option>
                              ))}
                          </select>
                          <Input
                            name="reason"
                            required
                            minLength={8}
                            maxLength={300}
                            aria-label="Reason"
                            placeholder="Reason for change"
                          />
                          <Button type="submit" disabled={save.isPending}>
                            {r.status === 'FAILED' ? 'Requeue failed job' : 'Assign server'}
                          </Button>
                        </form>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
      <div className="flex items-center justify-end gap-3 text-sm">
        <span>
          {total} records ? Page {page}
        </span>
        <Button variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>
          Previous
        </Button>
        <Button variant="outline" disabled={page * 20 >= total} onClick={() => setPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}
