import * as React from 'react';
import { PRODUCT_REGISTRY } from '@nexora/configuration';
import type { ProductEditionCode } from '@nexora/types';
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
import {
  Archive,
  Award,
  BarChart3,
  BookOpen,
  Boxes,
  CalendarClock,
  Car,
  ChefHat,
  ClipboardCheck,
  Clock,
  Coffee,
  Croissant,
  FileText,
  Monitor,
  Package,
  Percent,
  Pill,
  Printer,
  Receipt,
  RotateCcw,
  Scale,
  Scissors,
  Shirt,
  ShoppingBasket,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Stethoscope,
  Store,
  Tag,
  Truck,
  UserCheck,
  Users,
  UtensilsCrossed,
  Wrench,
} from 'lucide-react';
import { adminFetch } from '../lib/adminApi';

const MODULE_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  'core.pos': ShoppingCart,
  'core.catalogue': Tag,
  'core.inventory': Package,
  'core.purchasing': Truck,
  'core.customers': Users,
  'core.shifts': Clock,
  'core.returns': RotateCcw,
  'core.expenses': Receipt,
  'core.reports': BarChart3,
  'core.printing': Printer,
  'restaurant.tables': UtensilsCrossed,
  'restaurant.kot': ChefHat,
  'restaurant.kds': Monitor,
  'restaurant.recipes': BookOpen,
  'bakery.production': Croissant,
  'bakery.custom_orders': Croissant,
  'cafe.counter_queue': Coffee,
  'salon.appointments': Scissors,
  'salon.commissions': Award,
  'retail.promotions': Percent,
  'fashion.variants': Shirt,
  'supermarket.weighted_barcodes': Scale,
  'supermarket.fefo': CalendarClock,
  'hardware.quotations': FileText,
  'wholesale.orders': Boxes,
  'mobile.imei': Smartphone,
  'mobile.repairs': Wrench,
  'auto_parts.fitment': Car,
  'bookshop.isbn': BookOpen,
  'bookshop.consignment': Archive,
  'cosmetics.testers': Sparkles,
  'pharmacy.batches': Pill,
  'pharmacy.prescriptions': ClipboardCheck,
  'clinic.patients': UserCheck,
  'clinic.encounters': Stethoscope,
  'clinic.dispensary': Pill,
};

const EDITION_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  UtensilsCrossed,
  Store,
  Shirt,
  ShoppingBasket,
  Wrench,
  Smartphone,
  Boxes,
  Croissant,
  Coffee,
  Scissors,
  Pill,
  Car,
  BookOpen,
  Sparkles,
  Stethoscope,
};

const MODULE_CATEGORY_META: Array<{
  key: string;
  title: string;
  subtitle: string;
  tone: 'neutral' | 'info' | 'success' | 'danger';
}> = [
  {
    key: 'CORE',
    title: 'Core POS & Shared Business Modules',
    subtitle: 'Billing terminal, catalogue, bill printing, returns, inventory, purchasing, customers, expenses & reports',
    tone: 'info',
  },
  {
    key: 'HOSPITALITY',
    title: 'Hospitality & Food Service Modules',
    subtitle: 'Restaurant floor plan, KOT/KDS, recipes, bakery production batches, custom cakes & café queue',
    tone: 'neutral',
  },
  {
    key: 'RETAIL_TRADE',
    title: 'Retail, Trade & Specialised Industry Modules',
    subtitle: 'Promotions, fashion variants, supermarket scales/FEFO, B2B trade, IMEI/repairs, auto fitment, books & cosmetics',
    tone: 'success',
  },
  {
    key: 'SERVICE',
    title: 'Service Business Modules',
    subtitle: 'Salon appointments, resources, staff commissions & tips',
    tone: 'neutral',
  },
  {
    key: 'HEALTHCARE',
    title: 'Healthcare Modules (Dedicated Boundary Required)',
    subtitle: 'Pharmacy FEFO/prescriptions & clinic patients/encounters/dispensary — isolated from commercial production',
    tone: 'danger',
  },
];

interface ModuleMeta {
  code: string;
  label: string;
  category: string;
  dependsOn: string[];
  incompatibleWith: string[];
  requiresHealthcareBoundary: boolean;
}

