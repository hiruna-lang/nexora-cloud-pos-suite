/// <reference types="vite/client" />
import { DevicesSection } from './components/DevicesSection';
import { Operations } from './components/Operations';
import * as React from 'react';
import { ALL_PRODUCT_EDITIONS } from '@nexora/configuration';
import { formatCurrencyMinor, parseMajorToMinor } from '@nexora/money';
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
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  Building2,
  CreditCard,
  FileSpreadsheet,
  FileText,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  PackageCheck,
  Server,
  ShieldAlert,
  Tags,
  TestTube2,
} from 'lucide-react';
import {
  NexoraInvoicesSection,
  SubscriptionsAndContractsSection,
} from './components/BillingAndContractsSection';
import {
  CommercialReportsSection,
  PlansSection,
  QuotationsSection,
} from './components/CommercialSection';
import {
  ClientConfigManagerModal,
  GovernanceAndSessionsSection,
  ModuleRegistryAndReadinessSection,
} from './components/ClientConfigAndGovernanceSection';
import {
  AdminsMfaAndAuditSection,
  LeadsAndTrialsSection,
} from './components/DemosAndSecuritySection';
import {
  InfrastructureAndReleasesSection,
  SupportTicketsAndGrantsSection,
} from './components/OpsAndSupportSection';
import { ProductWorkspaceBuilderModal } from './components/ProductWorkspaceBuilderModal';
import { adminFetch, API_BASE } from './lib/adminApi';

const POS_WEB_ORIGIN =
  (import.meta.env.VITE_POS_WEB_ORIGIN as string | undefined) ?? 'http://localhost:5173';

const queryClient = new QueryClient();

type SectionKey =
  | 'overview'
  | 'products'
  | 'clients'
  | 'demos'
  | 'plans'
  | 'quotations'
  | 'subscriptions'
  | 'invoices'
  | 'commercial-reports'
  | 'devices'
  | 'events'
  | 'allocation'
  | 'jobs'
  | 'infrastructure'
  | 'support'
  | 'security';

interface DbProductEdition {
  id: string;
  code: string;
  displayOrder: number;
  name: string;
  category: string;
  shortDescription: string;
  readinessStatus: 'PLANNED' | 'IN_DEVELOPMENT' | 'TESTING' | 'AVAILABLE';
  demoPublished: boolean;
  requiresHealthcareBoundary: boolean;
  setupFeeMinor: number;
  annualFeeMinor: number;
  supportedVersion: string;
  _count: { clients: number; demoAccounts: number };
}

