import * as React from 'react';
import { PRODUCT_REGISTRY } from '@nexora/configuration';
import { formatCurrencyMinor } from '@nexora/money';
import type { ProductEditionCode } from '@nexora/types';
import { Alert, Badge, Button, Card, CardContent, DataTable, Input } from '@nexora/ui';
import {
  BookOpen,
  Boxes,
  Car,
  Coffee,
  Croissant,
  ExternalLink,
  KeyRound,
  LayoutGrid,
  List,
  Pill,
  Scissors,
  Settings2,
  Shirt,
  ShoppingBasket,
  Smartphone,
  Sparkles,
  Stethoscope,
  Store,
  UtensilsCrossed,
  Wrench,
} from 'lucide-react';
import { adminFetch } from '../lib/adminApi';

export interface AdminProductEdition {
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

const PRODUCT_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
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

function getProductIcon(code: string): React.ComponentType<{ className?: string }> {
  const def = PRODUCT_REGISTRY[code as ProductEditionCode];
  return (def?.icon ? PRODUCT_ICONS[def.icon] : undefined) ?? Store;
}

function readinessTone(status: AdminProductEdition['readinessStatus']) {
  if (status === 'AVAILABLE') return 'success' as const;
  if (status === 'TESTING') return 'info' as const;
  return 'neutral' as const;
}

export function ProductsDashboardSection(props: {
  products: AdminProductEdition[];
  onBuildProduct: (product: AdminProductEdition) => void;
  onEditProduct: (product: AdminProductEdition) => void;
}): React.JSX.Element {
  const [viewMode, setViewMode] = React.useState<'grid' | 'table'>('grid');
  const [search, setSearch] = React.useState('');
  const [boundaryFilter, setBoundaryFilter] = React.useState<'ALL' | 'COMMERCIAL' | 'HEALTHCARE'>('ALL');
  const [launchingCode, setLaunchingCode] = React.useState<string | null>(null);
  const [launchError, setLaunchError] = React.useState<string | null>(null);

  async function openBasePos(editionCode: string): Promise<void> {
    setLaunchError(null);
    setLaunchingCode(editionCode);
    // Open window synchronously before awaiting API call so browsers never block the popup
    const popup = window.open('about:blank', '_blank');
    try {
      const res = await adminFetch<{ launchUrl: string }>(
        `/control-plane/products/${editionCode}/launch-base-pos`,
        { method: 'POST' },
      );
      if (popup) {
        popup.location.href = res.launchUrl;
      } else {
        window.open(res.launchUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      popup?.close();
      setLaunchError(err instanceof Error ? err.message : 'Unable to launch POS system');
    } finally {
      setLaunchingCode(null);
    }
  }

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return props.products.filter((p) => {
      if (boundaryFilter === 'COMMERCIAL' && p.requiresHealthcareBoundary) return false;
      if (boundaryFilter === 'HEALTHCARE' && !p.requiresHealthcareBoundary) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        p.shortDescription.toLowerCase().includes(q)
      );
    });
  }, [props.products, search, boundaryFilter]);

