import * as React from 'react';
import { formatSriLankaDateTime } from '@nexora/utilities';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DataTable,
  Input,
  Label,
  Modal,
} from '@nexora/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminFetch } from '../lib/adminApi';

interface ClientSummary {
  id: string;
  referenceCode: string;
  businessName: string;
  environment: string;
}

export function InfrastructureAndReleasesSection(): React.JSX.Element {
  const qc = useQueryClient();
  const [serverModal, setServerModal] = React.useState(false);
  const [backupModal, setBackupModal] = React.useState(false);
  const [releaseModal, setReleaseModal] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const [srvForm, setSrvForm] = React.useState({
    environment: '',
    hostname: '',
    ipAddress: '',
    tier: '',
    cpuPercent: '',
    memoryPercent: '',
    storagePercent: '',
    activeDbConns: '',
  });
  const [bakForm, setBakForm] = React.useState({
    scope: 'CONTROL_PLANE' as 'CONTROL_PLANE' | 'TENANT_DB',
    storageTarget: '',
    status: '' as '' | 'VERIFIED' | 'FAILED', clientId: '', checksum: '', bytes: '',
  });
  const [relForm, setRelForm] = React.useState({
    version: '',
    gitTag: '',
    releaseNotes: '',
    migrationTag: '',
  });

  const serversQuery = useQuery({
    queryKey: ['cp-servers'],
    queryFn: () =>
      adminFetch<
        Array<{
          id: string;
          hostname: string;
          ipAddress: string;
          tier: string;
          environment: string;
          cpuPercent: number;
          memoryPercent: number;
          storagePercent: number;
          activeDbConns: number;
          isHealthy: boolean;
        }>
      >('/control-plane/servers'),
  });
  const backupsQuery = useQuery({
    queryKey: ['cp-backups'],
    queryFn: () =>
      adminFetch<
        Array<{
          id: string;
          scope: string;
          storageTarget: string;
          isEncrypted: boolean;
          status: string;
          startedAt: string;
          restoreVerifiedAt?: string | null;
        }>
      >('/control-plane/backups'),
  });
  const releasesQuery = useQuery({
    queryKey: ['cp-releases'],
    queryFn: () =>
      adminFetch<
        Array<{
          id: string;
          version: string;
          gitTag: string;
          releaseNotes: string;
          isApproved: boolean;
          releasedAt?: string | null;
        }>
      >('/control-plane/releases'),
  });
  const deploymentsQuery = useQuery({
    queryKey: ['cp-deployments'],
    queryFn: () =>
      adminFetch<
        Array<{
          id: string;
          templateName: string;
          targetVersion: string;
          status: string;
          healthCheckPassed: boolean;
          createdAt: string;
          client: { referenceCode: string; businessName: string };
        }>
      >('/control-plane/deployments'),
  });

  const saveServerMutation = useMutation({
    mutationFn: () =>
      adminFetch('/control-plane/servers', {
        method: 'POST',
        body: JSON.stringify({
          environment: srvForm.environment,
          hostname: srvForm.hostname.trim(),
          ipAddress: srvForm.ipAddress.trim(),
          tier: srvForm.tier.trim(),
          cpuPercent: Number(srvForm.cpuPercent) || 0,
          memoryPercent: Number(srvForm.memoryPercent) || 0,
          storagePercent: Number(srvForm.storagePercent) || 0,
          activeDbConns: Number(srvForm.activeDbConns) || 0,
          isHealthy: (Number(srvForm.cpuPercent) || 0) < 90 && (Number(srvForm.storagePercent) || 0) < 90,
        }),
      }),
    onSuccess: async () => {
      setServerModal(false);
      setFeedback({ tone: 'success', text: 'VPS node telemetry recorded.' });
      await qc.invalidateQueries({ queryKey: ['cp-servers'] });
      await qc.invalidateQueries({ queryKey: ['cp-overview'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const saveBackupMutation = useMutation({
    mutationFn: () =>
      adminFetch('/control-plane/backups', {
        method: 'POST',
        body: JSON.stringify({
          scope: bakForm.scope,
          storageTarget: bakForm.storageTarget.trim(),
          isEncrypted: true,
          status: bakForm.status,
          clientId: bakForm.scope === 'TENANT_DB' ? bakForm.clientId.trim() : undefined,
          checksumSha256: bakForm.status === 'VERIFIED' ? bakForm.checksum.trim() : undefined,
          sizeBytes: bakForm.status === 'VERIFIED' ? Number(bakForm.bytes) : undefined,
        }),
      }),
    onSuccess: async () => {
      setBackupModal(false);
      setBakForm({scope:'CONTROL_PLANE',status:'',clientId:'',storageTarget:'',checksum:'',bytes:''});
      setFeedback({ tone: 'success', text: 'Encrypted off-server backup job logged.' });
      await qc.invalidateQueries({ queryKey: ['cp-backups'] });
      await qc.invalidateQueries({ queryKey: ['cp-overview'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const verifyRestoreMutation = useMutation({
    onError: () => setFeedback({tone:'danger',text:'Restore attestation failed. Check artifact evidence and permissions.'}),
    mutationFn: (backupId: string) =>
      adminFetch(`/control-plane/backups/${backupId}/verify-restore`, { method: 'POST' }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Restore drill verification timestamp recorded.' });
      await qc.invalidateQueries({ queryKey: ['cp-backups'] });
    },
  });

  const createReleaseMutation = useMutation({
    mutationFn: () =>
      adminFetch('/control-plane/releases', {
        method: 'POST',
        body: JSON.stringify(relForm),
      }),
    onSuccess: async () => {
      setReleaseModal(false);
      setFeedback({ tone: 'success', text: 'Semantic version release registered (awaiting approval).' });
      await qc.invalidateQueries({ queryKey: ['cp-releases'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const approveReleaseMutation = useMutation({
    mutationFn: (releaseId: string) =>
      adminFetch(`/control-plane/releases/${releaseId}/approve`, { method: 'POST' }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Release approved for staged client rollouts.' });
      await qc.invalidateQueries({ queryKey: ['cp-releases'] });
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-base font-bold text-slate-900">Servers, Encrypted Backups, Releases & Deployments</h1>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setServerModal(true)}>+ Server Telemetry</Button>
          <Button size="sm" variant="outline" onClick={() => setBackupModal(true)}>+ Log Backup</Button>
          <Button size="sm" variant="secondary" onClick={() => setReleaseModal(true)}>+ Register Release</Button>
        </div>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle>VPS Nodes & Resource Telemetry</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Host</th>
                  <th className="px-3 py-2">Tier</th>
                  <th className="px-3 py-2">CPU / RAM / Disk</th>
                  <th className="px-3 py-2">DB Conns</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(serversQuery.data ?? []).map((s) => (
                  <tr key={s.id}>
                    <td className="px-3 py-2 font-mono">{s.hostname}</td>
                    <td className="px-3 py-2">{s.tier}</td>
                    <td className="px-3 py-2 tabular-nums">
                      {s.cpuPercent}% / {s.memoryPercent}% / {s.storagePercent}%
                    </td>
                    <td className="px-3 py-2 tabular-nums">{s.activeDbConns}</td>
                    <td className="px-3 py-2">
                      <Badge tone={s.isHealthy ? 'success' : 'danger'}>{s.isHealthy ? 'OK' : 'ALERT'}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Encrypted Off-Server Backups & Restore Drills</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Scope</th>
                  <th className="px-3 py-2">Target</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Restore Drill</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(backupsQuery.data ?? []).map((b) => (
                  <tr key={b.id}>
                    <td className="px-3 py-2 font-mono">{b.scope}</td>
                    <td className="px-3 py-2 truncate max-w-[180px]">{b.storageTarget}</td>
                    <td className="px-3 py-2">
                      <Badge tone={b.status === 'VERIFIED' ? 'success' : 'danger'}>{b.status}</Badge>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {b.restoreVerifiedAt ? (
                        <span className="text-emerald-700 font-medium">Verified</span>
                      ) : (
                        <Button size="sm" variant="outline" disabled={b.status !== 'VERIFIED' || !b.isEncrypted || verifyRestoreMutation.isPending} onClick={() => { if (window.confirm('Confirm a successful isolated restore drill for ' + b.storageTarget + '? This records your attestation.')) verifyRestoreMutation.mutate(b.id); }}>
                          Verify Restore
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle>Versioned Software Releases</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Version</th>
                  <th className="px-3 py-2">Tag</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(releasesQuery.data ?? []).map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-mono font-semibold">{r.version}</td>
                    <td className="px-3 py-2 font-mono">{r.gitTag}</td>
                    <td className="px-3 py-2">
                      <Badge tone={r.isApproved ? 'success' : 'warning'}>
                        {r.isApproved ? 'APPROVED' : 'PENDING'}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {!r.isApproved ? (
                        <Button size="sm" variant="secondary" onClick={() => approveReleaseMutation.mutate(r.id)}>
                          Approve
                        </Button>
                      ) : (
                        r.releasedAt ? formatSriLankaDateTime(r.releasedAt) : 'Approved'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Allowlisted Client Deployments</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Client</th>
                  <th className="px-3 py-2">Template</th>
                  <th className="px-3 py-2">Ver</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(deploymentsQuery.data ?? []).map((d) => (
                  <tr key={d.id}>
                    <td className="px-3 py-2 font-medium">{d.client.businessName}</td>
                    <td className="px-3 py-2 font-mono text-[11px]">{d.templateName}</td>
                    <td className="px-3 py-2 font-mono">{d.targetVersion}</td>
                    <td className="px-3 py-2"><Badge>{d.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>
      </div>

      <Modal open={serverModal} title="Update VPS Node Telemetry" onClose={() => setServerModal(false)} footer={<><Button variant="outline" onClick={() => setServerModal(false)}>Cancel</Button><Button variant="secondary" disabled={saveServerMutation.isPending || Object.values(srvForm).some(v => !v.trim()) || [srvForm.cpuPercent,srvForm.memoryPercent,srvForm.storagePercent,srvForm.activeDbConns].some(v => !Number.isFinite(Number(v)))} onClick={() => saveServerMutation.mutate()}>Save Node</Button></>}>
        <div className="grid grid-cols-2 gap-3 text-xs">
          <select aria-label="Environment" className="rounded border p-2" value={srvForm.environment} onChange={e=>setSrvForm({...srvForm,environment:e.target.value})}>
            <option value="">Select environment</option><option>DEMO</option><option>PRODUCTION</option><option>HEALTHCARE</option>
          </select>
          <Input aria-label="Server tier" placeholder="Server tier" value={srvForm.tier} onChange={e => setSrvForm({...srvForm,tier:e.target.value})} />
          <div><Label required>Hostname</Label><Input value={srvForm.hostname} onChange={(e) => setSrvForm((s) => ({ ...s, hostname: e.target.value }))} /></div>
          <div><Label required>IP Address</Label><Input value={srvForm.ipAddress} onChange={(e) => setSrvForm((s) => ({ ...s, ipAddress: e.target.value }))} /></div>
          <div><Label>CPU %</Label><Input value={srvForm.cpuPercent} onChange={(e) => setSrvForm((s) => ({ ...s, cpuPercent: e.target.value }))} /></div>
          <div><Label>RAM %</Label><Input value={srvForm.memoryPercent} onChange={(e) => setSrvForm((s) => ({ ...s, memoryPercent: e.target.value }))} /></div>
          <div><Label>Storage %</Label><Input value={srvForm.storagePercent} onChange={(e) => setSrvForm((s) => ({ ...s, storagePercent: e.target.value }))} /></div>
          <div><Label>Active DB Connections</Label><Input value={srvForm.activeDbConns} onChange={(e) => setSrvForm((s) => ({ ...s, activeDbConns: e.target.value }))} /></div>
        </div>
      </Modal>

      <Modal open={backupModal} title="Record Encrypted Off-Server Backup" onClose={() => setBackupModal(false)} footer={<><Button variant="outline" onClick={() => setBackupModal(false)}>Cancel</Button><Button variant="secondary" disabled={!bakForm.status || saveBackupMutation.isPending} onClick={() => saveBackupMutation.mutate()}>Log Backup</Button></>}>
        <div className="space-y-3 text-xs">
          <div>
            <Label>Scope</Label>
            <select className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white" value={bakForm.scope} onChange={(e) => setBakForm((b) => ({ ...b, scope: e.target.value as 'CONTROL_PLANE' | 'TENANT_DB' }))}>
              <option value="CONTROL_PLANE">CONTROL_PLANE</option>
              <option value="TENANT_DB">TENANT_DB</option>
            </select>
          </div>
          {bakForm.scope === 'TENANT_DB' && <Input aria-label="Client UUID" placeholder="Client UUID" value={bakForm.clientId} onChange={e => setBakForm({...bakForm,clientId:e.target.value})} />}
          <select aria-label="Encrypted artifact status" value={bakForm.status} onChange={e => setBakForm({...bakForm,status:e.target.value as typeof bakForm.status})}>
            <option value="">Select artifact status...</option>
            <option value="FAILED">Failed</option>
            <option value="VERIFIED">Encrypted artifact checksum verified</option>
          </select>
          {bakForm.status === 'VERIFIED' && <>
            <Input aria-label="SHA-256" placeholder="SHA-256" value={bakForm.checksum} onChange={e => setBakForm({...bakForm,checksum:e.target.value})} />
            <Input aria-label="Encrypted bytes" placeholder="Encrypted bytes" value={bakForm.bytes} onChange={e => setBakForm({...bakForm,bytes:e.target.value})} />
          </>}
          <div><Label required>Off-Server Encrypted Target</Label><Input value={bakForm.storageTarget} onChange={(e) => setBakForm((b) => ({ ...b, storageTarget: e.target.value }))} /></div>
        </div>
      </Modal>

      <Modal open={releaseModal} title="Register Semantic Software Release" onClose={() => setReleaseModal(false)} footer={<><Button variant="outline" onClick={() => setReleaseModal(false)}>Cancel</Button><Button variant="secondary" onClick={() => createReleaseMutation.mutate()}>Create Release</Button></>}>
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div><Label required>Version (SemVer)</Label><Input value={relForm.version} onChange={(e) => setRelForm((r) => ({ ...r, version: e.target.value }))} /></div>
            <div><Label required>Git Tag</Label><Input value={relForm.gitTag} onChange={(e) => setRelForm((r) => ({ ...r, gitTag: e.target.value }))} /></div>
          </div>
          <Input aria-label="Migration tag" placeholder="Migration tag (optional)" value={relForm.migrationTag} onChange={e => setRelForm({...relForm,migrationTag:e.target.value})} />
          <div><Label required>Release Notes</Label><Input value={relForm.releaseNotes} onChange={(e) => setRelForm((r) => ({ ...r, releaseNotes: e.target.value }))} /></div>
        </div>
      </Modal>
    </div>
  );
}

export function SupportTicketsAndGrantsSection(): React.JSX.Element {
  const qc = useQueryClient();
  const [ticketModal, setTicketModal] = React.useState(false);
  const [grantModal, setGrantModal] = React.useState<{ clientId: string; ticketId: string; ticketNumber: string } | null>(null);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [tForm, setTForm] = React.useState({ clientId: '', subject: '', description: '', priority: 'MEDIUM' as const });
  const [gForm, setGForm] = React.useState({ reason: '', accessLevel: 'READ_ONLY' as 'READ_ONLY' | 'LIMITED_WRITE', durationMinutes: '60' });

  const clientsQuery = useQuery({
    queryKey: ['cp-clients-dropdown'],
    queryFn: () => adminFetch<{ items: ClientSummary[] }>('/control-plane/clients?pageSize=100'),
  });
  const ticketsQuery = useQuery({
    queryKey: ['cp-tickets'],
    queryFn: () =>
      adminFetch<
        Array<{
          id: string;
          ticketNumber: string;
          clientId: string;
          subject: string;
          priority: string;
          status: string;
          client: { referenceCode: string; businessName: string; environment: string };
        }>
      >('/control-plane/support/tickets'),
  });
  const grantsQuery = useQuery({
    queryKey: ['cp-grants'],
    queryFn: () =>
      adminFetch<
        Array<{
          id: string;
          reason: string;
          accessLevel: string;
          clientApprovedBy?: string | null;
          expiresAt: string;
          revokedAt?: string | null;
          client: { businessName: string; environment: string };
          supportTicket: { ticketNumber: string };
          engineer: { email: string };
        }>
      >('/control-plane/support/access-grants'),
  });

  const createTicketMutation = useMutation({
    mutationFn: () =>
      adminFetch('/control-plane/support/tickets', {
        method: 'POST',
        body: JSON.stringify({
          clientId: tForm.clientId,
          subject: tForm.subject.trim(),
          description: tForm.description.trim(),
          priority: tForm.priority,
        }),
      }),
    onSuccess: async () => {
      setTicketModal(false);
      setTForm({ clientId: '', subject: '', description: '', priority: 'MEDIUM' });
      setFeedback({ tone: 'success', text: 'Support ticket opened.' });
      await qc.invalidateQueries({ queryKey: ['cp-tickets'] });
      await qc.invalidateQueries({ queryKey: ['cp-overview'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const requestGrantMutation = useMutation({
    mutationFn: () => {
      if (!grantModal) throw new Error('Select ticket');
      return adminFetch('/control-plane/support/access-grants', {
        method: 'POST',
        body: JSON.stringify({
          clientId: grantModal.clientId,
          supportTicketId: grantModal.ticketId,
          reason: gForm.reason.trim(),
          accessLevel: gForm.accessLevel,
          durationMinutes: Number(gForm.durationMinutes) || 60,
        }),
      });
    },
    onSuccess: async () => {
      setGrantModal(null);
      setGForm({ reason: '', accessLevel: 'READ_ONLY', durationMinutes: '60' });
      setFeedback({ tone: 'success', text: 'Time-limited audited SupportAccessGrant issued.' });
      await qc.invalidateQueries({ queryKey: ['cp-grants'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const approveGrantMutation = useMutation({
    mutationFn: (grantId: string) =>
      adminFetch(`/control-plane/support/access-grants/${grantId}/approve`, {
        method: 'POST',
        body: JSON.stringify({ clientApprovedBy: 'Verified Client Owner Authorisation' }),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['cp-grants'] }),
  });

  const revokeGrantMutation = useMutation({
    mutationFn: (grantId: string) =>
      adminFetch(`/control-plane/support/access-grants/${grantId}/revoke`, { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['cp-grants'] }),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-base font-bold text-slate-900">Support Tickets & Audited Support Access Grants</h1>
        <Button size="sm" variant="secondary" onClick={() => setTicketModal(true)}>+ Open Support Ticket</Button>
      </div>
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <Card>
        <CardHeader><CardTitle>Client Support Tickets</CardTitle></CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Ticket #</th>
                <th className="px-3 py-2">Client</th>
                <th className="px-3 py-2">Subject</th>
                <th className="px-3 py-2">Priority</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Remote Access</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(ticketsQuery.data ?? []).map((t) => (
                <tr key={t.id}>
                  <td className="px-3 py-2 font-mono">{t.ticketNumber}</td>
                  <td className="px-3 py-2 font-medium">{t.client.businessName}</td>
                  <td className="px-3 py-2">{t.subject}</td>
                  <td className="px-3 py-2"><Badge>{t.priority}</Badge></td>
                  <td className="px-3 py-2"><Badge tone={t.status === 'OPEN' ? 'warning' : 'success'}>{t.status}</Badge></td>
                  <td className="px-3 py-2 text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setGrantModal({ clientId: t.clientId, ticketId: t.id, ticketNumber: t.ticketNumber })
                      }
                    >
                      Request Timed Grant
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Time-Limited Support Access Grants (Zero Backdoors)</CardTitle></CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Ticket</th>
                <th className="px-3 py-2">Client</th>
                <th className="px-3 py-2">Level</th>
                <th className="px-3 py-2">Expires</th>
                <th className="px-3 py-2">Approval</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(grantsQuery.data ?? []).map((g) => (
                <tr key={g.id}>
                  <td className="px-3 py-2 font-mono">{g.supportTicket.ticketNumber}</td>
                  <td className="px-3 py-2">{g.client.businessName}</td>
                  <td className="px-3 py-2"><Badge>{g.accessLevel}</Badge></td>
                  <td className="px-3 py-2">{formatSriLankaDateTime(g.expiresAt)}</td>
                  <td className="px-3 py-2">{g.revokedAt ? 'REVOKED' : g.clientApprovedBy ?? 'Pending'}</td>
                  <td className="px-3 py-2 text-right space-x-1">
                    {!g.revokedAt && !g.clientApprovedBy ? (
                      <Button size="sm" variant="secondary" onClick={() => approveGrantMutation.mutate(g.id)}>
                        Record Client Approval
                      </Button>
                    ) : null}
                    {!g.revokedAt ? (
                      <Button size="sm" variant="danger" onClick={() => revokeGrantMutation.mutate(g.id)}>
                        Revoke
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>

      <Modal open={ticketModal} title="Open Support Ticket" onClose={() => setTicketModal(false)} footer={<><Button variant="outline" onClick={() => setTicketModal(false)}>Cancel</Button><Button variant="secondary" disabled={!tForm.clientId || createTicketMutation.isPending || !tForm.subject.trim()} onClick={() => createTicketMutation.mutate()}>Create Ticket</Button></>}>
        <div className="space-y-3 text-xs">
          <div>
            <Label required>Client</Label>
            <select className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white" value={tForm.clientId || ''} onChange={(e) => setTForm((f) => ({ ...f, clientId: e.target.value }))}>
              <option value="">Select client...</option>
              {(clientsQuery.data?.items ?? []).map((c) => (<option key={c.id} value={c.id}>{c.referenceCode} — {c.businessName}</option>))}
            </select>
          </div>
          <div><Label required>Subject</Label><Input value={tForm.subject} onChange={(e) => setTForm((f) => ({ ...f, subject: e.target.value }))} /></div>
          <div><Label required>Issue Details</Label><Input value={tForm.description} onChange={(e) => setTForm((f) => ({ ...f, description: e.target.value }))} /></div>
        </div>
      </Modal>

      <Modal open={Boolean(grantModal)} title={`Request SupportAccessGrant — ${grantModal?.ticketNumber ?? ''}`} onClose={() => setGrantModal(null)} footer={<><Button variant="outline" onClick={() => setGrantModal(null)}>Cancel</Button><Button variant="secondary" disabled={gForm.reason.trim().length < 10} onClick={() => requestGrantMutation.mutate()}>Issue Grant</Button></>}>
        <div className="space-y-3 text-xs">
          <div><Label required>Documented Troubleshooting Purpose (min 10 chars)</Label><Input value={gForm.reason} onChange={(e) => setGForm((g) => ({ ...g, reason: e.target.value }))} placeholder="Inspect printer profile configuration mismatch" /></div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Access Level</Label>
              <select className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white" value={gForm.accessLevel} onChange={(e) => setGForm((g) => ({ ...g, accessLevel: e.target.value as 'READ_ONLY' | 'LIMITED_WRITE' }))}>
                <option value="READ_ONLY">READ_ONLY (Default)</option>
                <option value="LIMITED_WRITE">LIMITED_WRITE (Blocked for Healthcare)</option>
              </select>
            </div>
            <div><Label>Duration (15–240 mins)</Label><Input value={gForm.durationMinutes} onChange={(e) => setGForm((g) => ({ ...g, durationMinutes: e.target.value }))} /></div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
