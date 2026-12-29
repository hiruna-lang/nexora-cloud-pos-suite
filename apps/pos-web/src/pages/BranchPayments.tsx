import * as React from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { PaymentMethod } from '@nexora/types';
import { Button, Card, CardContent, CardHeader, CardTitle } from '@nexora/ui';
import { apiFetch } from '../lib/api';
import type { BranchInfo } from '../context/SessionContext';

export const checkoutMethods: PaymentMethod[] = [
  'CASH',
  'CARD',
  'BANK_TRANSFER',
  'LANKA_QR',
  'GIFT_VOUCHER',
  'STORE_CREDIT',
];
const methods: PaymentMethod[] = [...checkoutMethods, 'CREDIT', 'CHEQUE'];
export function BranchPayments({ branch }: { branch: BranchInfo }): React.JSX.Element {
  const [selected, setSelected] = React.useState(branch.paymentMethods);
  const cache = useQueryClient();
  async function refresh() {
    await Promise.all(
      ['branches', 'branches-settings'].map((key) => cache.invalidateQueries({ queryKey: [key] })),
    );
  }
  const save = useMutation({
    mutationFn: () =>
      apiFetch('/branches/' + branch.id + '/payment-methods', {
        method: 'PATCH',
        body: JSON.stringify({ methods: selected, version: branch.paymentVersion }),
      }),
    onSuccess: refresh,
  });
  const valid = selected.some((m) => checkoutMethods.includes(m));
  const dirty = methods.some((m) => selected.includes(m) !== branch.paymentMethods.includes(m));
  return (
    <Card>
      <CardHeader>
        <CardTitle>Payment methods ? {branch.name}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p>
          Allowed at POS checkout and serialized device sales. Card, LankaQR and bank payments
          require manual confirmation. Credit and cheque require a supported sales workflow.
        </p>
        <fieldset disabled={save.isPending} className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <legend className="sr-only">Allowed payment methods</legend>
          {methods.map((m) => (
            <label key={m} className="flex items-center gap-2 rounded border p-2 text-xs">
              <input
                type="checkbox"
                checked={selected.includes(m)}
                onChange={(e) =>
                  setSelected(e.target.checked ? [...selected, m] : selected.filter((x) => x !== m))
                }
              />
              {m.replaceAll('_', ' ')}
            </label>
          ))}
        </fieldset>
        {!valid && <p role="alert">Keep at least one checkout method enabled.</p>}
        {save.error && <p role="alert">{save.error.message}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            disabled={!valid || !dirty || save.isPending}
            onClick={() => {
              if (window.confirm('Apply these payment methods to ' + branch.name + '?'))
                save.mutate();
            }}
          >
            Save payment methods
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={save.isPending}
            onClick={() => {
              save.reset();
              setSelected(branch.paymentMethods);
              void refresh();
            }}
          >
            Reload settings
          </Button>
          <span className="text-xs text-slate-600">Saved version {branch.paymentVersion}</span>
        </div>
      </CardContent>
    </Card>
  );
}
