/// <reference types="vite/client" />
import * as React from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Link,
  Navigate,
  Route,
  Routes,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import type { ProductEditionCode } from '@nexora/types';
import { requestPrivateTrialSchema } from '@nexora/validation';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ErrorState,
  Input,
  Label,
  Modal,
  SearchInput,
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
import {
  ApiConnectionError,
  catalogSchema,
  getApiUrl,
  isSafeWorkspaceUrl,
  requestJson,
  trialInviteSchema,
  trialRequestResponseSchema,
  type CatalogProduct,
} from './api';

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

type PortalProduct = CatalogProduct;

type TrialForm = {
  businessName: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  durationChoice: '1' | '7' | '14' | 'custom';
  customDurationDays: string;
  marketingOptIn: boolean;
  consentAccepted: boolean;
};

const EMPTY_TRIAL_FORM: TrialForm = {
  businessName: '',
  contactName: '',
  contactEmail: '',
  contactPhone: '',
  durationChoice: '7',
  customDurationDays: '',
  marketingOptIn: false,
  consentAccepted: false,
};

const CUSTOMER_RESOURCES = [
  {
    id: 'trial-request',
    question: 'What happens after I request a private trial?',
    answer:
      'Nexora reviews the request. The portal receipt is not trial activation; access details are provided only after approval and provisioning.',
    keywords: 'request receipt approval provisioning',
  },
  {
    id: 'demo-data',
    question: 'Can I enter real customer or payment data into a demo?',
    answer:
      'No. Public demos use isolated demo access. Do not enter real customer, payment-card, or healthcare information into a demo or trial.',
    keywords: 'privacy data card patient safety',
  },
  {
    id: 'healthcare',
    question: 'Can Pharmacy or Clinic be used with real patient data?',
    answer:
      'No. These editions remain restricted to fictional data pending the required clinical, regulatory, privacy, and infrastructure reviews.',
    keywords: 'healthcare pharmacy clinic PHI',
  },
  {
    id: 'keyboard',
    question: 'Which keyboard shortcuts help at the POS?',
    answer:
      'F2 focuses barcode entry, Enter adds the scanned item while the barcode field is active, F8 opens payment settlement, and Escape closes an active dialog.',
    keywords: 'keyboard shortcut cashier barcode payment dialog F2 F8 Escape Enter',
  },
  {
    id: 'printer',
    question: 'How do I set up a receipt or kitchen printer?',
    answer:
      'Browser printing uses the operating system printer driver. For silent ESC/POS printing, use the approved loopback print bridge. Confirm paper width, printer routing, and Sinhala/Tamil raster support with your Nexora onboarding contact.',
    keywords: 'printer receipt kitchen KOT BOT 58mm 80mm ESC POS setup',
  },
  {
    id: 'expiry',
    question: 'What if my invitation is expired or my trial is ending?',
    answer:
      'An expired or revoked invitation cannot open a workspace. Contact Nexora to request a review or extension; the portal does not extend trials automatically.',
    keywords: 'expired expiry renew extend invitation trial',
  },
  {
    id: 'conversion',
    question: 'What happens when a trial is converted to a paid workspace?',
    answer:
      'Conversion requires Nexora approval and a separately provisioned production workspace. Demo transactions are not automatically copied to production; ask your onboarding contact about any required data export.',
    keywords: 'convert paid production migration transactions onboarding',
  },
  {
    id: 'support',
    question: 'How do I contact Nexora support?',
    answer:
      'Email sales@nexorapos.lk with your business name, product edition, and a description of the issue. Do not include passwords, payment-card details, or patient information.',
    keywords: 'contact support request help',
  },
] as const;

function usePortalCatalog() {
  return useQuery({
    queryKey: ['public-demo-catalog'],
    queryFn: async () => catalogSchema.parse(await requestJson(getApiUrl('/public/demo-portal/catalog'))),
  });
}

function readinessTone(status: PortalProduct['readinessStatus']): 'success' | 'warning' | 'neutral' {
  if (status === 'AVAILABLE') return 'success';
  if (status === 'IN_DEVELOPMENT' || status === 'PLANNED') return 'warning';
  return 'neutral';
}

