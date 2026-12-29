import * as React from 'react';
import { formatCurrencyMinor } from '@nexora/money';
import { formatSriLankaDate } from '@nexora/utilities';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
} from '@nexora/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../context/SessionContext';
import { apiFetch } from '../../lib/api';

function HealthcareRegulatoryBanner(): React.JSX.Element {
  return (
    <Alert tone="warning">
      <strong>ISOLATED DEV/DEMO SANDBOX — FICTIONAL DATA ONLY:</strong> Pharmacy POS and Clinic &amp;
      Dispensary Management are gated from commercial production and real patient PHI until signed
      off by participating SLMC doctors, NMRA pharmacists, and Sri Lanka PDPA privacy reviewers. Zero
      automated diagnosis, prescribing, dosage selection, or unsupervised drug substitution.
    </Alert>
  );
}

export function PharmacyDispensingPage(): React.JSX.Element {
  const { session } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [search, setSearch] = React.useState('');
  const [batchFeedback, setBatchFeedback] = React.useState<{
    tone: 'success' | 'danger';
    text: string;
  } | null>(null);

  const batchStatusMutation = useMutation({
    mutationFn: (payload: { batchId: string; isQuarantined: boolean; isRecalled: boolean; reason: string }) =>
      apiFetch(`/healthcare/pharmacy/batches/${payload.batchId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          isQuarantined: payload.isQuarantined,
          isRecalled: payload.isRecalled,
          reason: payload.reason,
        }),
      }),
    onSuccess: async () => {
      setBatchFeedback({ tone: 'success', text: 'Medicine batch quarantine/recall status updated & audited.' });
      await qc.invalidateQueries({ queryKey: ['pharmacy-medicines'] });
    },
    onError: (e) =>
      setBatchFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Batch update failed' }),
  });

  const medicinesQuery = useQuery({
    queryKey: ['pharmacy-medicines', search],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          genericName: string;
          brandName: string;
          strength: string;
          dosageForm: string;
          manufacturer: string;
          scheduleClass: string;
          requiresPrescription: boolean;
          maxRetailPriceMinor: number | null;
          product: {
            variants: Array<{
              id: string;
              sku: string;
              batches: Array<{
                id: string;
                batchNumber: string;
                expiryDate: string | null;
                quantityOnHand: string;
                isQuarantined: boolean;
                isRecalled: boolean;
              }>;
            }>;
          };
        }>
      >(`/healthcare/pharmacy/medicines?search=${encodeURIComponent(search)}`),
  });

  const rxQuery = useQuery({
    queryKey: ['pharmacy-prescriptions'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          prescriptionNumber: string;
          patientRefSnapshot: string | null;
          prescriberName: string;
          status: string;
          items: Array<{
            id: string;
            medicineNameSnapshot: string;
            prescribedQty: string;
            dispensedQty: string;
          }>;
        }>
      >('/healthcare/clinic/prescriptions'),
  });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">
          Pharmacy Medicine Catalogue, FEFO Batches &amp; Prescriptions
        </h1>
        <p className="text-xs text-slate-600">
          Hard-blocks expired, quarantined, and recalled batches. Prescription-only schedules require an approved clinician prescription.
        </p>
      </div>

      <HealthcareRegulatoryBanner />
      {batchFeedback ? <Alert tone={batchFeedback.tone}>{batchFeedback.text}</Alert> : null}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle>Medicine Catalogue &amp; Active FEFO Batches ({medicinesQuery.data?.length ?? 0})</CardTitle>
          <Input
            placeholder="Search generic, brand, NMRA reg..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-72"
          />
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2 text-left">Generic / Brand</th>
                <th className="px-3 py-2 text-left">Strength / Form</th>
                <th className="px-3 py-2 text-left">Schedule / Rx</th>
                <th className="px-3 py-2 text-right">MRP Control</th>
                <th className="px-3 py-2 text-left">FEFO Batches</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(medicinesQuery.data ?? []).map((m) => (
                <tr key={m.id}>
                  <td className="px-3 py-2">
                    <div className="font-medium text-slate-900">{m.genericName}</div>
                    <div className="text-[11px] text-slate-500">
                      {m.brandName} • {m.manufacturer}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    {m.strength} ({m.dosageForm})
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={m.requiresPrescription ? 'warning' : 'neutral'}>
                      {m.scheduleClass} {m.requiresPrescription ? '• Rx' : ''}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {m.maxRetailPriceMinor
                      ? formatCurrencyMinor(m.maxRetailPriceMinor, currency)
                      : '—'}
                  </td>
                  <td className="px-3 py-2">
                    {m.product.variants.flatMap((v) => v.batches).length === 0 ? (
                      <span className="text-slate-400">No batches received</span>
                    ) : (
                      m.product.variants
                        .flatMap((v) => v.batches)
                        .slice(0, 3)
                        .map((b) => (
                          <div key={b.id} className="flex flex-wrap items-center gap-2 font-mono text-[11px] py-0.5">
                            <span>
                              {b.batchNumber} • Qty {Number(b.quantityOnHand)} • Exp{' '}
                              {b.expiryDate ? formatSriLankaDate(b.expiryDate) : '—'}
                              {b.isRecalled ? ' [RECALLED]' : b.isQuarantined ? ' [QUARANTINED]' : ''}
                            </span>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={batchStatusMutation.isPending}
                              onClick={() =>
                                batchStatusMutation.mutate({
                                  batchId: b.id,
                                  isQuarantined: !b.isQuarantined,
                                  isRecalled: b.isRecalled,
                                  reason: b.isQuarantined
                                    ? 'Released from pharmacy quarantine hold'
                                    : 'Placed on pharmacist quarantine hold',
                                })
                              }
                            >
                              {b.isQuarantined ? 'Release Hold' : 'Quarantine'}
                            </Button>
                          </div>
                        ))
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Doctor-Authored Prescriptions Queue ({rxQuery.data?.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2 text-left">Rx #</th>
                <th className="px-3 py-2 text-left">Patient Ref</th>
                <th className="px-3 py-2 text-left">Prescriber</th>
                <th className="px-3 py-2 text-left">Items (Dispensed / Prescribed)</th>
                <th className="px-3 py-2 text-left">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(rxQuery.data ?? []).map((rx) => (
                <tr key={rx.id}>
                  <td className="px-3 py-2 font-mono">{rx.prescriptionNumber}</td>
                  <td className="px-3 py-2 font-mono">{rx.patientRefSnapshot ?? '—'}</td>
                  <td className="px-3 py-2">{rx.prescriberName}</td>
                  <td className="px-3 py-2">
                    {rx.items.map((i) => (
                      <div key={i.id}>
                        {i.medicineNameSnapshot}: {Number(i.dispensedQty)} / {Number(i.prescribedQty)}
                      </div>
                    ))}
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={rx.status === 'FULLY_DISPENSED' ? 'success' : 'warning'}>
                      {rx.status}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

export function ClinicWorkspacePage(): React.JSX.Element {
  const { activeBranch } = useSession();

  const queueQuery = useQuery({
    queryKey: ['clinic-privacy-queue', activeBranch?.id],
    queryFn: () =>
      apiFetch<Array<{ id: string; tokenNumber: string; status: string }>>(
        `/healthcare/clinic/queue/display?branchId=${activeBranch?.id ?? ''}`,
      ),
    enabled: Boolean(activeBranch?.id),
  });

  const rxQuery = useQuery({
    queryKey: ['clinic-prescriptions'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          prescriptionNumber: string;
          patientRefSnapshot: string | null;
          prescriberName: string;
          status: string;
        }>
      >('/healthcare/clinic/prescriptions'),
  });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">
          Clinic &amp; Dispensary Workspace (Privacy-Segregated Dev Sandbox)
        </h1>
        <p className="text-xs text-slate-600">
          Waiting queue exposes opaque token numbers only (zero PHI). Clinical notes and prescription approvals are strictly restricted to Doctor accounts.
        </p>
      </div>

      <HealthcareRegulatoryBanner />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Privacy-Safe Waiting Queue Display ({queueQuery.data?.length ?? 0})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {(queueQuery.data ?? []).map((q) => (
              <div
                key={q.id}
                className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-3 py-2"
              >
                <span className="font-mono text-base font-bold text-slate-900">
                  {q.tokenNumber}
                </span>
                <Badge tone={q.status === 'IN_CONSULTATION' ? 'success' : 'warning'}>
                  {q.status}
                </Badge>
              </div>
            ))}
            {(queueQuery.data ?? []).length === 0 ? (
              <div className="text-xs text-slate-500 py-4 text-center">
                No fictional patients currently queued.
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Active Prescriptions for Dispensary ({rxQuery.data?.length ?? 0})</CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left">Rx #</th>
                  <th className="px-3 py-2 text-left">Patient Ref</th>
                  <th className="px-3 py-2 text-left">Prescriber</th>
                  <th className="px-3 py-2 text-left">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {(rxQuery.data ?? []).map((rx) => (
                  <tr key={rx.id}>
                    <td className="px-3 py-2 font-mono">{rx.prescriptionNumber}</td>
                    <td className="px-3 py-2 font-mono">{rx.patientRefSnapshot ?? '—'}</td>
                    <td className="px-3 py-2">{rx.prescriberName}</td>
                    <td className="px-3 py-2">
                      <Badge tone={rx.status === 'FULLY_DISPENSED' ? 'success' : 'warning'}>
                        {rx.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>CLN-03 — Patient Portal, Referrals &amp; Lab Integration (Future Design Boundary)</CardTitle>
          <Badge tone="danger">PRODUCTION BLOCKED</Badge>
        </CardHeader>
        <CardContent className="text-xs text-slate-600">
          External patient access, electronic referrals, and laboratory integrations are intentionally
          disabled. No real patient records, clinical exports, or public release are permitted until
          SLMC, NMRA, and Sri Lanka PDPA sign-off is completed on dedicated healthcare infrastructure.
        </CardContent>
      </Card>
    </div>
  );
}
