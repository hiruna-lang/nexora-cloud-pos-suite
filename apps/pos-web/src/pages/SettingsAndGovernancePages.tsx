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
import { useSession } from '../context/SessionContext';
import { apiFetch, generateIdempotencyKey } from '../lib/api';
import { DocumentTemplatesCard } from '../components/DocumentTemplates';
import { BranchPayments } from './BranchPayments';
import {
  enqueueLocalOfflineCashTx,
  getOrCreateOfflineDeviceId,
  listLocalOfflineCashQueue,
  removeLocalOfflineQueueEntry,
  updateLocalOfflineQueueEntry,
  type LocalOfflineCashEntry,
} from '../lib/offlineQueue';

type SettingsTab = 'business' | 'branches' | 'modules' | 'policy' | 'custom-fields' | 'exports';

/**
 * Hiruna POS-01, POS-02, POS-04, POS-05, POS-06 & POS-09 Unified Settings & Governance Screen.
 * Extends the existing `/settings` route cleanly with tabbed workflows (zero duplicate routes).
 */
export function SettingsAndGovernancePage(): React.JSX.Element {
  const { session, activeBranch, refreshSession } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [tab, setTab] = React.useState<SettingsTab>('business');
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  // Branch & Terminal Creation Forms (POS-02)
  const [branchModal, setBranchModal] = React.useState(false);
  const [newBranch, setNewBranch] = React.useState({
    code: '',
    name: '',
    address: '',
    phone: '0112345678',
    operatingHours: '08:30 - 21:30',
  });
  const [termForm, setTermForm] = React.useState({ code: '', name: '' });

  // Approval Request Form (POS-05)
  const [approvalForm, setApprovalForm] = React.useState({
    requestType: 'DISCOUNT_OVERRIDE' as const,
    summary: '',
    amountMajor: '1500.00',
  });

  // Custom Field Form (POS-06)
  const [cfForm, setCfForm] = React.useState({
    entityType: 'CUSTOMER' as 'CUSTOMER' | 'PRODUCT' | 'SALE' | 'RESERVATION' | 'APPOINTMENT',
    fieldKey: '',
    label: '',
    fieldType: 'TEXT' as 'TEXT' | 'NUMBER' | 'BOOLEAN' | 'SELECT',
    optionsCsv: '',
    isRequired: false,
    isReportable: false,
  });

  const branchQuery = useQuery({
    queryKey: ['branches-settings'],
    queryFn: () =>
      apiFetch<{
        branches: Array<{
          id: string;
          code: string;
          name: string;
          address: string;
          phone: string;
          operatingHours?: string | null;
          receiptHeader?: string | null;
          receiptFooter?: string | null;
          serviceChargeBps?: number | null;
          terminals: Array<{ id: string; code: string; name: string }>;
        }>;
        settings: {
          businessName: string;
          address: string;
          phone: string;
          taxRegistrationNo?: string | null;
          invoicePrefix: string;
          receiptFooter?: string | null;
          receiptPaperWidth: '58mm' | '80mm';
          defaultLocale: 'en-LK' | 'si-LK' | 'ta-LK';
          defaultServiceChargeBps: number;
          managerApprovalDiscountBps: number;
          allowNegativeStock: boolean;
          loyaltyEarnPerMinor: number;
          ingredientDeductionPolicy: 'ON_SALE' | 'ON_KITCHEN_PREP' | 'MANUAL_ONLY';
        };
      }>('/branches'),
  });

  const effectiveQuery = useQuery({
    queryKey: ['effective-config', activeBranch?.id],
    queryFn: () =>
      apiFetch<{
        schemaVersion: number;
        revision: number;
        policyVersion: number;
        editionName: string;
        environment: string;
        requiresHealthcareBoundary: boolean;
        enabledModules: string[];
        limits: { branchLimit: number; terminalLimit: number; userLimit: number };
        effectiveSettings: {
          businessName: string;
          currencyCode: string;
          timezone: string;
          locale: string;
          serviceChargeBps: number;
          receiptPaperWidth: string;
          allowNegativeStock: boolean;
          loyaltyEarnPerMinor: number;
          offlineCashAllowed: boolean;
        };
        visibleNavPaths: string[];
      }>(`/branches/effective-config?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const policyQuery = useQuery({
    queryKey: ['policy-rules'],
    queryFn: () =>
      apiFetch<{
        current: {
          version: number;
          maxCashierDiscountBps: number;
          maxCreditLimitMinor: number;
          returnWindowDays: number;
          allowNegativeStock: boolean;
          expenseApprovalThresholdMinor: number;
          purchaseApprovalThresholdMinor: number;
          offlineCashEnabled: boolean;
          offlineMaxTxAmountMinor: number;
          offlineMaxPendingCount: number;
        };
        history: Array<{ id: string; version: number; createdAt: string; offlineCashEnabled: boolean }>;
      }>('/branches/policy-rules'),
    enabled: tab === 'policy',
  });

  const approvalsQuery = useQuery({
    queryKey: ['approval-requests', activeBranch?.id],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          requestType: string;
          summary: string;
          amountMinor: number;
          policyVersion: number;
          status: string;
          reviewNotes?: string | null;
          createdAt: string;
        }>
      >(`/branches/approvals?branchId=${activeBranch?.id ?? ''}`),
    enabled: tab === 'policy' && Boolean(activeBranch?.id),
  });

  const customFieldsQuery = useQuery({
    queryKey: ['custom-fields'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          entityType: string;
          fieldKey: string;
          label: string;
          fieldType: string;
          isRequired: boolean;
          isVisible: boolean;
          isReportable: boolean;
        }>
      >('/branches/custom-fields'),
    enabled: tab === 'custom-fields',
  });

  const exportsQuery = useQuery({
    queryKey: ['audit-exports'],
    queryFn: () =>
      apiFetch<
        Array<{ id: string; scope: string; status: string; rowCount: number; createdAt: string }>
      >('/branches/audit-exports'),
    enabled: tab === 'exports',
  });

  const s = branchQuery.data?.settings;
  const currentBranch = branchQuery.data?.branches.find((b) => b.id === activeBranch?.id);

  const [tenantForm, setTenantForm] = React.useState({
    businessName: '',
    taxRegistrationNo: '',
    invoicePrefix: 'INV',
    receiptFooter: '',
    receiptPaperWidth: '80mm' as '58mm' | '80mm',
    defaultLocale: 'en-LK' as 'en-LK' | 'si-LK' | 'ta-LK',
    defaultServiceChargeBps: 1000,
    managerApprovalDiscountBps: 1500,
    loyaltyEarnPerMinor: 10000,
    allowNegativeStock: false,
    ingredientDeductionPolicy: 'ON_SALE' as 'ON_SALE' | 'ON_KITCHEN_PREP' | 'MANUAL_ONLY',
  });

  const [branchForm, setBranchForm] = React.useState({
    operatingHours: '',
    receiptHeader: '',
    receiptFooter: '',
    serviceChargeBps: '',
  });

  const [policyForm, setPolicyForm] = React.useState({
    maxCashierDiscountBps: 1500,
    maxCreditLimitMajor: '50000.00',
    returnWindowDays: 14,
    allowNegativeStock: false,
    expenseThresholdMajor: '25000.00',
    purchaseThresholdMajor: '100000.00',
    offlineCashEnabled: true,
    offlineMaxTxMajor: '25000.00',
    offlineMaxPendingCount: 50,
  });

  React.useEffect(() => {
    if (s) {
      setTenantForm({
        businessName: s.businessName,
        taxRegistrationNo: s.taxRegistrationNo ?? '',
        invoicePrefix: s.invoicePrefix,
        receiptFooter: s.receiptFooter ?? '',
        receiptPaperWidth: s.receiptPaperWidth,
        defaultLocale: s.defaultLocale,
        defaultServiceChargeBps: s.defaultServiceChargeBps,
        managerApprovalDiscountBps: s.managerApprovalDiscountBps,
        loyaltyEarnPerMinor: s.loyaltyEarnPerMinor ?? 10000,
        allowNegativeStock: s.allowNegativeStock,
        ingredientDeductionPolicy: s.ingredientDeductionPolicy,
      });
    }
  }, [s]);

  React.useEffect(() => {
    if (currentBranch) {
      setBranchForm({
        operatingHours: currentBranch.operatingHours ?? '',
        receiptHeader: currentBranch.receiptHeader ?? '',
        receiptFooter: currentBranch.receiptFooter ?? '',
        serviceChargeBps:
          currentBranch.serviceChargeBps !== null && currentBranch.serviceChargeBps !== undefined
            ? String(currentBranch.serviceChargeBps)
            : '',
      });
    }
  }, [currentBranch]);

  React.useEffect(() => {
    const p = policyQuery.data?.current;
    if (p) {
      setPolicyForm({
        maxCashierDiscountBps: p.maxCashierDiscountBps,
        maxCreditLimitMajor: (p.maxCreditLimitMinor / 100).toFixed(2),
        returnWindowDays: p.returnWindowDays,
        allowNegativeStock: p.allowNegativeStock,
        expenseThresholdMajor: (p.expenseApprovalThresholdMinor / 100).toFixed(2),
        purchaseThresholdMajor: (p.purchaseApprovalThresholdMinor / 100).toFixed(2),
        offlineCashEnabled: p.offlineCashEnabled,
        offlineMaxTxMajor: (p.offlineMaxTxAmountMinor / 100).toFixed(2),
        offlineMaxPendingCount: p.offlineMaxPendingCount,
      });
    }
  }, [policyQuery.data]);

  const saveTenantMutation = useMutation({
    mutationFn: () =>
      apiFetch('/branches/tenant-settings', {
        method: 'PATCH',
        body: JSON.stringify({
          ...tenantForm,
          taxRegistrationNo: tenantForm.taxRegistrationNo.trim() || undefined,
          receiptFooter: tenantForm.receiptFooter.trim() || undefined,
        }),
      }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Business settings saved and audited.' });
      await qc.invalidateQueries({ queryKey: ['branches-settings'] });
      await qc.invalidateQueries({ queryKey: ['effective-config'] });
      await refreshSession();
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const saveBranchMutation = useMutation({
    mutationFn: () => {
      if (!activeBranch) throw new Error('No branch selected');
      return apiFetch(`/branches/${activeBranch.id}/config`, {
        method: 'PATCH',
        body: JSON.stringify({
          operatingHours: branchForm.operatingHours.trim() || undefined,
          receiptHeader: branchForm.receiptHeader.trim() || undefined,
          receiptFooter: branchForm.receiptFooter.trim() || undefined,
          serviceChargeBps: branchForm.serviceChargeBps.trim()
            ? Number(branchForm.serviceChargeBps)
            : null,
        }),
      });
    },
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Branch-specific settings updated.' });
      await qc.invalidateQueries({ queryKey: ['branches-settings'] });
      await qc.invalidateQueries({ queryKey: ['effective-config'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const createBranchMutation = useMutation({
    mutationFn: () =>
      apiFetch('/branches', {
        method: 'POST',
        body: JSON.stringify(newBranch),
      }),
    onSuccess: async () => {
      setBranchModal(false);
      setNewBranch({ code: '', name: '', address: '', phone: '0112345678', operatingHours: '08:30 - 21:30' });
      setFeedback({ tone: 'success', text: 'Branch created within purchased entitlement limits.' });
      await qc.invalidateQueries({ queryKey: ['branches-settings'] });
      await refreshSession();
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const createTerminalMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/branches/${activeBranch?.id}/terminals`, {
        method: 'POST',
        body: JSON.stringify(termForm),
      }),
    onSuccess: async () => {
      setTermForm({ code: '', name: '' });
      setFeedback({ tone: 'success', text: 'Register terminal added.' });
      await qc.invalidateQueries({ queryKey: ['branches-settings'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const savePolicyMutation = useMutation({
    mutationFn: () =>
      apiFetch('/branches/policy-rules', {
        method: 'PUT',
        body: JSON.stringify({
          maxCashierDiscountBps: policyForm.maxCashierDiscountBps,
          maxCreditLimitMinor: parseMajorToMinor(policyForm.maxCreditLimitMajor),
          returnWindowDays: policyForm.returnWindowDays,
          allowNegativeStock: policyForm.allowNegativeStock,
          expenseApprovalThresholdMinor: parseMajorToMinor(policyForm.expenseThresholdMajor),
          purchaseApprovalThresholdMinor: parseMajorToMinor(policyForm.purchaseThresholdMajor),
          offlineCashEnabled: policyForm.offlineCashEnabled,
          offlineMaxTxAmountMinor: parseMajorToMinor(policyForm.offlineMaxTxMajor),
          offlineMaxPendingCount: policyForm.offlineMaxPendingCount,
        }),
      }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'New versioned business policy published and audited.' });
      await qc.invalidateQueries({ queryKey: ['policy-rules'] });
      await qc.invalidateQueries({ queryKey: ['effective-config'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const createApprovalMutation = useMutation({
    mutationFn: () =>
      apiFetch('/branches/approvals', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranch?.id,
          requestType: approvalForm.requestType,
          entityType: 'PolicyException',
          summary: approvalForm.summary.trim(),
          amountMinor: parseMajorToMinor(approvalForm.amountMajor),
        }),
      }),
    onSuccess: async () => {
      setApprovalForm((f) => ({ ...f, summary: '' }));
      setFeedback({ tone: 'success', text: 'Approval request queued against current policy version.' });
      await qc.invalidateQueries({ queryKey: ['approval-requests'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const reviewApprovalMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'APPROVED' | 'REJECTED' }) =>
      apiFetch(`/branches/approvals/${id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, reviewNotes: `${decision} by authorised manager` }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['approval-requests'] });
    },
  });

  const saveCustomFieldMutation = useMutation({
    mutationFn: () =>
      apiFetch('/branches/custom-fields', {
        method: 'POST',
        body: JSON.stringify({
          entityType: cfForm.entityType,
          fieldKey: cfForm.fieldKey.trim().toLowerCase(),
          label: cfForm.label.trim(),
          fieldType: cfForm.fieldType,
          options: cfForm.optionsCsv
            .split(',')
            .map((o) => o.trim())
            .filter(Boolean),
          isRequired: cfForm.isRequired,
          isVisible: true,
          isReportable: cfForm.isReportable,
          isActive: true,
        }),
      }),
    onSuccess: async () => {
      setCfForm((f) => ({ ...f, fieldKey: '', label: '', optionsCsv: '' }));
      setFeedback({ tone: 'success', text: 'Validated supplemental custom field saved.' });
      await qc.invalidateQueries({ queryKey: ['custom-fields'] });
      await qc.invalidateQueries({ queryKey: ['effective-config'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Rejected' }),
  });

  const exportMutation = useMutation({
    mutationFn: (scope: 'AUDIT_LOGS' | 'CONFIG_HISTORY' | 'CUSTOMERS_REDACTED' | 'SALES_SUMMARY') =>
      apiFetch<{ exportRequest: { id: string; rowCount: number }; csv: string }>(
        '/branches/audit-exports',
        {
          method: 'POST',
          body: JSON.stringify({ scope }),
        },
      ),
    onSuccess: async (res, scope) => {
      const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nexora-${scope.toLowerCase()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      setFeedback({
        tone: 'success',
        text: `Redacted ${scope} CSV generated (${res.exportRequest.rowCount} rows) and audited.`,
      });
      await qc.invalidateQueries({ queryKey: ['audit-exports'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Export failed' }),
  });

  const eff = effectiveQuery.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-bold text-slate-900">
            Workspace Settings, Entitlements, Business Rules &amp; Custom Fields
          </h1>
          <p className="text-xs text-slate-600">
            POS-01 to POS-06 &amp; POS-09 • Effective config rev{' '}
            <span className="font-mono">v{eff?.revision ?? 1}</span> • Policy{' '}
            <span className="font-mono">v{eff?.policyVersion ?? 1}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['business', 'POS-01 Business'],
              ['branches', 'POS-02 Branches & Registers'],
              ['modules', 'POS-04 Modules & Config'],
              ['policy', 'POS-05 Rules & Approvals'],
              ['custom-fields', 'POS-06 Custom Fields'],
              ['exports', 'POS-09 Audit Exports'],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              size="sm"
              variant={tab === key ? 'primary' : 'outline'}
              onClick={() => {
                setFeedback(null);
                setTab(key);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      {tab === 'business' ? (
        <Card className="max-w-3xl">
          <CardHeader>
            <CardTitle>POS-01 — Business Identity, Locale (EN/SI/TA) &amp; Receipt Settings</CardTitle>
            <Badge tone="info">{session?.tenant.productName}</Badge>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label required>Business Display Name</Label>
                <Input
                  value={tenantForm.businessName}
                  onChange={(e) => setTenantForm((f) => ({ ...f, businessName: e.target.value }))}
                />
              </div>
              <div>
                <Label>Tax / VAT Registration No.</Label>
                <Input
                  value={tenantForm.taxRegistrationNo}
                  onChange={(e) =>
                    setTenantForm((f) => ({ ...f, taxRegistrationNo: e.target.value }))
                  }
                />
              </div>
              <div>
                <Label>Invoice Prefix</Label>
                <Input
                  value={tenantForm.invoicePrefix}
                  onChange={(e) => setTenantForm((f) => ({ ...f, invoicePrefix: e.target.value }))}
                />
              </div>
              <div>
                <Label>Default Language</Label>
                <select
                  className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
                  value={tenantForm.defaultLocale}
                  onChange={(e) =>
                    setTenantForm((f) => ({
                      ...f,
                      defaultLocale: e.target.value as 'en-LK' | 'si-LK' | 'ta-LK',
                    }))
                  }
                >
                  <option value="en-LK">English (Sri Lanka)</option>
                  <option value="si-LK">සිංහල (Sinhala)</option>
                  <option value="ta-LK">தமிழ் (Tamil)</option>
                </select>
              </div>
              <div>
                <Label>Receipt Paper Width</Label>
                <select
                  className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
                  value={tenantForm.receiptPaperWidth}
                  onChange={(e) =>
                    setTenantForm((f) => ({
                      ...f,
                      receiptPaperWidth: e.target.value as '58mm' | '80mm',
                    }))
                  }
                >
                  <option value="80mm">80mm Standard Thermal</option>
                  <option value="58mm">58mm Compact Thermal</option>
                </select>
              </div>
              <div>
                <Label>Loyalty Earn Unit (Minor LKR per 1 Point)</Label>
                <Input
                  type="number"
                  value={tenantForm.loyaltyEarnPerMinor}
                  onChange={(e) =>
                    setTenantForm((f) => ({
                      ...f,
                      loyaltyEarnPerMinor: Number(e.target.value) || 10000,
                    }))
                  }
                />
              </div>
            </div>
            <div>
              <Label>Receipt Footer</Label>
              <Input
                value={tenantForm.receiptFooter}
                onChange={(e) => setTenantForm((f) => ({ ...f, receiptFooter: e.target.value }))}
              />
            </div>
            <Button
              variant="secondary"
              disabled={saveTenantMutation.isPending}
              onClick={() => saveTenantMutation.mutate()}
            >
              Save Business Settings
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {tab === 'business' && activeBranch ? (
        <div className="max-w-3xl space-y-4">
          <BranchPayments key={`${activeBranch.id}-${activeBranch.paymentVersion}`} branch={activeBranch} />
          <DocumentTemplatesCard />
        </div>
      ) : null}

      {tab === 'branches' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-slate-600">
              Purchased Entitlements: Branches{' '}
              <strong className="tabular-nums">
                {branchQuery.data?.branches.length ?? 0} / {eff?.limits.branchLimit ?? 5}
              </strong>{' '}
              • Registers Limit:{' '}
              <strong className="tabular-nums">{eff?.limits.terminalLimit ?? 10}</strong>
            </div>
            <Button size="sm" variant="secondary" onClick={() => setBranchModal(true)}>
              + Add Branch
            </Button>
          </div>

          <DataTable>
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Code</th>
                <th className="px-3 py-2">Branch Name</th>
                <th className="px-3 py-2">Hours</th>
                <th className="px-3 py-2">Assigned Registers</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(branchQuery.data?.branches ?? []).map((b) => (
                <tr key={b.id}>
                  <td className="px-3 py-2 font-mono">{b.code}</td>
                  <td className="px-3 py-2 font-semibold">{b.name}</td>
                  <td className="px-3 py-2">{b.operatingHours ?? '—'}</td>
                  <td className="px-3 py-2 font-mono">
                    {b.terminals.map((t) => `${t.code} (${t.name})`).join(', ') || 'None'}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card>
              <CardHeader>
                <CardTitle>Active Branch Override ({currentBranch?.name})</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div>
                  <Label>Operating Hours</Label>
                  <Input
                    value={branchForm.operatingHours}
                    onChange={(e) =>
                      setBranchForm((f) => ({ ...f, operatingHours: e.target.value }))
                    }
                  />
                </div>
                <div>
                  <Label>Branch Service Charge Override (bps, blank = tenant default)</Label>
                  <Input
                    type="number"
                    value={branchForm.serviceChargeBps}
                    onChange={(e) =>
                      setBranchForm((f) => ({ ...f, serviceChargeBps: e.target.value }))
                    }
                  />
                </div>
                <Button variant="secondary" onClick={() => saveBranchMutation.mutate()}>
                  Save Branch Override
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Add Register Terminal to {currentBranch?.name}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label required>Register Code</Label>
                    <Input
                      placeholder="POS-02"
                      value={termForm.code}
                      onChange={(e) => setTermForm((f) => ({ ...f, code: e.target.value }))}
                    />
                  </div>
                  <div>
                    <Label required>Register Name</Label>
                    <Input
                      placeholder="Counter 2"
                      value={termForm.name}
                      onChange={(e) => setTermForm((f) => ({ ...f, name: e.target.value }))}
                    />
                  </div>
                </div>
                <Button
                  variant="outline"
                  disabled={!termForm.code.trim() || !termForm.name.trim()}
                  onClick={() => createTerminalMutation.mutate()}
                >
                  Register Terminal
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}

      {tab === 'modules' && eff ? (
        <Card>
          <CardHeader>
            <CardTitle>POS-04 — Purchased Modules &amp; Resolved Effective Configuration</CardTitle>
            <Badge tone={eff.requiresHealthcareBoundary ? 'danger' : 'success'}>
              {eff.environment} • Rev v{eff.revision}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <Alert tone="info">
              Entitlements are strictly enforced on the server by NestJS guards. Client-side menu
              overrides are never trusted.
            </Alert>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="rounded border border-slate-200 p-2.5 bg-slate-50">
                <div className="text-slate-500">Branch / Terminal / User Limits</div>
                <div className="font-bold tabular-nums mt-0.5">
                  {eff.limits.branchLimit} / {eff.limits.terminalLimit} / {eff.limits.userLimit}
                </div>
              </div>
              <div className="rounded border border-slate-200 p-2.5 bg-slate-50">
                <div className="text-slate-500">Effective Service Charge</div>
                <div className="font-bold tabular-nums mt-0.5">
                  {(eff.effectiveSettings.serviceChargeBps / 100).toFixed(2)}%
                </div>
              </div>
              <div className="rounded border border-slate-200 p-2.5 bg-slate-50">
                <div className="text-slate-500">Offline Cash Policy</div>
                <div className="font-bold mt-0.5">
                  {eff.effectiveSettings.offlineCashAllowed ? 'RESTRICTED CASH ALLOWED' : 'BLOCKED'}
                </div>
              </div>
              <div className="rounded border border-slate-200 p-2.5 bg-slate-50">
                <div className="text-slate-500">Visible Authorised Routes</div>
                <div className="font-bold tabular-nums mt-0.5">{eff.visibleNavPaths.length}</div>
              </div>
            </div>
            <div>
              <div className="font-semibold text-slate-700 mb-1">
                Active Entitlement Modules ({eff.enabledModules.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {eff.enabledModules.map((m) => (
                  <Badge key={m} tone="neutral">
                    {m}
                  </Badge>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {tab === 'policy' ? (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>POS-05 — Versioned Business Rules (Active v{policyQuery.data?.current.version ?? 1})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <Label>Max Cashier Discount Without Approval (bps)</Label>
                  <Input
                    type="number"
                    value={policyForm.maxCashierDiscountBps}
                    onChange={(e) =>
                      setPolicyForm((f) => ({
                        ...f,
                        maxCashierDiscountBps: Number(e.target.value) || 0,
                      }))
                    }
                  />
                </div>
                <div>
                  <Label>Default Customer Credit Limit ({currency})</Label>
                  <Input
                    value={policyForm.maxCreditLimitMajor}
                    onChange={(e) =>
                      setPolicyForm((f) => ({ ...f, maxCreditLimitMajor: e.target.value }))
                    }
                  />
                </div>
                <div>
                  <Label>Return Eligibility Window (Days)</Label>
                  <Input
                    type="number"
                    value={policyForm.returnWindowDays}
                    onChange={(e) =>
                      setPolicyForm((f) => ({ ...f, returnWindowDays: Number(e.target.value) || 0 }))
                    }
                  />
                </div>
                <div>
                  <Label>Expense Approval Threshold ({currency})</Label>
                  <Input
                    value={policyForm.expenseThresholdMajor}
                    onChange={(e) =>
                      setPolicyForm((f) => ({ ...f, expenseThresholdMajor: e.target.value }))
                    }
                  />
                </div>
                <div>
                  <Label>Purchase Order Approval Threshold ({currency})</Label>
                  <Input
                    value={policyForm.purchaseThresholdMajor}
                    onChange={(e) =>
                      setPolicyForm((f) => ({ ...f, purchaseThresholdMajor: e.target.value }))
                    }
                  />
                </div>
                <div>
                  <Label>Offline Emergency Cash Ceiling ({currency})</Label>
                  <Input
                    value={policyForm.offlineMaxTxMajor}
                    onChange={(e) =>
                      setPolicyForm((f) => ({ ...f, offlineMaxTxMajor: e.target.value }))
                    }
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-4 pt-1">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={policyForm.allowNegativeStock}
                    onChange={(e) =>
                      setPolicyForm((f) => ({ ...f, allowNegativeStock: e.target.checked }))
                    }
                  />
                  Allow Negative Stock (Non-Healthcare Only)
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={policyForm.offlineCashEnabled}
                    onChange={(e) =>
                      setPolicyForm((f) => ({ ...f, offlineCashEnabled: e.target.checked }))
                    }
                  />
                  Enable Restricted Emergency Offline Cash Queue
                </label>
              </div>
              <Button variant="secondary" onClick={() => savePolicyMutation.mutate()}>
                Publish New Policy Version
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Pending Business Approvals Queue</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                <select
                  className="h-9 rounded border border-slate-300 bg-white px-2 text-xs"
                  value={approvalForm.requestType}
                  onChange={(e) =>
                    setApprovalForm((f) => ({ ...f, requestType: e.target.value as never }))
                  }
                >
                  <option value="DISCOUNT_OVERRIDE">DISCOUNT_OVERRIDE</option>
                  <option value="CREDIT_LIMIT">CREDIT_LIMIT</option>
                  <option value="RETURN_WINDOW">RETURN_WINDOW</option>
                  <option value="EXPENSE">EXPENSE</option>
                  <option value="PURCHASE_ORDER">PURCHASE_ORDER</option>
                </select>
                <Input
                  placeholder="Approval summary / justification..."
                  value={approvalForm.summary}
                  onChange={(e) => setApprovalForm((f) => ({ ...f, summary: e.target.value }))}
                />
                <Input
                  placeholder="Amount (LKR)"
                  value={approvalForm.amountMajor}
                  onChange={(e) => setApprovalForm((f) => ({ ...f, amountMajor: e.target.value }))}
                />
                <Button
                  variant="outline"
                  disabled={approvalForm.summary.trim().length < 4}
                  onClick={() => createApprovalMutation.mutate()}
                >
                  Submit Approval Request
                </Button>
              </div>
              <DataTable>
                <thead className="bg-slate-50 border-b text-xs text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Summary</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                    <th className="px-3 py-2">Policy Rev</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Decision</th>
                  </tr>
                </thead>
                <tbody className="divide-y text-xs">
                  {(approvalsQuery.data ?? []).map((a) => (
                    <tr key={a.id}>
                      <td className="px-3 py-2 font-mono">{a.requestType}</td>
                      <td className="px-3 py-2">{a.summary}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatCurrencyMinor(a.amountMinor, currency)}
                      </td>
                      <td className="px-3 py-2 font-mono">v{a.policyVersion}</td>
                      <td className="px-3 py-2">
                        <Badge
                          tone={
                            a.status === 'APPROVED'
                              ? 'success'
                              : a.status === 'REJECTED'
                                ? 'danger'
                                : 'warning'
                          }
                        >
                          {a.status}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-right space-x-1">
                        {a.status === 'PENDING' ? (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                reviewApprovalMutation.mutate({ id: a.id, decision: 'APPROVED' })
                              }
                            >
                              Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                reviewApprovalMutation.mutate({ id: a.id, decision: 'REJECTED' })
                              }
                            >
                              Reject
                            </Button>
                          </>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === 'custom-fields' ? (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>POS-06 — Validated Supplemental Custom Fields</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <Alert tone="info">
                Custom fields store validated supplemental attributes only. Reserved financial,
                security, and clinical field keys are strictly rejected.
              </Alert>
              <div className="grid grid-cols-1 md:grid-cols-5 gap-2">
                <select
                  className="h-9 rounded border border-slate-300 bg-white px-2 text-xs"
                  value={cfForm.entityType}
                  onChange={(e) =>
                    setCfForm((f) => ({ ...f, entityType: e.target.value as never }))
                  }
                >
                  <option value="CUSTOMER">CUSTOMER</option>
                  <option value="PRODUCT">PRODUCT</option>
                  <option value="SALE">SALE</option>
                  <option value="RESERVATION">RESERVATION</option>
                  <option value="APPOINTMENT">APPOINTMENT</option>
                </select>
                <Input
                  placeholder="field_key (snake_case)"
                  value={cfForm.fieldKey}
                  onChange={(e) => setCfForm((f) => ({ ...f, fieldKey: e.target.value }))}
                />
                <Input
                  placeholder="Display Label"
                  value={cfForm.label}
                  onChange={(e) => setCfForm((f) => ({ ...f, label: e.target.value }))}
                />
                <select
                  className="h-9 rounded border border-slate-300 bg-white px-2 text-xs"
                  value={cfForm.fieldType}
                  onChange={(e) =>
                    setCfForm((f) => ({ ...f, fieldType: e.target.value as never }))
                  }
                >
                  <option value="TEXT">TEXT</option>
                  <option value="NUMBER">NUMBER</option>
                  <option value="BOOLEAN">BOOLEAN</option>
                  <option value="SELECT">SELECT</option>
                </select>
                <Button
                  variant="secondary"
                  disabled={!cfForm.fieldKey.trim() || !cfForm.label.trim()}
                  onClick={() => saveCustomFieldMutation.mutate()}
                >
                  Add Field
                </Button>
              </div>
              {cfForm.fieldType === 'SELECT' ? (
                <Input
                  placeholder="Dropdown options (comma-separated, e.g. VIP, Regular, Corporate)"
                  value={cfForm.optionsCsv}
                  onChange={(e) => setCfForm((f) => ({ ...f, optionsCsv: e.target.value }))}
                />
              ) : null}
              <DataTable>
                <thead className="bg-slate-50 border-b text-xs text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Entity</th>
                    <th className="px-3 py-2">Key</th>
                    <th className="px-3 py-2">Label</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Flags</th>
                  </tr>
                </thead>
                <tbody className="divide-y text-xs">
                  {(customFieldsQuery.data ?? []).map((cf) => (
                    <tr key={cf.id}>
                      <td className="px-3 py-2 font-mono">{cf.entityType}</td>
                      <td className="px-3 py-2 font-mono font-semibold">{cf.fieldKey}</td>
                      <td className="px-3 py-2">{cf.label}</td>
                      <td className="px-3 py-2">{cf.fieldType}</td>
                      <td className="px-3 py-2">
                        {cf.isRequired ? 'Required' : 'Optional'} •{' '}
                        {cf.isReportable ? 'Reportable' : 'Display Only'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === 'exports' ? (
        <Card>
          <CardHeader>
            <CardTitle>POS-09 — Scoped Business Audit &amp; Redacted Data Exports</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => exportMutation.mutate('AUDIT_LOGS')}>
                Export Audit Logs CSV
              </Button>
              <Button variant="outline" onClick={() => exportMutation.mutate('CONFIG_HISTORY')}>
                Export Policy History CSV
              </Button>
              <Button variant="outline" onClick={() => exportMutation.mutate('CUSTOMERS_REDACTED')}>
                Export Masked Customers CSV
              </Button>
              <Button variant="outline" onClick={() => exportMutation.mutate('SALES_SUMMARY')}>
                Export Sales Summary CSV
              </Button>
            </div>
            <DataTable>
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Export Scope</th>
                  <th className="px-3 py-2 text-right">Rows</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Generated At</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(exportsQuery.data ?? []).map((ex) => (
                  <tr key={ex.id}>
                    <td className="px-3 py-2 font-mono">{ex.scope}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{ex.rowCount}</td>
                    <td className="px-3 py-2">
                      <Badge tone="success">{ex.status}</Badge>
                    </td>
                    <td className="px-3 py-2 tabular-nums">
                      {formatSriLankaDateTime(ex.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>
      ) : null}

      <Modal
        open={branchModal}
        title="Add Branch Location (Entitlement-Enforced)"
        onClose={() => setBranchModal(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setBranchModal(false)}>
              Cancel
            </Button>
            <Button variant="secondary" onClick={() => createBranchMutation.mutate()}>
              Create Branch
            </Button>
          </>
        }
      >
        <div className="space-y-2.5 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label required>Branch Code</Label>
              <Input
                placeholder="BR-KANDY"
                value={newBranch.code}
                onChange={(e) => setNewBranch((f) => ({ ...f, code: e.target.value }))}
              />
            </div>
            <div>
              <Label required>Branch Name</Label>
              <Input
                placeholder="Kandy City Outlet"
                value={newBranch.name}
                onChange={(e) => setNewBranch((f) => ({ ...f, name: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <Label required>Address</Label>
            <Input
              value={newBranch.address}
              onChange={(e) => setNewBranch((f) => ({ ...f, address: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label required>Phone</Label>
              <Input
                value={newBranch.phone}
                onChange={(e) => setNewBranch((f) => ({ ...f, phone: e.target.value }))}
              />
            </div>
            <div>
              <Label>Operating Hours</Label>
              <Input
                value={newBranch.operatingHours}
                onChange={(e) => setNewBranch((f) => ({ ...f, operatingHours: e.target.value }))}
              />
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/**
 * Hiruna POS-08 — Restricted Emergency Offline Cash Sync Centre.
 * Uses real browser IndexedDB outbox with replay protection, conflict reconciliation,
 * cash-only enforcement, and hard blocks for Healthcare editions.
 */
export function OfflineSyncCentrePage(): React.JSX.Element {
  const { session, activeBranch, activeWarehouseId, activeTerminalId } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const deviceId = React.useMemo(() => getOrCreateOfflineDeviceId(), []);
  const [localQueue, setLocalQueue] = React.useState<LocalOfflineCashEntry[]>([]);
  const [variantId, setVariantId] = React.useState('');
  const [qty, setQty] = React.useState('1');
  const [notes, setNotes] = React.useState('Emergency offline cash sale');
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger' | 'info'; text: string } | null>(
    null,
  );

  const loadLocal = React.useCallback(async () => {
    try {
      const items = await listLocalOfflineCashQueue();
      setLocalQueue(items);
    } catch {
      setLocalQueue([]);
    }
  }, []);

  React.useEffect(() => {
    void loadLocal();
  }, [loadLocal]);

  const policyQuery = useQuery({
    queryKey: ['offline-sync-policy'],
    queryFn: () =>
      apiFetch<{
        allowed: boolean;
        code: string;
        reason: string;
        eligiblePaymentMethods: string[];
        maxTxAmountMinor: number;
        maxPendingCount: number;
      }>('/offline-sync/policy'),
  });

  const recordsQuery = useQuery({
    queryKey: ['offline-sync-records', activeBranch?.id],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          clientQueueId: string;
          deviceId: string;
          totalMinor: number;
          status: string;
          syncedSaleId?: string | null;
          conflictReason?: string | null;
          recordedOfflineAt: string;
          syncedAt?: string | null;
        }>
      >(`/offline-sync/records?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const shiftQuery = useQuery({
    queryKey: ['offline-active-shift', activeTerminalId],
    queryFn: () =>
      apiFetch<{ id: string; status: string } | null>(
        `/shifts/active?terminalId=${activeTerminalId ?? ''}`,
      ),
    enabled: Boolean(activeTerminalId),
  });

  const productsQuery = useQuery({
    queryKey: ['offline-variants'],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          variants: Array<{ id: string; sku: string; name: string; sellingPriceMinor: number }>;
        }>;
      }>('/products?pageSize=50'),
  });

  const variants = (productsQuery.data?.items ?? []).flatMap((p) => p.variants);

  async function handleQueueOfflineCash(): Promise<void> {
    if (!policyQuery.data?.allowed) {
      setFeedback({ tone: 'danger', text: policyQuery.data?.reason ?? 'Offline queue disabled.' });
      return;
    }
    const v = variants.find((x) => x.id === variantId) ?? variants[0];
    if (!v || !activeBranch || !activeWarehouseId || !activeTerminalId || !shiftQuery.data?.id) {
      setFeedback({
        tone: 'danger',
        text: 'Select a product and ensure an open register shift exists before queueing an offline cash sale.',
      });
      return;
    }
    const entry: LocalOfflineCashEntry = {
      clientQueueId: `off-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      idempotencyKey: generateIdempotencyKey('off-cash'),
      deviceId,
      branchId: activeBranch.id,
      warehouseId: activeWarehouseId,
      terminalId: activeTerminalId,
      registerShiftId: shiftQuery.data.id,
      recordedOfflineAt: new Date().toISOString(),
      paymentMethod: 'CASH',
      tenderedMinor: Math.round(v.sellingPriceMinor * Math.max(1, Number(qty) || 1)),
      notes: notes.trim() || undefined,
      lines: [
        {
          variantId: v.id,
          variantName: v.name,
          quantityDecimal: qty.trim() || '1',
          unitPriceMinor: v.sellingPriceMinor,
        },
      ],
      localStatus: 'PENDING',
    };
    await enqueueLocalOfflineCashTx(entry);
    await loadLocal();
    setFeedback({
      tone: 'info',
      text: `Queued ${entry.clientQueueId} into browser IndexedDB outbox (CASH only). Click Replay to synchronize.`,
    });
  }

  const replayMutation = useMutation({
    mutationFn: async () => {
      const pending = localQueue.filter((q) => q.localStatus !== 'SYNCED');
      if (pending.length === 0) throw new Error('No pending offline transactions in IndexedDB.');
      return apiFetch<{
        results: Array<{
          clientQueueId: string;
          status: 'SYNCED' | 'CONFLICT' | 'REJECTED';
          replayed: boolean;
          reason?: string;
        }>;
      }>('/offline-sync/replay', {
        method: 'POST',
        body: JSON.stringify({
          deviceId,
          transactions: pending.map((p) => ({
            clientQueueId: p.clientQueueId,
            idempotencyKey: p.idempotencyKey,
            branchId: p.branchId,
            warehouseId: p.warehouseId,
            terminalId: p.terminalId,
            registerShiftId: p.registerShiftId,
            recordedOfflineAt: p.recordedOfflineAt,
            paymentMethod: p.paymentMethod,
            tenderedMinor: p.tenderedMinor,
            notes: p.notes,
            lines: p.lines.map((l) => ({
              variantId: l.variantId,
              quantityDecimal: l.quantityDecimal,
            })),
          })),
        }),
      });
    },
    onSuccess: async (res) => {
      for (const r of res.results) {
        await updateLocalOfflineQueueEntry(r.clientQueueId, {
          localStatus: r.status,
          lastError: r.reason,
        });
      }
      await loadLocal();
      await qc.invalidateQueries({ queryKey: ['offline-sync-records'] });
      const syncedCount = res.results.filter((r) => r.status === 'SYNCED').length;
      const conflictCount = res.results.filter((r) => r.status !== 'SYNCED').length;
      setFeedback({
        tone: conflictCount > 0 ? 'danger' : 'success',
        text: `Replay complete: ${syncedCount} synced, ${conflictCount} conflict/rejected.`,
      });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Replay failed' }),
  });

  const discardMutation = useMutation({
    mutationFn: (recordId: string) =>
      apiFetch(`/offline-sync/records/${recordId}/discard`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Manager reconciled and discarded offline conflict' }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['offline-sync-records'] });
    },
  });

  const policy = policyQuery.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-bold text-slate-900">
            POS-08 — Restricted Emergency Offline Cash Sync Centre
          </h1>
          <p className="text-xs text-slate-600">
            Device ID: <span className="font-mono">{deviceId}</span> • IndexedDB Outbox with
            idempotent server replay and bounded stock conflict reconciliation.
          </p>
        </div>
        <Button
          variant="secondary"
          disabled={!policy?.allowed || replayMutation.isPending}
          onClick={() => replayMutation.mutate()}
        >
          Replay Pending Queue ({localQueue.filter((q) => q.localStatus !== 'SYNCED').length})
        </Button>
      </div>

      {policy && !policy.allowed ? (
        <Alert tone="danger" title={policy.code}>
          {policy.reason}
        </Alert>
      ) : (
        <Alert tone="info">
          Policy: <strong>CASH ONLY</strong> • Max per transaction:{' '}
          <strong>{formatCurrencyMinor(policy?.maxTxAmountMinor ?? 2_500_000, currency)}</strong> •
          Online Card / LankaQR and Healthcare PHI are strictly blocked offline.
        </Alert>
      )}

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      {policy?.allowed ? (
        <Card>
          <CardHeader>
            <CardTitle>Queue Eligible Emergency Cash Transaction (Local IndexedDB)</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-4 gap-2 text-xs">
            <select
              className="h-9 rounded border border-slate-300 bg-white px-2 text-xs"
              value={variantId}
              onChange={(e) => setVariantId(e.target.value)}
            >
              <option value="">Select item...</option>
              {variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({formatCurrencyMinor(v.sellingPriceMinor, currency)})
                </option>
              ))}
            </select>
            <Input
              placeholder="Quantity"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
            <Input
              placeholder="Offline cash receipt note"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            <Button variant="primary" onClick={() => void handleQueueOfflineCash()}>
              Save to IndexedDB Outbox
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Browser IndexedDB Outbox ({localQueue.length})</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Queue ID</th>
                  <th className="px-3 py-2 text-right">Cash Tendered</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Local</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {localQueue.map((item) => (
                  <tr key={item.clientQueueId}>
                    <td className="px-3 py-2 font-mono">{item.clientQueueId}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(item.tenderedMinor, currency)}
                    </td>
                    <td className="px-3 py-2">
                      <Badge
                        tone={
                          item.localStatus === 'SYNCED'
                            ? 'success'
                            : item.localStatus === 'PENDING'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {item.localStatus}
                      </Badge>
                      {item.lastError ? (
                        <div className="text-[11px] text-red-700 mt-0.5">{item.lastError}</div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          await removeLocalOfflineQueueEntry(item.clientQueueId);
                          await loadLocal();
                        }}
                      >
                        Clear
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
            <CardTitle>Server Sync &amp; Conflict Ledger ({recordsQuery.data?.length ?? 0})</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Queue ID</th>
                  <th className="px-3 py-2 text-right">Total</th>
                  <th className="px-3 py-2">Status / Reason</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(recordsQuery.data ?? []).map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-mono">{r.clientQueueId}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(r.totalMinor, currency)}
                    </td>
                    <td className="px-3 py-2">
                      <Badge
                        tone={
                          r.status === 'SYNCED'
                            ? 'success'
                            : r.status === 'DISCARDED'
                              ? 'neutral'
                              : 'danger'
                        }
                      >
                        {r.status}
                      </Badge>
                      {r.conflictReason ? (
                        <div className="text-[11px] text-slate-600 mt-0.5">{r.conflictReason}</div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {r.status === 'CONFLICT' || r.status === 'REJECTED' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => discardMutation.mutate(r.id)}
                        >
                          Discard
                        </Button>
                      ) : null}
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