function SuperAdminConsole(): React.JSX.Element {
  const qc = useQueryClient();
  const [section, setSection] = React.useState<SectionKey>('overview');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [mfaCode, setMfaCode] = React.useState('');
  const [requireMfaInput, setRequireMfaInput] = React.useState(false);
  const [loginError, setLoginError] = React.useState<string | null>(null);
  const [clientModalOpen, setClientModalOpen] = React.useState(false);
  const [clientSearch, setClientSearch] = React.useState('');
  const [editingProduct, setEditingProduct] = React.useState<DbProductEdition | null>(null);
  const [buildingProduct, setBuildingProduct] = React.useState<DbProductEdition | null>(null);
  const [configuringClient, setConfiguringClient] = React.useState<{
    id: string;
    name: string;
  } | null>(null);
  const [prodEditForm, setProdEditForm] = React.useState({
    readinessStatus: 'PLANNED' as DbProductEdition['readinessStatus'],
    demoPublished: false,
    setupMajor: '0.00',
    annualMajor: '0.00',
    supportedVersion: '0.1.0',
  });
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const [newBiz, setNewBiz] = React.useState({
    businessName: '',
    businessCategory: 'Hospitality',
    contactName: '',
    contactEmail: '',
    contactPhone: '0771234567',
    address: 'Colombo, Sri Lanka',
    productEditionCode: 'restaurant' as ProductEditionCode,
    subdomain: '',
    branchLimit: 1,
    terminalLimit: 2,
    setupFeeMinor: 15000000,
    annualFeeMinor: 6000000,
  });

  const meQuery = useQuery({
    queryKey: ['admin-me'],
    queryFn: () =>
      adminFetch<{ admin: { id: string; email: string; fullName: string; roles: string[] } }>(
        '/auth/control-plane/me',
      ),
    retry: false,
  });

  const overviewQuery = useQuery({
    queryKey: ['cp-overview'],
    queryFn: () =>
      adminFetch<{
        clients: { total: number; active: number; inDevelopment: number };
        products: { available: number; totalCatalog: number };
        demos: { active: number; expiringWithin7Days: number };
        billing: {
          upcomingRenewals30Days: number;
          outstandingInvoiceCount: number;
          outstandingMinor: number;
          annualRecurringContractValueMinor: number;
        };
        infrastructure: {
          failedBackupJobs: number;
          servers: Array<{
            id: string;
            hostname: string;
            tier: string;
            cpuPercent: number;
            memoryPercent: number;
            storagePercent: number;
            isHealthy: boolean;
          }>;
        };
        support: { openTickets: number };
        recentAudit: Array<{
          id: string;
          action: string;
          entityType: string;
          createdAt: string;
          adminUser?: { email: string } | null;
        }>;
      }>('/control-plane/overview'),
    enabled: Boolean(meQuery.data),
  });

  const productsQuery = useQuery({
    queryKey: ['cp-products'],
    queryFn: () => adminFetch<DbProductEdition[]>('/control-plane/products'),
    enabled: Boolean(meQuery.data && section === 'products'),
  });

  const clientsQuery = useQuery({
    queryKey: ['cp-clients', clientSearch],
    queryFn: () =>
      adminFetch<{
        items: Array<{
          id: string;
          referenceCode: string;
          businessName: string;
          subdomain: string;
          environment: string;
          status: string;
          softwareVersion: string;
          onboardingStep: number;
          productEdition: { name: string };
        }>;
      }>(`/control-plane/clients?search=${encodeURIComponent(clientSearch)}`),
    enabled: Boolean(meQuery.data && section === 'clients'),
  });

  const updateProductMutation = useMutation({
    mutationFn: () => {
      if (!editingProduct) throw new Error('No product selected');
      return adminFetch(`/control-plane/products/${editingProduct.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          readinessStatus: prodEditForm.readinessStatus,
          demoPublished: prodEditForm.demoPublished,
          setupFeeMinor: parseMajorToMinor(prodEditForm.setupMajor),
          annualFeeMinor: parseMajorToMinor(prodEditForm.annualMajor),
          supportedVersion: prodEditForm.supportedVersion.trim(),
        }),
      });
    },
    onSuccess: async () => {
      setEditingProduct(null);
      setFeedback({ tone: 'success', text: 'Product edition configuration updated in Control-Plane DB.' });
      await qc.invalidateQueries({ queryKey: ['cp-products'] });
      await qc.invalidateQueries({ queryKey: ['cp-overview'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Update rejected' }),
  });

  const createClientMutation = useMutation({
    mutationFn: () =>
      adminFetch('/control-plane/clients', {
        method: 'POST',
        body: JSON.stringify({
          ...newBiz,
          idempotencyKey: `onb-${newBiz.subdomain.trim() || 'client'}-${newBiz.productEditionCode}`,
        }),
      }),
    onSuccess: async () => {
      setClientModalOpen(false);
      setFeedback({ tone: 'success', text: 'Commercial client registered (Onboarding Step 6/13).' });
      await qc.invalidateQueries({ queryKey: ['cp-clients'] });
      await qc.invalidateQueries({ queryKey: ['cp-overview'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const advanceOnboardingMutation = useMutation({
    mutationFn: ({ clientId, nextStep }: { clientId: string; nextStep: number }) =>
      adminFetch(`/control-plane/clients/${clientId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          onboardingStep: nextStep,
          ...(nextStep === 13 ? { status: 'ACTIVE' } : {}),
        }),
      }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Client onboarding step progressed and audited.' });
      await qc.invalidateQueries({ queryKey: ['cp-clients'] });
      await qc.invalidateQueries({ queryKey: ['cp-overview'] });
    },
  });

  const queueDeployMutation = useMutation({
    mutationFn: ({ clientId, version, env }: { clientId: string; version: string; env: string }) =>
      adminFetch(`/control-plane/clients/${clientId}/deployments`, {
        method: 'POST',
        body: JSON.stringify({
          templateName:
            env === 'HEALTHCARE'
              ? 'healthcare-dedicated-node-v1'
              : env === 'DEMO' ? 'demo-sandbox-isolated-v1' : 'commercial-shared-api-isolated-db-v1',
          targetVersion: version,
          idempotencyKey: `dep-${clientId.slice(0, 8)}-${Date.now()}`,
        }),
      }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Allowlisted deployment template queued safely.' });
      await qc.invalidateQueries({ queryKey: ['cp-deployments'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  async function handleLogin(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setLoginError(null);
    try {
      await adminFetch('/auth/control-plane/login', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          password,
          ...(requireMfaInput && mfaCode.trim() ? { mfaCode: mfaCode.trim() } : {}),
        }),
      });
      await qc.invalidateQueries({ queryKey: ['admin-me'] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login failed';
      if (/mfa/i.test(msg) || /authenticator/i.test(msg)) {
        setRequireMfaInput(true);
      }
      setLoginError(msg);
    }
  }

  if (meQuery.isLoading) {
    return (
      <div className="h-screen flex items-center justify-center text-sm text-slate-600">
        Loading Nexora Control Centre...
      </div>
    );
  }

  if (!meQuery.data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 p-4">
        <div className="w-full max-w-sm">
          <div className="mb-4 text-center">
            <div className="text-base font-bold text-white tracking-wider">
              NEXORA SUPER ADMIN CONTROL CENTRE
            </div>
            <div className="text-xs text-slate-400">Authorised Nexora Digital Solutions Staff Only</div>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Control-Plane Sign In</CardTitle>
            </CardHeader>
            <CardContent>
              {loginError ? (
                <Alert tone="danger" className="mb-3">
                  {loginError}
                </Alert>
              ) : null}
              <form onSubmit={(e) => void handleLogin(e)} className="space-y-3">
                <div>
                  <Label htmlFor="adminEmail" required>
                    Nexora Staff Email
                  </Label>
                  <Input
                    id="adminEmail"
                    type="email"
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="adminPass" required>
                    Password
                  </Label>
                  <Input
                    id="adminPass"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </div>
                {requireMfaInput ? (
                  <div>
                    <Label htmlFor="adminMfa" required>
                      Authenticator 6-Digit Code
                    </Label>
                    <Input
                      id="adminMfa"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="6-digit TOTP"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ''))}
                      required
                    />
                  </div>
                ) : null}
                <Button type="submit" className="w-full">
                  Sign In to Control Plane
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  const navItems: Array<{
    key: SectionKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: 'overview', label: 'Overview', icon: LayoutDashboard },
    { key: 'products', label: 'POS Products (15)', icon: PackageCheck },
    { key: 'clients', label: 'Clients & Onboarding', icon: Building2 },
    { key: 'demos', label: 'Leads & Private Trials', icon: TestTube2 },
    { key: 'plans', label: 'Plans & Pricing', icon: Tags },
    { key: 'quotations', label: 'Quotations', icon: FileSpreadsheet },
    { key: 'subscriptions', label: 'Subscriptions & Contracts', icon: FileText },
    { key: 'invoices', label: 'Nexora Invoices & Pay', icon: CreditCard },
    { key: 'commercial-reports', label: 'Commercial Reports', icon: BarChart3 },
    { key: 'infrastructure', label: 'Servers, Backups & Releases', icon: Server },
    { key: 'allocation', label: 'Tenant Allocation', icon: Building2 },
    { key: 'jobs', label: 'Provisioning Jobs', icon: Server },
    { key:'devices', label:'Devices & Terminals',icon:Server },
    { key: 'events', label: 'Incidents & Maintenance', icon: Activity },
    { key: 'support', label: 'Support & Access Grants', icon: LifeBuoy },
    { key: 'security', label: 'Admins, MFA & Audit', icon: KeyRound },
  ];

  const ov = overviewQuery.data;

  return (
    <div className="flex h-screen overflow-hidden bg-slate-100">
      <aside className="w-60 shrink-0 bg-slate-950 text-slate-200 flex flex-col border-r border-slate-800">
        <div className="px-4 py-3.5 border-b border-slate-800">
          <div className="text-xs font-bold text-white uppercase tracking-wider">
            Nexora Control Centre
          </div>
          <div className="text-[11px] text-slate-400">Internal SaaS Operations</div>
        </div>
        <nav className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setFeedback(null);
                  setSection(item.key);
                }}
                className={`w-full flex items-center gap-2.5 rounded px-3 py-2 text-xs font-medium text-left ${
                  section === item.key
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="p-3 border-t border-slate-800 text-xs">
          <div className="font-semibold text-white truncate">{meQuery.data.admin.fullName}</div>
          <div className="text-[11px] text-slate-400 truncate">{meQuery.data.admin.email}</div>
          <Button
            variant="ghost"
            size="sm"
            className="mt-2 w-full justify-start text-slate-300 hover:bg-slate-800"
            onClick={async () => {
              await adminFetch('/auth/control-plane/logout', { method: 'POST' });
              qc.clear();
              await qc.invalidateQueries({ queryKey: ['admin-me'] });
            }}
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </Button>
        </div>
      </aside>

      <main className="flex-1 overflow-auto p-5 space-y-4">
        {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

        {section === 'overview' && ov ? (
          <>
            <h1 className="text-base font-bold text-slate-900">Control-Plane Overview (Live Database)</h1>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Card>
                <CardContent className="p-3">
                  <div className="text-xs text-slate-500">Clients (Active / Total)</div>
                  <div className="text-xl font-bold tabular-nums">
                    {ov.clients.active} / {ov.clients.total}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    In development: {ov.clients.inDevelopment}
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <div className="text-xs text-slate-500">Annual Recurring Contract Value</div>
                  <div className="text-xl font-bold tabular-nums">
                    {formatCurrencyMinor(ov.billing.annualRecurringContractValueMinor, 'LKR')}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Outstanding ({ov.billing.outstandingInvoiceCount}):{' '}
                    {formatCurrencyMinor(ov.billing.outstandingMinor, 'LKR')}
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <div className="text-xs text-slate-500">Active Demos & Trials</div>
                  <div className="text-xl font-bold tabular-nums">{ov.demos.active}</div>
                  <div className="text-[11px] text-amber-700">
                    Expiring in 7d: {ov.demos.expiringWithin7Days}
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <div className="text-xs text-slate-500">Operations Health</div>
                  <div className="text-sm font-semibold mt-1 flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-red-600" />
                    Failed Backups: {ov.infrastructure.failedBackupJobs}
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    Open Support Tickets: {ov.support.openTickets}
                  </div>
                </CardContent>
              </Card>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-1.5">
                    <Server className="h-4 w-4" />
                    VPS & Database Nodes
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <DataTable className="border-0 rounded-none">
                    <thead className="bg-slate-50 border-b text-xs text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Host</th>
                        <th className="px-3 py-2">Tier</th>
                        <th className="px-3 py-2">CPU / RAM / Disk</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y text-xs">
                      {ov.infrastructure.servers.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-3 py-4 text-center text-slate-500">
                            No server nodes registered yet — open Servers, Backups & Releases to add nodes.
                          </td>
                        </tr>
                      ) : (
                        ov.infrastructure.servers.map((s) => (
                          <tr key={s.id}>
                            <td className="px-3 py-2 font-mono">{s.hostname}</td>
                            <td className="px-3 py-2">{s.tier}</td>
                            <td className="px-3 py-2 tabular-nums">
                              {s.cpuPercent}% / {s.memoryPercent}% / {s.storagePercent}%
                            </td>
                            <td className="px-3 py-2">
                              <Badge tone={s.isHealthy ? 'success' : 'danger'}>
                                {s.isHealthy ? 'HEALTHY' : 'ALERT'}
                              </Badge>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </DataTable>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-1.5">
                    <Activity className="h-4 w-4" />
                    Recent Administrative Audit Log
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <DataTable className="border-0 rounded-none">
                    <thead className="bg-slate-50 border-b text-xs text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Time</th>
                        <th className="px-3 py-2">Action</th>
                        <th className="px-3 py-2">Staff</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y text-xs">
                      {ov.recentAudit.map((a) => (
                        <tr key={a.id}>
                          <td className="px-3 py-2">{formatSriLankaDateTime(a.createdAt)}</td>
                          <td className="px-3 py-2 font-mono">{a.action}</td>
                          <td className="px-3 py-2">{a.adminUser?.email ?? 'System'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </DataTable>
                </CardContent>
              </Card>
            </div>
          </>
        ) : null}

        {section === 'products' ? (
          <>
            <h1 className="text-base font-bold text-slate-900">POS Product Editions Registry (Live Database)</h1>
            <Alert tone="info">
              Commercial Readiness Gate: The server enforces that public demonstrations cannot be
              published until a product reaches AVAILABLE status after full QA verification.
            </Alert>
            <DataTable>
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">Product</th>
                  <th className="px-3 py-2">Boundary</th>
                  <th className="px-3 py-2">Readiness</th>
                  <th className="px-3 py-2 text-right">Setup / Annual</th>
                  <th className="px-3 py-2">Demo</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(productsQuery.data ?? []).map((p) => (
                  <tr key={p.id}>
                    <td className="px-3 py-2 tabular-nums">{String(p.displayOrder).padStart(2, '0')}</td>
                    <td className="px-3 py-2 font-semibold">
                      <button
                        type="button"
                        className="text-left text-blue-700 hover:underline font-semibold"
                        onClick={() => setBuildingProduct(p)}
                      >
                        {p.name}
                      </button>
                      <div className="text-[11px] font-normal text-slate-500">{p.category}</div>
                    </td>
                    <td className="px-3 py-2">
                      <Badge tone={p.requiresHealthcareBoundary ? 'danger' : 'neutral'}>
                        {p.requiresHealthcareBoundary ? 'HEALTHCARE' : 'COMMERCIAL'}
                      </Badge>
                    </td>
                    <td className="px-3 py-2">
                      <Badge
                        tone={
                          p.readinessStatus === 'AVAILABLE'
                            ? 'success'
                            : p.readinessStatus === 'TESTING'
                              ? 'info'
                              : 'neutral'
                        }
                      >
                        {p.readinessStatus}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(p.setupFeeMinor, 'LKR')} /{' '}
                      {formatCurrencyMinor(p.annualFeeMinor, 'LKR')}
                    </td>
                    <td className="px-3 py-2">{p.demoPublished ? 'Published' : 'Private'}</td>
                    <td className="px-3 py-2 text-right space-x-1 whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setBuildingProduct(p)}
                      >
                        Build POS &amp; Login
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditingProduct(p);
                          setProdEditForm({
                            readinessStatus: p.readinessStatus,
                            demoPublished: p.demoPublished,
                            setupMajor: (p.setupFeeMinor / 100).toFixed(2),
                            annualMajor: (p.annualFeeMinor / 100).toFixed(2),
                            supportedVersion: p.supportedVersion,
                          });
                        }}
                      >
                        Readiness &amp; Pricing
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
            <ModuleRegistryAndReadinessSection />
          </>
        ) : null}

        {section === 'clients' ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-base font-bold text-slate-900">Clients & Assisted 13-Step Onboarding</h1>
              <div className="flex gap-2">
                <Input
                  className="w-56"
                  placeholder="Search clients..."
                  value={clientSearch}
                  onChange={(e) => setClientSearch(e.target.value)}
                />
                <Button
                  variant="outline"
                  onClick={() => window.open(`${API_BASE}/control-plane/clients/export.csv`, '_blank')}
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  CSV
                </Button>
                <Button variant="secondary" onClick={() => setClientModalOpen(true)}>
                  + Onboard Client
                </Button>
              </div>
            </div>
            <DataTable>
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Ref</th>
                  <th className="px-3 py-2">Business</th>
                  <th className="px-3 py-2">Product</th>
                  <th className="px-3 py-2">Subdomain</th>
                  <th className="px-3 py-2">Onboarding</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(clientsQuery.data?.items ?? []).map((c) => (
                  <tr key={c.id}>
                    <td className="px-3 py-2 font-mono">{c.referenceCode}</td>
                    <td className="px-3 py-2 font-semibold">{c.businessName}</td>
                    <td className="px-3 py-2">{c.productEdition.name}</td>
                    <td className="px-3 py-2 font-mono">{c.subdomain}.nexorapos.lk</td>
                    <td className="px-3 py-2 tabular-nums">{c.onboardingStep} / 13</td>
                    <td className="px-3 py-2">
                      <Badge tone={c.status === 'ACTIVE' ? 'success' : 'info'}>{c.status}</Badge>
                    </td>
                    <td className="px-3 py-2 text-right space-x-1">
                      {c.onboardingStep < 13 ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            advanceOnboardingMutation.mutate({
                              clientId: c.id,
                              nextStep: c.onboardingStep + 1,
                            })
                          }
                        >
                          Step {c.onboardingStep + 1}
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          window.open(
                            `${POS_WEB_ORIGIN}/?client=${c.subdomain}`,
                            '_blank',
                            'noopener,noreferrer',
                          )
                        }
                      >
                        Open POS
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setConfiguringClient({ id: c.id, name: c.businessName })}
                      >
                        Config &amp; Lifecycle
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          queueDeployMutation.mutate({
                            clientId: c.id,
                            version: c.softwareVersion,
                            env: c.environment,
                          })
                        }
                      >
                        Queue Deploy
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
            <ModuleRegistryAndReadinessSection />
          </>
        ) : null}

        {section === 'demos' ? <LeadsAndTrialsSection /> : null}
        {section === 'plans' ? <PlansSection /> : null}
        {section === 'quotations' ? <QuotationsSection /> : null}
        {section === 'commercial-reports' ? <CommercialReportsSection /> : null}
        {section === 'subscriptions' ? <SubscriptionsAndContractsSection /> : null}
        {section === 'invoices' ? <NexoraInvoicesSection /> : null}
        {section === 'infrastructure' ? <InfrastructureAndReleasesSection /> : null}
        {(section === 'allocation' || section === 'events' || section === 'jobs') && <Operations key={section} mode={section} />}
        {section === 'devices' && <DevicesSection/>}
        {section === 'support' ? <SupportTicketsAndGrantsSection /> : null}
        {section === 'security' ? (
          <>
            <AdminsMfaAndAuditSection />
            <GovernanceAndSessionsSection />
          </>
        ) : null}
      </main>

      <ProductWorkspaceBuilderModal
        edition={buildingProduct}
        onClose={() => setBuildingProduct(null)}
        onFeedback={setFeedback}
      />

      <ClientConfigManagerModal
        clientId={configuringClient?.id ?? null}
        clientName={configuringClient?.name ?? ''}
        onClose={() => setConfiguringClient(null)}
        onFeedback={setFeedback}
      />

      <Modal
        open={Boolean(editingProduct)}
        title={`Configure Product Edition — ${editingProduct?.name ?? ''}`}
        onClose={() => setEditingProduct(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setEditingProduct(null)}>
              Cancel
            </Button>
            <Button variant="secondary" onClick={() => updateProductMutation.mutate()}>
              Save Changes
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <Label>Readiness Status</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={prodEditForm.readinessStatus}
              onChange={(e) =>
                setProdEditForm((f) => ({
                  ...f,
                  readinessStatus: e.target.value as DbProductEdition['readinessStatus'],
                }))
              }
            >
              <option value="PLANNED">PLANNED</option>
              <option value="IN_DEVELOPMENT">IN_DEVELOPMENT</option>
              <option value="TESTING">TESTING</option>
              <option value="AVAILABLE">AVAILABLE</option>
            </select>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label>Setup Fee (LKR)</Label>
              <Input
                value={prodEditForm.setupMajor}
                onChange={(e) => setProdEditForm((f) => ({ ...f, setupMajor: e.target.value }))}
              />
            </div>
            <div>
              <Label>Annual Fee (LKR)</Label>
              <Input
                value={prodEditForm.annualMajor}
                onChange={(e) => setProdEditForm((f) => ({ ...f, annualMajor: e.target.value }))}
              />
            </div>
            <div>
              <Label>Version</Label>
              <Input
                value={prodEditForm.supportedVersion}
                onChange={(e) =>
                  setProdEditForm((f) => ({ ...f, supportedVersion: e.target.value }))
                }
              />
            </div>
          </div>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={prodEditForm.demoPublished}
              onChange={(e) =>
                setProdEditForm((f) => ({ ...f, demoPublished: e.target.checked }))
              }
            />
            Publish live demo on Public Demo Portal (requires AVAILABLE status)
          </label>
        </div>
      </Modal>

      <Modal
        open={clientModalOpen}
        title="Register New Commercial Client (Assisted Provisioning)"
        onClose={() => setClientModalOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setClientModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={createClientMutation.isPending}
              onClick={() => createClientMutation.mutate()}
            >
              Register Client
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <Label required>Business Name</Label>
            <Input
              value={newBiz.businessName}
              onChange={(e) => setNewBiz((p) => ({ ...p, businessName: e.target.value }))}
            />
          </div>
          <div>
            <Label required>Subdomain</Label>
            <Input
              placeholder="e.g. colombo-bistro"
              value={newBiz.subdomain}
              onChange={(e) => setNewBiz((p) => ({ ...p, subdomain: e.target.value.toLowerCase() }))}
            />
          </div>
          <div>
            <Label required>Product Edition</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={newBiz.productEditionCode}
              onChange={(e) =>
                setNewBiz((p) => ({ ...p, productEditionCode: e.target.value as ProductEditionCode }))
              }
            >
              {ALL_PRODUCT_EDITIONS.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.order}. {p.name} ({p.readinessStatus})
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label required>Contact Person</Label>
            <Input
              value={newBiz.contactName}
              onChange={(e) => setNewBiz((p) => ({ ...p, contactName: e.target.value }))}
            />
          </div>
          <div>
            <Label required>Contact Email</Label>
            <Input
              type="email"
              value={newBiz.contactEmail}
              onChange={(e) => setNewBiz((p) => ({ ...p, contactEmail: e.target.value }))}
            />
          </div>
          <div>
            <Label required>Contact Phone (Sri Lanka)</Label>
            <Input
              value={newBiz.contactPhone}
              onChange={(e) => setNewBiz((p) => ({ ...p, contactPhone: e.target.value }))}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function App(): React.JSX.Element {
  return (
    <QueryClientProvider client={queryClient}>
      <SuperAdminConsole />
    </QueryClientProvider>
  );
}
