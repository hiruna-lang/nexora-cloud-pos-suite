import * as React from 'react';
import { formatCurrencyMinor, parseMajorToMinor } from '@nexora/money';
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
  Label,
  Modal,
} from '@nexora/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../context/SessionContext';
import { apiFetch, generateIdempotencyKey } from '../../lib/api';

export function MobileDevicesPage(): React.JSX.Element {
  const { session, activeBranch, activeWarehouseId } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [search, setSearch] = React.useState('');
  const [receiveModal, setReceiveModal] = React.useState(false);
  const [tradeInModal, setTradeInModal] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const [receiveForm, setReceiveForm] = React.useState({
    variantId: '',
    serialNumber: '',
    imeiTwo: '',
    condition: 'BRAND_NEW',
    purchaseCostMajor: '',
    notes: '',
  });

  const [tradeInForm, setTradeInForm] = React.useState({
    customerId: '',
    deviceBrand: '',
    deviceModel: '',
    serialOrImei: '',
    condition: '',
    appraisedValueMajor: '',
    notes: '',
  });

  const serialsQuery = useQuery({
    queryKey: ['mobile-serials', search, activeWarehouseId],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          serialNumber: string;
          imeiTwo: string | null;
          condition: string;
          status: string;
          purchaseCostMinor: number;
          soldAt: string | null;
          variant: { name: string; sku: string; sellingPriceMinor: number };
        }>
      >(`/mobile/serials?search=${encodeURIComponent(search)}`),
  });

  const [warrantySearch,setWarrantySearch]=React.useState('');
  const [claimId,setClaimId]=React.useState('');
  const [notes,setNotes]=React.useState('');
  const [certificate,setCertificate]=React.useState('');
  const claim=useMutation({
    mutationFn:()=>apiFetch('/mobile/warranties/'+claimId+'/claim',{method:'POST',body:JSON.stringify({status:'CLAIMED',claimNotes:notes.trim()})}),
    onSuccess:async()=>{setClaimId('');setNotes('');setFeedback({tone:'success',text:'Warranty claim recorded.'});await qc.invalidateQueries({queryKey:['mobile-warranties']});},
  });
  const preview=useMutation({
    mutationFn:(id:string)=>apiFetch<{html:string}>('/mobile/warranties/'+id+'/certificate'),
    onSuccess:data=>setCertificate(data.html),
    onError:e=>setFeedback({tone:'danger',text:e.message}),
  });
  const warrantiesQuery = useQuery({
    queryKey: ['mobile-warranties',session?.tenant.tenantId,session?.user.id,warrantySearch],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          warrantyNumber: string;
          serialOrRef: string | null;
          startsAt: string;
          expiresAt: string;
          status: string;
        }>
      >('/mobile/warranties?'+new URLSearchParams({search:warrantySearch})),
  });

  const tradeInsQuery = useQuery({
    queryKey: ['mobile-trade-ins', activeBranch?.id],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          tradeInNumber: string;
          deviceBrand: string;
          deviceModel: string;
          serialOrImei: string;
          condition: string;
          appraisedValueMinor: number;
        }>
      >(`/mobile/trade-ins?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const productsQuery = useQuery({
    queryKey: ['mobile-variants'],
    queryFn: () =>
      apiFetch<{ items: Array<{ variants: Array<{ id: string; sku: string; name: string }> }> }>(
        '/products?pageSize=100',
      ),
    enabled: receiveModal,
  });

  const customersQuery = useQuery({
    queryKey: ['mobile-customers'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; name: string }> }>('/customers?pageSize=100'),
    enabled: tradeInModal,
  });

  const receiveMutation = useMutation({
    mutationFn: () =>
      apiFetch('/mobile/serials/receive', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: generateIdempotencyKey('mob-rcv'),
          warehouseId: activeWarehouseId,
          variantId:
            receiveForm.variantId,
          serialNumber: receiveForm.serialNumber.trim(),
          imeiTwo: receiveForm.imeiTwo.trim() || undefined,
          condition: receiveForm.condition,
          purchaseCostMinor: parseMajorToMinor(receiveForm.purchaseCostMajor),
          notes: receiveForm.notes.trim() || undefined,
        }),
      }),
    onSuccess: async () => {
      setReceiveModal(false);
      setReceiveForm((f) => ({ ...f, serialNumber: '', imeiTwo: '', notes: '' }));
      setFeedback({ tone: 'success', text: 'Serialised device received into unique IMEI inventory.' });
      await qc.invalidateQueries({ queryKey: ['mobile-serials'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const tradeInMutation = useMutation({
    mutationFn: () =>
      apiFetch('/mobile/trade-ins', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranch?.id,
          warehouseId: activeWarehouseId,
          customerId: tradeInForm.customerId,
          deviceBrand: tradeInForm.deviceBrand.trim(),
          deviceModel: tradeInForm.deviceModel.trim(),
          serialOrImei: tradeInForm.serialOrImei.trim(),
          condition: tradeInForm.condition,
          appraisedValueMinor: parseMajorToMinor(tradeInForm.appraisedValueMajor),
          notes: tradeInForm.notes.trim() || undefined,
        }),
      }),
    onSuccess: async () => {
      setTradeInModal(false);
      setTradeInForm({customerId:'',deviceBrand:'',deviceModel:'',serialOrImei:'',condition:'',appraisedValueMajor:'',notes:''});
      setFeedback({ tone: 'success', text: 'Trade-in recorded and credited to customer store credit.' });
      await qc.invalidateQueries({ queryKey: ['mobile-trade-ins'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const variants = (productsQuery.data?.items ?? []).flatMap((p) => p.variants);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            IMEI Devices, Trade-Ins &amp; Warranties
          </h1>
          <p className="text-xs text-slate-600">
            Unique serial/dual-IMEI tracking with row-locked concurrency control preventing duplicate device sales.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setTradeInModal(true)}>
            Record Trade-In
          </Button>
          <Button size="sm" onClick={() => setReceiveModal(true)}>
            Receive IMEI Device
          </Button>
        </div>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle>Serialised Device Stock ({serialsQuery.data?.length ?? 0})</CardTitle>
          <Input
            placeholder="Scan or search IMEI / Serial / SKU..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-72"
          />
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2 text-left">IMEI-1 / Serial</th>
                <th className="px-3 py-2 text-left">IMEI-2</th>
                <th className="px-3 py-2 text-left">Device / SKU</th>
                <th className="px-3 py-2 text-left">Condition</th>
                <th className="px-3 py-2 text-right">Cost</th>
                <th className="px-3 py-2 text-right">Sell Price</th>
                <th className="px-3 py-2 text-left">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(serialsQuery.data ?? []).map((s) => (
                <tr key={s.id}>
                  <td className="px-3 py-2 font-mono font-medium text-slate-900">
                    {s.serialNumber}
                  </td>
                  <td className="px-3 py-2 font-mono text-slate-600">{s.imeiTwo ?? '—'}</td>
                  <td className="px-3 py-2">
                    <div className="font-medium text-slate-900">{s.variant.name}</div>
                    <div className="text-[11px] text-slate-500">{s.variant.sku}</div>
                  </td>
                  <td className="px-3 py-2">{s.condition}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCurrencyMinor(s.purchaseCostMinor, currency)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCurrencyMinor(s.variant.sellingPriceMinor, currency)}
                  </td>
                  <td className="px-3 py-2">
                    <Badge
                      tone={
                        s.status === 'IN_STOCK'
                          ? 'success'
                          : s.status === 'SOLD'
                            ? 'neutral'
                            : 'warning'
                      }
                    >
                      {s.status}
                    </Badge>
                  </td>
                </tr>
              ))}
              {!serialsQuery.isLoading && (serialsQuery.data ?? []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-slate-500">
                    No serialised devices found. Receive an IMEI-tracked device above.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Active &amp; Claimed Warranties ({warrantiesQuery.data?.length ?? 0})</CardTitle>
            <Input aria-label="Warranty search" placeholder="Warranty number or serial" value={warrantySearch} onChange={e=>setWarrantySearch(e.target.value)}/>
            {warrantiesQuery.isLoading&&<p>Loading warranties?</p>}
            {warrantiesQuery.error&&<p role="alert">{warrantiesQuery.error.message}</p>}
            {warrantiesQuery.data?.length===0&&<p>No matching warranties.</p>}
            <Modal title="Warranty certificate" open={!!certificate} onClose={()=>setCertificate('')}>
              <iframe sandbox="" className="h-96 w-full" title="Certificate preview" srcDoc={certificate}/>
            </Modal>
            <Modal title="Record warranty claim" open={!!claimId} onClose={()=>{setClaimId('');setNotes('');}}>
              <form className="space-y-3" onSubmit={e=>{e.preventDefault();if(window.confirm('Record this warranty claim?'))claim.mutate();}}>
                <p>Describe the issue without including unlock codes or passwords.</p>
                <textarea required aria-label="Claim notes" minLength={3} maxLength={400} className="w-full rounded border p-2" value={notes} onChange={e=>setNotes(e.target.value)}/>
                {claim.error&&<p role="alert">{claim.error.message}</p>}
                <Button type="submit" disabled={claim.isPending||notes.trim().length<3}>Record claim</Button>
              </form>
            </Modal>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left">Warranty #</th>
                  <th className="px-3 py-2 text-left">IMEI / Ref</th>
                  <th className="px-3 py-2 text-left">Expires</th>
                  <th className="px-3 py-2 text-left">Status</th>
                  <th className="px-3 text-left">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {(warrantiesQuery.data ?? []).map((w) => (
                  <tr key={w.id}>
                    <td className="px-3 py-2 font-mono">{w.warrantyNumber}</td>
                    <td className="px-3 py-2 font-mono">{w.serialOrRef ?? '—'}</td>
                    <td className="px-3 py-2 tabular-nums">{formatSriLankaDate(w.expiresAt)}</td>
                    <td className="px-3 py-2">
                      <Badge tone={w.status === 'ACTIVE' ? 'success' : 'neutral'}>
                        {w.status}
                      </Badge>
                    </td>
                    <td className="px-2 py-1">
                      {session?.user.permissions.includes('print.execute')&&<Button size="sm" variant="outline" disabled={preview.isPending} onClick={()=>preview.mutate(w.id)}>Certificate</Button>}
                      {w.status==='ACTIVE'&&Date.parse(w.expiresAt)>Date.now()&&session?.user.permissions.includes('sales.return.create')&&<Button size="sm" onClick={()=>{claim.reset();setNotes('');setClaimId(w.id);}}>Claim</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Used Device Trade-Ins ({tradeInsQuery.data?.length ?? 0})</CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left">Trade-In #</th>
                  <th className="px-3 py-2 text-left">Device &amp; IMEI</th>
                  <th className="px-3 py-2 text-left">Condition</th>
                  <th className="px-3 py-2 text-right">Appraised</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {(tradeInsQuery.data ?? []).map((t) => (
                  <tr key={t.id}>
                    <td className="px-3 py-2 font-mono">{t.tradeInNumber}</td>
                    <td className="px-3 py-2">
                      <div className="font-medium">
                        {t.deviceBrand} {t.deviceModel}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">{t.serialOrImei}</div>
                    </td>
                    <td className="px-3 py-2">{t.condition}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(t.appraisedValueMinor, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </div>

      <Modal open={receiveModal} onClose={() => setReceiveModal(false)} title="Receive Serialised / IMEI Device">
        <div className="space-y-3">
          <div>
            <Label>Product Variant</Label>
            <select
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              value={receiveForm.variantId}
              onChange={(e) => setReceiveForm({ ...receiveForm, variantId: e.target.value })}
            >
              <option value="">Select variant...</option>
              {variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.sku})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Primary IMEI / Serial *</Label>
              <Input
                value={receiveForm.serialNumber}
                onChange={(e) => setReceiveForm({ ...receiveForm, serialNumber: e.target.value })}
                placeholder="359123456789012"
              />
            </div>
            <div>
              <Label>Secondary IMEI-2 (Optional)</Label>
              <Input
                value={receiveForm.imeiTwo}
                onChange={(e) => setReceiveForm({ ...receiveForm, imeiTwo: e.target.value })}
                placeholder="359123456789013"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Condition</Label>
              <select
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                value={receiveForm.condition}
                onChange={(e) => setReceiveForm({ ...receiveForm, condition: e.target.value })}
              >
                <option value="BRAND_NEW">BRAND_NEW</option>
                <option value="OPEN_BOX">OPEN_BOX</option>
                <option value="USED_EXCELLENT">USED_EXCELLENT</option>
                <option value="USED_GOOD">USED_GOOD</option>
                <option value="USED_FAIR">USED_FAIR</option>
              </select>
            </div>
            <div>
              <Label>Purchase Cost ({currency})</Label>
              <Input
                value={receiveForm.purchaseCostMajor}
                onChange={(e) =>
                  setReceiveForm({ ...receiveForm, purchaseCostMajor: e.target.value })
                }
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setReceiveModal(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={receiveMutation.isPending || !receiveForm.variantId || !receiveForm.purchaseCostMajor.trim() || !receiveForm.serialNumber.trim()}
              onClick={() => receiveMutation.mutate()}
            >
              Receive Device
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={tradeInModal} onClose={() => setTradeInModal(false)} title="Record Customer Trade-In">
        <div className="space-y-3">
          <div>
            <select aria-label="Trade-in condition" className="mb-3 w-full rounded border p-2" value={tradeInForm.condition}
              onChange={e => setTradeInForm({...tradeInForm,condition:e.target.value})}>
              <option value="">Select condition...</option>
              {['OPEN_BOX','USED_EXCELLENT','USED_GOOD','USED_FAIR','FOR_PARTS'].map(value => <option key={value} value={value}>{value.replaceAll('_',' ')}</option>)}
            </select>
            <Label>Customer</Label>
            <select
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              value={tradeInForm.customerId}
              onChange={(e) => setTradeInForm({ ...tradeInForm, customerId: e.target.value })}
            >
              <option value="">Select customer...</option>
              {(customersQuery.data?.items ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Brand</Label>
              <Input
                value={tradeInForm.deviceBrand}
                onChange={(e) => setTradeInForm({ ...tradeInForm, deviceBrand: e.target.value })}
              />
            </div>
            <div>
              <Label>Model</Label>
              <Input
                value={tradeInForm.deviceModel}
                onChange={(e) => setTradeInForm({ ...tradeInForm, deviceModel: e.target.value })}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>IMEI / Serial *</Label>
              <Input
                value={tradeInForm.serialOrImei}
                onChange={(e) => setTradeInForm({ ...tradeInForm, serialOrImei: e.target.value })}
              />
            </div>
            <div>
              <Label>Appraised Credit ({currency})</Label>
              <Input
                value={tradeInForm.appraisedValueMajor}
                onChange={(e) =>
                  setTradeInForm({ ...tradeInForm, appraisedValueMajor: e.target.value })
                }
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setTradeInModal(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={tradeInMutation.isPending || !tradeInForm.customerId || !tradeInForm.condition || !tradeInForm.appraisedValueMajor.trim() || !tradeInForm.serialOrImei.trim()}
              onClick={() => tradeInMutation.mutate()}
            >
              Save Trade-In
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function MobileRepairsPage(): React.JSX.Element {
  const { session, activeBranch, activeWarehouseId } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [createModal, setCreateModal] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );
  const [form, setForm] = React.useState({
    customerId: '',
    deviceBrand: '',
    deviceModel: '',
    serialOrImei: '',
    conditionAtIntake: '',
    reportedProblem: '',
    advanceDepositMajor: '',
  });

  const repairsQuery = useQuery({
    queryKey: ['mobile-repairs', activeBranch?.id],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          jobNumber: string;
          deviceBrand: string;
          deviceModel: string;
          serialOrImei: string | null;
          reportedProblem: string;
          diagnosisNotes: string | null;
          status: string;
          estimatedChargeMinor: number;
          partsCostMinor: number;
          laborChargeMinor: number;
          paidTotalMinor: number;
          parts: Array<{ id: string }>;
        }>
      >(`/mobile/repairs?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const profitQuery = useQuery({
    queryKey: ['mobile-repair-profit', activeBranch?.id],
    queryFn: () =>
      apiFetch<{
        totalJobs: number;
        totalRevenueMinor: number;
        totalPartsCostMinor: number;
        grossProfitMinor: number;
        marginPct: number;
      }>(`/mobile/repairs/reports/profitability?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const customersQuery = useQuery({
    queryKey: ['mobile-repair-customers'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; name: string }> }>('/customers?pageSize=100'),
    enabled: createModal,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/mobile/repairs', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranch?.id,
          warehouseId: activeWarehouseId,
          customerId: form.customerId,
          deviceBrand: form.deviceBrand.trim(),
          deviceModel: form.deviceModel.trim(),
          serialOrImei: form.serialOrImei.trim() || undefined,
          conditionAtIntake: form.conditionAtIntake.trim(),
          reportedProblem: form.reportedProblem.trim(),
          advanceDepositMinor: parseMajorToMinor(form.advanceDepositMajor),
        }),
      }),
    onSuccess: async () => {
      setCreateModal(false);
      setForm(previous => ({...previous,customerId:'',deviceBrand:'',deviceModel:'',serialOrImei:'',conditionAtIntake:'',reportedProblem:'',advanceDepositMajor:''}));
      setFeedback({ tone: 'success', text: 'Repair job card opened.' });
      await qc.invalidateQueries({ queryKey: ['mobile-repairs'] });
      await qc.invalidateQueries({ queryKey: ['mobile-repair-profit'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const advanceStatusMutation = useMutation({
    mutationFn: (payload: { id: string; status: string }) =>
      apiFetch(`/mobile/repairs/${payload.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: payload.status }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['mobile-repairs'] });
      await qc.invalidateQueries({ queryKey: ['mobile-repair-profit'] });
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Repair Job Cards &amp; Profitability</h1>
          <p className="text-xs text-slate-600">
            Security policy: never enter customer device unlock passcodes or PINs in intake or diagnosis notes.
          </p>
        </div>
        <Button size="sm" onClick={() => setCreateModal(true)}>
          New Repair Job Card
        </Button>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-3">
            <div className="text-[11px] text-slate-500 uppercase">Active &amp; Closed Jobs</div>
            <div className="text-lg font-bold tabular-nums text-slate-900">
              {profitQuery.data?.totalJobs ?? 0}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="text-[11px] text-slate-500 uppercase">Repair Revenue</div>
            <div className="text-lg font-bold tabular-nums text-slate-900">
              {formatCurrencyMinor(profitQuery.data?.totalRevenueMinor ?? 0, currency)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="text-[11px] text-slate-500 uppercase">Parts Cost</div>
            <div className="text-lg font-bold tabular-nums text-slate-900">
              {formatCurrencyMinor(profitQuery.data?.totalPartsCostMinor ?? 0, currency)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="text-[11px] text-slate-500 uppercase">Gross Profit / Margin</div>
            <div className="text-lg font-bold tabular-nums text-emerald-700">
              {formatCurrencyMinor(profitQuery.data?.grossProfitMinor ?? 0, currency)} (
              {profitQuery.data?.marginPct ?? 0}%)
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Repair Queue</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2 text-left">Job #</th>
                <th className="px-3 py-2 text-left">Device</th>
                <th className="px-3 py-2 text-left">Reported Problem</th>
                <th className="px-3 py-2 text-right">Estimate</th>
                <th className="px-3 py-2 text-right">Paid</th>
                <th className="px-3 py-2 text-left">Status</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(repairsQuery.data ?? []).map((j) => (
                <tr key={j.id}>
                  <td className="px-3 py-2 font-mono font-medium">{j.jobNumber}</td>
                  <td className="px-3 py-2">
                    <div className="font-medium">
                      {j.deviceBrand} {j.deviceModel}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {j.serialOrImei ?? 'No IMEI recorded'}
                    </div>
                  </td>
                  <td className="px-3 py-2 max-w-xs truncate">{j.reportedProblem}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCurrencyMinor(j.estimatedChargeMinor, currency)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCurrencyMinor(j.paidTotalMinor, currency)}
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={j.status === 'COLLECTED' ? 'success' : 'warning'}>
                      {j.status}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 text-right">
                    {j.status === 'RECEIVED' ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          advanceStatusMutation.mutate({ id: j.id, status: 'IN_REPAIR' })
                        }
                      >
                        Start Repair
                      </Button>
                    ) : j.status === 'IN_REPAIR' ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          advanceStatusMutation.mutate({ id: j.id, status: 'READY_FOR_COLLECTION' })
                        }
                      >
                        Mark Ready
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Modal open={createModal} onClose={() => setCreateModal(false)} title="New Repair Job Card">
        <div className="space-y-3">
          <div>
            <Label>Customer</Label>
            <select
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              value={form.customerId}
              onChange={(e) => setForm({ ...form, customerId: e.target.value })}
            >
              <option value="">Select customer...</option>
              {(customersQuery.data?.items ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Brand</Label>
              <Input
                value={form.deviceBrand}
                onChange={(e) => setForm({ ...form, deviceBrand: e.target.value })}
              />
            </div>
            <div>
              <Label>Model</Label>
              <Input
                value={form.deviceModel}
                onChange={(e) => setForm({ ...form, deviceModel: e.target.value })}
              />
            </div>
          </div>
          <div>
            <Input aria-label="Repair serial or IMEI" placeholder="Serial or IMEI (optional)" value={form.serialOrImei}
              onChange={e => setForm({...form,serialOrImei:e.target.value})} />
            <Label>Condition at Intake (Never include device unlock PIN/password)</Label>
            <Input
              value={form.conditionAtIntake}
              onChange={(e) => setForm({ ...form, conditionAtIntake: e.target.value })}
            />
          </div>
          <div>
            <Label>Customer Reported Problem</Label>
            <Input
              value={form.reportedProblem}
              onChange={(e) => setForm({ ...form, reportedProblem: e.target.value })}
            />
          </div>
          <div>
            <Label>Advance Deposit ({currency})</Label>
            <Input
              value={form.advanceDepositMajor}
              onChange={(e) => setForm({ ...form, advanceDepositMajor: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setCreateModal(false)}>
              Cancel
            </Button>
            <Button size="sm" disabled={createMutation.isPending || !form.customerId || !form.advanceDepositMajor.trim()} onClick={() => createMutation.mutate()}>
              Open Job Card
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
