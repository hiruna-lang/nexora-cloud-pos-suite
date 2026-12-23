/// <reference types="vite/client" />
import * as React from 'react';
import { ALL_PRODUCT_EDITIONS, type ProductEditionDefinition } from '@nexora/configuration';
import type { ProductEditionCode } from '@nexora/types';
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
import {
  BookOpen,
  Boxes,
  Car,
  Check,
  Coffee,
  Croissant,
  ExternalLink,
  Pill,
  Scissors,
  ShieldCheck,
  Shirt,
  ShoppingBasket,
  Smartphone,
  Sparkles,
  Stethoscope,
  Store,
  UtensilsCrossed,
  Wrench,
} from 'lucide-react';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:4000/api/v1';
const POS_WEB_BASE = import.meta.env.VITE_POS_WEB_ORIGIN ?? 'http://localhost:5173';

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

export function App(): React.JSX.Element {
  const [selectedForTrial, setSelectedForTrial] = React.useState<ProductEditionDefinition | null>(
    null,
  );
  const [liveCatalog, setLiveCatalog] = React.useState<
    Array<{
      code: string;
      readinessStatus: ProductEditionDefinition['readinessStatus'];
      demoAvailable: boolean;
      demoLaunchUrl: string | null;
    }>
  >([]);
  const [trialInviteState, setTrialInviteState] = React.useState<{
    loading: boolean;
    error?: string;
    data?: {
      businessName: string;
      subdomain: string;
      productName: string;
      status: string;
      expiresAt: string;
      maxRecords: number;
      isHealthcareSampleOnly: boolean;
      workspaceUrl: string | null;
    };
  } | null>(null);
  const [filterMode, setFilterMode] = React.useState<'ALL' | 'LIVE_DEMO'>('ALL');

  React.useEffect(() => {
    void fetch(`${API_BASE}/public/demo-portal/catalog`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { products?: typeof liveCatalog } | null) => {
        if (body?.products) setLiveCatalog(body.products);
      })
      .catch(() => {
        // Fallback to static registry only when API is unreachable
      });

    const params = new URLSearchParams(window.location.search);
    const token = params.get('trialToken');
    if (token) {
      setTrialInviteState({ loading: true });
      void fetch(`${API_BASE}/public/demo-portal/trial-invite/${encodeURIComponent(token)}`)
        .then(async (r) => {
          const payload = (await r.json()) as { message?: string } & NonNullable<
            NonNullable<typeof trialInviteState>['data']
          >;
          if (!r.ok) throw new Error(payload.message ?? 'Invalid trial invitation link');
          setTrialInviteState({ loading: false, data: payload });
        })
        .catch((err) => {
          setTrialInviteState({
            loading: false,
            error: err instanceof Error ? err.message : 'Unable to verify invitation token',
          });
        });
    }
  }, []);

  const mergedProducts = React.useMemo(() => {
    const map = new Map(liveCatalog.map((item) => [item.code, item]));
    return ALL_PRODUCT_EDITIONS.map((p) => {
      const live = map.get(p.code);
      if (!live) return p;
      return {
        ...p,
        readinessStatus: live.readinessStatus,
        demoPublished: live.demoAvailable,
      };
    });
  }, [liveCatalog]);
  const [formState, setFormState] = React.useState({
    businessName: '',
    contactName: '',
    contactEmail: '',
    contactPhone: '',
    durationDays: 7,
    marketingOptIn: false,
    consentAccepted: false,
  });
  const [submitting, setSubmitting] = React.useState(false);
  const [submitFeedback, setSubmitFeedback] = React.useState<{
    tone: 'success' | 'danger';
    text: string;
  } | null>(null);

  const visibleProducts =
    filterMode === 'LIVE_DEMO'
      ? mergedProducts.filter((p) => p.demoPublished)
      : mergedProducts;

  async function submitTrialRequest(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!selectedForTrial) return;
    setSubmitting(true);
    setSubmitFeedback(null);
    try {
      const res = await fetch(`${API_BASE}/public/demo-portal/trial-requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formState,
          productEditionCode: selectedForTrial.code as ProductEditionCode,
        }),
      });
      const body = (await res.json()) as { message?: string };
      if (!res.ok) {
        throw new Error(body.message ?? `Request failed (${res.status})`);
      }
      setSubmitFeedback({
        tone: 'success',
        text:
          body.message ??
          'Private trial request registered. Nexora Digital Solutions will contact you with your isolated trial URL.',
      });
    } catch (err) {
      setSubmitFeedback({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Unable to submit trial request',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <header className="bg-slate-900 text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-bold tracking-wider uppercase">
              Nexora Digital Solutions — Sri Lanka
            </div>
            <div className="text-xs text-slate-300">
              Nexora Cloud POS Suite • Commercial Product Demonstrations & Trials
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <Button
              size="sm"
              variant={filterMode === 'ALL' ? 'secondary' : 'outline'}
              onClick={() => setFilterMode('ALL')}
            >
              All 15 Products
            </Button>
            <Button
              size="sm"
              variant={filterMode === 'LIVE_DEMO' ? 'secondary' : 'outline'}
              onClick={() => setFilterMode('LIVE_DEMO')}
            >
              Live Demo Ready ({mergedProducts.filter((p) => p.demoPublished).length})
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-6 space-y-5">
        {trialInviteState ? (
          <Card>
            <CardHeader>
              <CardTitle>Private Trial Workspace Invitation</CardTitle>
              {trialInviteState.data ? (
                <Badge tone={trialInviteState.data.status === 'ACTIVE' ? 'success' : 'danger'}>
                  {trialInviteState.data.status}
                </Badge>
              ) : null}
            </CardHeader>
            <CardContent className="text-xs space-y-2">
              {trialInviteState.loading ? (
                <p className="text-slate-600">Verifying secure SHA-256 invitation token...</p>
              ) : trialInviteState.error ? (
                <Alert tone="danger">{trialInviteState.error}</Alert>
              ) : trialInviteState.data ? (
                <>
                  <div className="font-semibold text-slate-900">
                    {trialInviteState.data.businessName} — {trialInviteState.data.productName}
                  </div>
                  <div className="text-slate-600">
                    Isolated Subdomain: <code>{trialInviteState.data.subdomain}</code> • Usage Quota:{' '}
                    {trialInviteState.data.maxRecords} records • Expires:{' '}
                    {new Date(trialInviteState.data.expiresAt).toLocaleString()}
                  </div>
                  {trialInviteState.data.workspaceUrl ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        window.open(
                          trialInviteState.data?.workspaceUrl ?? POS_WEB_BASE,
                          '_blank',
                          'noopener,noreferrer',
                        )
                      }
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open Isolated Trial Workspace
                    </Button>
                  ) : (
                    <Alert tone="danger">
                      This private trial invitation has expired, been revoked, or was converted to a
                      production account.
                    </Alert>
                  )}
                </>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        <div className="rounded border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-lg font-bold text-slate-900">
              Cloud-Based POS Products Engineered for Sri Lankan Businesses
            </h1>
            <p className="mt-1 text-xs text-slate-600">
              Every live demonstration runs on our real multi-tenant application engine inside an
              isolated sandbox database (watermarked demo receipts, zero access to commercial
              production data). Products currently under active engineering are clearly marked rather
              than advertised prematurely.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-700">
            <ShieldCheck className="h-4 w-4 text-emerald-700" />
            <span>LKR • Asia/Colombo • Isolated Databases</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleProducts.map((product) => {
            const Icon = PRODUCT_ICONS[product.icon] ?? Store;
            const statusTone =
              product.readinessStatus === 'AVAILABLE'
                ? 'success'
                : product.demoPublished
                  ? 'info'
                  : 'neutral';
            const statusLabel = product.demoPublished
              ? `Live Demo (${product.readinessStatus})`
              : product.readinessStatus.replace('_', ' ');

            return (
              <Card key={product.code} className="flex flex-col">
                <CardHeader>
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="p-1.5 rounded bg-slate-900 text-white shrink-0">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <CardTitle className="truncate">{product.name}</CardTitle>
                      <div className="text-[11px] text-slate-500">{product.category}</div>
                    </div>
                  </div>
                  <Badge tone={statusTone}>{statusLabel}</Badge>
                </CardHeader>

                <CardContent className="flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-2.5">
                    <p className="text-xs text-slate-600">{product.shortDescription}</p>
                    <ul className="space-y-1 text-xs text-slate-700">
                      {product.keyFeatures.map((feat) => (
                        <li key={feat} className="flex items-start gap-1.5">
                          <Check className="h-3.5 w-3.5 text-blue-700 shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                    {product.requiresHealthcareBoundary ? (
                      <div className="text-[11px] font-medium text-red-800 bg-red-50 border border-red-200 rounded px-2 py-1">
                        Dedicated healthcare security boundary & regulatory review required prior to
                        clinical deployment.
                      </div>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200">
                    {product.demoPublished ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        className="flex-1"
                        onClick={() =>
                          window.open(
                            `${POS_WEB_BASE}/?edition=${product.code}&mode=demo`,
                            '_blank',
                            'noopener,noreferrer',
                          )
                        }
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Launch Live Demo
                      </Button>
                    ) : import.meta.env.DEV &&
                      (window.location.hostname === 'localhost' ||
                        window.location.hostname === '127.0.0.1') ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1"
                        title="Local developer sandbox only — not a published demo and not available in production builds."
                        onClick={() =>
                          window.open(
                            `${POS_WEB_BASE}/?edition=${product.code}&mode=demo`,
                            '_blank',
                            'noopener,noreferrer',
                          )
                        }
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open Dev Sandbox (Local)
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" className="flex-1" disabled>
                        Demo Pending QA
                      </Button>
                    )}

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSubmitFeedback(null);
                        setSelectedForTrial(product);
                      }}
                    >
                      Request Private Trial
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white py-4 text-center text-xs text-slate-500">
        © {new Date().getFullYear()} Nexora Digital Solutions, Sri Lanka — Nexora Cloud POS Suite.
        Book a Guided Demonstration: sales@nexorapos.lk
      </footer>

      <Modal
        open={Boolean(selectedForTrial)}
        title={
          selectedForTrial
            ? `Request Isolated Private Trial — ${selectedForTrial.name}`
            : 'Request Private Trial'
        }
        onClose={() => setSelectedForTrial(null)}
      >
        {submitFeedback ? (
          <Alert tone={submitFeedback.tone} className="mb-3">
            {submitFeedback.text}
          </Alert>
        ) : null}

        <form onSubmit={(e) => void submitTrialRequest(e)} className="space-y-3 text-xs">
          <div>
            <Label htmlFor="tBiz" required>
              Business Name
            </Label>
            <Input
              id="tBiz"
              value={formState.businessName}
              onChange={(e) => setFormState((p) => ({ ...p, businessName: e.target.value }))}
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="tName" required>
                Contact Person
              </Label>
              <Input
                id="tName"
                value={formState.contactName}
                onChange={(e) => setFormState((p) => ({ ...p, contactName: e.target.value }))}
                required
              />
            </div>
            <div>
              <Label htmlFor="tPhone" required>
                Sri Lanka Telephone
              </Label>
              <Input
                id="tPhone"
                placeholder="0771234567"
                value={formState.contactPhone}
                onChange={(e) => setFormState((p) => ({ ...p, contactPhone: e.target.value }))}
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="tEmail" required>
                Work Email
              </Label>
              <Input
                id="tEmail"
                type="email"
                value={formState.contactEmail}
                onChange={(e) => setFormState((p) => ({ ...p, contactEmail: e.target.value }))}
                required
              />
            </div>
            <div>
              <Label htmlFor="tDays">Requested Duration</Label>
              <select
                id="tDays"
                className="h-9 w-full rounded border border-slate-300 px-2 text-sm"
                value={formState.durationDays}
                onChange={(e) =>
                  setFormState((p) => ({ ...p, durationDays: Number(e.target.value) }))
                }
              >
                <option value={1}>1-Day Evaluation</option>
                <option value={7}>7-Day Private Trial</option>
                <option value={14}>14-Day Extended Trial</option>
              </select>
            </div>
          </div>

          <label className="flex items-start gap-2 pt-1">
            <input
              type="checkbox"
              checked={formState.consentAccepted}
              onChange={(e) => setFormState((p) => ({ ...p, consentAccepted: e.target.checked }))}
              required
            />
            <span>
              I explicitly consent to Nexora Digital Solutions storing these details strictly to
              provision and support this temporary private trial.
            </span>
          </label>

          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={formState.marketingOptIn}
              onChange={(e) => setFormState((p) => ({ ...p, marketingOptIn: e.target.checked }))}
            />
            <span>Optional: Notify me when additional POS editions launch.</span>
          </label>

          <div className="pt-2 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setSelectedForTrial(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="secondary" disabled={submitting}>
              {submitting ? 'Submitting...' : 'Submit Trial Request'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