function CataloguePage(): React.JSX.Element {
  const [searchParams, setSearchParams] = useSearchParams();
  const inviteToken = searchParams.get('trialToken')?.trim() ?? '';
  const trialProductCode = searchParams.get('trialProduct');
  const [selectedForTrial, setSelectedForTrial] = React.useState<PortalProduct | null>(null);
  const [comparisonCodes, setComparisonCodes] = React.useState<string[]>([]);
  const [helpSearch, setHelpSearch] = React.useState('');
  const [needsCategory, setNeedsCategory] = React.useState('');
  const [needsFeatures, setNeedsFeatures] = React.useState<string[]>([]);
  const [questionnaireSubmitted, setQuestionnaireSubmitted] = React.useState(false);
  const [filterMode, setFilterMode] = React.useState<'ALL' | 'LIVE_DEMO'>('ALL');
  const [searchText, setSearchText] = React.useState('');
  const [selectedCategory, setSelectedCategory] = React.useState('ALL');
  const [formState, setFormState] = React.useState<TrialForm>(EMPTY_TRIAL_FORM);
  const [formErrors, setFormErrors] = React.useState<Record<string, string>>({});
  const [submittedRequestId, setSubmittedRequestId] = React.useState<string | null>(null);

  const catalogQuery = usePortalCatalog();

  const inviteQuery = useQuery({
    queryKey: ['private-trial-invite', inviteToken],
    enabled: inviteToken.length > 0 && inviteToken.length <= 256,
    queryFn: async () =>
      trialInviteSchema.parse(
        await requestJson(
          getApiUrl(`/public/demo-portal/trial-invite/${encodeURIComponent(inviteToken)}`),
        ),
      ),
    retry: false,
  });

  const trialMutation = useMutation({
    mutationFn: async (body: ReturnType<typeof requestPrivateTrialSchema.parse>) =>
      trialRequestResponseSchema.parse(
        await requestJson(getApiUrl('/public/demo-portal/trial-requests'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
      ),
    onSuccess: (result) => setSubmittedRequestId(result.requestId),
  });
  const requestStatusUnknown = trialMutation.error instanceof ApiConnectionError;

  const products = catalogQuery.data?.products ?? [];
  const categories = React.useMemo(
    () => [...new Set(products.map((product) => product.category))].sort((a, b) => a.localeCompare(b)),
    [products],
  );
  const questionnaireFeatures = React.useMemo(
    () =>
      [...new Set(
        products
          .filter((product) => product.category === needsCategory)
          .flatMap((product) => product.keyFeatures),
      )].sort((a, b) => a.localeCompare(b)),
    [needsCategory, products],
  );
  const questionnaireMatches = React.useMemo(
    () =>
      products.filter(
        (product) =>
          product.category === needsCategory &&
          needsFeatures.every((feature) => product.keyFeatures.includes(feature)),
      ),
    [needsCategory, needsFeatures, products],
  );
  const visibleResources = React.useMemo(() => {
    const query = helpSearch.trim().toLocaleLowerCase();
    if (!query) return CUSTOMER_RESOURCES;
    return CUSTOMER_RESOURCES.filter((resource) =>
      `${resource.question} ${resource.answer} ${resource.keywords}`
        .toLocaleLowerCase()
        .includes(query),
    );
  }, [helpSearch]);
  const visibleProducts = React.useMemo(() => {
    const query = searchText.trim().toLocaleLowerCase();
    return products.filter((product) => {
      const matchesMode = filterMode === 'ALL' || product.demoAvailable;
      const matchesCategory =
        selectedCategory === 'ALL' || product.category === selectedCategory;
      const searchableText = [
        product.name,
        product.category,
        product.shortDescription,
        ...product.keyFeatures,
      ]
        .join(' ')
        .toLocaleLowerCase();
      return matchesMode && matchesCategory && (!query || searchableText.includes(query));
    });
  }, [filterMode, products, searchText, selectedCategory]);

  function closeTrialDialog(): void {
    if (trialMutation.isPending) return;
    setSelectedForTrial(null);
    setFormState(EMPTY_TRIAL_FORM);
    setFormErrors({});
    setSubmittedRequestId(null);
    trialMutation.reset();
  }

  function updateForm<K extends keyof TrialForm>(key: K, value: TrialForm[K]): void {
    setFormState((previous) => ({ ...previous, [key]: value }));
    setFormErrors((previous) => ({ ...previous, [key]: '' }));
  }

  async function submitTrialRequest(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!selectedForTrial || submittedRequestId || trialMutation.isPending) return;

    const durationDays =
      formState.durationChoice === 'custom'
        ? Number(formState.customDurationDays)
        : Number(formState.durationChoice);
    const result = requestPrivateTrialSchema.safeParse({
      businessName: formState.businessName,
      contactName: formState.contactName,
      contactEmail: formState.contactEmail,
      contactPhone: formState.contactPhone,
      durationDays,
      marketingOptIn: formState.marketingOptIn,
      consentAccepted: formState.consentAccepted,
      productEditionCode: selectedForTrial.code as ProductEditionCode,
    });
    if (!result.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of result.error.issues) {
        const field = String(issue.path[0] ?? 'form');
        nextErrors[field] ??=
          field === 'durationDays' && formState.durationChoice === 'custom'
            ? 'Enter a whole number from 1 to 30 days.'
            : issue.message;
      }
      setFormErrors(nextErrors);
      return;
    }

    setFormErrors({});
    trialMutation.mutate(result.data);
  }

  function openTrialDialog(product: PortalProduct): void {
    setFormState(EMPTY_TRIAL_FORM);
    setFormErrors({});
    setSubmittedRequestId(null);
    trialMutation.reset();
    setSelectedForTrial(product);
  }

  React.useEffect(() => {
    if (!trialProductCode || products.length === 0) return;
    const product = products.find((item) => item.code === trialProductCode);
    if (product && !product.requiresHealthcareBoundary) {
      setFormState(EMPTY_TRIAL_FORM);
      setFormErrors({});
      setSubmittedRequestId(null);
      trialMutation.reset();
      setSelectedForTrial(product);
    }
    setSearchParams(
      (previous) => {
        previous.delete('trialProduct');
        return previous;
      },
      { replace: true },
    );
  }, [products, setSearchParams, trialMutation, trialProductCode]);

  const invite = inviteQuery.data;
  const inviteWorkspaceUrl = isSafeWorkspaceUrl(invite?.workspaceUrl ?? null)
    ? invite?.workspaceUrl ?? null
    : null;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:ring-2 focus:ring-blue-600"
      >
        Skip to content
      </a>

      <header className="bg-slate-900 text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-sm font-bold tracking-wider uppercase">
              Nexora Digital Solutions — Sri Lanka
            </div>
            <div className="text-xs text-slate-300">
              Nexora Cloud POS Suite • Product catalogue and private trials
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Button
              size="sm"
              variant={filterMode === 'ALL' ? 'secondary' : 'outline'}
              aria-pressed={filterMode === 'ALL'}
              onClick={() => setFilterMode('ALL')}
            >
              All 15 Products
            </Button>
            <Button
              size="sm"
              variant={filterMode === 'LIVE_DEMO' ? 'secondary' : 'outline'}
              aria-pressed={filterMode === 'LIVE_DEMO'}
              onClick={() => setFilterMode('LIVE_DEMO')}
            >
              Published Demos ({products.filter((product) => product.demoAvailable).length})
            </Button>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="flex-1 max-w-7xl w-full mx-auto px-4 py-6 space-y-5"
      >
        {catalogQuery.isPending ? (
          <p role="status" className="text-sm text-slate-600">
            Loading the approved product catalogue…
          </p>
        ) : null}
        {catalogQuery.isError && catalogQuery.data ? (
          <Alert tone="warning" title="Live catalogue is unavailable">
            The latest catalogue could not be refreshed; the last successful API response is shown.
            {' '}Details: {catalogQuery.error.message}
          </Alert>
        ) : null}

        {inviteToken ? (
          <Card aria-labelledby="invite-title">
            <CardHeader>
              <CardTitle id="invite-title">Private Trial Workspace Invitation</CardTitle>
              {invite ? (
                <Badge tone={invite.status === 'ACTIVE' ? 'success' : 'danger'}>
                  {invite.status}
                </Badge>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {inviteToken.length > 256 ? (
                <Alert tone="danger">This invitation link is invalid or too long.</Alert>
              ) : inviteQuery.isPending ? (
                <p role="status" className="text-slate-600">
                  Verifying the private invitation…
                </p>
              ) : inviteQuery.isError ? (
                <Alert tone="danger" title="Invitation could not be verified">
                  {inviteQuery.error.message}
                </Alert>
              ) : invite ? (
                <>
                  <p className="font-semibold text-slate-900">
                    {invite.businessName} — {invite.productName}
                  </p>
                  <p className="text-slate-600">
                    Trial expires{' '}
                    <time dateTime={invite.expiresAt}>
                      {new Intl.DateTimeFormat('en-LK', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                        timeZone: 'Asia/Colombo',
                      }).format(new Date(invite.expiresAt))}{' '}
                      (Asia/Colombo)
                    </time>
                    . Workspace limit: {invite.maxRecords.toLocaleString('en-LK')} records.
                  </p>
                  {invite.isHealthcareSampleOnly ? (
                    <Alert tone="warning" title="Fictional healthcare sandbox only">
                      This workspace is restricted to fictional sample data. Do not enter real
                      patient information.
                    </Alert>
                  ) : null}
                  {inviteWorkspaceUrl ? (
                    <a
                      className="inline-flex h-8 items-center justify-center gap-1.5 rounded border border-blue-700 bg-blue-700 px-2.5 text-xs font-medium text-white hover:bg-blue-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1"
                      href={inviteWorkspaceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      Open Private Trial Workspace
                    </a>
                  ) : (
                    <Alert tone="danger">
                      This invitation has expired, been revoked, or does not have a safe workspace
                      address.
                    </Alert>
                  )}
                  <p className="text-xs text-slate-500">
                    Invite token is validated by the service and is never shown back on this page.
                  </p>
                </>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        <section
          aria-labelledby="intro-title"
          className="rounded border border-slate-200 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="max-w-3xl">
            <h1 id="intro-title" className="text-lg font-bold text-slate-900">
              Cloud POS products for Sri Lankan businesses
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Explore approved product information and current readiness. Only editions explicitly
              marked as published can launch a public demo; unpublished and healthcare products are
              not advertised as available.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-700 sm:shrink-0">
            <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            <span>LKR • Asia/Colombo • Isolated demo and trial data</span>
          </div>
        </section>

        <section aria-labelledby="finder-title" className="rounded border border-slate-200 bg-white p-4">
          <div className="mb-3">
            <h2 id="finder-title" className="text-sm font-semibold text-slate-900">
              Find a product for your business
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Search approved descriptions and features, or filter by business category. This
              finder narrows the catalogue; it does not determine edition compatibility.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <SearchInput
                id="product-search"
                label="Search products and features"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                onClear={() => setSearchText('')}
                placeholder="For example: barcode, appointments, kitchen"
              />
            </div>
            <div>
              <Label htmlFor="business-category">Business category</Label>
              <select
                id="business-category"
                className="h-9 w-full rounded border border-slate-300 bg-white px-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                value={selectedCategory}
                onChange={(event) => setSelectedCategory(event.target.value)}
              >
                <option value="ALL">All business categories</option>
                {categories.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="mt-3 text-xs text-slate-600" aria-live="polite">
            Showing {visibleProducts.length} of {products.length} products
          </p>
        </section>

        {catalogQuery.data ? (
          <section
            aria-labelledby="needs-title"
            className="rounded border border-slate-200 bg-white p-4"
          >
            <h2 id="needs-title" className="text-sm font-semibold text-slate-900">
              Tell us what your business needs
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              This questionnaire finds catalogue entries in the selected category that list every
              chosen feature. It does not verify module compatibility or recommend a commercial plan.
            </p>
            <div className="mt-3 max-w-xl">
              <Label htmlFor="needs-category" required>
                Business needs category
              </Label>
              <select
                id="needs-category"
                className="h-9 w-full rounded border border-slate-300 bg-white px-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                value={needsCategory}
                onChange={(event) => {
                  setNeedsCategory(event.target.value);
                  setNeedsFeatures([]);
                  setQuestionnaireSubmitted(false);
                }}
              >
                <option value="">Choose a business category</option>
                {categories.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </div>
            {needsCategory ? (
              <fieldset className="mt-3">
                <legend className="text-xs font-semibold text-slate-700">
                  Priority features from the current catalogue
                </legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {questionnaireFeatures.map((feature) => (
                    <label
                      key={feature}
                      className="flex items-start gap-2 text-xs text-slate-700"
                    >
                      <input
                        className="mt-0.5 h-4 w-4 accent-blue-700 focus-visible:ring-2 focus-visible:ring-blue-600"
                        type="checkbox"
                        checked={needsFeatures.includes(feature)}
                        onChange={(event) => {
                          setNeedsFeatures((current) =>
                            event.target.checked
                              ? [...current, feature]
                              : current.filter((item) => item !== feature),
                          );
                          setQuestionnaireSubmitted(false);
                        }}
                      />
                      {feature}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}
            <Button
              className="mt-3"
              size="sm"
              variant="secondary"
              disabled={!needsCategory}
              onClick={() => setQuestionnaireSubmitted(true)}
            >
              Find possible catalogue matches
            </Button>
            {questionnaireSubmitted ? (
              <div className="mt-3 border-t border-slate-200 pt-3" role="status" aria-live="polite">
                <p className="text-xs text-slate-600">
                  Possible catalogue matches only — confirm edition/module compatibility and
                  entitlements with Nexora before purchase.
                </p>
                {questionnaireMatches.length > 0 ? (
                  <ul className="mt-2 space-y-1">
                    {questionnaireMatches.map((product) => (
                      <li key={product.code}>
                        <Link
                          className="text-sm font-medium text-blue-700 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                          to={`/products/${encodeURIComponent(product.code)}`}
                        >
                          {product.name}
                        </Link>
                        <span className="ml-2 text-xs text-slate-600">
                          {product.readinessStatus.replaceAll('_', ' ')}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-slate-700">
                    No catalogue entry in this category lists all selected features.
                  </p>
                )}
              </div>
            ) : null}
          </section>
        ) : null}

        {!catalogQuery.data && catalogQuery.isError ? (
          <ErrorState
            title="Live catalogue is unavailable"
            description="Product details and trial actions are hidden until the approved catalogue can be loaded."
            action={
              <Button
                size="sm"
                variant="outline"
                onClick={() => void catalogQuery.refetch()}
              >
                Retry catalogue
              </Button>
            }
          />
        ) : catalogQuery.data && visibleProducts.length > 0 ? (
          <section aria-label="Product catalogue" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {visibleProducts.map((product) => {
              const Icon = PRODUCT_ICONS[product.icon] ?? Store;
              const launchUrl =
                product.demoAvailable
                  ? isSafeWorkspaceUrl(product.demoLaunchUrl)
                    ? product.demoLaunchUrl
                    : null
                  : null;

              return (
                <Card key={product.code} className="flex flex-col">
                  <CardHeader className="items-start gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="p-1.5 rounded bg-slate-900 text-white shrink-0">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <CardTitle className="truncate">
                          <Link
                            className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                            to={`/products/${encodeURIComponent(product.code)}`}
                          >
                            {product.name}
                          </Link>
                        </CardTitle>
                        <div className="text-xs text-slate-500">{product.category}</div>
                      </div>
                    </div>
                    <Badge tone={readinessTone(product.readinessStatus)}>
                      {product.demoAvailable
                        ? `Published demo · ${product.readinessStatus}`
                        : product.readinessStatus.replaceAll('_', ' ')}
                    </Badge>
                  </CardHeader>

                  <CardContent className="flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-3">
                      <p className="text-sm text-slate-700">{product.shortDescription}</p>
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={comparisonCodes.includes(product.code)}
                          disabled={
                            comparisonCodes.length >= 3 &&
                            !comparisonCodes.includes(product.code)
                          }
                          onChange={(event) => {
                            setComparisonCodes((current) =>
                              event.target.checked
                                ? [...current, product.code]
                                : current.filter((code) => code !== product.code),
                            );
                          }}
                          aria-label={`Compare ${product.name}`}
                        />
                        Compare edition
                      </label>
                      <ul className="space-y-1.5 text-xs text-slate-700">
                        {product.keyFeatures.map((feature) => (
                          <li key={feature} className="flex items-start gap-1.5">
                            <Check
                              className="h-3.5 w-3.5 text-blue-700 shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <span>{feature}</span>
                          </li>
                        ))}
                      </ul>
                      {product.requiresHealthcareBoundary ? (
                        <Alert tone="warning" title="Healthcare access is restricted">
                          Fictional data only. Clinical, pharmacy and privacy review is required
                          before any real-world use. This edition is not offered as a public demo or
                          private trial here.
                        </Alert>
                      ) : null}
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2 pt-3 border-t border-slate-200">
                      {launchUrl ? (
                        <a
                          className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded border border-blue-700 bg-blue-700 px-2.5 text-xs font-medium text-white hover:bg-blue-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1"
                          href={launchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          Launch public demo
                        </a>
                      ) : (
                        <Button size="sm" variant="outline" className="flex-1" disabled>
                          {product.demoAvailable
                            ? 'Demo link unavailable'
                            : 'No public demo published'}
                        </Button>
                      )}
                      {product.requiresHealthcareBoundary ? (
                        <Button size="sm" variant="outline" className="flex-1" disabled>
                          Healthcare access restricted
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          className="flex-1"
                          onClick={() => openTrialDialog(product)}
                        >
                          Request private trial
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </section>
        ) : catalogQuery.data ? (
          <div className="rounded border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
            <h2 className="text-sm font-semibold text-slate-800">No matching products</h2>
            <p className="mt-1 text-xs text-slate-600">
              Change the category or search terms to see more products.
            </p>
            <Button
              className="mt-3"
              size="sm"
              variant="outline"
              onClick={() => {
                setSearchText('');
                setSelectedCategory('ALL');
                setFilterMode('ALL');
              }}
            >
              Clear filters
            </Button>
          </div>
        ) : null}

        {catalogQuery.data && comparisonCodes.length > 0 ? (
          <section
            aria-labelledby="comparison-title"
            className="rounded border border-slate-200 bg-white p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="comparison-title" className="text-sm font-semibold text-slate-900">
                  Edition feature comparison
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Compared features come from the live catalogue. “Not listed” is not confirmation
                  that an edition lacks a capability. Commercial plans and prices are not published.
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setComparisonCodes([])}
              >
                Clear comparison
              </Button>
            </div>
            {comparisonCodes.length < 2 ? (
              <p className="mt-3 text-xs text-slate-600" role="status">
                Select one more edition to compare features. You can compare up to three.
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <caption className="sr-only">Live catalogue feature comparison</caption>
                  <thead className="bg-slate-50 text-slate-700">
                    <tr>
                      <th scope="col" className="border-b border-slate-200 px-3 py-2">
                        Listed feature
                      </th>
                      {products
                        .filter((product) => comparisonCodes.includes(product.code))
                        .map((product) => (
                          <th
                            scope="col"
                            key={product.code}
                            className="min-w-36 border-b border-slate-200 px-3 py-2"
                          >
                            {product.name}
                          </th>
                        ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[...new Set(
                      products
                        .filter((product) => comparisonCodes.includes(product.code))
                        .flatMap((product) => product.keyFeatures),
                    )]
                      .sort((a, b) => a.localeCompare(b))
                      .map((feature) => (
                        <tr key={feature}>
                          <th scope="row" className="border-b border-slate-200 px-3 py-2 font-medium">
                            {feature}
                          </th>
                          {products
                            .filter((product) => comparisonCodes.includes(product.code))
                            .map((product) => (
                              <td
                                key={product.code}
                                className="border-b border-slate-200 px-3 py-2"
                              >
                                {product.keyFeatures.includes(feature)
                                  ? 'Listed'
                                  : 'Not listed'}
                              </td>
                            ))}
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ) : null}

        <section aria-labelledby="plans-title" className="rounded border border-slate-200 bg-white p-4">
          <h2 id="plans-title" className="text-sm font-semibold text-slate-900">
            Plans and pricing
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            The public product catalogue does not currently publish approved plan or price data, so
            no estimates are shown here. Request a private trial or{' '}
            <a
              className="font-medium text-blue-700 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              href="mailto:sales@nexorapos.lk?subject=Nexora%20POS%20plans%20and%20pricing"
            >
              contact sales for a quotation
            </a>
            .
          </p>
        </section>

        <section aria-labelledby="help-title" className="rounded border border-slate-200 bg-white p-4">
          <h2 id="help-title" className="text-sm font-semibold text-slate-900">
            Customer help and setup resources
          </h2>
          <div className="mt-3 max-w-xl">
            <SearchInput
              id="customer-help-search"
              label="Search customer help"
              value={helpSearch}
              onChange={(event) => setHelpSearch(event.target.value)}
              onClear={() => setHelpSearch('')}
              placeholder="Try: keyboard, printer, expiry"
            />
          </div>
          <div className="mt-2 divide-y divide-slate-200">
            {visibleResources.map((resource) => (
              <details className="py-2" key={resource.id}>
                <summary className="cursor-pointer text-sm font-medium text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">
                  {resource.question}
                </summary>
                <p className="pt-2 text-sm text-slate-600">{resource.answer}</p>
              </details>
            ))}
          </div>
          {visibleResources.length === 0 ? (
            <p className="mt-3 text-sm text-slate-600" role="status" aria-live="polite">
              No help articles match this search. Try another term or contact sales@nexorapos.lk.
            </p>
          ) : null}
          <p className="mt-3 border-t border-slate-200 pt-3 text-xs text-slate-500">
            Public service status is not exposed by the current status API. This page reports only
            whether the product catalogue API is reachable.
          </p>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-4 px-4 text-center text-xs text-slate-500">
        © {new Date().getFullYear()} Nexora Digital Solutions, Sri Lanka — Nexora Cloud POS Suite.
        {' '}Questions? <a className="underline" href="mailto:sales@nexorapos.lk">sales@nexorapos.lk</a>
      </footer>

      <Modal
        open={Boolean(selectedForTrial)}
        title={
          selectedForTrial
            ? `Request private trial — ${selectedForTrial.name}`
            : 'Request private trial'
        }
        onClose={closeTrialDialog}
        closeDisabled={trialMutation.isPending}
      >
        {submittedRequestId ? (
          <Alert tone="success" title="Trial request received">
            {trialMutation.data?.message}
            <div className="mt-2 text-xs">
              Reference: <code className="font-mono">{submittedRequestId}</code>
            </div>
            <p className="mt-2 text-xs">
              This confirms receipt of your request, not trial activation. Nexora will review the
              request and provide access details separately.
            </p>
          </Alert>
        ) : (
          <>
            {trialMutation.isError ? (
              requestStatusUnknown ? (
                <Alert tone="danger" className="mb-3" title="Request status is unknown">
                  We could not connect to the Nexora service and did not receive a confirmation.
                  The request may still have reached the service. Contact{' '}
                  <a className="underline" href="mailto:sales@nexorapos.lk">
                    sales@nexorapos.lk
                  </a>{' '}
                  to confirm before submitting again.
                </Alert>
              ) : (
                <Alert tone="danger" className="mb-3" title="We could not submit your request">
                  {trialMutation.error.message} If the issue continues, contact
                  {' '}sales@nexorapos.lk.
                </Alert>
              )
            ) : null}

            <form
              noValidate
              onSubmit={(event) => void submitTrialRequest(event)}
              className="space-y-3 text-sm"
            >
              <div>
                <Label htmlFor="trial-business" required>
                  Business name
                </Label>
                <Input
                  id="trial-business"
                  value={formState.businessName}
                  onChange={(event) => updateForm('businessName', event.target.value)}
                  error={formErrors.businessName}
                  aria-describedby={formErrors.businessName ? 'trial-business-error' : undefined}
                  autoComplete="organization"
                  required
                />
                {formErrors.businessName ? (
                  <p id="trial-business-error" className="mt-1 text-xs text-red-700">
                    {formErrors.businessName}
                  </p>
                ) : null}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="trial-contact" required>
                    Contact person
                  </Label>
                  <Input
                    id="trial-contact"
                    value={formState.contactName}
                    onChange={(event) => updateForm('contactName', event.target.value)}
                    error={formErrors.contactName}
                    aria-describedby={formErrors.contactName ? 'trial-contact-error' : undefined}
                    autoComplete="name"
                    required
                  />
                  {formErrors.contactName ? (
                    <p id="trial-contact-error" className="mt-1 text-xs text-red-700">
                      {formErrors.contactName}
                    </p>
                  ) : null}
                </div>
                <div>
                  <Label htmlFor="trial-phone" required>
                    Sri Lankan telephone
                  </Label>
                  <Input
                    id="trial-phone"
                    type="tel"
                    inputMode="tel"
                    placeholder="0771234567"
                    value={formState.contactPhone}
                    onChange={(event) => updateForm('contactPhone', event.target.value)}
                    error={formErrors.contactPhone}
                    autoComplete="tel"
                    aria-describedby={formErrors.contactPhone ? 'trial-phone-error' : undefined}
                    required
                  />
                  {formErrors.contactPhone ? (
                    <p id="trial-phone-error" className="mt-1 text-xs text-red-700">
                      {formErrors.contactPhone}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="trial-email" required>
                    Work email
                  </Label>
                  <Input
                    id="trial-email"
                    type="email"
                    value={formState.contactEmail}
                    onChange={(event) => updateForm('contactEmail', event.target.value)}
                    error={formErrors.contactEmail}
                    aria-describedby={formErrors.contactEmail ? 'trial-email-error' : undefined}
                    autoComplete="email"
                    required
                  />
                  {formErrors.contactEmail ? (
                    <p id="trial-email-error" className="mt-1 text-xs text-red-700">
                      {formErrors.contactEmail}
                    </p>
                  ) : null}
                </div>
                <div>
                  <Label htmlFor="trial-duration">Requested duration</Label>
                  <select
                    id="trial-duration"
                    className="h-9 w-full rounded border border-slate-300 bg-white px-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                    value={formState.durationChoice}
                    onChange={(event) => {
                      const value = event.target.value;
                      if (value === '1' || value === '7' || value === '14' || value === 'custom') {
                        updateForm('durationChoice', value);
                      }
                    }}
                  >
                    <option value="1">1-day evaluation</option>
                    <option value="7">7-day private trial</option>
                    <option value="14">14-day extended trial</option>
                    <option value="custom">Custom duration</option>
                  </select>
                  {formState.durationChoice === 'custom' ? (
                    <div className="mt-3">
                      <Label htmlFor="trial-custom-duration" required>
                        Custom duration in days
                      </Label>
                      <Input
                        id="trial-custom-duration"
                        type="number"
                        min={1}
                        max={30}
                        step={1}
                        inputMode="numeric"
                        value={formState.customDurationDays}
                        onChange={(event) => updateForm('customDurationDays', event.target.value)}
                        error={formErrors.durationDays}
                        aria-describedby={
                          formErrors.durationDays
                            ? 'trial-duration-help trial-duration-error'
                            : 'trial-duration-help'
                        }
                        required
                      />
                      <p id="trial-duration-help" className="mt-1 text-xs text-slate-500">
                        Enter 1–30 days. Nexora will confirm the approved trial duration.
                      </p>
                      {formErrors.durationDays ? (
                        <p id="trial-duration-error" className="mt-1 text-xs text-red-700">
                          {formErrors.durationDays}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>

              <div>
                <label className="flex items-start gap-2 pt-1 text-xs text-slate-700">
                  <input
                    className="mt-0.5 h-4 w-4 accent-blue-700 focus-visible:ring-2 focus-visible:ring-blue-600"
                    type="checkbox"
                    checked={formState.consentAccepted}
                    onChange={(event) => updateForm('consentAccepted', event.target.checked)}
                    aria-describedby={
                      formErrors.consentAccepted ? 'trial-consent-error' : undefined
                    }
                    required
                  />
                  <span>
                    I consent to Nexora Digital Solutions using these details to review, provision
                    and support this temporary private trial.
                  </span>
                </label>
                {formErrors.consentAccepted ? (
                  <p id="trial-consent-error" className="mt-1 text-xs text-red-700">
                    {formErrors.consentAccepted}
                  </p>
                ) : null}
              </div>
              <label className="flex items-start gap-2 text-xs text-slate-700">
                <input
                  className="mt-0.5 h-4 w-4 accent-blue-700 focus-visible:ring-2 focus-visible:ring-blue-600"
                  type="checkbox"
                  checked={formState.marketingOptIn}
                  onChange={(event) => updateForm('marketingOptIn', event.target.checked)}
                />
                <span>Optional: notify me about additional POS editions.</span>
              </label>

              {trialMutation.isPending ? (
                <p role="status" className="text-xs text-slate-600">
                  Your request is being sent. Keep this dialog open until the service responds.
                </p>
              ) : null}

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
                <Button
                  variant="outline"
                  onClick={closeTrialDialog}
                  disabled={trialMutation.isPending}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="secondary"
                  disabled={trialMutation.isPending || requestStatusUnknown}
                  aria-busy={trialMutation.isPending}
                >
                  {trialMutation.isPending
                    ? 'Submitting request…'
                    : requestStatusUnknown
                      ? 'Status unknown — contact support'
                      : 'Submit trial request'}
                </Button>
              </div>
            </form>
          </>
        )}
      </Modal>
    </div>
  );
}

function ProductLandingPage(): React.JSX.Element {
  const { productCode = '' } = useParams();
  const catalogQuery = usePortalCatalog();
  const product = catalogQuery.data?.products.find((item) => item.code === productCode);
  const Icon = product ? PRODUCT_ICONS[product.icon] ?? Store : Store;
  const launchUrl =
    product?.demoAvailable && isSafeWorkspaceUrl(product.demoLaunchUrl)
      ? product.demoLaunchUrl
      : null;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <a
        href="#product-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:ring-2 focus:ring-blue-600"
      >
        Skip to content
      </a>
      <header className="border-b border-slate-800 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-4">
          <div>
            <div className="text-sm font-bold tracking-wider uppercase">
              Nexora Digital Solutions — Sri Lanka
            </div>
            <div className="text-xs text-slate-300">Product edition details</div>
          </div>
          <Link
            className="rounded border border-slate-500 px-3 py-2 text-xs font-medium hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
            to="/"
          >
            All products
          </Link>
        </div>
      </header>
      <main
        id="product-content"
        className="mx-auto max-w-5xl space-y-4 px-4 py-6"
        aria-labelledby="product-title"
      >
        {catalogQuery.isPending ? (
          <p role="status" className="text-sm text-slate-600">
            Loading approved product details…
          </p>
        ) : null}
        {!catalogQuery.data && catalogQuery.isError ? (
          <ErrorState
            title="Product details are unavailable"
            description="The live catalogue could not be loaded, so no product information or trial actions are displayed."
            action={
              <Button size="sm" variant="outline" onClick={() => void catalogQuery.refetch()}>
                Retry catalogue
              </Button>
            }
          />
        ) : null}
        {catalogQuery.data && !product ? (
          <Alert tone="warning" title="Product edition not found">
            This edition is not present in the current published product catalogue.
          </Alert>
        ) : null}
        {product ? (
          <>
            <section className="rounded border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="rounded bg-slate-900 p-2 text-white">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-500">{product.category}</p>
                    <h1 id="product-title" className="mt-1 text-xl font-bold text-slate-900">
                      {product.name}
                    </h1>
                    <p className="mt-2 max-w-3xl text-sm text-slate-700">
                      {product.shortDescription}
                    </p>
                  </div>
                </div>
                <Badge tone={readinessTone(product.readinessStatus)}>
                  {product.demoAvailable
                    ? `Published demo · ${product.readinessStatus}`
                    : product.readinessStatus.replaceAll('_', ' ')}
                </Badge>
              </div>
              <p className="mt-4 text-xs text-slate-500">
                Catalogue version: <span className="font-mono">{product.supportedVersion}</span>
              </p>
              {product.requiresHealthcareBoundary ? (
                <Alert className="mt-4" tone="warning" title="Healthcare access is restricted">
                  Fictional data only. This edition is not offered as a public demo or private trial
                  here; required clinical, regulatory, privacy, and infrastructure reviews remain
                  outstanding.
                </Alert>
              ) : null}
              <div className="mt-5 flex flex-col gap-2 border-t border-slate-200 pt-4 sm:flex-row">
                {launchUrl ? (
                  <a
                    className="inline-flex h-9 items-center justify-center gap-2 rounded border border-blue-700 bg-blue-700 px-3 text-sm font-medium text-white hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                    href={launchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    Launch public demo
                  </a>
                ) : (
                  <span className="inline-flex h-9 items-center rounded border border-slate-200 bg-slate-50 px-3 text-xs text-slate-600">
                    {product.demoAvailable
                      ? 'Published demo link is unavailable'
                      : 'No public demo published'}
                  </span>
                )}
                {!product.requiresHealthcareBoundary ? (
                  <Link
                    className="inline-flex h-9 items-center justify-center rounded border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                    to={`/?trialProduct=${encodeURIComponent(product.code)}`}
                  >
                    Request private trial
                  </Link>
                ) : null}
              </div>
            </section>
            <section className="rounded border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-900">Catalogue-listed features</h2>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {product.keyFeatures.map((feature) => (
                  <li key={feature} className="flex items-start gap-2 text-sm text-slate-700">
                    <Check
                      className="mt-0.5 h-4 w-4 shrink-0 text-blue-700"
                      aria-hidden="true"
                    />
                    {feature}
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-slate-500">
                Features reflect the current catalogue listing; ask Nexora to confirm plan
                entitlements before purchase.
              </p>
            </section>
            <section className="rounded border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-900">Plans and pricing</h2>
              <p className="mt-1 text-sm text-slate-600">
                Approved public plan and price data is not available yet. No price estimate is
                shown. Contact{' '}
                <a
                  className="font-medium text-blue-700 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  href="mailto:sales@nexorapos.lk?subject=Nexora%20POS%20plans%20and%20pricing"
                >
                  Nexora sales
                </a>{' '}
                for current information.
              </p>
            </section>
          </>
        ) : null}
      </main>
    </div>
  );
}

export function App(): React.JSX.Element {
  return (
    <Routes>
      <Route path="/" element={<CataloguePage />} />
      <Route path="/products/:productCode" element={<ProductLandingPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
