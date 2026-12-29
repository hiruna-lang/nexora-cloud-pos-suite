import * as React from 'react';
import { formatMinorToDecimal, parseMajorToMinor } from '@nexora/money';
import { PERMISSIONS } from '@nexora/permissions';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Modal,
} from '@nexora/ui';
import type { DocumentTypeCode, UpdateDocumentTemplateInput } from '@nexora/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../context/SessionContext';
import { apiFetch } from '../lib/api';

const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Request failed');

/** Opens the A4 document and prints it from the browser. */
export function DocumentPrintButton({
  type,
  id,
  label = 'Print A4',
}: {
  type: DocumentTypeCode | 'picking-lists';
  id: string;
  label?: string;
}): React.JSX.Element {
  const frame = React.useRef<HTMLIFrameElement>(null);
  const load = useMutation({
    mutationFn: () =>
      apiFetch<{ documentNumber: string; html: string }>(`/documents/${type}/${id}`),
  });
  return (
    <>
      <Button size="sm" variant="ghost" disabled={load.isPending} onClick={() => load.mutate()}>
        {label}
      </Button>
      <Modal
        open={load.isSuccess || load.isError}
        title={load.data?.documentNumber ?? 'Document'}
        maxWidthClass="max-w-4xl"
        onClose={() => load.reset()}
        footer={
          load.data ? (
            <Button variant="secondary" onClick={() => frame.current?.contentWindow?.print()}>
              Print
            </Button>
          ) : undefined
        }
      >
        {load.isError ? <Alert tone="danger">{errorText(load.error)}</Alert> : null}
        {load.data ? (
          <iframe
            ref={frame}
            title={load.data.documentNumber}
            sandbox="allow-same-origin allow-modals"
            srcDoc={load.data.html}
            className="h-[60vh] w-full border border-slate-200"
          />
        ) : null}
      </Modal>
    </>
  );
}

type Template = UpdateDocumentTemplateInput & { documentType: DocumentTypeCode };

const TYPE_LABELS: Record<DocumentTypeCode, string> = {
  INVOICE: 'Invoice',
  QUOTATION: 'Quotation',
  DELIVERY_NOTE: 'Delivery note',
};

/** Wording and numbering of A4 documents (POS-23), plus the allowed cash difference (POS-18). */
export function DocumentTemplatesCard(): React.JSX.Element {
  const { session } = useSession();
  const qc = useQueryClient();
  const canEdit = session?.user.permissions.includes(PERMISSIONS.SETTINGS_UPDATE) ?? false;
  const [type, setType] = React.useState<DocumentTypeCode>('INVOICE');
  const [draft, setDraft] = React.useState<Template | null>(null);
  const [tolerance, setTolerance] = React.useState<string | null>(null);

  const templates = useQuery({
    queryKey: ['document-templates'],
    queryFn: () => apiFetch<Template[]>('/documents/templates'),
  });
  const settings = useQuery({
    queryKey: ['branches-settings', 'tolerance'],
    queryFn: () =>
      apiFetch<{ settings: { cashVarianceToleranceMinor: number } | null }>('/branches'),
  });
  const current = draft ?? templates.data?.find((t) => t.documentType === type) ?? null;
  const patch = (next: Partial<Template>) => {
    if (current) setDraft({ ...current, ...next });
  };

  const save = useMutation({
    mutationFn: async () => {
      if (!current) throw new Error('Nothing to save');
      const body: UpdateDocumentTemplateInput = {
        title: current.title,
        headerText: current.headerText || null,
        termsText: current.termsText || null,
        footerText: current.footerText || null,
        showTaxNumber: current.showTaxNumber,
        showSignature: current.showSignature,
        useSequence: current.useSequence,
        prefix: current.prefix,
        nextNumber: current.nextNumber,
      };
      return apiFetch(`/documents/templates/${current.documentType}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      });
    },
    onSuccess: async () => {
      setDraft(null);
      await qc.invalidateQueries({ queryKey: ['document-templates'] });
    },
  });
  const saveTolerance = useMutation({
    mutationFn: async () =>
      apiFetch('/branches/tenant-settings', {
        method: 'PATCH',
        body: JSON.stringify({ cashVarianceToleranceMinor: parseMajorToMinor(tolerance ?? '0') }),
      }),
    onSuccess: async () => {
      setTolerance(null);
      await qc.invalidateQueries({ queryKey: ['branches-settings'] });
    },
  });
  const error = templates.error ?? save.error ?? saveTolerance.error;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Documents, Numbering & Cash Difference</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
        {error ? <Alert tone="danger">{errorText(error)}</Alert> : null}
        {save.isSuccess && !draft ? <Alert tone="success">Document template saved.</Alert> : null}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <Label htmlFor="doc-type">Document</Label>
            <select
              id="doc-type"
              className="h-9 w-full rounded border border-slate-300 bg-white px-2 text-sm"
              value={type}
              onChange={(e) => {
                setType(e.target.value as DocumentTypeCode);
                setDraft(null);
                save.reset();
              }}
            >
              {Object.entries(TYPE_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          {current ? (
            <>
              <div>
                <Label htmlFor="doc-title">Printed title</Label>
                <Input
                  id="doc-title"
                  value={current.title}
                  onChange={(e) => patch({ title: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="doc-prefix">Prefix</Label>
                  <Input
                    id="doc-prefix"
                    value={current.prefix}
                    onChange={(e) => patch({ prefix: e.target.value.toUpperCase() })}
                  />
                </div>
                <div>
                  <Label htmlFor="doc-next">Next number</Label>
                  <Input
                    id="doc-next"
                    type="number"
                    min={1}
                    value={current.nextNumber}
                    onChange={(e) => patch({ nextNumber: Number(e.target.value) })}
                  />
                </div>
              </div>
              {(
                [
                  ['headerText', 'Header text'],
                  ['termsText', 'Terms'],
                  ['footerText', 'Footer text'],
                ] as const
              ).map(([key, label]) => (
                <div key={key}>
                  <Label htmlFor={`doc-${key}`}>{label}</Label>
                  <textarea
                    id={`doc-${key}`}
                    rows={3}
                    className="w-full rounded border border-slate-300 p-2 text-xs"
                    value={current[key] ?? ''}
                    onChange={(e) => patch({ [key]: e.target.value })}
                  />
                </div>
              ))}
              {(
                [
                  ['useSequence', 'Number in sequence from the next number'],
                  ['showTaxNumber', 'Show tax registration number'],
                  ['showSignature', 'Show signature lines'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={current[key]}
                    onChange={(e) => patch({ [key]: e.target.checked })}
                  />
                  {label}
                </label>
              ))}
            </>
          ) : null}
        </div>
        {canEdit ? (
          <Button
            variant="secondary"
            disabled={!draft || save.isPending}
            onClick={() => save.mutate()}
          >
            Save Document Template
          </Button>
        ) : null}
        <div className="flex items-end gap-2 border-t pt-3">
          <div className="w-72">
            <Label htmlFor="cash-tolerance">
              Cash difference allowed without a manager ({session?.tenant.currencyCode})
            </Label>
            <Input
              id="cash-tolerance"
              value={
                tolerance ??
                formatMinorToDecimal(settings.data?.settings?.cashVarianceToleranceMinor ?? 0)
              }
              onChange={(e) => setTolerance(e.target.value)}
            />
          </div>
          {canEdit ? (
            <Button
              variant="outline"
              disabled={tolerance === null || saveTolerance.isPending}
              onClick={() => saveTolerance.mutate()}
            >
              Save
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