/**
 * SA-04 (Edition & Module Compatibility Registry) + SA-06 (Readiness & Activation Gates)
 */
export function ModuleRegistryAndReadinessSection(): React.JSX.Element {
  const [selectedEdition, setSelectedEdition] = React.useState('restaurant');
  const [selectedEnv, setSelectedEnv] = React.useState<'PRODUCTION' | 'DEMO' | 'HEALTHCARE'>('PRODUCTION');
  const [testModules, setTestModules] = React.useState<string[]>([
    'core.pos',
    'core.catalogue',
    'restaurant.tables',
    'restaurant.kot',
  ]);
  const [validationResult, setValidationResult] = React.useState<{
    valid: boolean;
    errors: string[];
    warnings: string[];
  } | null>(null);

  const registryQuery = useQuery({
    queryKey: ['cp-module-registry'],
    queryFn: () =>
      adminFetch<{
        modules: ModuleMeta[];
        editions: Array<{
          code: string;
          name: string;
          readinessStatus: string;
          demoPublished: boolean;
          requiresHealthcareBoundary: boolean;
          defaultModules: string[];
        }>;
      }>('/control-plane/module-registry'),
  });

  const readinessQuery = useQuery({
    queryKey: ['cp-readiness-gate'],
    queryFn: () =>
      adminFetch<{
        infrastructureGate: {
          healthyServers: number;
          totalServers: number;
          restoreDrillsVerified: number;
        };
        editions: Array<{
          id: string;
          code: string;
          name: string;
          readinessStatus: string;
          demoPublished: boolean;
          requiresHealthcareBoundary: boolean;
          eligibleForPublicDemo: boolean;
          blockReasons: string[];
        }>;
      }>('/control-plane/readiness-gate'),
  });

  const validateMutation = useMutation({
    mutationFn: () =>
      adminFetch<{ valid: boolean; errors: string[]; warnings: string[] }>(
        '/control-plane/module-registry/validate',
        {
          method: 'POST',
          body: JSON.stringify({
            editionCode: selectedEdition,
            environment: selectedEnv,
            modules: testModules,
          }),
        },
      ),
    onSuccess: (data) => setValidationResult(data),
  });

  function toggleModule(code: string) {
    setValidationResult(null);
    setTestModules((prev) =>
      prev.includes(code) ? prev.filter((m) => m !== code) : [...prev, code],
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>SA-04 — Module Compatibility &amp; Hybrid Dependency Validator</CardTitle>
          <Badge tone="info">Deny-by-Default Registry</Badge>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
            <div>
              <Label>Edition</Label>
              <select
                className="h-9 w-full rounded border border-slate-300 bg-white px-2 text-xs"
                value={selectedEdition}
                onChange={(e) => {
                  const next = e.target.value;
                  setSelectedEdition(next);
                  setValidationResult(null);
                }}
              >
                {(registryQuery.data?.editions ?? []).map((ed) => (
                  <option key={ed.code} value={ed.code}>
                    {ed.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>Target Environment</Label>
              <select
                className="h-9 w-full rounded border border-slate-300 bg-white px-2 text-xs"
                value={selectedEnv}
                onChange={(e) => {
                  setSelectedEnv(e.target.value as 'PRODUCTION' | 'DEMO' | 'HEALTHCARE');
                  setValidationResult(null);
                }}
              >
                <option value="PRODUCTION">PRODUCTION (Commercial)</option>
                <option value="DEMO">DEMO (Fictional Sandbox)</option>
                <option value="HEALTHCARE">HEALTHCARE (Dedicated Boundary)</option>
              </select>
            </div>
            <div className="flex items-end">
              <Button
                variant="outline"
                className="w-full"
                onClick={() => {
                  const ed = (registryQuery.data?.editions ?? []).find(
                    (item) => item.code === selectedEdition,
                  );
                  if (ed) {
                    setTestModules(ed.defaultModules);
                    setValidationResult(null);
                  }
                }}
              >
                Load Edition Defaults ({testModules.length} selected)
              </Button>
            </div>
            <div className="flex items-end">
              <Button
                variant="secondary"
                className="w-full"
                disabled={validateMutation.isPending}
                onClick={() => validateMutation.mutate()}
              >
                Validate Module Combination
              </Button>
            </div>
          </div>

          <div className="space-y-3">
            {MODULE_CATEGORY_META.map((cat) => {
              const items = (registryQuery.data?.modules ?? []).filter(
                (m) => m.category === cat.key,
              );
              if (items.length === 0) return null;
              const selectedInCat = items.filter((m) => testModules.includes(m.code)).length;
              return (
                <div
                  key={cat.key}
                  className="rounded border border-slate-200 bg-slate-50/70 p-2.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <div>
                      <div className="text-xs font-bold text-slate-900">{cat.title}</div>
                      <div className="text-[11px] text-slate-500">{cat.subtitle}</div>
                    </div>
                    <Badge tone={cat.tone}>
                      {selectedInCat} / {items.length} selected
                    </Badge>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-1.5">
                    {items.map((mod) => {
                      const active = testModules.includes(mod.code);
                      const Icon = MODULE_ICONS[mod.code] ?? Package;
                      return (
                        <button
                          key={mod.code}
                          type="button"
                          onClick={() => toggleModule(mod.code)}
                          className={`flex items-start gap-2 rounded border p-2 text-left ${
                            active
                              ? mod.requiresHealthcareBoundary
                                ? 'bg-red-900 text-white border-red-900'
                                : 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-800 border-slate-200 hover:border-slate-400'
                          }`}
                        >
                          <span
                            className={`h-7 w-7 rounded shrink-0 flex items-center justify-center ${
                              active
                                ? 'bg-white/15 text-white'
                                : mod.requiresHealthcareBoundary
                                  ? 'bg-red-100 text-red-800'
                                  : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            <Icon className="h-4 w-4" />
                          </span>
                          <span className="min-w-0 flex-1 block">
                            <span className="block text-xs font-semibold leading-tight truncate">
                              {mod.label.replace(/\s*\[Healthcare\]/i, '')}
                            </span>
                            <span
                              className={`block text-[10px] font-mono truncate mt-0.5 ${
                                active ? 'text-slate-300' : 'text-slate-500'
                              }`}
                            >
                              {mod.code}
                              {mod.requiresHealthcareBoundary ? ' • HC' : ''}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {validationResult ? (
            validationResult.valid ? (
              <Alert tone="success">
                Combination valid.
                {validationResult.warnings.length > 0
                  ? ` Warning: ${validationResult.warnings.join(' ')}`
                  : ''}
              </Alert>
            ) : (
              <Alert tone="danger">
                Rejected: {validationResult.errors.join(' | ')}
              </Alert>
            )
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>SA-06 — Readiness, Publication &amp; Healthcare Activation Gates</CardTitle>
          <Badge tone="neutral">
            Servers: {readinessQuery.data?.infrastructureGate.healthyServers ?? 0}/
            {readinessQuery.data?.infrastructureGate.totalServers ?? 0} • Restore Drills:{' '}
            {readinessQuery.data?.infrastructureGate.restoreDrillsVerified ?? 0}
          </Badge>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Edition</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Public Demo Gate</th>
                <th className="px-3 py-2">Active Blockers</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(readinessQuery.data?.editions ?? []).map((ed) => {
                const iconKey = PRODUCT_REGISTRY[ed.code as ProductEditionCode]?.icon;
                const EdIcon = (iconKey ? EDITION_ICONS[iconKey] : undefined) ?? Store;
                return (
                <tr key={ed.id}>
                  <td className="px-3 py-2 font-medium">
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-6 w-6 rounded shrink-0 flex items-center justify-center text-white ${
                          ed.requiresHealthcareBoundary ? 'bg-red-900' : 'bg-slate-900'
                        }`}
                      >
                        <EdIcon className="h-3.5 w-3.5" />
                      </span>
                      <span>{ed.name}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={ed.requiresHealthcareBoundary ? 'danger' : 'info'}>
                      {ed.readinessStatus}
                    </Badge>
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={ed.eligibleForPublicDemo ? 'success' : 'warning'}>
                      {ed.eligibleForPublicDemo ? 'ELIGIBLE' : 'BLOCKED'}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 text-slate-600">
                    {ed.blockReasons.length > 0 ? ed.blockReasons.join('; ') : 'Eligible'}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * SA-02 (Validated Lifecycle Transitions) + SA-05 (Client Config Revisions: Preview, Publish & Rollback)
 */
export function ClientConfigManagerModal(props: {
  clientId: string | null;
  clientName: string;
  onClose: () => void;
  onFeedback: (f: { tone: 'success' | 'danger'; text: string }) => void;
}): React.JSX.Element {
  const qc = useQueryClient();
  const [modules, setModules] = React.useState<string[]>([]);
  const [branchLimit, setBranchLimit] = React.useState(1);
  const [terminalLimit, setTerminalLimit] = React.useState(2);
  const [userLimit, setUserLimit] = React.useState(10);
  const [changeSummary, setChangeSummary] = React.useState('');
  const [lifecycleReason, setLifecycleReason] = React.useState('');
  const [previewInfo, setPreviewInfo] = React.useState<{
    valid: boolean;
    errors: string[];
    visibleNavPaths: string[];
  } | null>(null);

  const configQuery = useQuery({
    queryKey: ['cp-client-config', props.clientId],
    queryFn: () =>
      adminFetch<{
        client: {
          id: string;
          status: string;
          environment: string;
          onboardingStep: number;
          activeConfigRevision: number;
          enabledModules: string[];
          branchLimit: number;
          terminalLimit: number;
          userLimit: number;
        };
        effectiveConfig: { visibleNavPaths: string[] };
        revisions: Array<{
          id: string;
          revision: number;
          status: string;
          changeSummary: string;
          enabledModules: string[];
          createdAt: string;
        }>;
      }>(`/control-plane/clients/${props.clientId}/config`),
    enabled: Boolean(props.clientId),
  });

  const registryQuery = useQuery({
    queryKey: ['cp-module-registry'],
    queryFn: () => adminFetch<{ modules: ModuleMeta[] }>('/control-plane/module-registry'),
    enabled: Boolean(props.clientId),
  });

  React.useEffect(() => {
    const c = configQuery.data?.client;
    if (c) {
      setModules(c.enabledModules);
      setBranchLimit(c.branchLimit);
      setTerminalLimit(c.terminalLimit);
      setUserLimit(c.userLimit);
      setPreviewInfo(null);
    }
  }, [configQuery.data]);

  const previewMutation = useMutation({
    mutationFn: () =>
      adminFetch<{
        validation: { valid: boolean; errors: string[] };
        preview: { visibleNavPaths: string[] };
      }>(`/control-plane/clients/${props.clientId}/config/preview`, {
        method: 'POST',
        body: JSON.stringify({
          enabledModules: modules,
          branchLimit,
          terminalLimit,
          userLimit,
          changeSummary: changeSummary.trim() || 'Preview effective configuration',
        }),
      }),
    onSuccess: (res) =>
      setPreviewInfo({
        valid: res.validation.valid,
        errors: res.validation.errors,
        visibleNavPaths: res.preview.visibleNavPaths,
      }),
  });

  const publishMutation = useMutation({
    mutationFn: () =>
      adminFetch(`/control-plane/clients/${props.clientId}/config/revisions`, {
        method: 'POST',
        body: JSON.stringify({
          enabledModules: modules,
          branchLimit,
          terminalLimit,
          userLimit,
          changeSummary: changeSummary.trim() || 'Published module and entitlement update',
        }),
      }),
    onSuccess: async () => {
      setChangeSummary('');
      props.onFeedback({ tone: 'success', text: 'New client configuration revision published.' });
      await qc.invalidateQueries({ queryKey: ['cp-client-config', props.clientId] });
      await qc.invalidateQueries({ queryKey: ['cp-clients'] });
    },
    onError: (e) =>
      props.onFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Publish rejected' }),
  });

  const rollbackMutation = useMutation({
    mutationFn: (rev: number) =>
      adminFetch(`/control-plane/clients/${props.clientId}/config/rollback/${rev}`, {
        method: 'POST',
      }),
    onSuccess: async () => {
      props.onFeedback({ tone: 'success', text: 'Configuration safely rolled back.' });
      await qc.invalidateQueries({ queryKey: ['cp-client-config', props.clientId] });
      await qc.invalidateQueries({ queryKey: ['cp-clients'] });
    },
    onError: (e) =>
      props.onFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Rollback failed' }),
  });

  const lifecycleMutation = useMutation({
    mutationFn: (targetStatus: 'ACTIVE' | 'SUSPENDED' | 'CANCELLED') =>
      adminFetch(`/control-plane/clients/${props.clientId}/lifecycle`, {
        method: 'POST',
        body: JSON.stringify({
          targetStatus,
          reason: lifecycleReason.trim() || `Administrator transitioned tenant to ${targetStatus}`,
        }),
      }),
    onSuccess: async () => {
      setLifecycleReason('');
      props.onFeedback({ tone: 'success', text: 'Validated client lifecycle transition applied.' });
      await qc.invalidateQueries({ queryKey: ['cp-client-config', props.clientId] });
      await qc.invalidateQueries({ queryKey: ['cp-clients'] });
    },
    onError: (e) =>
      props.onFeedback({
        tone: 'danger',
        text: e instanceof Error ? e.message : 'Lifecycle transition blocked',
      }),
  });

  const client = configQuery.data?.client;

  return (
    <Modal
      open={Boolean(props.clientId)}
      title={`SA-02 / SA-05 — Client Config & Lifecycle: ${props.clientName}`}
      onClose={props.onClose}
      footer={
        <>
          <Button variant="outline" onClick={props.onClose}>
            Close
          </Button>
          <Button variant="outline" onClick={() => previewMutation.mutate()}>
            Preview Effective Config
          </Button>
          <Button variant="secondary" onClick={() => publishMutation.mutate()}>
            Publish Revision v{(client?.activeConfigRevision ?? 1) + 1}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-xs">
        {client ? (
          <div className="rounded border border-slate-200 bg-slate-50 p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Status: <strong>{client.status}</strong> • Active Rev:{' '}
                <strong className="font-mono">v{client.activeConfigRevision}</strong> • Step:{' '}
                <strong>{client.onboardingStep}/13</strong>
              </span>
              <div className="flex gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => lifecycleMutation.mutate('ACTIVE')}
                >
                  Activate
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => lifecycleMutation.mutate('SUSPENDED')}
                >
                  Suspend
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => lifecycleMutation.mutate('CANCELLED')}
                >
                  Archive
                </Button>
              </div>
            </div>
            <Input
              placeholder="Audit reason for lifecycle change (min 5 chars)..."
              value={lifecycleReason}
              onChange={(e) => setLifecycleReason(e.target.value)}
            />
          </div>
        ) : null}

        <div className="grid grid-cols-3 gap-2">
          <div>
            <Label>Branch Limit</Label>
            <Input
              type="number"
              min={1}
              value={branchLimit}
              onChange={(e) => setBranchLimit(Number(e.target.value) || 1)}
            />
          </div>
          <div>
            <Label>Terminal Limit</Label>
            <Input
              type="number"
              min={1}
              value={terminalLimit}
              onChange={(e) => setTerminalLimit(Number(e.target.value) || 1)}
            />
          </div>
          <div>
            <Label>User Limit</Label>
            <Input
              type="number"
              min={1}
              value={userLimit}
              onChange={(e) => setUserLimit(Number(e.target.value) || 1)}
            />
          </div>
        </div>

        <div>
          <Label>Enabled Modules (click to toggle)</Label>
          <div className="flex flex-wrap gap-1 max-h-32 overflow-y-auto border border-slate-200 rounded p-2">
            {(registryQuery.data?.modules ?? []).map((m) => {
              const on = modules.includes(m.code);
              return (
                <button
                  key={m.code}
                  type="button"
                  onClick={() =>
                    setModules((prev) =>
                      prev.includes(m.code) ? prev.filter((x) => x !== m.code) : [...prev, m.code],
                    )
                  }
                  className={`px-2 py-0.5 rounded border font-mono text-[11px] ${
                    on
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  {m.code}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <Label required>Revision Change Summary</Label>
          <Input
            value={changeSummary}
            onChange={(e) => setChangeSummary(e.target.value)}
            placeholder="e.g. Enabled KDS & increased branch limit to 3"
          />
        </div>

        {previewInfo ? (
          previewInfo.valid ? (
            <Alert tone="info">
              Preview valid — Effective routes ({previewInfo.visibleNavPaths.length}):{' '}
              <span className="font-mono">{previewInfo.visibleNavPaths.join(', ')}</span>
            </Alert>
          ) : (
            <Alert tone="danger">Preview rejected: {previewInfo.errors.join(' | ')}</Alert>
          )
        ) : null}

        <div>
          <div className="font-semibold text-slate-800 mb-1">Revision History &amp; Safe Rollback</div>
          <div className="max-h-36 overflow-y-auto border border-slate-200 rounded divide-y">
            {(configQuery.data?.revisions ?? []).map((r) => (
              <div key={r.id} className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-bold">v{r.revision}</span> ({r.status}) —{' '}
                  {r.changeSummary}{' '}
                  <span className="text-slate-400">({r.enabledModules.length} modules)</span>
                </div>
                {client && r.revision !== client.activeConfigRevision ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => rollbackMutation.mutate(r.revision)}
                  >
                    Roll Back
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

/**
 * SA-07 (Active Admin Sessions & Revocation) + SA-08 (Searchable Redacted Audit & Governance Requests)
 */
export function GovernanceAndSessionsSection(): React.JSX.Element {
  const qc = useQueryClient();
  const [auditSearch, setAuditSearch] = React.useState('');
  const [govClientId, setGovClientId] = React.useState('');
  const [govType, setGovType] = React.useState<'DATA_EXPORT' | 'RETENTION_POLICY' | 'OFFBOARDING'>(
    'DATA_EXPORT',
  );
  const [govReason, setGovReason] = React.useState('');
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const sessionsQuery = useQuery({
    queryKey: ['cp-admin-sessions'],
    queryFn: () =>
      adminFetch<
        Array<{
          id: string;
          mfaVerified: boolean;
          ipAddress?: string | null;
          createdAt: string;
          expiresAt: string;
          adminUser: { email: string; fullName: string; role: string };
        }>
      >('/control-plane/admin-sessions'),
  });

  const govQuery = useQuery({
    queryKey: ['cp-governance-requests'],
    queryFn: () =>
      adminFetch<
        Array<{
          id: string;
          requestType: string;
          status: string;
          reason: string;
          createdAt: string;
          client: { referenceCode: string; businessName: string };
        }>
      >('/control-plane/governance-requests'),
  });

  const clientsQuery = useQuery({
    queryKey: ['cp-clients-gov'],
    queryFn: () =>
      adminFetch<{ items: Array<{ id: string; referenceCode: string; businessName: string }> }>(
        '/control-plane/clients?pageSize=100',
      ),
  });

  const auditQuery = useQuery({
    queryKey: ['cp-redacted-audit', auditSearch],
    queryFn: () =>
      adminFetch<{
        items: Array<{
          id: string;
          action: string;
          entityType: string;
          createdAt: string;
          adminUser?: { email: string } | null;
        }>;
      }>(`/control-plane/audit-logs?pageSize=30&search=${encodeURIComponent(auditSearch)}`),
  });

  const revokeMutation = useMutation({
    mutationFn: (sessionId: string) =>
      adminFetch(`/control-plane/admin-sessions/${sessionId}/revoke`, { method: 'POST' }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Admin session revoked and audited.' });
      await qc.invalidateQueries({ queryKey: ['cp-admin-sessions'] });
    },
  });

  const createGovMutation = useMutation({
    mutationFn: () =>
      adminFetch('/control-plane/governance-requests', {
        method: 'POST',
        body: JSON.stringify({
          clientId: govClientId || clientsQuery.data?.items[0]?.id,
          requestType: govType,
          reason: govReason.trim(),
        }),
      }),
    onSuccess: async () => {
      setGovReason('');
      setFeedback({ tone: 'success', text: 'Governance request logged for approval.' });
      await qc.invalidateQueries({ queryKey: ['cp-governance-requests'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const decideGovMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'APPROVED' | 'REJECTED' }) =>
      adminFetch(`/control-plane/governance-requests/${id}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['cp-governance-requests'] });
    },
  });

  return (
    <div className="space-y-4 mt-6">
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>SA-07 — Active Staff Sessions &amp; Revocation</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Staff</th>
                <th className="px-3 py-2">MFA</th>
                <th className="px-3 py-2">Created / Expires</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(sessionsQuery.data ?? []).map((s) => (
                <tr key={s.id}>
                  <td className="px-3 py-2">
                    <div className="font-medium">{s.adminUser.fullName}</div>
                    <div className="text-slate-500">{s.adminUser.email}</div>
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={s.mfaVerified ? 'success' : 'warning'}>
                      {s.mfaVerified ? 'VERIFIED' : 'PASSWORD'}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {formatSriLankaDateTime(s.createdAt)} → {formatSriLankaDateTime(s.expiresAt)}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Button size="sm" variant="outline" onClick={() => revokeMutation.mutate(s.id)}>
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
          <CardTitle>SA-08 — Tenant Export, Retention &amp; Offboarding Governance</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
            <select
              className="h-9 rounded border border-slate-300 bg-white px-2 text-xs"
              value={govClientId}
              onChange={(e) => setGovClientId(e.target.value)}
            >
              <option value="">Select client...</option>
              {(clientsQuery.data?.items ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.referenceCode} — {c.businessName}
                </option>
              ))}
            </select>
            <select
              className="h-9 rounded border border-slate-300 bg-white px-2 text-xs"
              value={govType}
              onChange={(e) =>
                setGovType(e.target.value as 'DATA_EXPORT' | 'RETENTION_POLICY' | 'OFFBOARDING')
              }
            >
              <option value="DATA_EXPORT">DATA_EXPORT</option>
              <option value="RETENTION_POLICY">RETENTION_POLICY</option>
              <option value="OFFBOARDING">OFFBOARDING</option>
            </select>
            <Input
              placeholder="Documented governance reason..."
              value={govReason}
              onChange={(e) => setGovReason(e.target.value)}
            />
            <Button
              variant="secondary"
              disabled={govReason.trim().length < 5 || createGovMutation.isPending}
              onClick={() => createGovMutation.mutate()}
            >
              Log Request
            </Button>
          </div>
          <DataTable>
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Client</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Reason</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Approval</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(govQuery.data ?? []).map((g) => (
                <tr key={g.id}>
                  <td className="px-3 py-2 font-medium">{g.client.businessName}</td>
                  <td className="px-3 py-2 font-mono">{g.requestType}</td>
                  <td className="px-3 py-2">{g.reason}</td>
                  <td className="px-3 py-2">
                    <Badge tone={g.status === 'APPROVED' ? 'success' : 'warning'}>{g.status}</Badge>
                  </td>
                  <td className="px-3 py-2 text-right space-x-1">
                    {g.status === 'PENDING' ? (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => decideGovMutation.mutate({ id: g.id, decision: 'APPROVED' })}
                        >
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => decideGovMutation.mutate({ id: g.id, decision: 'REJECTED' })}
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

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle>SA-08 — Searchable Redacted Audit Log</CardTitle>
          <Input
            className="w-64"
            placeholder="Search action, entity, staff email..."
            value={auditSearch}
            onChange={(e) => setAuditSearch(e.target.value)}
          />
        </CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Timestamp</th>
                <th className="px-3 py-2">Action</th>
                <th className="px-3 py-2">Entity</th>
                <th className="px-3 py-2">Actor</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(auditQuery.data?.items ?? []).map((a) => (
                <tr key={a.id}>
                  <td className="px-3 py-2 tabular-nums">{formatSriLankaDateTime(a.createdAt)}</td>
                  <td className="px-3 py-2 font-mono">{a.action}</td>
                  <td className="px-3 py-2">{a.entityType}</td>
                  <td className="px-3 py-2">{a.adminUser?.email ?? 'System'}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>
    </div>
  );
}
