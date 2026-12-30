import * as React from 'react';
import {
  ESSENTIAL_POS_MODULES,
  getEditionModuleBlueprint,
  getProductEdition,
  MODULE_REGISTRY,
  validateModuleCombination,
  type BlueprintModuleOption,
} from '@nexora/configuration';
import { parseMajorToMinor } from '@nexora/money';
import type { FeatureModuleCode, ProductEditionCode } from '@nexora/types';
import { formatSriLankaDateTime } from '@nexora/utilities';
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
  Check,
  ChefHat,
  ClipboardCheck,
  Clock,
  Coffee,
  Copy,
  Croissant,
  ExternalLink,
  FileText,
  KeyRound,
  Monitor,
  Package,
  Percent,
  Pill,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Scale,
  Scissors,
  ShieldCheck,
  Shirt,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Stethoscope,
  Tag,
  Truck,
  UserCheck,
  Users,
  UtensilsCrossed,
  Wrench,
} from 'lucide-react';
import { adminFetch } from '../lib/adminApi';

const BUILDER_MODULE_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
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

const POS_WEB_ORIGIN =
  (import.meta.env.VITE_POS_WEB_ORIGIN as string | undefined) ?? 'http://localhost:5173';

interface EditionSummary {
  id: string;
  code: string;
  name: string;
  category: string;
  requiresHealthcareBoundary: boolean;
  setupFeeMinor: number;
  annualFeeMinor: number;
}

interface ProvisionResult {
  mode: 'CLIENT' | 'DEMO';
  referenceCode?: string;
  businessName: string;
  subdomain: string;
  environment: string;
  expiresAt?: string;
  credentials: {
    workspaceUrl: string;
    productionUrl: string;
    rootDomain: string;
    loginEmail: string;
    initialPassword: string;
    cashierPin: string;
    assignedRole: string;
    tenantUserProvisioned: boolean;
    visiblePages: Array<{ label: string; path: string; group: string }>;
  };
  warnings: string[];
}

function slugifySubdomain(name: string, editionCode: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return base.length >= 2 ? base : `${editionCode}-shop`;
}

function generateStrongPassword(): string {
  const words = ['Nexora', 'Ceylon', 'Lanka', 'Cloud', 'Retail', 'Trade'];
  const word = words[Math.floor(Math.random() * words.length)] ?? 'Nexora';
  const digits = Math.floor(1000 + Math.random() * 9000);
  return `${word}#${digits}!`;
}

/**
 * Interactive POS Product Blueprint Builder & Customer Credential Provisioning Workbench.
 * Lets Nexora administrators click any of the 15 POS products, configure essential billing/printing
 * functions + industry modules + optional add-ons (Inventory, Reports, Purchasing, Customers, Expenses),
 * save the default edition template, and provision a live customer workspace with real Argon2id credentials.
 */
