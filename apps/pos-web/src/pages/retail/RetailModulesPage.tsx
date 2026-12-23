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
import { useSession } from '../../context/SessionContext';
import { apiFetch, generateIdempotencyKey } from '../../lib/api';

export function PromotionsAndLoyaltyPage(): React.JSX.Element {
  const { session } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [promoModal, setPromoModal] = React.useState(false);
  const [voucherModal, setVoucherModal] = React.useState(false);
  const [voucherMajor, setVoucherMajor] = React.useState('2500.00');
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );
  const [pForm, setPForm] = React.useState({
    code: '',
    name: '',
    type: 'PERCENTAGE' as 'FIXED_AMOUNT' | 'PERCENTAGE' | 'QUANTITY_TIER' | 'BUNDLE' | 'BOGO',
    priority: '10',
    stackable: false,
    couponCode: '',
    discountBps: '1000',
    discountMajor: '500.00',
    minQty: '3',
    buyQty: '2',
    getQty: '1',
  });

  const promosQuery = useQuery({
    queryKey: ['retail-promotions'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          code: string;
          name: string;
          type: string;
          priority: number;
          stackable: boolean;
          couponCode?: string | null;
          isActive: boolean;
        }>
      >('/retail/promotions'),
  });

  const vouchersQuery = useQuery({
    queryKey: ['retail-vouchers'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          code: string;
          initialMinor: number;
          balanceMinor: number;
          status: string;
          createdAt: string;
        }>
      >('/retail/vouchers'),
  });

  const createPromoMutation = useMutation({
    mutationFn: () =>
      apiFetch('/retail/promotions', {
        method: 'POST',
        body: JSON.stringify({
          code: pForm.code.trim().toUpperCase(),
          name: pForm.name.trim(),
          type: pForm.type,
          priority: Number(pForm.priority) || 100,
          stackable: pForm.stackable,
          couponCode: pForm.couponCode.trim() || undefined,
          discountBps:
            pForm.type === 'PERCENTAGE' || pForm.type === 'QUANTITY_TIER'
              ? Number(pForm.discountBps) || 0
              : undefined,
          discountMinor:
            pForm.type === 'FIXED_AMOUNT' || pForm.type === 'BUNDLE'
              ? parseMajorToMinor(pForm.discountMajor)
              : undefined,
          minQtyDecimal:
            pForm.type === 'QUANTITY_TIER' || pForm.type === 'BUNDLE' ? pForm.minQty : undefined,
          buyQty: pForm.type === 'BOGO' ? Number(pForm.buyQty) || 1 : undefined,
          getQty: pForm.type === 'BOGO' ? Number(pForm.getQty) || 1 : undefined,
        }),
      }),
    onSuccess: async () => {
      setPromoModal(false);
      setPForm((f) => ({ ...f, code: '', name: '', couponCode: '' }));
      setFeedback({ tone: 'success', text: 'Server-enforced promotion rule created.' });
      await qc.invalidateQueries({ queryKey: ['retail-promotions'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const issueVoucherMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ code: string }>('/retail/vouchers', {
        method: 'POST',
        body: JSON.stringify({ amountMinor: parseMajorToMinor(voucherMajor) }),
      }),
    onSuccess: async (res) => {
      setVoucherModal(false);
      setFeedback({ tone: 'success', text: `Gift Voucher issued: ${res.code}` });
      await qc.invalidateQueries({ queryKey: ['retail-vouchers'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-base font-bold text-slate-900">
          Promotions, Coupons, Gift Vouchers & Loyalty
        </h1>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setVoucherModal(true)}>
            + Issue Gift Voucher
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setPromoModal(true)}>
            + New Promotion
          </Button>
        </div>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Active Pricing Promotions (Priority Precedence)</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Pri</th>
                  <th className="px-3 py-2">Code / Name</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Coupon</th>
                  <th className="px-3 py-2">Stack</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(promosQuery.data ?? []).map((p) => (
                  <tr key={p.id}>
                    <td className="px-3 py-2 tabular-nums">{p.priority}</td>
                    <td className="px-3 py-2">
                      <div className="font-mono font-semibold">{p.code}</div>
                      <div className="text-slate-600">{p.name}</div>
                    </td>
                    <td className="px-3 py-2">
                      <Badge>{p.type}</Badge>
                    </td>
                    <td className="px-3 py-2 font-mono">{p.couponCode ?? 'Auto'}</td>
                    <td className="px-3 py-2">{p.stackable ? 'Yes' : 'Exclusive'}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Gift Vouchers & Remaining Balances</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable className="border-0 rounded-none">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="px-3 py-2">Code</th>
                  <th className="px-3 py-2 text-right">Initial</th>
                  <th className="px-3 py-2 text-right">Balance</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Issued</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {(vouchersQuery.data ?? []).map((v) => (
                  <tr key={v.id}>
                    <td className="px-3 py-2 font-mono font-semibold">{v.code}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(v.initialMinor, currency)}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">
                      {formatCurrencyMinor(v.balanceMinor, currency)}
                    </td>
                    <td className="px-3 py-2">
                      <Badge tone={v.status === 'ACTIVE' ? 'success' : 'neutral'}>{v.status}</Badge>
                    </td>
                    <td className="px-3 py-2">{formatSriLankaDateTime(v.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </CardContent>
        </Card>
      </div>

      <Modal
        open={promoModal}
        title="Create Server-Enforced Promotion Rule"
        onClose={() => setPromoModal(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setPromoModal(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={!pForm.code.trim() || !pForm.name.trim()}
              onClick={() => createPromoMutation.mutate()}
            >
              Save Promotion
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div>
            <Label required>Promo Code</Label>
            <Input value={pForm.code} onChange={(e) => setPForm((f) => ({ ...f, code: e.target.value }))} placeholder="AVURUDU10" />
          </div>
          <div>
            <Label required>Promotion Name</Label>
            <Input value={pForm.name} onChange={(e) => setPForm((f) => ({ ...f, name: e.target.value }))} />
          </div>
          <div>
            <Label required>Rule Type</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={pForm.type}
              onChange={(e) => setPForm((f) => ({ ...f, type: e.target.value as typeof f.type }))}
            >
              <option value="PERCENTAGE">Percentage Discount</option>
              <option value="FIXED_AMOUNT">Fixed Amount Off</option>
              <option value="QUANTITY_TIER">Quantity Tier Discount</option>
              <option value="BUNDLE">Bundle Discount</option>
              <option value="BOGO">Buy-X Get-Y Free (BOGO)</option>
            </select>
          </div>
          <div>
            <Label>Coupon Code (Blank = Automatic)</Label>
            <Input value={pForm.couponCode} onChange={(e) => setPForm((f) => ({ ...f, couponCode: e.target.value }))} />
          </div>
          <div>
            <Label>Priority (Lower runs first)</Label>
            <Input value={pForm.priority} onChange={(e) => setPForm((f) => ({ ...f, priority: e.target.value }))} />
          </div>
          {pForm.type === 'PERCENTAGE' || pForm.type === 'QUANTITY_TIER' ? (
            <div>
              <Label>Discount (Bps: 1000 = 10%)</Label>
              <Input value={pForm.discountBps} onChange={(e) => setPForm((f) => ({ ...f, discountBps: e.target.value }))} />
            </div>
          ) : null}
          {pForm.type === 'FIXED_AMOUNT' || pForm.type === 'BUNDLE' ? (
            <div>
              <Label>Discount ({currency})</Label>
              <Input value={pForm.discountMajor} onChange={(e) => setPForm((f) => ({ ...f, discountMajor: e.target.value }))} />
            </div>
          ) : null}
          {pForm.type === 'BOGO' ? (
            <>
              <div>
                <Label>Buy Qty</Label>
                <Input value={pForm.buyQty} onChange={(e) => setPForm((f) => ({ ...f, buyQty: e.target.value }))} />
              </div>
              <div>
                <Label>Get Free Qty</Label>
                <Input value={pForm.getQty} onChange={(e) => setPForm((f) => ({ ...f, getQty: e.target.value }))} />
              </div>
            </>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={voucherModal}
        title="Issue Gift Voucher"
        onClose={() => setVoucherModal(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setVoucherModal(false)}>Cancel</Button>
            <Button variant="secondary" onClick={() => issueVoucherMutation.mutate()}>Issue Voucher</Button>
          </>
        }
      >
        <div className="space-y-2 text-xs">
          <Label required>Voucher Face Value ({currency})</Label>
          <Input value={voucherMajor} onChange={(e) => setVoucherMajor(e.target.value)} />
        </div>
      </Modal>
    </div>
  );
}

export function BulkImportAndLabelsPage(): React.JSX.Element {
  const { activeWarehouseId } = useSession();
  const [csvContent, setCsvContent] = React.useState(
    'name,sku,barcode,cost,price,stock\nCeylon Black Tea 200g,TEA-200G,8901234000101,420.00,650.00,25',
  );
  const [xlsxBase64, setXlsxBase64] = React.useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = React.useState<string | null>(null);
  const [mapping, setMapping] = React.useState({
    nameColumn: 'name',
    skuColumn: 'sku',
    barcodeColumn: 'barcode',
    costColumn: 'cost',
    sellingPriceColumn: 'price',
    openingStockColumn: 'stock',
  });
  const [preview, setPreview] = React.useState<{
    validCount: number;
    errorCount: number;
    errorReportCsv: string | null;
    rows: Array<{ rowNumber: number; name: string; sku: string; errors: string[] }>;
  } | null>(null);
  const [labelHtml, setLabelHtml] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const taxoQuery = useQuery({
    queryKey: ['import-taxonomy'],
    queryFn: () => apiFetch<{ units: Array<{ id: string; code: string }> }>('/products/taxonomy'),
  });

  const productsQuery = useQuery({
    queryKey: ['products-for-labels'],
    queryFn: () =>
      apiFetch<{ items: Array<{ variants: Array<{ id: string; sku: string; name: string }> }> }>(
        '/products?pageSize=50',
      ),
  });

  const previewMutation = useMutation({
    mutationFn: () =>
      apiFetch<NonNullable<typeof preview>>('/retail/import/preview', {
        method: 'POST',
        body: JSON.stringify({
          ...(xlsxBase64 ? { xlsxBase64 } : { csvContent }),
          mapping,
        }),
      }),
    onSuccess: (res) => setPreview(res),
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Preview failed' }),
  });

  const commitMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ importedCount: number; skippedErrorCount: number }>('/retail/import/commit', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: generateIdempotencyKey('csv-imp'),
          warehouseId: activeWarehouseId,
          unitOfMeasureId: taxoQuery.data?.units[0]?.id,
          ...(xlsxBase64 ? { xlsxBase64 } : { csvContent }),
          mapping,
        }),
      }),
    onSuccess: (res) => {
      setFeedback({
        tone: 'success',
        text: `Imported ${res.importedCount} products atomically (${res.skippedErrorCount} invalid rows skipped).`,
      });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Import failed' }),
  });

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadedFileName(file.name);
    if (file.name.toLowerCase().endsWith('.xlsx')) {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
      setXlsxBase64(window.btoa(bin));
    } else {
      setXlsxBase64(null);
      setCsvContent(await file.text());
    }
  }

  const printLabelsMutation = useMutation({
    mutationFn: (variantId: string) =>
      apiFetch<{ html: string }>('/retail/barcode-labels', {
        method: 'POST',
        body: JSON.stringify({ items: [{ variantId, copies: 4 }] }),
      }),
    onSuccess: (res) => setLabelHtml(res.html),
  });

  return (
    <div className="space-y-4">
      <h1 className="text-base font-bold text-slate-900">
        Bulk CSV / Spreadsheet Product Import & Barcode Labels
      </h1>
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>1. CSV Upload / Paste & Column Mapping</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
            <div><Label>Name Col</Label><Input value={mapping.nameColumn} onChange={(e) => setMapping((m) => ({ ...m, nameColumn: e.target.value }))} /></div>
            <div><Label>SKU Col</Label><Input value={mapping.skuColumn} onChange={(e) => setMapping((m) => ({ ...m, skuColumn: e.target.value }))} /></div>
            <div><Label>Barcode Col</Label><Input value={mapping.barcodeColumn} onChange={(e) => setMapping((m) => ({ ...m, barcodeColumn: e.target.value }))} /></div>
            <div><Label>Cost Col</Label><Input value={mapping.costColumn} onChange={(e) => setMapping((m) => ({ ...m, costColumn: e.target.value }))} /></div>
            <div><Label>Price Col</Label><Input value={mapping.sellingPriceColumn} onChange={(e) => setMapping((m) => ({ ...m, sellingPriceColumn: e.target.value }))} /></div>
            <div><Label>Opening Stock</Label><Input value={mapping.openingStockColumn} onChange={(e) => setMapping((m) => ({ ...m, openingStockColumn: e.target.value }))} /></div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Label>Upload Spreadsheet (.csv or Excel .xlsx)</Label>
            <input
              type="file"
              accept=".csv,.xlsx"
              onChange={(e) => void handleFileSelect(e)}
              className="text-xs"
            />
            {uploadedFileName ? (
              <Badge tone="info">
                Loaded: {uploadedFileName} {xlsxBase64 ? '(Excel XLSX)' : '(CSV)'}
              </Badge>
            ) : null}
          </div>
          <textarea
            className="w-full h-32 rounded border border-slate-300 p-2 font-mono text-xs"
            value={csvContent}
            disabled={Boolean(xlsxBase64)}
            onChange={(e) => setCsvContent(e.target.value)}
          />
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => previewMutation.mutate()}>
              Validate & Preview Duplicates
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!preview || preview.validCount === 0 || commitMutation.isPending}
              onClick={() => commitMutation.mutate()}
            >
              Commit Valid Rows ({preview?.validCount ?? 0})
            </Button>
          </div>

          {preview ? (
            <div className="space-y-2 pt-2">
              <div className="text-xs font-semibold">
                Valid: {preview.validCount} • Errors: {preview.errorCount}
              </div>
              <DataTable>
                <thead className="bg-slate-50 border-b text-[11px]">
                  <tr>
                    <th className="px-2 py-1">Row</th>
                    <th className="px-2 py-1">SKU</th>
                    <th className="px-2 py-1">Name</th>
                    <th className="px-2 py-1">Validation</th>
                  </tr>
                </thead>
                <tbody className="divide-y text-[11px]">
                  {preview.rows.map((r) => (
                    <tr key={r.rowNumber}>
                      <td className="px-2 py-1">{r.rowNumber}</td>
                      <td className="px-2 py-1 font-mono">{r.sku}</td>
                      <td className="px-2 py-1">{r.name}</td>
                      <td className="px-2 py-1">
                        {r.errors.length === 0 ? (
                          <Badge tone="success">OK</Badge>
                        ) : (
                          <span className="text-red-700">{r.errors.join('; ')}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Printable Barcode Labels (50mm × 25mm Thermal Sheet)</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">SKU</th>
                <th className="px-3 py-2">Product</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(productsQuery.data?.items ?? [])
                .flatMap((p) => p.variants)
                .slice(0, 15)
                .map((v) => (
                  <tr key={v.id}>
                    <td className="px-3 py-2 font-mono">{v.sku}</td>
                    <td className="px-3 py-2">{v.name}</td>
                    <td className="px-3 py-2 text-right">
                      <Button size="sm" variant="outline" onClick={() => printLabelsMutation.mutate(v.id)}>
                        Print 4 Labels
                      </Button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>

      <Modal open={Boolean(labelHtml)} title="Barcode Label Print Sheet" onClose={() => setLabelHtml(null)}>
        {labelHtml ? (
          <iframe title="Barcode Labels" srcDoc={labelHtml} className="w-full h-96 border rounded bg-white" />
        ) : null}
      </Modal>
    </div>
  );
}
