import * as React from 'react';
import { formatCurrencyMinor } from '@nexora/money';
import { Alert, Button, Modal } from '@nexora/ui';
import { formatSriLankaDateTime } from '@nexora/utilities';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '../context/SessionContext';
import { apiFetch } from '../lib/api';
import { QuickForm } from './QuickForm';

export interface HeldSale {
  id: string;
  saleNumber: string;
  customerId: string | null;
  grandTotalMinor: number;
  createdAt: string;
  notes: string | null;
  cashier: { fullName: string };
  lines: Array<{
    variantId: string;
    itemNameSnapshot: string;
    skuSnapshot: string;
    quantity: string;
    unitPriceMinor: number;
  }>;
}

/** Lists this branch's held bills. The bill stays held until the resumed sale is completed. */
export function HeldBillsButton({
  disabled,
  onResume,
}: {
  disabled: boolean;
  onResume: (sale: HeldSale) => void;
}): React.JSX.Element {
  const { session, activeBranch } = useSession();
  const [open, setOpen] = React.useState(false);
  const held = useQuery({
    queryKey: ['held-sales', activeBranch?.id],
    queryFn: () =>
      apiFetch<{ items: HeldSale[] }>(
        `/sales?branchId=${activeBranch!.id}&status=HELD&pageSize=100`,
      ),
    enabled: open && Boolean(activeBranch),
    staleTime: 0,
  });
  return (
    <>
      <Button size="sm" variant="outline" disabled={disabled} onClick={() => setOpen(true)}>
        Held Bills
      </Button>
      <Modal open={open} title="Held Bills" onClose={() => setOpen(false)}>
        {held.isError ? <Alert tone="danger">{held.error.message}</Alert> : null}
        {held.isLoading ? <p className="text-xs text-slate-500">Loading held bills…</p> : null}
        {held.data?.items.length === 0 ? (
          <p className="text-xs text-slate-500">No held bills at this branch.</p>
        ) : null}
        <ul className="divide-y text-xs">
          {(held.data?.items ?? []).map((sale) => (
            <li key={sale.id} className="flex items-center justify-between gap-2 py-2">
              <div>
                <div className="font-mono">{sale.saleNumber}</div>
                <div className="text-slate-500">
                  {formatSriLankaDateTime(sale.createdAt)}, {sale.cashier.fullName},{' '}
                  {sale.lines.length} items
                </div>
              </div>
              <span className="space-x-2">
                <span className="font-semibold tabular-nums">
                  {formatCurrencyMinor(sale.grandTotalMinor, session?.tenant.currencyCode ?? 'LKR')}
                </span>
                {session?.tenant.enabledModules.includes('supermarket.weighted_barcodes') ? (
                  <QuickForm
                    label="Void"
                    title={`Void Held Bill — ${sale.saleNumber}`}
                    variant="ghost"
                    path={`/supermarket/void-sale/${sale.id}`}
                    refreshKeys={['held-sales']}
                    fields={[
                      { name: 'email', label: 'Manager email', required: true },
                      { name: 'secret', label: 'Manager password or PIN', type: 'password', required: true },
                      { name: 'reason', label: 'Reason', required: true },
                    ]}
                    toBody={(v) => ({
                      managerEmail: v['email'],
                      passwordOrPin: v['secret'],
                      reason: v['reason'],
                    })}
                  />
                ) : null}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setOpen(false);
                    onResume(sale);
                  }}
                >
                  Resume
                </Button>
              </span>
            </li>
          ))}
        </ul>
      </Modal>
    </>
  );
}
