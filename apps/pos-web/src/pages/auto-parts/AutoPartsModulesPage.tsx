import { PartsReport } from './PartsReport';
import * as React from 'react';
import { formatCurrencyMinor, parseMajorToMinor } from '@nexora/money';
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
import { useSession } from '../../context/SessionContext';
import { apiFetch } from '../../lib/api';

export function AutoPartsFitmentPage(): React.JSX.Element {
  const { session, activeBranch } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [query, setQuery] = React.useState('');
  const [make, setMake] = React.useState('');
  const [model, setModel] = React.useState('');
  const [year, setYear] = React.useState('');
  const [specModal, setSpecModal] = React.useState(false);
  const [fitmentModal, setFitmentModal] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const [specForm, setSpecForm] = React.useState({
    productId: '',
    oemNumber: '',
    manufacturerCode: '',
    alternativeNumbers: '',
    grade: 'GENUINE_OEM',
    shelfBin: '',
    hasCoreExchange: false,
    coreDepositMajor: '0.00',
  });

  const [engine, setEngine] = React.useState('');
  const emptyFitment = {
    make: '',
    model: '',
    yearFrom: '',
    yearTo: '',
    engineCode: '',
    verifiedSource: '',
  };
  const [fitmentForm, setFitmentForm] = React.useState(emptyFitment);

  const partsQuery = useQuery({
    queryKey: ['auto-parts-search', query, make, model, year, engine],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (query.trim()) qs.set('query', query.trim());
      if (make.trim()) qs.set('make', make.trim());
      if (model.trim()) qs.set('model', model.trim());
      if (engine.trim()) qs.set('engineCode', engine.trim());
      if (year.trim()) qs.set('year', year.trim());
      return apiFetch<
        Array<{
          id: string;
          oemNumber: string;
          manufacturerCode: string | null;
          alternativeNumbers: string[];
          grade: string;
          shelfBin: string | null;
          hasCoreExchange: boolean;
          coreDepositMinor: number;
          product: { id: string; name: string };
          fitments: Array<{
            id: string;
            make: string;
            model: string;
            yearFrom: number;
            yearTo: number;
            engineCode: string | null;
            verifiedSource: string;
          }>;
        }>
      >(`/auto-parts/search?${qs.toString()}`);
    },
  });

  const coreQuery = useQuery({
    queryKey: ['auto-parts-cores'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          exchangeNumber: string;
          depositMinor: number;
          status: string;
        }>
      >('/auto-parts/core-exchanges'),
  });

  const productsQuery = useQuery({
    queryKey: ['auto-parts-products'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; name: string }> }>('/products?pageSize=100'),
    enabled: specModal,
  });

  const upsertSpecMutation = useMutation({
    mutationFn: () =>
      apiFetch('/auto-parts/specs', {
        method: 'POST',
        body: JSON.stringify({
          productId: specForm.productId,
          oemNumber: specForm.oemNumber.trim(),
          manufacturerCode: specForm.manufacturerCode.trim() || undefined,
          alternativeNumbers: specForm.alternativeNumbers
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          grade: specForm.grade,
          shelfBin: specForm.shelfBin.trim() || undefined,
          hasCoreExchange: specForm.hasCoreExchange,
          coreDepositMinor: parseMajorToMinor(specForm.coreDepositMajor),
        }),
      }),
    onSuccess: async () => {
      setSpecModal(false);
      setFeedback({ tone: 'success', text: 'OEM spare part specification saved.' });
      await qc.invalidateQueries({ queryKey: ['auto-parts-search'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const addFitmentMutation = useMutation({
    mutationFn: () =>
      apiFetch('/auto-parts/fitments', {
        method: 'POST',
        body: JSON.stringify({
          autoPartSpecId: fitmentModal,
          make: fitmentForm.make.trim(),
          model: fitmentForm.model.trim(),
          yearFrom: Number(fitmentForm.yearFrom),
          yearTo: Number(fitmentForm.yearTo),
          engineCode: fitmentForm.engineCode.trim() || undefined,
          verifiedSource: fitmentForm.verifiedSource.trim(),
        }),
      }),
    onSuccess: async () => {
      setFitmentModal(null);
      setFeedback({ tone: 'success', text: 'Verified vehicle fitment recorded.' });
      await qc.invalidateQueries({ queryKey: ['auto-parts-search'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const returnCoreMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/auto-parts/core-exchanges/${id}/return`, {
        method: 'POST',
        body: JSON.stringify({ creditToStoreAccount: true }),
      }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Core returned and refundable deposit credited.' });
      await qc.invalidateQueries({ queryKey: ['auto-parts-cores'] });
    },
    onError:(e)=>setFeedback({tone:'danger',text:e.message}),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            OEM Spare Parts, Verified Fitment &amp; Core Deposits
          </h1>
          <p className="text-xs text-slate-600">
            Search by OEM/interchange part numbers or verified make/model/year/engine compatibility. All fitments require a verified catalogue source.
          </p>
        </div>
        <Button size="sm" onClick={() => setSpecModal(true)}>
          Register OEM Part Spec
        </Button>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      {activeBranch && session?.user.permissions.includes('reports.read') && <PartsReport key={activeBranch.id} branchId={activeBranch.id} currency={currency}/>}
      <Card>
        <CardContent className="p-3 grid grid-cols-1 md:grid-cols-5 gap-2">
          <Input
            placeholder="OEM / Interchange / Shelf Bin..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Input
            placeholder="Vehicle Make (e.g. Toyota)"
            value={make}
            onChange={(e) => setMake(e.target.value)}
          />
          <Input
            placeholder="Model (e.g. Axio)"
            value={model}
            onChange={(e) => setModel(e.target.value)}
          />
          <Input
            placeholder="Year (e.g. 2018)"
            aria-label="Production year"
            value={year}
            onChange={(e) => setYear(e.target.value)}
          />
          <Input aria-label="Engine code" placeholder="Engine code" value={engine} onChange={(e) => setEngine(e.target.value)} />
          {partsQuery.isError && <p role="alert" className="col-span-full text-red-700">Search failed. Check filters and enter a year from 1950 to 2040 if applicable.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Matched Auto Parts ({partsQuery.data?.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2 text-left">OEM / Alt Numbers</th>
                <th className="px-3 py-2 text-left">Part Name</th>
                <th className="px-3 py-2 text-left">Grade / Bin</th>
                <th className="px-3 py-2 text-left">Verified Compatibility</th>
                <th className="px-3 py-2 text-right">Core Deposit</th>
                <th className="px-3 py-2 text-right">Fitment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(partsQuery.data ?? []).map((p) => (
                <tr key={p.id}>
                  <td className="px-3 py-2">
                    <div className="font-mono font-medium text-slate-900">{p.oemNumber}</div>
                    {p.alternativeNumbers.length > 0 ? (
                      <div className="font-mono text-[11px] text-slate-500">
                        Alt: {p.alternativeNumbers.join(', ')}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 font-medium">{p.product.name}</td>
                  <td className="px-3 py-2">
                    <Badge tone={p.grade === 'GENUINE_OEM' ? 'success' : 'neutral'}>
                      {p.grade}
                    </Badge>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Bin: {p.shelfBin ?? 'Unassigned'}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    {p.fitments.length === 0 ? (
                      <span className="text-slate-400">No verified fitments yet</span>
                    ) : (
                      <div className="space-y-0.5">
                        {p.fitments.map((f) => (
                          <div key={f.id}>
                            <span className="font-medium">
                              {f.make} {f.model} ({f.yearFrom}–{f.yearTo})
                            </span>
                            {f.engineCode ? ` [${f.engineCode}]` : ''}
                            <span className="text-[10px] text-slate-500"> — {f.verifiedSource}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {p.hasCoreExchange ? formatCurrencyMinor(p.coreDepositMinor, currency) : '—'}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Button size="sm" variant="secondary" onClick={() => { setFitmentForm(emptyFitment); setFitmentModal(p.id); }}>
                      + Fitment
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Battery / Core Deposit Exchanges ({coreQuery.data?.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2 text-left">Ref #</th>
                <th className="px-3 py-2 text-right">Deposit</th>
                <th className="px-3 py-2 text-left">Status</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(coreQuery.data ?? []).map((c) => (
                <tr key={c.id}>
                  <td className="px-3 py-2 font-mono">{c.exchangeNumber}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCurrencyMinor(c.depositMinor, currency)}
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={c.status === 'RETURNED_REFUNDED' ? 'success' : 'warning'}>
                      {c.status}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 text-right">
                    {c.status === 'HELD' ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {if(window.confirm('Return this core and credit the deposit to the customer account?')) returnCoreMutation.mutate(c.id)}}
                      >
                        Return Core &amp; Refund
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Modal open={specModal} onClose={() => setSpecModal(false)} title="Register OEM Spare Part Specification">
        <div className="space-y-3">
          <div>
            <Label>Catalogue Product</Label>
            <select
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              value={specForm.productId}
              onChange={(e) => setSpecForm({ ...specForm, productId: e.target.value })}
            >
              <option value="">Select product...</option>
              {(productsQuery.data?.items ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>OEM Part Number *</Label>
              <Input
                value={specForm.oemNumber}
                onChange={(e) => setSpecForm({ ...specForm, oemNumber: e.target.value })}
                placeholder="04465-52320"
              />
            </div>
            <div>
              <Label>Shelf / Bin Location</Label>
              <Input
                value={specForm.shelfBin}
                onChange={(e) => setSpecForm({ ...specForm, shelfBin: e.target.value })}
              />
            </div>
          </div>
          <div>
            <Label>Interchange / Alternative Numbers (comma-separated)</Label>
            <Input
              value={specForm.alternativeNumbers}
              onChange={(e) => setSpecForm({ ...specForm, alternativeNumbers: e.target.value })}
              placeholder="DB1482, GDB3429"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Classification</Label>
              <select
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                value={specForm.grade}
                onChange={(e) => setSpecForm({ ...specForm, grade: e.target.value })}
              >
                <option value="GENUINE_OEM">GENUINE_OEM</option>
                <option value="OEM_EQUIVALENT">OEM_EQUIVALENT</option>
                <option value="AFTERMARKET">AFTERMARKET</option>
              </select>
            </div>
            <div>
              <Label>Refundable Core Deposit ({currency})</Label>
              <Input
                value={specForm.coreDepositMajor}
                onChange={(e) =>
                  setSpecForm({
                    ...specForm,
                    coreDepositMajor: e.target.value,
                    hasCoreExchange: Number(e.target.value) > 0,
                  })
                }
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setSpecModal(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={upsertSpecMutation.isPending || !specForm.productId || !specForm.oemNumber.trim()}
              onClick={() => upsertSpecMutation.mutate()}
            >
              Save OEM Spec
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(fitmentModal)}
        onClose={() => setFitmentModal(null)}
        title="Add Verified Vehicle Compatibility"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Make *</Label>
              <Input
                value={fitmentForm.make}
                onChange={(e) => setFitmentForm({ ...fitmentForm, make: e.target.value })}
              />
            </div>
            <div>
              <Label>Model *</Label>
              <Input
                value={fitmentForm.model}
                onChange={(e) => setFitmentForm({ ...fitmentForm, model: e.target.value })}
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label>Year From</Label>
              <Input
                value={fitmentForm.yearFrom}
                onChange={(e) => setFitmentForm({ ...fitmentForm, yearFrom: e.target.value })}
              />
            </div>
            <div>
              <Label>Year To</Label>
              <Input
                value={fitmentForm.yearTo}
                onChange={(e) => setFitmentForm({ ...fitmentForm, yearTo: e.target.value })}
              />
            </div>
            <div>
              <Label>Engine Code</Label>
              <Input
                value={fitmentForm.engineCode}
                onChange={(e) => setFitmentForm({ ...fitmentForm, engineCode: e.target.value })}
              />
            </div>
          </div>
          <div>
            <Label>Verified Source / Catalogue Reference *</Label>
            <Input
              value={fitmentForm.verifiedSource}
              onChange={(e) => setFitmentForm({ ...fitmentForm, verifiedSource: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setFitmentModal(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={addFitmentMutation.isPending || fitmentForm.make.trim().length < 2 ||
                !fitmentForm.model.trim() || fitmentForm.verifiedSource.trim().length < 3 ||
                ![fitmentForm.yearFrom, fitmentForm.yearTo].every(y => /^\d{4}$/.test(y) && Number(y) >= 1950 && Number(y) <= 2040) ||
                Number(fitmentForm.yearFrom) > Number(fitmentForm.yearTo)}
              onClick={() => addFitmentMutation.mutate()}
            >
              Save Verified Fitment
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
