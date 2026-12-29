import * as React from 'react';
import { Alert, Button, Input, Label, Modal } from '@nexora/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';

export interface QuickField {
  name: string;
  label: string;
  type?: 'text' | 'date' | 'password';
  required?: boolean;
  initial?: string;
  /** Shows a list to choose from */
  options?: Array<{ value: string; label: string }>;
}

/** A button that opens a short form and posts it. */
export function QuickForm({
  label,
  title = label,
  fields,
  path,
  method = 'POST',
  toBody,
  refreshKeys,
  variant = 'outline',
  onOpen,
  onAddRow,
}: {
  label: string;
  title?: string;
  fields: QuickField[];
  /** A function when the address depends on an entry */
  path: string | ((values: Record<string, string>) => string);
  method?: 'POST' | 'PATCH';
  /** Turns the trimmed entries into the request body. May throw to report a bad entry. */
  toBody: (values: Record<string, string>) => unknown;
  refreshKeys: string[];
  variant?: 'outline' | 'secondary' | 'ghost';
  onOpen?: () => void;
  /** Shows an "Add another" button, for forms with a list of items */
  onAddRow?: () => void;
}): React.JSX.Element {
  const qc = useQueryClient();
  const formId = React.useId();
  const [values, setValues] = React.useState<Record<string, string> | null>(null);
  const save = useMutation({
    mutationFn: async () => {
      const trimmed = Object.fromEntries(
        fields.map((f) => [f.name, (values?.[f.name] ?? f.initial ?? '').trim()]),
      );
      return apiFetch(typeof path === 'function' ? path(trimmed) : path, {
        method,
        body: JSON.stringify(toBody(trimmed)),
      });
    },
    onSuccess: async () => {
      setValues(null);
      await Promise.all(refreshKeys.map((key) => qc.invalidateQueries({ queryKey: [key] })));
    },
  });
  return (
    <>
      <Button
        size="sm"
        variant={variant}
        onClick={() => {
          save.reset();
          setValues({});
          onOpen?.();
        }}
      >
        {label}
      </Button>
      <Modal
        open={values !== null}
        title={title}
        onClose={() => setValues(null)}
        footer={
          <Button type="submit" form={formId} variant="secondary" disabled={save.isPending}>
            Save
          </Button>
        }
      >
        <form
          id={formId}
          className="space-y-3 text-left text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          {save.isError ? <Alert tone="danger">{save.error.message}</Alert> : null}
          {fields.map((f) => {
            const id = `${formId}-${f.name}`;
            const value = values?.[f.name] ?? f.initial ?? '';
            const change = (next: string) => setValues((v) => ({ ...v, [f.name]: next }));
            return (
              <div key={f.name}>
                <Label htmlFor={id} required={f.required}>
                  {f.label}
                </Label>
                {f.options ? (
                  <select
                    id={id}
                    required={f.required}
                    className="h-9 w-full rounded border border-slate-300 bg-white px-2 text-sm"
                    value={value}
                    onChange={(e) => change(e.target.value)}
                  >
                    <option value="">Select…</option>
                    {f.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    id={id}
                    type={f.type ?? 'text'}
                    autoComplete={f.type === 'password' ? 'off' : undefined}
                    required={f.required}
                    value={value}
                    onChange={(e) => change(e.target.value)}
                  />
                )}
              </div>
            );
          })}
          {onAddRow ? (
            <Button type="button" size="sm" variant="outline" onClick={onAddRow}>
              Add another
            </Button>
          ) : null}
        </form>
      </Modal>
    </>
  );
}
