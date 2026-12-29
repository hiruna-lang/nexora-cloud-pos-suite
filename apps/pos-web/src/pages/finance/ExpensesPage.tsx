import * as React from 'react';
import { formatCurrencyMinor, parseMajorToMinor } from '@nexora/money';
import { PERMISSIONS } from '@nexora/permissions';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DataTable,
  EmptyState,
  Input,
  Label,
  Modal,
} from '@nexora/ui';
import { formatSriLankaDateTime } from '@nexora/utilities';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../context/SessionContext';
import { apiFetch } from '../../lib/api';

interface Expense {
  id: string;
  category: string;
  description: string;
  amountMinor: number;
  status: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
  decisionNote: string | null;
  isReimbursable: boolean;
  reimbursedAt: string | null;
  attachmentRef: string | null;
  incurredAt: string;
}

const EMPTY = {
  category: 'Utilities',
  description: '',
  amount: '',
  attachmentRef: '',
  source: 'OTHER',
  reimbursable: false,
};

export function ExpensesPage(): React.JSX.Element {
  const { session, activeBranch } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const permissions = session?.user.permissions ?? [];
  const canWrite = permissions.includes(PERMISSIONS.EXPENSE_WRITE);
  const canApprove = permissions.includes(PERMISSIONS.EXPENSE_APPROVE);
  const branchId = activeBranch?.id;
  const [form, setForm] = React.useState(EMPTY);
  const [recurring, setRecurring] = React.useState({
    category: 'Rent',
    description: '',
    amount: '',
    day: '1',
  });
  const [rejecting, setRejecting] = React.useState<Expense | null>(null);
  const [reason, setReason] = React.useState('');
  const [feedback, setFeedback] = React.useState<{
    tone: 'success' | 'danger';
    text: string;
  } | null>(null);

  const list = useQuery({
    queryKey: ['expenses', branchId],
    queryFn: () =>
      apiFetch<{ totalMinor: number; items: Expense[] }>(`/expenses?branchId=${branchId}`),
    enabled: Boolean(branchId),
  });
  const templates = useQuery({
    queryKey: ['expenses-recurring'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          branchId: string;
          category: string;
          description: string;
          amountMinor: number;
          dayOfMonth: number;
        }>
      >('/expenses/recurring'),
  });
  const shifts = useQuery({
    queryKey: ['shifts-open', branchId],
    queryFn: () =>
      apiFetch<Array<{ id: string; status: string; terminal: { name: string } }>>(
        `/shifts?branchId=${branchId}`,
      ),
    enabled: Boolean(branchId) && permissions.includes(PERMISSIONS.SHIFT_OPEN),
  });

  const action = useMutation({
    mutationFn: ({ run }: { run: () => Promise<unknown>; success: string }) => run(),
    onSuccess: async (_result, { success }) => {
      setFeedback({ tone: 'success', text: success });
      await qc.invalidateQueries({ queryKey: ['expenses'] });
      await qc.invalidateQueries({ queryKey: ['expenses-recurring'] });
    },
    onError: (e) =>
      setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Request failed' }),
  });
  const post = (path: string, body?: object) =>
    apiFetch(path, { method: 'POST', ...(body ? { body: JSON.stringify(body) } : {}) });
  const monthKey = new Date()
    .toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' })
    .slice(0, 7);
  const branchTemplates = (templates.data ?? []).filter((t) => t.branchId === branchId);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-base font-bold text-slate-900">Operational Expenses</h1>
        <div className="text-sm">
          Approved total:{' '}
          <span className="font-bold tabular-nums">
            {formatCurrencyMinor(list.data?.totalMinor ?? 0, currency)}
          </span>
        </div>
      </div>
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}
      {list.isError ? <Alert tone="danger">{list.error.message}</Alert> : null}

      {canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle>{canApprove ? 'Record Expense' : 'Submit Expense for Approval'}</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
              onSubmit={(e) => {
                e.preventDefault();
                action.mutate({
                  success: canApprove ? 'Expense recorded.' : 'Expense sent for approval.',
                  run: async () => {
                    await post('/expenses', {
                      branchId,
                      category: form.category,
                      description: form.description,
                      amountMinor: parseMajorToMinor(form.amount),
                      paidFromCash: form.source !== 'OTHER',
                      registerShiftId: ['OTHER', 'CASH'].includes(form.source)
                        ? undefined
                        : form.source,
                      isReimbursable: form.reimbursable,
                      attachmentRef: form.attachmentRef || undefined,
                    });
                    setForm((f) => ({ ...EMPTY, category: f.category }));
                  },
                });
              }}
            >
              <div>
                <Label htmlFor="expense-category" required>
                  Category
                </Label>
                <Input
                  id="expense-category"
                  required
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                />
              </div>
              <div>
                <Label htmlFor="expense-description" required>
                  Description
                </Label>
                <Input
                  id="expense-description"
                  required
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                />
              </div>
              <div>
                <Label htmlFor="expense-amount" required>
                  Amount ({currency})
                </Label>
                <Input
                  id="expense-amount"
                  required
                  placeholder="4500.00"
                  value={form.amount}
                  onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                />
              </div>
              <div>
                <Label htmlFor="expense-source">Paid from</Label>
                <select
                  id="expense-source"
                  className="h-9 w-full rounded border border-slate-300 bg-white px-2 text-sm"
                  value={form.source}
                  onChange={(e) => setForm((f) => ({ ...f, source: e.target.value }))}
                >
                  <option value="OTHER">Bank or other</option>
                  <option value="CASH">Cash outside the register</option>
                  {(shifts.data ?? [])
                    .filter((s) => s.status === 'OPEN')
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        Register drawer — {s.terminal.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <Label htmlFor="expense-ref">Bill or voucher number</Label>
                <Input
                  id="expense-ref"
                  value={form.attachmentRef}
                  onChange={(e) => setForm((f) => ({ ...f, attachmentRef: e.target.value }))}
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={form.reimbursable}
                    onChange={(e) => setForm((f) => ({ ...f, reimbursable: e.target.checked }))}
                  />
                  Reimburse staff
                </label>
                <Button type="submit" disabled={action.isPending}>
                  {canApprove ? 'Record Expense' : 'Submit'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {list.isLoading ? <p className="text-xs text-slate-500">Loading expenses…</p> : null}
      {list.data?.items.length === 0 ? (
        <EmptyState title="No expenses" description="Nothing is recorded for this branch yet." />
      ) : null}
      {list.data && list.data.items.length > 0 ? (
        <DataTable>
          <thead className="bg-slate-50 border-b text-xs text-slate-600">
            <tr>
              <th className="px-3 py-2">Date</th>
              <th className="px-3 py-2">Category</th>
              <th className="px-3 py-2">Description</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2 text-right">Amount</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y text-xs">
            {list.data.items.map((e) => (
              <tr key={e.id}>
                <td className="px-3 py-2">{formatSriLankaDateTime(e.incurredAt)}</td>
                <td className="px-3 py-2">
                  <Badge>{e.category}</Badge>
                </td>
                <td className="px-3 py-2">
                  {e.description}
                  {e.attachmentRef ? (
                    <span className="ml-1 font-mono text-slate-500">{e.attachmentRef}</span>
                  ) : null}
                  {e.decisionNote ? <div className="text-slate-500">{e.decisionNote}</div> : null}
                </td>
                <td className="px-3 py-2">
                  <Badge
                    tone={
                      e.status === 'APPROVED'
                        ? 'success'
                        : e.status === 'REJECTED'
                          ? 'danger'
                          : 'warning'
                    }
                  >
                    {e.status === 'PENDING_APPROVAL' ? 'PENDING' : e.status}
                  </Badge>
                </td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">
                  {formatCurrencyMinor(e.amountMinor, currency)}
                </td>
                <td className="px-3 py-2 text-right space-x-1 whitespace-nowrap">
                  {canApprove && e.status === 'PENDING_APPROVAL' ? (
                    <>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={action.isPending}
                        onClick={() =>
                          action.mutate({
                            success: 'Expense approved.',
                            run: () =>
                              post(`/expenses/${e.id}/decision`, { decision: 'APPROVED' }),
                          })
                        }
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setReason('');
                          setRejecting(e);
                        }}
                      >
                        Reject
                      </Button>
                    </>
                  ) : null}
                  {e.isReimbursable && e.status === 'APPROVED' ? (
                    e.reimbursedAt ? (
                      'Reimbursed'
                    ) : canApprove ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={action.isPending}
                        onClick={() =>
                          action.mutate({
                            success: 'Marked as reimbursed.',
                            run: () => post(`/expenses/${e.id}/reimburse`),
                          })
                        }
                      >
                        Mark Reimbursed
                      </Button>
                    ) : (
                      'Awaiting reimbursement'
                    )
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Monthly Recurring Expenses</CardTitle>
          {canWrite && branchTemplates.length > 0 ? (
            <Button
              size="sm"
              variant="outline"
              disabled={action.isPending}
              onClick={() =>
                action.mutate({
                  success: `Entries for ${monthKey} are ready for approval.`,
                  run: () =>
                    post('/expenses/recurring/generate', { branchId, periodKey: monthKey }),
                })
              }
            >
              Create {monthKey} Entries
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          {branchTemplates.length === 0 ? (
            <p className="text-slate-500">No recurring expenses for this branch.</p>
          ) : null}
          {branchTemplates.map((t) => (
            <div key={t.id} className="flex items-center justify-between">
              <span>
                {t.category} — {t.description}, day {t.dayOfMonth}
              </span>
              <span className="tabular-nums">
                {formatCurrencyMinor(t.amountMinor, currency)}{' '}
                {canApprove ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      action.mutate({
                        success: 'Recurring expense stopped. Past entries are kept.',
                        run: () => apiFetch(`/expenses/recurring/${t.id}`, { method: 'DELETE' }),
                      })
                    }
                  >
                    Stop
                  </Button>
                ) : null}
              </span>
            </div>
          ))}
          {canApprove ? (
            <form
              className="grid grid-cols-2 sm:grid-cols-5 gap-2"
              onSubmit={(ev) => {
                ev.preventDefault();
                action.mutate({
                  success: 'Recurring expense added.',
                  run: async () => {
                    await post('/expenses/recurring', {
                      branchId,
                      category: recurring.category,
                      description: recurring.description,
                      amountMinor: parseMajorToMinor(recurring.amount),
                      dayOfMonth: Number(recurring.day),
                    });
                    setRecurring((r) => ({ ...r, description: '', amount: '' }));
                  },
                });
              }}
            >
              {(
                [
                  ['category', 'Recurring category'],
                  ['description', 'Recurring description'],
                  ['amount', `Amount (${currency})`],
                  ['day', 'Day of month (1-28)'],
                ] as const
              ).map(([key, label]) => (
                <Input
                  key={key}
                  aria-label={label}
                  placeholder={label}
                  required
                  value={recurring[key]}
                  onChange={(ev) => setRecurring((r) => ({ ...r, [key]: ev.target.value }))}
                />
              ))}
              <Button type="submit" variant="outline" disabled={action.isPending}>
                Add Recurring
              </Button>
            </form>
          ) : null}
        </CardContent>
      </Card>

      <Modal
        open={Boolean(rejecting)}
        title="Reject Expense"
        onClose={() => setRejecting(null)}
        footer={
          <Button
            variant="danger"
            disabled={reason.trim().length < 3 || action.isPending}
            onClick={() => {
              const target = rejecting!;
              setRejecting(null);
              action.mutate({
                success: 'Expense rejected.',
                run: () =>
                  post(`/expenses/${target.id}/decision`, { decision: 'REJECTED', note: reason }),
              });
            }}
          >
            Reject Expense
          </Button>
        }
      >
        <Label htmlFor="reject-reason" required>
          Reason
        </Label>
        <Input id="reject-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Modal>
    </div>
  );
}