export function ProductWorkspaceBuilderModal(props: {
  edition: EditionSummary | null;
  onClose: () => void;
  onFeedback: (fb: { tone: 'success' | 'danger'; text: string }) => void;
}): React.JSX.Element {
  const qc = useQueryClient();
  const editionCode = (props.edition?.code ?? 'restaurant') as ProductEditionCode;

  const blueprintQuery = useQuery({
    queryKey: ['cp-product-blueprint', props.edition?.code],
    queryFn: () =>
      adminFetch<{
        edition: { id: string; defaultModules: string[]; setupFeeMinor: number; annualFeeMinor: number } | null;
        blueprint: ReturnType<typeof getEditionModuleBlueprint>;
      }>(`/control-plane/products/${props.edition?.code}/blueprint`),
    enabled: Boolean(props.edition?.code),
  });

  const localBlueprint = React.useMemo(
    () =>
      getEditionModuleBlueprint(
        editionCode,
        blueprintQuery.data?.edition?.defaultModules,
      ),
    [editionCode, blueprintQuery.data?.edition?.defaultModules],
  );

  const [selectedModules, setSelectedModules] = React.useState<FeatureModuleCode[]>([]);
  const [provisionMode, setProvisionMode] = React.useState<'CLIENT' | 'DEMO'>('CLIENT');
  const [provisioned, setProvisioned] = React.useState<ProvisionResult | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [localError, setLocalError] = React.useState<string | null>(null);
  const [subdomainEdited, setSubdomainEdited] = React.useState(false);

  const [form, setForm] = React.useState({
    businessName: '',
    subdomain: '',
    contactName: '',
    contactPhone: '0771234567',
    address: 'Colombo, Sri Lanka',
    adminFullName: '',
    adminEmail: '',
    adminPassword: generateStrongPassword(),
    cashierPin: '1234',
    branchLimit: 1,
    terminalLimit: 2,
    userLimit: 15,
    setupMajor: '150000.00',
    annualMajor: '60000.00',
    demoDurationDays: 7,
  });

  const lastSyncedEditionRef = React.useRef<string | null>(null);
  const lastBlueprintVersionRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!props.edition) {
      lastSyncedEditionRef.current = null;
      lastBlueprintVersionRef.current = null;
      return;
    }
    const blueprintKey = `${props.edition.id}:${(blueprintQuery.data?.edition?.defaultModules ?? []).join(',')}`;
    if (lastBlueprintVersionRef.current !== blueprintKey) {
      lastBlueprintVersionRef.current = blueprintKey;
      const defaults = [
        ...localBlueprint.essentialModules.map((m) => m.code),
        ...localBlueprint.industryModules.filter((m) => m.defaultEnabled).map((m) => m.code),
        ...localBlueprint.optionalModules.filter((m) => m.defaultEnabled).map((m) => m.code),
      ];
      setSelectedModules(Array.from(new Set(defaults)));
    }
    if (lastSyncedEditionRef.current !== props.edition.id) {
      lastSyncedEditionRef.current = props.edition.id;
      setProvisionMode(props.edition.requiresHealthcareBoundary ? 'DEMO' : 'CLIENT');
      setProvisioned(null);
      setLocalError(null);
      setCopied(false);
      setSubdomainEdited(false);
      setForm((f) => ({
        ...f,
        businessName: '',
        subdomain: '',
        contactName: '',
        adminFullName: '',
        adminEmail: '',
        adminPassword: generateStrongPassword(),
        setupMajor: ((props.edition?.setupFeeMinor ?? 0) / 100).toFixed(2),
        annualMajor: ((props.edition?.annualFeeMinor ?? 0) / 100).toFixed(2),
      }));
    }
  }, [props.edition, blueprintQuery.data?.edition?.defaultModules, localBlueprint]);

  const essentialSet = React.useMemo(() => new Set<FeatureModuleCode>(ESSENTIAL_POS_MODULES), []);

  function toggleModule(code: FeatureModuleCode): void {
    if (essentialSet.has(code)) return;
    setLocalError(null);
    setSelectedModules((prev) => {
      const next = new Set(prev);
      if (next.has(code)) {
        next.delete(code);
        // Remove any modules that depend on the removed module so configuration stays valid
        let changed = true;
        while (changed) {
          changed = false;
          for (const active of Array.from(next)) {
            if (essentialSet.has(active)) continue;
            const deps = MODULE_REGISTRY[active]?.dependsOn ?? [];
            if (deps.some((d) => !next.has(d))) {
              next.delete(active);
              changed = true;
            }
          }
        }
      } else {
        // Add module along with transitive dependencies automatically
        const addWithDeps = (m: FeatureModuleCode) => {
          if (next.has(m)) return;
          next.add(m);
          for (const dep of MODULE_REGISTRY[m]?.dependsOn ?? []) {
            addWithDeps(dep);
          }
        };
        addWithDeps(code);
      }
      return Array.from(next);
    });
  }

  const targetEnv: 'PRODUCTION' | 'DEMO' =
    provisionMode === 'DEMO' || props.edition?.requiresHealthcareBoundary ? 'DEMO' : 'PRODUCTION';

  const validation = React.useMemo(
    () =>
      validateModuleCombination({
        editionCode,
        environment: targetEnv,
        modules: selectedModules,
      }),
    [editionCode, targetEnv, selectedModules],
  );

  const previewPages = React.useMemo(() => {
    const enabledSet = new Set<FeatureModuleCode>(selectedModules);
    return getProductEdition(editionCode).navigation.filter((item) =>
      enabledSet.has(item.requiredModule),
    );
  }, [editionCode, selectedModules]);

  const saveDefaultTemplateMutation = useMutation({
    mutationFn: () =>
      adminFetch(`/control-plane/products/${props.edition!.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ defaultModules: selectedModules }),
      }),
    onSuccess: async () => {
      props.onFeedback({
        tone: 'success',
        text: `Saved default module template (${selectedModules.length} modules) for ${props.edition?.name}.`,
      });
      await qc.invalidateQueries({ queryKey: ['cp-products'] });
      await qc.invalidateQueries({ queryKey: ['cp-product-blueprint', props.edition?.code] });
    },
    onError: (e) => setLocalError(e instanceof Error ? e.message : 'Failed to save default template'),
  });

  const provisionMutation = useMutation({
    mutationFn: async (): Promise<ProvisionResult> => {
      if (provisionMode === 'DEMO') {
        const res = await adminFetch<{
          demoAccount: { businessName: string; subdomain: string; expiresAt: string };
          credentials: ProvisionResult['credentials'] & { expiresAt: string };
          warnings?: string[];
        }>('/control-plane/demos', {
          method: 'POST',
          body: JSON.stringify({
            businessName: form.businessName.trim(),
            contactName: (form.adminFullName || form.contactName).trim(),
            contactEmail: form.adminEmail.trim().toLowerCase(),
            contactPhone: form.contactPhone.trim(),
            productEditionCode: props.edition!.code,
            subdomain: form.subdomain.trim().toLowerCase(),
            enabledModules: selectedModules,
            demoEmail: form.adminEmail.trim().toLowerCase(),
            demoPassword: form.adminPassword,
            cashierPin: form.cashierPin.trim().slice(0, 6) || '1234',
            durationDays: form.demoDurationDays,
            maxRecords: 5000,
          }),
        });
        return {
          mode: 'DEMO',
          businessName: res.demoAccount.businessName,
          subdomain: res.demoAccount.subdomain,
          environment: 'DEMO',
          expiresAt: res.demoAccount.expiresAt,
          credentials: res.credentials,
          warnings: res.warnings ?? [],
        };
      }

      const res = await adminFetch<{
        client: {
          referenceCode: string;
          businessName: string;
          subdomain: string;
          environment: string;
        };
        credentials: ProvisionResult['credentials'];
        warnings: string[];
      }>(`/control-plane/products/${props.edition!.code}/provision-client`, {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: `builder-${props.edition!.code}-${form.subdomain.trim()}-${Date.now().toString(36)}`,
          businessName: form.businessName.trim(),
          businessCategory: props.edition?.category ?? 'General Retail',
          contactName: (form.contactName || form.adminFullName).trim(),
          contactEmail: form.adminEmail.trim().toLowerCase(),
          contactPhone: form.contactPhone.trim(),
          address: form.address.trim(),
          subdomain: form.subdomain.trim().toLowerCase(),
          enabledModules: selectedModules,
          branchLimit: form.branchLimit,
          terminalLimit: form.terminalLimit,
          userLimit: form.userLimit,
          setupFeeMinor: parseMajorToMinor(form.setupMajor || '0'),
          annualFeeMinor: parseMajorToMinor(form.annualMajor || '0'),
          adminFullName: (form.adminFullName || form.contactName).trim(),
          adminEmail: form.adminEmail.trim().toLowerCase(),
          adminPassword: form.adminPassword,
          cashierPin: form.cashierPin.trim() || '1234',
        }),
      });
      return {
        mode: 'CLIENT',
        referenceCode: res.client.referenceCode,
        businessName: res.client.businessName,
        subdomain: res.client.subdomain,
        environment: res.client.environment,
        credentials: res.credentials,
        warnings: res.warnings ?? [],
      };
    },
    onSuccess: async (data) => {
      setLocalError(null);
      setProvisioned(data);
      props.onFeedback({
        tone: 'success',
        text:
          data.mode === 'DEMO'
            ? `Created temporary Demo POS for ${data.businessName} (${data.subdomain}) with live login credentials.`
            : `Provisioned ${data.businessName} (${data.referenceCode}) with live login credentials.`,
      });
      await qc.invalidateQueries({ queryKey: ['cp-clients'] });
      await qc.invalidateQueries({ queryKey: ['cp-demos'] });
      await qc.invalidateQueries({ queryKey: ['cp-products'] });
      await qc.invalidateQueries({ queryKey: ['cp-overview'] });
    },
    onError: (e) => setLocalError(e instanceof Error ? e.message : 'Provisioning failed'),
  });

  function copyHandover(): void {
    if (!provisioned) return;
    const lines = [
      provisioned.mode === 'DEMO'
        ? `Nexora Cloud POS — Temporary Demo Access Credentials`
        : `Nexora Cloud POS — Customer Access Credentials`,
      `Business: ${provisioned.businessName}${provisioned.referenceCode ? ` (${provisioned.referenceCode})` : ''}`,
      `Product: ${props.edition?.name ?? editionCode}`,
      `POS Login URL: ${provisioned.credentials.workspaceUrl}`,
      ...(provisioned.credentials.productionUrl !== provisioned.credentials.workspaceUrl
        ? [`Hosted Subdomain (Production): ${provisioned.credentials.productionUrl}`]
        : []),
      `Login Email: ${provisioned.credentials.loginEmail}`,
      `Password: ${provisioned.credentials.initialPassword}`,
      `Cashier Quick PIN: ${provisioned.credentials.cashierPin}`,
      ...(provisioned.expiresAt
        ? [`Demo Expires: ${formatSriLankaDateTime(provisioned.expiresAt)}`]
        : []),
      `Enabled Pages: ${provisioned.credentials.visiblePages.map((p) => p.label).join(', ')}`,
    ];
    void navigator.clipboard?.writeText(lines.join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  function renderModuleRow(opt: BlueprintModuleOption): React.JSX.Element {
    const checked = selectedModules.includes(opt.code);
    const locked = opt.group === 'ESSENTIAL';
    const ModIcon = BUILDER_MODULE_ICONS[opt.code] ?? Package;
    return (
      <label
        key={opt.code}
        className={`flex items-start gap-2.5 rounded border p-2 text-xs ${
          checked ? 'border-blue-300 bg-blue-50/40' : 'border-slate-200 bg-white'
        } ${locked ? 'cursor-default' : 'cursor-pointer hover:bg-slate-50'}`}
      >
        <input
          type="checkbox"
          className="mt-1.5"
          checked={checked}
          disabled={locked}
          onChange={() => toggleModule(opt.code)}
        />
        <span
          className={`h-7 w-7 rounded shrink-0 flex items-center justify-center mt-0.5 ${
            checked ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
          }`}
        >
          <ModIcon className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-900">{opt.label}</span>
            {locked ? (
              <Badge tone="info">ESSENTIAL</Badge>
            ) : opt.group === 'INDUSTRY' ? (
              <Badge tone="success">INDUSTRY</Badge>
            ) : (
              <Badge tone="neutral">ADD-ON</Badge>
            )}
          </div>
          {opt.pages.length > 0 ? (
            <div className="mt-0.5 text-[11px] text-slate-600">
              Pages: {opt.pages.map((p) => p.label).join(' • ')}
            </div>
          ) : (
            <div className="mt-0.5 text-[11px] text-slate-500 font-mono">{opt.code}</div>
          )}
          {opt.dependsOn.length > 0 ? (
            <div className="mt-0.5 text-[10px] text-slate-400">
              Requires: {opt.dependsOn.join(', ')}
            </div>
          ) : null}
        </div>
      </label>
    );
  }

  return (
    <Modal
      open={Boolean(props.edition)}
      title={
        props.edition
          ? `${props.edition.name} — POS Function Builder & Customer Login Provisioning`
          : ''
      }
      maxWidthClass="max-w-5xl"
      onClose={props.onClose}
      footer={
        <>
          <Button variant="outline" onClick={props.onClose}>
            Close
          </Button>
          {props.edition ? (
            <Button
              variant="outline"
              onClick={() =>
                window.open(
                  `${POS_WEB_ORIGIN}/?edition=${props.edition!.code}&mode=demo`,
                  '_blank',
                  'noopener,noreferrer',
                )
              }
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Preview Demo POS
            </Button>
          ) : null}
          <Button
            variant="outline"
            disabled={!validation.valid || saveDefaultTemplateMutation.isPending}
            onClick={() => saveDefaultTemplateMutation.mutate()}
          >
            Save Default Template
          </Button>
        </>
      }
    >
      {props.edition ? (
        <div className="space-y-4 text-xs">
          {props.edition.requiresHealthcareBoundary ? (
            <Alert tone="warning">
              Healthcare Edition ({props.edition.name}): Customer workspaces provisioned here run
              strictly in isolated <strong>Fictional Sandbox (DEMO)</strong> mode until SLMC, NMRA,
              and PDPA sign-off is completed on dedicated healthcare infrastructure.
            </Alert>
          ) : (
            <Alert tone="info">
              <div className="flex items-center gap-1.5">
                <Printer className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Every configured POS includes <strong>POS Terminal</strong>,{' '}
                  <strong>Products &amp; Barcodes</strong>, <strong>Sales &amp; Returns</strong>,{' '}
                  <strong>Thermal/A4 Bill Printing</strong>, and <strong>Cash Register</strong>.
                  Add or remove Inventory, Reports, Purchasing, Customers, Expenses, or Promotions
                  per customer below.
                </span>
              </div>
            </Alert>
          )}

          {localError ? <Alert tone="danger">{localError}</Alert> : null}
          {!validation.valid ? (
            <Alert tone="danger">{validation.errors.join(' ')}</Alert>
          ) : null}

          {provisioned ? (
            <Card className="border-emerald-300 bg-emerald-50/40">
              <CardHeader>
                <CardTitle className="flex items-center gap-1.5 text-emerald-900">
                  <ShieldCheck className="h-4 w-4" />
                  {provisioned.mode === 'DEMO'
                    ? 'Temporary Demo POS Ready — Login Credentials Generated'
                    : `Customer POS Ready — Login Credentials Generated (${provisioned.referenceCode ?? ''})`}
                </CardTitle>
                <div className="flex gap-1.5">
                  <Button size="sm" variant="outline" onClick={copyHandover}>
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy Credentials'}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      window.open(
                        provisioned.credentials.workspaceUrl,
                        '_blank',
                        'noopener,noreferrer',
                      )
                    }
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {provisioned.mode === 'DEMO' ? 'Open Demo POS' : 'Open Customer POS'}
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-slate-500">POS Login URL (Active Now)</div>
                  <div className="font-mono font-semibold text-blue-800 break-all">
                    {provisioned.credentials.workspaceUrl}
                  </div>
                  {provisioned.credentials.productionUrl !== provisioned.credentials.workspaceUrl ? (
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                      Hosted URL: {provisioned.credentials.productionUrl}
                    </div>
                  ) : null}
                </div>
                <div>
                  <div className="text-slate-500">Business &amp; Subdomain</div>
                  <div className="font-semibold text-slate-900">
                    {provisioned.businessName} ({provisioned.subdomain})
                  </div>
                  {provisioned.expiresAt ? (
                    <div className="text-[11px] text-amber-700 font-medium mt-0.5">
                      Auto-locks: {formatSriLankaDateTime(provisioned.expiresAt)}
                    </div>
                  ) : null}
                </div>
                <div>
                  <div className="text-slate-500">Login Email</div>
                  <div className="font-mono font-semibold text-slate-900">
                    {provisioned.credentials.loginEmail}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Password &amp; Cashier PIN</div>
                  <div className="font-mono font-semibold text-slate-900">
                    {provisioned.credentials.initialPassword} • PIN:{' '}
                    {provisioned.credentials.cashierPin}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <div className="text-slate-500 mb-1">
                    Active Pages Provisioned ({provisioned.credentials.visiblePages.length})
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {provisioned.credentials.visiblePages.map((pg) => (
                      <Badge key={pg.path} tone="success">
                        {pg.label}
                      </Badge>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          ) : null}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* LEFT: Essential + Industry + Optional Module Picker */}
            <div className="space-y-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  1. Essential POS Functions (Always Included)
                </div>
                <div className="space-y-1.5">
                  {localBlueprint.essentialModules.map(renderModuleRow)}
                </div>
              </div>

              {localBlueprint.industryModules.length > 0 ? (
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                    2. {props.edition.name} Specialised Modules
                  </div>
                  <div className="space-y-1.5">
                    {localBlueprint.industryModules.map(renderModuleRow)}
                  </div>
                </div>
              ) : null}

              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  3. Optional Business Add-Ons (Inventory, Reports, Purchasing, etc.)
                </div>
                <div className="space-y-1.5">
                  {localBlueprint.optionalModules.map(renderModuleRow)}
                </div>
              </div>
            </div>

            {/* RIGHT: Live Effective Pages Preview + Customer Provisioning Form */}
            <div className="space-y-3">
              <Card>
                <CardHeader>
                  <CardTitle>
                    Live Customer Pages Preview ({previewPages.length} pages)
                  </CardTitle>
                  <Badge tone={validation.valid ? 'success' : 'danger'}>
                    {selectedModules.length} modules
                  </Badge>
                </CardHeader>
                <CardContent className="space-y-2">
                  <p className="text-[11px] text-slate-600">
                    The customer&apos;s sidebar and server-side API permissions will strictly match
                    these exact pages:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {previewPages.map((nav) => (
                      <Badge
                        key={nav.id}
                        tone={nav.group === 'OPERATIONS' ? 'info' : 'neutral'}
                      >
                        {nav.label}
                      </Badge>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-1.5">
                    <KeyRound className="h-4 w-4" />
                    {provisionMode === 'DEMO'
                      ? 'Create Temporary Demo POS & Login Credentials'
                      : 'Create Paid Client POS & Login Credentials'}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-1.5 rounded border border-slate-200 bg-slate-50 p-1">
                    <button
                      type="button"
                      disabled={props.edition.requiresHealthcareBoundary}
                      onClick={() => {
                        setProvisionMode('CLIENT');
                        setLocalError(null);
                        if (!subdomainEdited && form.businessName.trim()) {
                          setForm((f) => ({
                            ...f,
                            subdomain: slugifySubdomain(f.businessName, editionCode),
                          }));
                        }
                      }}
                      className={`rounded px-2.5 py-1.5 text-xs font-semibold ${
                        provisionMode === 'CLIENT'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:bg-white'
                      } disabled:opacity-40`}
                    >
                      Paid Client POS
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProvisionMode('DEMO');
                        setLocalError(null);
                        if (!subdomainEdited && form.businessName.trim()) {
                          setForm((f) => ({
                            ...f,
                            subdomain: `demo-${slugifySubdomain(f.businessName, editionCode)}`.slice(0, 38),
                          }));
                        }
                      }}
                      className={`rounded px-2.5 py-1.5 text-xs font-semibold ${
                        provisionMode === 'DEMO'
                          ? 'bg-blue-700 text-white'
                          : 'text-slate-600 hover:bg-white'
                      }`}
                    >
                      Temporary Demo / Trial
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <Label required>Shop / Business Name</Label>
                      <Input
                        placeholder={`e.g. Kandy ${props.edition.category.split(' ')[0]} House`}
                        value={form.businessName}
                        onChange={(e) => {
                          const name = e.target.value;
                          const slug = slugifySubdomain(name, editionCode);
                          setForm((f) => ({
                            ...f,
                            businessName: name,
                            subdomain: subdomainEdited
                              ? f.subdomain
                              : provisionMode === 'DEMO'
                                ? `demo-${slug}`.slice(0, 38)
                                : slug,
                          }));
                        }}
                      />
                    </div>
                    <div>
                      <Label required>
                        {provisionMode === 'DEMO' ? 'Demo Subdomain' : 'Client Subdomain'}
                      </Label>
                      <Input
                        placeholder={provisionMode === 'DEMO' ? 'e.g. demo-kandy-fashion' : 'e.g. kandy-fashion'}
                        value={form.subdomain}
                        onChange={(e) => {
                          setSubdomainEdited(true);
                          setForm((f) => ({
                            ...f,
                            subdomain: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''),
                          }));
                        }}
                      />
                      {form.subdomain ? (
                        <div className="mt-0.5 text-[10px] font-mono text-slate-500 truncate">
                          https://{form.subdomain}.nexorapos.lk
                        </div>
                      ) : null}
                    </div>
                    <div>
                      <Label required>Owner / Contact Name</Label>
                      <Input
                        placeholder="e.g. Nimal Perera"
                        value={form.adminFullName}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            adminFullName: e.target.value,
                            contactName: e.target.value,
                          }))
                        }
                      />
                    </div>
                    <div>
                      <Label required>Sri Lanka Phone</Label>
                      <Input
                        placeholder="0771234567"
                        value={form.contactPhone}
                        onChange={(e) => setForm((f) => ({ ...f, contactPhone: e.target.value }))}
                      />
                    </div>
                    {provisionMode === 'CLIENT' ? (
                      <div className="sm:col-span-2">
                        <Label required>Business Address</Label>
                        <Input
                          value={form.address}
                          onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                        />
                      </div>
                    ) : null}
                    <div className="sm:col-span-2">
                      <Label required>
                        {provisionMode === 'DEMO'
                          ? 'Demo Login Email'
                          : 'Customer Login Email (Business Owner)'}
                      </Label>
                      <Input
                        type="email"
                        placeholder="owner@customer-shop.lk"
                        value={form.adminEmail}
                        onChange={(e) => setForm((f) => ({ ...f, adminEmail: e.target.value }))}
                      />
                    </div>
                    <div>
                      <Label required>
                        {provisionMode === 'DEMO' ? 'Temporary Password (10+ chars)' : 'Initial Login Password'}
                      </Label>
                      <div className="flex gap-1">
                        <Input
                          value={form.adminPassword}
                          onChange={(e) =>
                            setForm((f) => ({ ...f, adminPassword: e.target.value }))
                          }
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          title="Generate strong password"
                          onClick={() =>
                            setForm((f) => ({ ...f, adminPassword: generateStrongPassword() }))
                          }
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                    <div>
                      <Label required>Cashier Quick PIN (4-6 digits)</Label>
                      <Input
                        value={form.cashierPin}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            cashierPin: e.target.value.replace(/\D/g, '').slice(0, 6),
                          }))
                        }
                      />
                    </div>
                    {provisionMode === 'DEMO' ? (
                      <div className="sm:col-span-2">
                        <Label required>Demo Duration (Auto-Expires)</Label>
                        <select
                          className="h-9 w-full rounded border border-slate-300 px-2 text-xs bg-white"
                          value={form.demoDurationDays}
                          onChange={(e) =>
                            setForm((f) => ({ ...f, demoDurationDays: Number(e.target.value) || 7 }))
                          }
                        >
                          <option value={1}>1 Day (Quick Evaluation)</option>
                          <option value={3}>3 Days</option>
                          <option value={7}>7 Days (Standard Demo)</option>
                          <option value={14}>14 Days (Extended Trial)</option>
                          <option value={30}>30 Days (Max Trial)</option>
                        </select>
                      </div>
                    ) : (
                      <>
                        <div>
                          <Label>Branch / Terminal Limits</Label>
                          <div className="grid grid-cols-2 gap-1.5">
                            <Input
                              type="number"
                              min={1}
                              value={form.branchLimit}
                              onChange={(e) =>
                                setForm((f) => ({ ...f, branchLimit: Number(e.target.value) || 1 }))
                              }
                            />
                            <Input
                              type="number"
                              min={1}
                              value={form.terminalLimit}
                              onChange={(e) =>
                                setForm((f) => ({ ...f, terminalLimit: Number(e.target.value) || 1 }))
                              }
                            />
                          </div>
                        </div>
                        <div>
                          <Label>Setup / Annual Fee (LKR)</Label>
                          <div className="grid grid-cols-2 gap-1.5">
                            <Input
                              value={form.setupMajor}
                              onChange={(e) => setForm((f) => ({ ...f, setupMajor: e.target.value }))}
                            />
                            <Input
                              value={form.annualMajor}
                              onChange={(e) => setForm((f) => ({ ...f, annualMajor: e.target.value }))}
                            />
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  <Button
                    className="w-full"
                    variant="secondary"
                    disabled={
                      !validation.valid ||
                      !form.businessName.trim() ||
                      !form.subdomain.trim() ||
                      !form.adminEmail.trim() ||
                      !form.adminFullName.trim() ||
                      form.adminPassword.length < (provisionMode === 'DEMO' ? 10 : 8) ||
                      provisionMutation.isPending
                    }
                    onClick={() => provisionMutation.mutate()}
                  >
                    {provisionMutation.isPending
                      ? provisionMode === 'DEMO'
                        ? 'Creating Demo Workspace & Login...'
                        : 'Provisioning Customer Workspace & Login...'
                      : provisionMode === 'DEMO'
                        ? `Create ${form.demoDurationDays}-Day ${props.edition.name} Demo & Credentials`
                        : `Create ${props.edition.name} Customer & Generate Credentials`}
                  </Button>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
