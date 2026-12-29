import * as React from 'react';
import { Alert, Button, Input, Label, Modal } from '@nexora/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../lib/api';

const ACTIONS = {
  sell: 'Record copies sold',
  return: 'Return unsold copies',
  settle: 'Settle with publisher',
} as const;

/** Moves copies of a publisher-owned lot. Owned stock is never touched (BKS-03, BKS-04). */
export function ConsignmentActions({
  lot,
}: {
  lot: {
    id: string;
    consignmentRef: string;
    remainingQty: string;
    soldQty: string;
    settledQty: string;
  };
}): React.JSX.Element {
  const qc = useQueryClient();
  const [action, setAction] = React.useState<keyof typeof ACTIONS | null>(null);
  const [quantity, setQuantity] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const remaining = Number(lot.remainingQty);
  const unsettled = Number(lot.soldQty) - Number(lot.settledQty);
  const limit = action === 'settle' ? unsettled : remaining;
  const save = useMutation({
    mutationFn: () =>
      apiFetch(`/bookshop/consignments/${lot.id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({
          quantityDecimal: quantity.trim(),
          notes: notes.trim() || undefined,
        }),
      }),
    onSuccess: async () => {
      setAction(null);
      await qc.invalidateQueries({ queryKey: ['bookshop-consignments'] });
      await qc.invalidateQueries({ queryKey: ['bookshop-consignment-summary'] });
    },
  });
  const open = (next: keyof typeof ACTIONS) => {
    save.reset();
    setQuantity('');
    setNotes('');
    setAction(next);
  };
  return (
    <span className="space-x-1 whitespace-nowrap">
      <Button size="sm" variant="outline" disabled={remaining <= 0} onClick={() => open('sell')}>
        Sold
      </Button>
      <Button size="sm" variant="ghost" disabled={remaining <= 0} onClick={() => open('return')}>
        Return
      </Button>
      <Button size="sm" variant="ghost" disabled={unsettled <= 0} onClick={() => open('settle')}>
        Settle
      </Button>
      <Modal
        open={action !== null}
        title={`${action ? ACTIONS[action] : ''} — ${lot.consignmentRef}`}
        onClose={() => setAction(null)}
        footer={
          <Button
            variant="secondary"
            disabled={save.isPending || !(Number(quantity) > 0) || Number(quantity) > limit}
            onClick={() => save.mutate()}
          >
            Confirm
          </Button>
        }
      >
        <div className="space-y-3 text-left text-xs">
          {save.isError ? <Alert tone="danger">{save.error.message}</Alert> : null}
          {action === 'sell' ? (
            <p>This updates what is owed to the publisher. It does not take a payment.</p>
          ) : null}
          <div>
            <Label htmlFor="consign-qty" required>
              Copies (up to {limit})
            </Label>
            <Input id="consign-qty" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="consign-notes">Notes</Label>
            <Input id="consign-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
      </Modal>
    </span>
  );
}
