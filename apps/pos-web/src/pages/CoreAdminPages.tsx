import * as React from 'react';
import { formatCurrencyMinor, parseMajorToMinor } from '@nexora/money';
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
import { Plus, ShieldCheck } from 'lucide-react';
import { useSession } from '../context/SessionContext';
import { apiFetch } from '../lib/api';

export function ExpensesPage(): React.JSX.Element {
  const { session, activeBranch } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [category, setCategory] = React.useState('Utilities');
  const [description, setDescription] = React.useState('');
  const [amountMajor, setAmountMajor] = React.useState('');
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const query = useQuery({
    queryKey: ['expenses', activeBranch?.id],
    queryFn: () =>
      apiFetch<{
        totalMinor: number;
        items: Array<{
          id: string;
          category: string;
          description: string;
          amountMinor: number;
          paidFromCash: boolean;
          incurredAt: string;
        }>;
      }>(`/expenses?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/expenses', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranch?.id,
          category: category.trim(),
          description: description.trim(),
          amountMinor: parseMajorToMinor(amountMajor),
          paidFromCash: true,
        }),
      }),
    onSuccess: async () => {
      setDescription('');
      setAmountMajor('');
      setFeedback({ tone: 'success', text: 'Expense recorded in operational ledger.' });
      await qc.invalidateQueries({ queryKey: ['expenses'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  return (
    <div className="space-y-4">
      <h1 className="text-base font-bold text-slate-900">Operational Expenses</h1>
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>Record Cash / Operational Expense</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate();
            }}
            className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
          >
            <div>
              <Label required>Category</Label>
              <Input value={category} onChange={(e) => setCategory(e.target.value)} required />
            </div>
            <div>
              <Label required>Description</Label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="LP Gas cylinder / electricity"
                required
              />
            </div>
            <div>
              <Label required>Amount ({currency})</Label>
              <Input
                value={amountMajor}
                onChange={(e) => setAmountMajor(e.target.value)}
                placeholder="4500.00"
                required
              />
            </div>
            <Button type="submit" disabled={createMutation.isPending}>
              Record Expense
            </Button>
          </form>
        </CardContent>
      </Card>

      <DataTable>
        <thead className="bg-slate-50 border-b text-xs text-slate-600">
          <tr>
            <th className="px-3 py-2">Date</th>
            <th className="px-3 py-2">Category</th>
            <th className="px-3 py-2">Description</th>
            <th className="px-3 py-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y text-xs">
          {(query.data?.items ?? []).map((e) => (
            <tr key={e.id}>
              <td className="px-3 py-2">{formatSriLankaDateTime(e.incurredAt)}</td>
              <td className="px-3 py-2">
                <Badge>{e.category}</Badge>
              </td>
              <td className="px-3 py-2">{e.description}</td>
              <td className="px-3 py-2 text-right font-semibold tabular-nums">
                {formatCurrencyMinor(e.amountMinor, currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </DataTable>
    </div>
  );
}

export function UsersAndAuditPage(): React.JSX.Element {
  const { branches } = useSession();
  const qc = useQueryClient();
  const [tab, setTab] = React.useState<'users' | 'roles' | 'mfa' | 'sessions' | 'audit'>('users');
  const [modalOpen, setModalOpen] = React.useState(false);
  const [resetTarget, setResetTarget] = React.useState<{ id: string; email: string } | null>(null);
  const [resetPwd, setResetPwd] = React.useState('');
  const [editingRole, setEditingRole] = React.useState<{
    id: string;
    code: string;
    name: string;
    permissions: string[];
  } | null>(null);
  const [pwdForm, setPwdForm] = React.useState({ currentPassword: '', newPassword: '' });
  const [form, setForm] = React.useState({
    email: '',
    fullName: '',
    password: '',
    cashierPin: '1234',
    roleCode: 'CASHIER',
  });
  const [mfaSetup, setMfaSetup] = React.useState<{ secret: string; otpauthUri: string } | null>(
    null,
  );
  const [mfaCode, setMfaCode] = React.useState('');
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const usersQuery = useQuery({
    queryKey: ['tenant-users'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          email: string;
          fullName: string;
          mfaEnabled: boolean;
          isActive: boolean;
          roles: Array<{ role: { code: string; name: string } }>;
        }>
      >('/users'),
  });

  const rolesQuery = useQuery({
    queryKey: ['tenant-roles'],
    queryFn: () =>
      apiFetch<{
        roles: Array<{ id: string; code: string; name: string; permissions: string[] }>;
        availablePermissions: string[];
      }>('/users/roles'),
  });

  const sessionsQuery = useQuery({
    queryKey: ['my-sessions'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          mfaVerified: boolean;
          ipAddress?: string | null;
          userAgent?: string | null;
          createdAt: string;
          expiresAt: string;
          isCurrent: boolean;
        }>
      >('/users/sessions'),
    enabled: tab === 'sessions',
  });

  const auditQuery = useQuery({
    queryKey: ['tenant-audit'],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          action: string;
          entityType: string;
          createdAt: string;
          actorUser?: { email: string; fullName: string } | null;
        }>;
      }>('/users/audit-logs?pageSize=50'),
    enabled: tab === 'audit',
  });

  const createUserMutation = useMutation({
    mutationFn: () =>
      apiFetch('/users', {
        method: 'POST',
        body: JSON.stringify({
          email: form.email.trim(),
          fullName: form.fullName.trim(),
          password: form.password,
          cashierPin: form.cashierPin.trim() || undefined,
          roleCodes: [form.roleCode],
          branchIds: branches.map((b) => b.id),
        }),
      }),
    onSuccess: async () => {
      setModalOpen(false);
      setForm((f) => ({ ...f, email: '', fullName: '', password: '' }));
      setFeedback({ tone: 'success', text: 'Staff user created with Argon2id password hash.' });
      await qc.invalidateQueries({ queryKey: ['tenant-users'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ userId, isActive }: { userId: string; isActive: boolean }) =>
      apiFetch(`/users/${userId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'User status updated (active sessions revoked if deactivated).' });
      await qc.invalidateQueries({ queryKey: ['tenant-users'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const enrollMfaMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ secret: string; otpauthUri: string }>('/users/mfa/enroll', { method: 'POST' }),
    onSuccess: (data) => setMfaSetup(data),
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const confirmMfaMutation = useMutation({
    mutationFn: () =>
      apiFetch('/users/mfa/confirm', {
        method: 'POST',
        body: JSON.stringify({ code: mfaCode.trim() }),
      }),
    onSuccess: () => {
      setMfaSetup(null);
      setMfaCode('');
      setFeedback({ tone: 'success', text: 'TOTP Multi-Factor Authentication enabled on your account.' });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Invalid code' }),
  });

  const saveRoleMutation = useMutation({
    mutationFn: () => {
      if (!editingRole) throw new Error('No role selected');
      return apiFetch(`/users/roles/${editingRole.id}/permissions`, {
        method: 'PATCH',
        body: JSON.stringify({ permissions: editingRole.permissions }),
      });
    },
    onSuccess: async () => {
      setEditingRole(null);
      setFeedback({ tone: 'success', text: 'Role permissions updated and logged in audit trail.' });
      await qc.invalidateQueries({ queryKey: ['tenant-roles'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const adminResetMutation = useMutation({
    mutationFn: () => {
      if (!resetTarget) throw new Error('No user selected');
      return apiFetch(`/users/${resetTarget.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword: resetPwd }),
      });
    },
    onSuccess: () => {
      setResetTarget(null);
      setResetPwd('');
      setFeedback({ tone: 'success', text: 'Password reset and all active sessions revoked.' });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const changePwdMutation = useMutation({
    mutationFn: () =>
      apiFetch('/users/change-password', {
        method: 'POST',
        body: JSON.stringify(pwdForm),
      }),
    onSuccess: async () => {
      setPwdForm({ currentPassword: '', newPassword: '' });
      setFeedback({ tone: 'success', text: 'Password changed; other active sessions revoked.' });
      await qc.invalidateQueries({ queryKey: ['my-sessions'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const revokeSessionMutation = useMutation({
    mutationFn: (sessionId: string) => apiFetch(`/users/sessions/${sessionId}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Session revoked.' });
      await qc.invalidateQueries({ queryKey: ['my-sessions'] });
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-base font-bold text-slate-900">Users, Roles, TOTP MFA & Audit History</h1>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant={tab === 'users' ? 'primary' : 'outline'} onClick={() => setTab('users')}>
            Staff
          </Button>
          <Button size="sm" variant={tab === 'roles' ? 'primary' : 'outline'} onClick={() => setTab('roles')}>
            Role Permissions
          </Button>
          <Button size="sm" variant={tab === 'mfa' ? 'primary' : 'outline'} onClick={() => setTab('mfa')}>
            My TOTP MFA
          </Button>
          <Button size="sm" variant={tab === 'sessions' ? 'primary' : 'outline'} onClick={() => setTab('sessions')}>
            Sessions & Password
          </Button>
          <Button size="sm" variant={tab === 'audit' ? 'primary' : 'outline'} onClick={() => setTab('audit')}>
            Audit History
          </Button>
        </div>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      {tab === 'users' ? (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button variant="secondary" onClick={() => setModalOpen(true)}>
              <Plus className="h-4 w-4" />
              Create Staff User
            </Button>
          </div>
          <DataTable>
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Email</th>
                <th className="px-3 py-2">Roles</th>
                <th className="px-3 py-2">MFA</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(usersQuery.data ?? []).map((u) => (
                <tr key={u.id}>
                  <td className="px-3 py-2 font-medium">{u.fullName}</td>
                  <td className="px-3 py-2">{u.email}</td>
                  <td className="px-3 py-2">{u.roles.map((r) => r.role.code).join(', ')}</td>
                  <td className="px-3 py-2">
                    <Badge tone={u.mfaEnabled ? 'success' : 'warning'}>
                      {u.mfaEnabled ? 'ENABLED' : 'OFF'}
                    </Badge>
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={u.isActive ? 'success' : 'danger'}>
                      {u.isActive ? 'ACTIVE' : 'DISABLED'}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 text-right space-x-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setResetTarget({ id: u.id, email: u.email })}
                    >
                      Reset Pwd
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        toggleStatusMutation.mutate({ userId: u.id, isActive: !u.isActive })
                      }
                    >
                      {u.isActive ? 'Deactivate' : 'Activate'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </div>
      ) : null}

      {tab === 'roles' ? (
        <DataTable>
          <thead className="bg-slate-50 border-b text-xs text-slate-600">
            <tr>
              <th className="px-3 py-2">Role Code</th>
              <th className="px-3 py-2">Name</th>
              <th className="px-3 py-2 text-right">Granted Permissions</th>
              <th className="px-3 py-2 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y text-xs">
            {(rolesQuery.data?.roles ?? []).map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2 font-mono">{r.code}</td>
                <td className="px-3 py-2 font-medium">{r.name}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.permissions.length}</td>
                <td className="px-3 py-2 text-right">
                  {r.code === 'BUSINESS_OWNER' ? (
                    <span className="text-slate-400">Baseline Protected</span>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => setEditingRole(r)}>
                      Edit Permissions
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      ) : null}

      {tab === 'sessions' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Active Login Sessions</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <DataTable className="border-0 rounded-none">
                <thead className="bg-slate-50 border-b text-xs text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Started</th>
                    <th className="px-3 py-2">IP</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y text-xs">
                  {(sessionsQuery.data ?? []).map((s) => (
                    <tr key={s.id}>
                      <td className="px-3 py-2">{formatSriLankaDateTime(s.createdAt)}</td>
                      <td className="px-3 py-2 font-mono">{s.ipAddress ?? 'local'}</td>
                      <td className="px-3 py-2">
                        <Badge tone={s.isCurrent ? 'success' : 'neutral'}>
                          {s.isCurrent ? 'CURRENT' : 'ACTIVE'}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={s.isCurrent}
                          onClick={() => revokeSessionMutation.mutate(s.id)}
                        >
                          Revoke
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Change My Password</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div>
                <Label required>Current Password</Label>
                <Input
                  type="password"
                  value={pwdForm.currentPassword}
                  onChange={(e) => setPwdForm((p) => ({ ...p, currentPassword: e.target.value }))}
                />
              </div>
              <div>
                <Label required>New Password (min 8 chars)</Label>
                <Input
                  type="password"
                  value={pwdForm.newPassword}
                  onChange={(e) => setPwdForm((p) => ({ ...p, newPassword: e.target.value }))}
                />
              </div>
              <Button
                variant="secondary"
                disabled={pwdForm.newPassword.length < 8 || changePwdMutation.isPending}
                onClick={() => changePwdMutation.mutate()}
              >
                Update Password
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === 'mfa' ? (
        <Card className="max-w-xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4" />
              RFC 6238 Authenticator App (TOTP MFA)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <p className="text-slate-600">
              Enroll Google Authenticator, Authy, or Microsoft Authenticator for privileged login
              protection. Secret keys are encrypted at rest with AES-256-GCM.
            </p>
            {!mfaSetup ? (
              <Button variant="secondary" onClick={() => enrollMfaMutation.mutate()}>
                Generate TOTP Secret
              </Button>
            ) : (
              <div className="space-y-3 border rounded p-3 bg-slate-50">
                <div>
                  <Label>Base32 Secret Key</Label>
                  <code className="block p-2 bg-white border rounded font-mono text-xs break-all">
                    {mfaSetup.secret}
                  </code>
                </div>
                <div>
                  <Label>Provisioning URI (`otpauth://`)</Label>
                  <code className="block p-2 bg-white border rounded font-mono text-[11px] break-all">
                    {mfaSetup.otpauthUri}
                  </code>
                </div>
                <div className="flex items-end gap-2">
                  <div className="w-44">
                    <Label required>6-Digit Verification Code</Label>
                    <Input
                      maxLength={6}
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="123456"
                    />
                  </div>
                  <Button
                    variant="primary"
                    disabled={mfaCode.length !== 6 || confirmMfaMutation.isPending}
                    onClick={() => confirmMfaMutation.mutate()}
                  >
                    Confirm & Enable MFA
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {tab === 'audit' ? (
        <DataTable>
          <thead className="bg-slate-50 border-b text-xs text-slate-600">
            <tr>
              <th className="px-3 py-2">Timestamp (Colombo)</th>
              <th className="px-3 py-2">Action</th>
              <th className="px-3 py-2">Entity</th>
              <th className="px-3 py-2">Actor</th>
            </tr>
          </thead>
          <tbody className="divide-y text-xs">
            {(auditQuery.data?.items ?? []).map((a) => (
              <tr key={a.id}>
                <td className="px-3 py-2">{formatSriLankaDateTime(a.createdAt)}</td>
                <td className="px-3 py-2 font-mono font-medium">{a.action}</td>
                <td className="px-3 py-2">{a.entityType}</td>
                <td className="px-3 py-2">{a.actorUser?.fullName ?? 'System'}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      ) : null}

      <Modal
        open={modalOpen}
        title="Create Edition-Scoped Staff User"
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={!form.email.trim() || form.password.length < 8 || createUserMutation.isPending}
              onClick={() => createUserMutation.mutate()}
            >
              Create User
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <Label required>Full Name</Label>
            <Input
              value={form.fullName}
              onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
            />
          </div>
          <div>
            <Label required>Work Email</Label>
            <Input
              type="email"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label required>Password (min 8 chars)</Label>
              <Input
                type="password"
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              />
            </div>
            <div>
              <Label>Quick Cashier PIN (4–8 digits)</Label>
              <Input
                value={form.cashierPin}
                onChange={(e) => setForm((f) => ({ ...f, cashierPin: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <Label required>Role (Filtered to Active Edition)</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={form.roleCode}
              onChange={(e) => setForm((f) => ({ ...f, roleCode: e.target.value }))}
            >
              {(rolesQuery.data?.roles ?? []).map((r) => (
                <option key={r.id} value={r.code}>
                  {r.name} ({r.permissions.length} permissions)
                </option>
              ))}
            </select>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(resetTarget)}
        title={`Reset Password — ${resetTarget?.email ?? ''}`}
        onClose={() => setResetTarget(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setResetTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={resetPwd.length < 8 || adminResetMutation.isPending}
              onClick={() => adminResetMutation.mutate()}
            >
              Reset & Revoke Sessions
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-xs">
          <Label required>New Temporary Password (min 8 chars)</Label>
          <Input
            type="password"
            value={resetPwd}
            onChange={(e) => setResetPwd(e.target.value)}
          />
        </div>
      </Modal>

      <Modal
        open={Boolean(editingRole)}
        title={`Edit Permissions — ${editingRole?.name ?? ''}`}
        onClose={() => setEditingRole(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setEditingRole(null)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={!editingRole || editingRole.permissions.length === 0 || saveRoleMutation.isPending}
              onClick={() => saveRoleMutation.mutate()}
            >
              Save Role Permissions
            </Button>
          </>
        }
      >
        {editingRole ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-80 overflow-auto text-xs">
            {(rolesQuery.data?.availablePermissions ?? []).map((perm) => {
              const checked = editingRole.permissions.includes(perm);
              return (
                <label key={perm} className="flex items-center gap-2 py-0.5">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setEditingRole((prev) =>
                        prev
                          ? {
                              ...prev,
                              permissions: e.target.checked
                                ? [...prev.permissions, perm]
                                : prev.permissions.filter((p) => p !== perm),
                            }
                          : null,
                      )
                    }
                  />
                  <span className="font-mono text-[11px]">{perm}</span>
                </label>
              );
            })}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
