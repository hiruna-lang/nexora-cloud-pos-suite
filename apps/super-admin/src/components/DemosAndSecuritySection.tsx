import * as React from 'react';
import { ALL_PRODUCT_EDITIONS } from '@nexora/configuration';
import type { ProductEditionCode } from '@nexora/types';
import { formatSriLankaDate, formatSriLankaDateTime } from '@nexora/utilities';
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
import { LeadFollowUpButton } from './CommercialActions';

export function LeadsAndTrialsSection(): React.JSX.Element {
  const qc = useQueryClient();
  const [trialModal, setTrialModal] = React.useState(false);
  const [convertDemo, setConvertDemo] = React.useState<{ id: string; businessName: string } | null>(null);
  const [leadSearch, setLeadSearch] = React.useState('');
  const [issuedInviteUrl, setIssuedInviteUrl] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const [trialForm, setTrialForm] = React.useState({
    businessName: '',
    contactName: '',
    contactEmail: '',
    contactPhone: '0771234567',
    productEditionCode: 'restaurant' as ProductEditionCode,
    durationDays: '7',
    maxRecords: '5000',
    leadId: '',
  });
  const [convertForm, setConvertForm] = React.useState({
    subdomain: '',
    businessCategory: 'Hospitality',
    address: 'Colombo, Sri Lanka',
  });

  const leadsQuery = useQuery({
    queryKey: ['cp-leads', leadSearch],
    queryFn: () =>
      adminFetch<
        Array<{
          id: string;
          businessName: string;
          contactName: string;
          contactEmail: string;
          contactPhone: string;
          productEditionCode: string;
          assignedToId?: string | null;
          followUpAt?: string | null;
          marketingOptIn: boolean;
          status: string;
          createdAt: string;
        }>
      >(`/control-plane/leads?search=${encodeURIComponent(leadSearch)}`),
  });

  const demosQuery = useQuery({
    queryKey: ['cp-demos'],
    queryFn: () =>
      adminFetch<
        Array<{
          id: string;
          businessName: string;
          subdomain: string;
          status: string;
          isInstantSandbox: boolean;
          maxRecords: number;
          expiresAt: string;
          productEdition: { name: string };
        }>
      >('/control-plane/demos'),
  });

  const createTrialMutation = useMutation({
    mutationFn: () =>
      adminFetch<{ inviteUrl: string }>('/control-plane/demos', {
        method: 'POST',
        body: JSON.stringify({
          businessName: trialForm.businessName.trim(),
          contactName: trialForm.contactName.trim(),
          contactEmail: trialForm.contactEmail.trim(),
          contactPhone: trialForm.contactPhone.trim(),
          productEditionCode: trialForm.productEditionCode,
          durationDays: Number(trialForm.durationDays) || 7,
          maxRecords: Number(trialForm.maxRecords) || 5000,
          leadId: trialForm.leadId || undefined,
        }),
      }),
    onSuccess: async (res) => {
      setTrialModal(false);
      setIssuedInviteUrl(res.inviteUrl);
      setFeedback({ tone: 'success', text: 'Isolated private trial provisioned with one-time SHA-256 invite link.' });
      await qc.invalidateQueries({ queryKey: ['cp-demos'] });
      await qc.invalidateQueries({ queryKey: ['cp-leads'] });
      await qc.invalidateQueries({ queryKey: ['cp-overview'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const extendMutation = useMutation({
    mutationFn: (demoId: string) =>
      adminFetch(`/control-plane/demos/${demoId}/extend`, {
        method: 'POST',
        body: JSON.stringify({ additionalDays: 7 }),
      }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Private trial extended by 7 days.' });
      await qc.invalidateQueries({ queryKey: ['cp-demos'] });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (demoId: string) =>
      adminFetch(`/control-plane/demos/${demoId}/revoke`, { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['cp-demos'] }),
  });

  const expireCleanupMutation = useMutation({
    mutationFn: () => adminFetch<{ expiredCount: number }>('/control-plane/demos/expire-overdue', { method: 'POST' }),
    onSuccess: async (res) => {
      setFeedback({ tone: 'success', text: `Overdue trial sweep completed (${res.expiredCount} expired).` });
      await qc.invalidateQueries({ queryKey: ['cp-demos'] });
    },
  });

  const convertMutation = useMutation({
    mutationFn: () => {
      if (!convertDemo) throw new Error('Select trial');
      return adminFetch(`/control-plane/demos/${convertDemo.id}/convert`, {
        method: 'POST',
        body: JSON.stringify({
          subdomain: convertForm.subdomain.trim().toLowerCase(),
          businessCategory: convertForm.businessCategory.trim(),
          address: convertForm.address.trim(),
        }),
      });
    },
    onSuccess: async () => {
      setConvertDemo(null);
      setFeedback({
        tone: 'success',
        text: 'Trial converted to paid commercial Client with a clean isolated production database ref (zero demo transactions copied).',
      });
      await qc.invalidateQueries({ queryKey: ['cp-demos'] });
      await qc.invalidateQueries({ queryKey: ['cp-clients'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Conversion failed' }),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-base font-bold text-slate-900">Leads, Private Trials & Demo Cleanup</h1>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => expireCleanupMutation.mutate()}>
            Run Overdue Expiry Sweep
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setTrialModal(true)}>
            + Provision Private Trial
          </Button>
        </div>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}
      {issuedInviteUrl ? (
        <Alert tone="info">
          <strong>Private Trial Invitation URL (Copy & Send Securely):</strong>{' '}
          <code className="font-mono break-all">{issuedInviteUrl}</code>
        </Alert>
      ) : null}

      <Card>
        <CardHeader><CardTitle>Demo Sandboxes & Expiring Private Trials</CardTitle></CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Business / Sandbox</th>
                <th className="px-3 py-2">Product</th>
                <th className="px-3 py-2">Subdomain</th>
                <th className="px-3 py-2">Limit</th>
                <th className="px-3 py-2">Expires</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(demosQuery.data ?? []).map((d) => (
                <tr key={d.id}>
                  <td className="px-3 py-2 font-semibold">{d.businessName}</td>
                  <td className="px-3 py-2">{d.productEdition.name}</td>
                  <td className="px-3 py-2 font-mono">{d.subdomain}</td>
                  <td className="px-3 py-2 tabular-nums">{d.maxRecords} rows</td>
                  <td className="px-3 py-2">{formatSriLankaDateTime(d.expiresAt)}</td>
                  <td className="px-3 py-2">
                    <Badge tone={d.status === 'ACTIVE' ? 'success' : d.status === 'CONVERTED' ? 'info' : 'danger'}>
                      {d.status}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 text-right space-x-1">
                    {!d.isInstantSandbox && d.status !== 'CONVERTED' ? (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => extendMutation.mutate(d.id)}>+7d</Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setConvertDemo({ id: d.id, businessName: d.businessName });
                            setConvertForm((c) => ({
                              ...c,
                              subdomain: d.businessName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24),
                            }));
                          }}
                        >
                          Convert
                        </Button>
                        {d.status === 'ACTIVE' ? (
                          <Button size="sm" variant="danger" onClick={() => revokeMutation.mutate(d.id)}>Revoke</Button>
                        ) : null}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Incoming Demo Portal Trial Requests (Leads)</CardTitle>
          <Input
            aria-label="Search leads"
            className="h-8 w-56"
            placeholder="Search name, email or phone"
            value={leadSearch}
            onChange={(e) => setLeadSearch(e.target.value)}
          />
        </CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Business</th>
                <th className="px-3 py-2">Contact</th>
                <th className="px-3 py-2">Edition</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(leadsQuery.data ?? []).map((l) => (
                <tr key={l.id}>
                  <td className="px-3 py-2 font-medium">{l.businessName}</td>
                  <td className="px-3 py-2">{l.contactName} ({l.contactPhone})</td>
                  <td className="px-3 py-2 font-mono">{l.productEditionCode}</td>
                  <td className="px-3 py-2">
                    <Badge>{l.status}</Badge>
                    {l.followUpAt ? (
                      <div className="mt-1 text-slate-500">
                        Follow up {formatSriLankaDate(l.followUpAt)}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-right space-x-1 whitespace-nowrap">
                    <LeadFollowUpButton lead={l} />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setTrialForm({
                          businessName: l.businessName,
                          contactName: l.contactName,
                          contactEmail: l.contactEmail,
                          contactPhone: l.contactPhone,
                          productEditionCode: l.productEditionCode as ProductEditionCode,
                          durationDays: '7',
                          maxRecords: '5000',
                          leadId: l.id,
                        });
                        setTrialModal(true);
                      }}
                    >
                      Provision Trial
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>

      <Modal open={trialModal} title="Provision Isolated Private Trial Account" onClose={() => setTrialModal(false)} footer={<><Button variant="outline" onClick={() => setTrialModal(false)}>Cancel</Button><Button variant="secondary" disabled={!trialForm.businessName.trim()} onClick={() => createTrialMutation.mutate()}>Generate Trial & Invite Link</Button></>}>
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="col-span-2"><Label required>Business Name</Label><Input value={trialForm.businessName} onChange={(e) => setTrialForm((f) => ({ ...f, businessName: e.target.value }))} /></div>
          <div><Label required>Contact Name</Label><Input value={trialForm.contactName} onChange={(e) => setTrialForm((f) => ({ ...f, contactName: e.target.value }))} /></div>
          <div><Label required>Phone</Label><Input value={trialForm.contactPhone} onChange={(e) => setTrialForm((f) => ({ ...f, contactPhone: e.target.value }))} /></div>
          <div><Label required>Email</Label><Input type="email" value={trialForm.contactEmail} onChange={(e) => setTrialForm((f) => ({ ...f, contactEmail: e.target.value }))} /></div>
          <div>
            <Label required>Product Edition</Label>
            <select className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white" value={trialForm.productEditionCode} onChange={(e) => setTrialForm((f) => ({ ...f, productEditionCode: e.target.value as ProductEditionCode }))}>
              {ALL_PRODUCT_EDITIONS.map((p) => (<option key={p.code} value={p.code}>{p.order}. {p.name}</option>))}
            </select>
          </div>
          <div><Label>Duration (1–30 Days)</Label><Input value={trialForm.durationDays} onChange={(e) => setTrialForm((f) => ({ ...f, durationDays: e.target.value }))} /></div>
          <div><Label>Max Records Quota</Label><Input value={trialForm.maxRecords} onChange={(e) => setTrialForm((f) => ({ ...f, maxRecords: e.target.value }))} /></div>
        </div>
      </Modal>

      <Modal open={Boolean(convertDemo)} title={`Convert Trial to Paid Client — ${convertDemo?.businessName ?? ''}`} onClose={() => setConvertDemo(null)} footer={<><Button variant="outline" onClick={() => setConvertDemo(null)}>Cancel</Button><Button variant="secondary" disabled={!convertForm.subdomain.trim()} onClick={() => convertMutation.mutate()}>Provision Clean Production Client</Button></>}>
        <div className="space-y-3 text-xs">
          <Alert tone="info">Demo transactions are never copied into production databases; a clean isolated production database ref is allocated.</Alert>
          <div><Label required>Production Subdomain</Label><Input value={convertForm.subdomain} onChange={(e) => setConvertForm((c) => ({ ...c, subdomain: e.target.value.toLowerCase() }))} /></div>
          <div><Label required>Category</Label><Input value={convertForm.businessCategory} onChange={(e) => setConvertForm((c) => ({ ...c, businessCategory: e.target.value }))} /></div>
          <div><Label required>Address</Label><Input value={convertForm.address} onChange={(e) => setConvertForm((c) => ({ ...c, address: e.target.value }))} /></div>
        </div>
      </Modal>
    </div>
  );
}

export function AdminsMfaAndAuditSection(): React.JSX.Element {
  const qc = useQueryClient();
  const [adminModal, setAdminModal] = React.useState(false);
  const [mfaSetup, setMfaSetup] = React.useState<{ secret: string; otpauthUri: string } | null>(null);
  const [mfaCode, setMfaCode] = React.useState('');
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [aForm, setAForm] = React.useState({
    email: '',
    fullName: '',
    password: '',
    role: 'NEXORA_SUPPORT_ENGINEER' as 'NEXORA_SUPER_ADMIN' | 'NEXORA_SUPPORT_ENGINEER',
  });

  const adminsQuery = useQuery({
    queryKey: ['cp-admins'],
    queryFn: () =>
      adminFetch<
        Array<{ id: string; email: string; fullName: string; role: string; mfaEnabled: boolean; isActive: boolean }>
      >('/control-plane/admins'),
  });
  const auditQuery = useQuery({
    queryKey: ['cp-audit-logs'],
    queryFn: () =>
      adminFetch<{
        items: Array<{
          id: string;
          action: string;
          entityType: string;
          createdAt: string;
          adminUser?: { email: string } | null;
        }>;
      }>('/control-plane/audit-logs?pageSize=50'),
  });

  const createAdminMutation = useMutation({
    mutationFn: () => adminFetch('/control-plane/admins', { method: 'POST', body: JSON.stringify(aForm) }),
    onSuccess: async () => {
      setAdminModal(false);
      setAForm({ email: '', fullName: '', password: '', role: 'NEXORA_SUPPORT_ENGINEER' });
      setFeedback({ tone: 'success', text: 'Nexora staff account created.' });
      await qc.invalidateQueries({ queryKey: ['cp-admins'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const toggleAdminMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      adminFetch(`/control-plane/admins/${id}/status`, { method: 'PATCH', body: JSON.stringify({ isActive }) }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['cp-admins'] }),
  });

  const enrollMfaMutation = useMutation({
    mutationFn: () => adminFetch<{ secret: string; otpauthUri: string }>('/control-plane/admins/mfa/enroll', { method: 'POST' }),
    onSuccess: (d) => setMfaSetup(d),
  });

  const confirmMfaMutation = useMutation({
    mutationFn: () =>
      adminFetch('/control-plane/admins/mfa/confirm', { method: 'POST', body: JSON.stringify({ code: mfaCode.trim() }) }),
    onSuccess: async () => {
      setMfaSetup(null);
      setMfaCode('');
      setFeedback({ tone: 'success', text: 'Control-Plane TOTP MFA activated.' });
      await qc.invalidateQueries({ queryKey: ['cp-admins'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Invalid code' }),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-base font-bold text-slate-900">Nexora Staff Administrators, TOTP MFA & Activity Logs</h1>
        <Button size="sm" variant="secondary" onClick={() => setAdminModal(true)}>+ Add Nexora Staff</Button>
      </div>
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle>Nexora Staff Accounts</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Staff</th>
                  <th className="px-3 py-2">Role</th>
                  <th className="px-3 py-2">MFA</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(adminsQuery.data ?? []).map((a) => (
                  <tr key={a.id}>
                    <td className="px-3 py-2"><div className="font-medium">{a.fullName}</div><div className="text-slate-500">{a.email}</div></td>
                    <td className="px-3 py-2 font-mono text-[11px]">{a.role}</td>
                    <td className="px-3 py-2"><Badge tone={a.mfaEnabled ? 'success' : 'warning'}>{a.mfaEnabled ? 'ON' : 'OFF'}</Badge></td>
                    <td className="px-3 py-2 text-right">
                      <Button size="sm" variant="outline" onClick={() => toggleAdminMutation.mutate({ id: a.id, isActive: !a.isActive })}>
                        {a.isActive ? 'Disable' : 'Enable'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>My Control-Plane TOTP MFA</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-xs">
            <p className="text-slate-600">Mandatory security protection for Nexora Super Admin and Support Engineer accounts.</p>
            {!mfaSetup ? (
              <Button size="sm" variant="secondary" onClick={() => enrollMfaMutation.mutate()}>Generate Admin TOTP Secret</Button>
            ) : (
              <div className="space-y-2 border rounded p-3 bg-slate-50">
                <code className="block p-2 bg-white border rounded font-mono break-all">{mfaSetup.secret}</code>
                <div className="flex items-end gap-2">
                  <div className="w-40"><Label>6-Digit Code</Label><Input maxLength={6} value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} /></div>
                  <Button size="sm" variant="primary" disabled={mfaCode.length !== 6} onClick={() => confirmMfaMutation.mutate()}>Confirm MFA</Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Control-Plane Activity Audit Log</CardTitle></CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Timestamp (Colombo)</th>
                <th className="px-3 py-2">Action</th>
                <th className="px-3 py-2">Entity</th>
                <th className="px-3 py-2">Staff</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(auditQuery.data?.items ?? []).map((log) => (
                <tr key={log.id}>
                  <td className="px-3 py-2">{formatSriLankaDateTime(log.createdAt)}</td>
                  <td className="px-3 py-2 font-mono">{log.action}</td>
                  <td className="px-3 py-2">{log.entityType}</td>
                  <td className="px-3 py-2">{log.adminUser?.email ?? 'System'}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>

      <Modal open={adminModal} title="Add Nexora Staff Administrator" onClose={() => setAdminModal(false)} footer={<><Button variant="outline" onClick={() => setAdminModal(false)}>Cancel</Button><Button variant="secondary" disabled={aForm.password.length < 10} onClick={() => createAdminMutation.mutate()}>Create Admin</Button></>}>
        <div className="space-y-3 text-xs">
          <div><Label required>Full Name</Label><Input value={aForm.fullName} onChange={(e) => setAForm((f) => ({ ...f, fullName: e.target.value }))} /></div>
          <div><Label required>Nexora Email</Label><Input type="email" value={aForm.email} onChange={(e) => setAForm((f) => ({ ...f, email: e.target.value }))} /></div>
          <div><Label required>Password (min 10 chars)</Label><Input type="password" value={aForm.password} onChange={(e) => setAForm((f) => ({ ...f, password: e.target.value }))} /></div>
          <div>
            <Label>Role</Label>
            <select className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white" value={aForm.role} onChange={(e) => setAForm((f) => ({ ...f, role: e.target.value as 'NEXORA_SUPER_ADMIN' | 'NEXORA_SUPPORT_ENGINEER' }))}>
              <option value="NEXORA_SUPPORT_ENGINEER">NEXORA_SUPPORT_ENGINEER</option>
              <option value="NEXORA_SUPER_ADMIN">NEXORA_SUPER_ADMIN</option>
            </select>
          </div>
        </div>
      </Modal>
    </div>
  );
}