  const totalClients = props.products.reduce((acc, p) => acc + (p._count?.clients ?? 0), 0);
  const totalDemos = props.products.reduce((acc, p) => acc + (p._count?.demoAccounts ?? 0), 0);
  const availableCount = props.products.filter((p) => p.readinessStatus === 'AVAILABLE').length;
  const healthcareCount = props.products.filter((p) => p.requiresHealthcareBoundary).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-bold text-slate-900">
            POS Product Editions Registry (Live Database)
          </h1>
          <p className="text-xs text-slate-500">
            Click any POS product name/icon to open that POS system directly, or use Build POS &amp; Login to provision a Paid Client or Temporary Demo subdomain + credentials.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Input
            aria-label="Filter POS products"
            className="h-8 w-52 text-xs"
            placeholder="Search POS product or industry..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            aria-label="Filter boundary"
            className="h-8 rounded border border-slate-300 bg-white px-2 text-xs text-slate-700"
            value={boundaryFilter}
            onChange={(e) =>
              setBoundaryFilter(e.target.value as 'ALL' | 'COMMERCIAL' | 'HEALTHCARE')
            }
          >
            <option value="ALL">All ({props.products.length})</option>
            <option value="COMMERCIAL">Commercial ({props.products.length - healthcareCount})</option>
            <option value="HEALTHCARE">Healthcare ({healthcareCount})</option>
          </select>
          <div className="flex rounded border border-slate-300 bg-white p-0.5">
            <button
              type="button"
              title="Dashboard Card View"
              onClick={() => setViewMode('grid')}
              className={`rounded px-2 py-1 text-xs flex items-center gap-1 ${
                viewMode === 'grid'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Grid
            </button>
            <button
              type="button"
              title="Compact Table View"
              onClick={() => setViewMode('table')}
              className={`rounded px-2 py-1 text-xs flex items-center gap-1 ${
                viewMode === 'table'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              Table
            </button>
          </div>
        </div>
      </div>

      {/* Live Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardContent className="py-2.5 flex items-center justify-between">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-500">POS Products</div>
              <div className="text-lg font-bold text-slate-900 tabular-nums">{props.products.length}</div>
            </div>
            <Badge tone="neutral">{availableCount} Available</Badge>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="py-2.5 flex items-center justify-between">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-500">Provisioned Clients</div>
              <div className="text-lg font-bold text-slate-900 tabular-nums">{totalClients}</div>
            </div>
            <Badge tone="success">Commercial</Badge>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="py-2.5 flex items-center justify-between">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-500">Demo &amp; Trial Accounts</div>
              <div className="text-lg font-bold text-blue-700 tabular-nums">{totalDemos}</div>
            </div>
            <Badge tone="info">Sandboxes</Badge>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="py-2.5 flex items-center justify-between">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-500">Healthcare Gated</div>
              <div className="text-lg font-bold text-red-700 tabular-nums">{healthcareCount}</div>
            </div>
            <Badge tone="danger">Isolated</Badge>
          </CardContent>
        </Card>
      </div>

      <Alert tone="info">
        Commercial Readiness Gate: The server enforces that public demonstrations cannot be
        published until a product reaches AVAILABLE status after full QA verification.
      </Alert>
      {launchError ? <Alert tone="danger">{launchError}</Alert> : null}

      {viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {filtered.map((p) => {
            const Icon = getProductIcon(p.code);
            const configDef = PRODUCT_REGISTRY[p.code as ProductEditionCode];
            const features = (configDef?.keyFeatures ?? []).slice(0, 3);
            return (
              <Card
                key={p.id}
                data-edition={p.code}
                className="flex flex-col justify-between border-slate-200 hover:border-slate-300"
              >
                <CardContent className="p-3.5 flex flex-col gap-3 flex-1">
                  {/* Card Header: Icon Badge + Name (opens Base POS directly without login/optional modules) */}
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      disabled={launchingCode === p.code}
                      onClick={() => void openBasePos(p.code)}
                      title={`Open ${p.name} (Core POS & ${p.category} functions only)`}
                      className="group flex items-start gap-2.5 min-w-0 text-left disabled:opacity-60"
                    >
                      <span
                        className={`h-10 w-10 rounded-md shrink-0 flex items-center justify-center text-white ${
                          p.requiresHealthcareBoundary
                            ? 'bg-red-900 group-hover:bg-red-800'
                            : 'bg-slate-900 group-hover:bg-blue-700'
                        }`}
                      >
                        <Icon className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 block">
                        <span className="flex items-center gap-1.5">
                          <span className="text-[10px] font-mono font-semibold text-slate-400">
                            {String(p.displayOrder).padStart(2, '0')}
                          </span>
                          <span className="text-sm font-bold text-slate-900 group-hover:text-blue-700 group-hover:underline truncate">
                            {p.name}
                          </span>
                          <ExternalLink className="h-3 w-3 shrink-0 text-slate-400 group-hover:text-blue-700" />
                        </span>
                        <span className="block text-[11px] text-slate-500 truncate">{p.category}</span>
                      </span>
                    </button>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <Badge tone={readinessTone(p.readinessStatus)}>{p.readinessStatus}</Badge>
                      {p.requiresHealthcareBoundary ? (
                        <Badge tone="danger">HEALTHCARE</Badge>
                      ) : null}
                    </div>
                  </div>

                  {/* Description & Key Highlights */}
                  <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                    {p.shortDescription || configDef?.shortDescription}
                  </p>

                  {features.length > 0 ? (
                    <ul className="space-y-1 text-[11px] text-slate-600 border-t border-slate-100 pt-2">
                      {features.map((feat) => (
                        <li key={feat} className="truncate">
                          <span className="text-blue-700 font-bold mr-1">•</span>
                          {feat}
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  {/* Real DB Metrics & Pricing Strip */}
                  <div className="mt-auto grid grid-cols-3 gap-1.5 rounded bg-slate-50 border border-slate-200/80 px-2.5 py-1.5 text-[11px]">
                    <div>
                      <div className="text-slate-500">Clients / Demos</div>
                      <div className="font-semibold text-slate-900 tabular-nums">
                        {p._count?.clients ?? 0} / {p._count?.demoAccounts ?? 0}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Setup Fee</div>
                      <div className="font-semibold text-slate-900 tabular-nums truncate">
                        {formatCurrencyMinor(p.setupFeeMinor, 'LKR')}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Annual / Portal</div>
                      <div className="font-semibold text-slate-900 tabular-nums truncate">
                        {p.demoPublished ? 'Public' : 'Private'}
                      </div>
                    </div>
                  </div>

                  {/* Primary Action Bar */}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="w-full justify-center"
                      onClick={() => props.onBuildProduct(p)}
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Build POS &amp; Login
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full justify-center"
                      onClick={() => props.onEditProduct(p)}
                    >
                      <Settings2 className="h-3.5 w-3.5" />
                      Readiness &amp; Pricing
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
          {filtered.length === 0 ? (
            <div className="col-span-full rounded border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
              No POS products match your search filter.
            </div>
          ) : null}
        </div>
      ) : (
        <DataTable>
          <thead className="bg-slate-50 border-b text-xs text-slate-600">
            <tr>
              <th className="px-3 py-2">#</th>
              <th className="px-3 py-2">Product</th>
              <th className="px-3 py-2">Boundary</th>
              <th className="px-3 py-2">Readiness</th>
              <th className="px-3 py-2 text-right">Clients / Demos</th>
              <th className="px-3 py-2 text-right">Setup / Annual</th>
              <th className="px-3 py-2">Demo</th>
              <th className="px-3 py-2 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y text-xs">
            {filtered.map((p) => {
              const Icon = getProductIcon(p.code);
              return (
                <tr key={p.id}>
                  <td className="px-3 py-2 tabular-nums">
                    {String(p.displayOrder).padStart(2, '0')}
                  </td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      disabled={launchingCode === p.code}
                      onClick={() => void openBasePos(p.code)}
                      title={`Open ${p.name} (Core POS & ${p.category} functions only)`}
                      className="group flex items-center gap-2.5 text-left disabled:opacity-60"
                    >
                      <span
                        className={`h-8 w-8 rounded shrink-0 flex items-center justify-center text-white ${
                          p.requiresHealthcareBoundary
                            ? 'bg-red-900 group-hover:bg-red-800'
                            : 'bg-slate-900 group-hover:bg-blue-700'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <div>
                        <span className="inline-flex items-center gap-1 text-blue-700 group-hover:underline font-semibold">
                          {p.name}
                          <ExternalLink className="h-3 w-3 text-slate-400 group-hover:text-blue-700" />
                        </span>
                        <div className="text-[11px] font-normal text-slate-500">{p.category}</div>
                      </div>
                    </button>
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={p.requiresHealthcareBoundary ? 'danger' : 'neutral'}>
                      {p.requiresHealthcareBoundary ? 'HEALTHCARE' : 'COMMERCIAL'}
                    </Badge>
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={readinessTone(p.readinessStatus)}>{p.readinessStatus}</Badge>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {p._count?.clients ?? 0} / {p._count?.demoAccounts ?? 0}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCurrencyMinor(p.setupFeeMinor, 'LKR')} /{' '}
                    {formatCurrencyMinor(p.annualFeeMinor, 'LKR')}
                  </td>
                  <td className="px-3 py-2">{p.demoPublished ? 'Published' : 'Private'}</td>
                  <td className="px-3 py-2 text-right space-x-1 whitespace-nowrap">
                    <Button size="sm" variant="secondary" onClick={() => props.onBuildProduct(p)}>
                      Build POS &amp; Login
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => props.onEditProduct(p)}>
                      Readiness &amp; Pricing
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </DataTable>
      )}
    </div>
  );
}
