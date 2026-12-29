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
import { BooklistForm } from './BooklistForm';
import { ConsignmentActions } from './ConsignmentActions';

export function BookshopCataloguePage(): React.JSX.Element {
  const { session } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [query, setQuery] = React.useState('');
  const [gradeFilter, setGradeFilter] = React.useState('');
  const [metaModal, setMetaModal] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const [metaForm, setMetaForm] = React.useState({
    productId: '',
    isbn13: '9780141036144',
    author: 'Martin Wickramasinghe',
    publisher: 'Sarasa Publishers',
    edition: '3rd Edition',
    schoolGrade: 'Grade 10',
    subject: 'Literature',
    language: 'Sinhala',
  });

  const booksQuery = useQuery({
    queryKey: ['bookshop-books', query, gradeFilter],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (query.trim()) qs.set('query', query.trim());
      if (gradeFilter.trim()) qs.set('schoolGrade', gradeFilter.trim());
      return apiFetch<
        Array<{
          id: string;
          isbn10: string | null;
          isbn13: string | null;
          author: string;
          publisher: string;
          edition: string | null;
          language: string;
          schoolGrade: string | null;
          subject: string | null;
          product: { id: string; name: string };
        }>
      >(`/bookshop/books?${qs.toString()}`);
    },
  });

  const booklistsQuery = useQuery({
    queryKey: ['bookshop-booklists'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          code: string;
          name: string;
          schoolName: string | null;
          schoolGrade: string;
          academicYear: string;
          bundleTotalMinor: number;
          items: Array<{ id: string; variantName: string; quantity: number }>;
        }>
      >('/bookshop/booklists'),
  });

  const productsQuery = useQuery({
    queryKey: ['bookshop-products'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; name: string }> }>('/products?pageSize=100'),
    enabled: metaModal,
  });

  const saveMetaMutation = useMutation({
    mutationFn: () =>
      apiFetch('/bookshop/books/metadata', {
        method: 'POST',
        body: JSON.stringify({
          productId: metaForm.productId || productsQuery.data?.items[0]?.id,
          isbn13: metaForm.isbn13.trim() || undefined,
          author: metaForm.author.trim(),
          publisher: metaForm.publisher.trim(),
          edition: metaForm.edition.trim() || undefined,
          schoolGrade: metaForm.schoolGrade.trim() || undefined,
          subject: metaForm.subject.trim() || undefined,
          language: metaForm.language.trim() || 'English',
        }),
      }),
    onSuccess: async () => {
      setMetaModal(false);
      setFeedback({ tone: 'success', text: 'Validated ISBN metadata saved and linked to barcode.' });
      await qc.invalidateQueries({ queryKey: ['bookshop-books'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            ISBN Book Catalogue &amp; School Booklists
          </h1>
          <p className="text-xs text-slate-600">
            Strict ISBN-10/ISBN-13 check-digit validation, author/publisher/grade search, and school booklist bundles.
          </p>
        </div>
        <Button size="sm" onClick={() => setMetaModal(true)}>
          Register Book ISBN
        </Button>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <Card>
        <CardContent className="p-3 grid grid-cols-1 md:grid-cols-2 gap-2">
          <Input
            placeholder="Scan ISBN-10 / ISBN-13 or search title, author, publisher..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Input
            placeholder="Filter by School Grade (e.g. Grade 10)"
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value)}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Catalogued Titles ({booksQuery.data?.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2 text-left">ISBN-13 / ISBN-10</th>
                <th className="px-3 py-2 text-left">Title</th>
                <th className="px-3 py-2 text-left">Author &amp; Publisher</th>
                <th className="px-3 py-2 text-left">Grade / Subject</th>
                <th className="px-3 py-2 text-left">Language</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(booksQuery.data ?? []).map((b) => (
                <tr key={b.id}>
                  <td className="px-3 py-2 font-mono">{b.isbn13 ?? b.isbn10 ?? '—'}</td>
                  <td className="px-3 py-2 font-medium text-slate-900">{b.product.name}</td>
                  <td className="px-3 py-2">
                    <div>{b.author}</div>
                    <div className="text-[11px] text-slate-500">
                      {b.publisher} {b.edition ? `• ${b.edition}` : ''}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    {b.schoolGrade ?? 'General'} {b.subject ? `• ${b.subject}` : ''}
                  </td>
                  <td className="px-3 py-2">{b.language}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>School Booklist Bundles ({booklistsQuery.data?.length ?? 0})</CardTitle>
          <BooklistForm />
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2 text-left">Code</th>
                <th className="px-3 py-2 text-left">Booklist Name</th>
                <th className="px-3 py-2 text-left">Grade / Year</th>
                <th className="px-3 py-2 text-right">Items</th>
                <th className="px-3 py-2 text-right">Package Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(booklistsQuery.data ?? []).map((bl) => (
                <tr key={bl.id}>
                  <td className="px-3 py-2 font-mono">{bl.code}</td>
                  <td className="px-3 py-2 font-medium">{bl.name}</td>
                  <td className="px-3 py-2">
                    {bl.schoolGrade} ({bl.academicYear})
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{bl.items.length}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-medium">
                    {formatCurrencyMinor(bl.bundleTotalMinor, currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Modal open={metaModal} onClose={() => setMetaModal(false)} title="Register Book ISBN Metadata">
        <div className="space-y-3">
          <div>
            <Label>Catalogue Product</Label>
            <select
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              value={metaForm.productId}
              onChange={(e) => setMetaForm({ ...metaForm, productId: e.target.value })}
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
              <Label>ISBN-13 (Validated Check Digit)</Label>
              <Input
                value={metaForm.isbn13}
                onChange={(e) => setMetaForm({ ...metaForm, isbn13: e.target.value })}
              />
            </div>
            <div>
              <Label>Language</Label>
              <Input
                value={metaForm.language}
                onChange={(e) => setMetaForm({ ...metaForm, language: e.target.value })}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Author *</Label>
              <Input
                value={metaForm.author}
                onChange={(e) => setMetaForm({ ...metaForm, author: e.target.value })}
              />
            </div>
            <div>
              <Label>Publisher *</Label>
              <Input
                value={metaForm.publisher}
                onChange={(e) => setMetaForm({ ...metaForm, publisher: e.target.value })}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>School Grade</Label>
              <Input
                value={metaForm.schoolGrade}
                onChange={(e) => setMetaForm({ ...metaForm, schoolGrade: e.target.value })}
              />
            </div>
            <div>
              <Label>Subject</Label>
              <Input
                value={metaForm.subject}
                onChange={(e) => setMetaForm({ ...metaForm, subject: e.target.value })}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setMetaModal(false)}>
              Cancel
            </Button>
            <Button size="sm" disabled={saveMetaMutation.isPending} onClick={() => saveMetaMutation.mutate()}>
              Validate &amp; Save
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function BookshopConsignmentPage(): React.JSX.Element {
  const { session, activeWarehouseId } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [receiveModal, setReceiveModal] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );
  const [form, setForm] = React.useState({
    supplierId: '',
    variantId: '',
    quantityDecimal: '25',
    unitCostMajor: '650.00',
  });

  const lotsQuery = useQuery({
    queryKey: ['bookshop-consignments'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          consignmentRef: string;
          supplierName: string;
          variantName: string;
          receivedQty: string;
          soldQty: string;
          returnedQty: string;
          settledQty: string;
          remainingQty: string;
          unsettledPayableMinor: number;
          status: string;
        }>
      >('/bookshop/consignments'),
  });

  const summaryQuery = useQuery({
    queryKey: ['bookshop-consignment-summary'],
    queryFn: () =>
      apiFetch<{
        ownedInventory: { unitsOnHand: number; valuationMinor: number };
        consignmentObligations: {
          activeLots: number;
          onHandPublisherOwnedValueMinor: number;
          unsettledPayableMinor: number;
          settledPayableMinor: number;
        };
      }>('/bookshop/reports/summary'),
  });

  const suppliersQuery = useQuery({
    queryKey: ['bookshop-suppliers'],
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/purchasing/suppliers'),
  });

  const productsQuery = useQuery({
    queryKey: ['bookshop-variants'],
    queryFn: () =>
      apiFetch<{ items: Array<{ variants: Array<{ id: string; name: string; sku: string }> }> }>(
        '/products?pageSize=100',
      ),
  });

  const receiveMutation = useMutation({
    mutationFn: () =>
      apiFetch('/bookshop/consignments/receive', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: form.supplierId || suppliersQuery.data?.[0]?.id,
          warehouseId: activeWarehouseId,
          variantId: form.variantId || productsQuery.data?.items[0]?.variants[0]?.id,
          quantityDecimal: form.quantityDecimal.trim(),
          unitCostMinor: parseMajorToMinor(form.unitCostMajor),
        }),
      }),
    onSuccess: async () => {
      setReceiveModal(false);
      setFeedback({
        tone: 'success',
        text: 'Publisher consignment lot recorded separately from shop-owned stock.',
      });
      await qc.invalidateQueries({ queryKey: ['bookshop-consignments'] });
      await qc.invalidateQueries({ queryKey: ['bookshop-consignment-summary'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const variants = (productsQuery.data?.items ?? []).flatMap((p) => p.variants);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            Publisher Consignment &amp; Settlement Ledger
          </h1>
          <p className="text-xs text-slate-600">
            Consignment inventory remains strictly segregated from shop-owned inventory balances until sold and settled.
          </p>
        </div>
        <Button size="sm" onClick={() => setReceiveModal(true)}>
          Receive Publisher Consignment
        </Button>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-3">
            <div className="text-[11px] text-slate-500 uppercase">Owned Book Stock Value</div>
            <div className="text-lg font-bold tabular-nums text-slate-900">
              {formatCurrencyMinor(summaryQuery.data?.ownedInventory.valuationMinor ?? 0, currency)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="text-[11px] text-slate-500 uppercase">Publisher-Owned On Hand</div>
            <div className="text-lg font-bold tabular-nums text-slate-900">
              {formatCurrencyMinor(
                summaryQuery.data?.consignmentObligations.onHandPublisherOwnedValueMinor ?? 0,
                currency,
              )}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="text-[11px] text-slate-500 uppercase">Unsettled Payable</div>
            <div className="text-lg font-bold tabular-nums text-amber-700">
              {formatCurrencyMinor(
                summaryQuery.data?.consignmentObligations.unsettledPayableMinor ?? 0,
                currency,
              )}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="text-[11px] text-slate-500 uppercase">Settled to Publishers</div>
            <div className="text-lg font-bold tabular-nums text-emerald-700">
              {formatCurrencyMinor(
                summaryQuery.data?.consignmentObligations.settledPayableMinor ?? 0,
                currency,
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Consignment Lots ({lotsQuery.data?.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2 text-left">Ref</th>
                <th className="px-3 py-2 text-left">Publisher</th>
                <th className="px-3 py-2 text-left">Title</th>
                <th className="px-3 py-2 text-right">Rec / Sold / Ret</th>
                <th className="px-3 py-2 text-right">Remaining</th>
                <th className="px-3 py-2 text-right">Unsettled Payable</th>
                <th className="px-3 py-2 text-left">Status</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(lotsQuery.data ?? []).map((lot) => (
                <tr key={lot.id}>
                  <td className="px-3 py-2 font-mono">{lot.consignmentRef}</td>
                  <td className="px-3 py-2">{lot.supplierName}</td>
                  <td className="px-3 py-2 font-medium">{lot.variantName}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {Number(lot.receivedQty)} / {Number(lot.soldQty)} / {Number(lot.returnedQty)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{Number(lot.remainingQty)}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-medium">
                    {formatCurrencyMinor(lot.unsettledPayableMinor, currency)}
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={lot.status === 'SETTLED' ? 'success' : 'neutral'}>
                      {lot.status}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <ConsignmentActions lot={lot} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Modal
        open={receiveModal}
        onClose={() => setReceiveModal(false)}
        title="Receive Segregated Publisher Consignment"
      >
        <div className="space-y-3">
          <div>
            <Label>Publisher / Consignor</Label>
            <select
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              value={form.supplierId}
              onChange={(e) => setForm({ ...form, supplierId: e.target.value })}
            >
              <option value="">Select publisher...</option>
              {(suppliersQuery.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label>Book Variant</Label>
            <select
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              value={form.variantId}
              onChange={(e) => setForm({ ...form, variantId: e.target.value })}
            >
              <option value="">Select book...</option>
              {variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.sku})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Copies Received</Label>
              <Input
                value={form.quantityDecimal}
                onChange={(e) => setForm({ ...form, quantityDecimal: e.target.value })}
              />
            </div>
            <div>
              <Label>Payable Cost / Copy ({currency})</Label>
              <Input
                value={form.unitCostMajor}
                onChange={(e) => setForm({ ...form, unitCostMajor: e.target.value })}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setReceiveModal(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={
                receiveMutation.isPending ||
                (!form.supplierId && !suppliersQuery.data?.[0]?.id) ||
                (!form.variantId && !productsQuery.data?.items[0]?.variants[0]?.id)
              }
              onClick={() => receiveMutation.mutate()}
            >
              Record Consignment
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
