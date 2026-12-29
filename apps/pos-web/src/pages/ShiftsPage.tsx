import * as React from 'react';
import { PERMISSIONS } from '@nexora/permissions';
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
import { FileText } from 'lucide-react';
import { useSession } from '../context/SessionContext';
import { apiFetch } from '../lib/api';

interface ShiftRow {
  id: string;
  status: 'OPEN' | 'CLOSED';
  openingFloatMinor: number;
  expectedCashMinor: number;
  actualCashMinor?: number | null;
  varianceMinor?: number | null;
  openedAt: string;
  closedAt?: string | null;
  terminal: { code: string; name: string };
  openedBy: { fullName: string };
}

interface ShiftReportSnapshot {
  reportType: 'X_REPORT_LIVE' | 'Z_REPORT_IMMUTABLE';
  salesCount: number;
  grossSalesMinor: number;
  taxTotalMinor: number;
  discountTotalMinor: number;
  shift: ShiftRow & {
    entries: Array<{
      id: string;
      type: string;
      amountMinor: number;
      reason?: string | null;
      createdAt: string;
    }>;
  };
  paymentsByMethod: Array<{ method: string; count: number; totalMinor: number }>;
}

const NO_APPROVAL = { reason: '', managerEmail: '', managerSecret: '' };

export function ShiftsPage(): React.JSX.Element {
  const { session, activeBranch, activeTerminalId } = useSession();
  const queryClient = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';

  const [openingFloat, setOpeningFloat] = React.useState('10000.00');
  const [closingCash, setClosingCash] = React.useState('');
  const [moveType, setMoveType] = React.useState<'CASH_IN' | 'CASH_OUT' | 'CASH_DROP' | 'PETTY_EXPENSE'>('CASH_DROP');
  const [moveAmount, setMoveAmount] = React.useState('');
  const [moveReason, setMoveReason] = React.useState('');
  const [reportModal, setReportModal] = React.useState<ShiftReportSnapshot | null>(null);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const shiftsQuery = useQuery({
    queryKey: ['shifts', activeBranch?.id],
    queryFn: () => apiFetch<ShiftRow[]>(`/shifts?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const openShift = shiftsQuery.data?.find((s) => s.status === 'OPEN');

  const openMutation = useMutation({
    mutationFn: () =>
      apiFetch('/shifts/open', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranch?.id,
          terminalId: activeTerminalId,
          openingFloatMinor: parseMajorToMinor(openingFloat),
        }),
      }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Cash register shift opened.' });
      await queryClient.invalidateQueries({ queryKey: ['shifts'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const cashMoveMutation = useMutation({
    mutationFn: () => {
      if (!openShift) throw new Error('No open shift');
      return apiFetch(`/shifts/${openShift.id}/cash-movements`, {
        method: 'POST',
        body: JSON.stringify({
          type: moveType,
          amountMinor: parseMajorToMinor(moveAmount),
          reason: moveReason.trim(),
        }),
      });
    },
    onSuccess: async () => {
      setMoveAmount('');
      setMoveReason('');
      setFeedback({ tone: 'success', text: 'Cash register movement recorded.' });
      await queryClient.invalidateQueries({ queryKey: ['shifts'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const [closing, setClosing] = React.useState(NO_APPROVAL);
  const needsManager = !session?.user.permissions.includes(PERMISSIONS.SHIFT_APPROVE_VARIANCE);
  const closeMutation = useMutation({
    mutationFn: () => {
      if (!openShift) throw new Error('No open shift');
      return apiFetch(`/shifts/${openShift.id}/close`, {
        method: 'POST',
        body: JSON.stringify({
          actualCashMinor: parseMajorToMinor(closingCash),
          notes: closing.reason.trim() || undefined,
          managerApproval:
            closing.managerEmail && closing.managerSecret
              ? { managerEmail: closing.managerEmail, passwordOrPin: closing.managerSecret }
              : undefined,
        }),
      });
    },
    onSuccess: async () => {
      setClosingCash('');
      setClosing(NO_APPROVAL);
      setFeedback({ tone: 'success', text: 'Register shift closed — immutable Z-report recorded.' });
      await queryClient.invalidateQueries({ queryKey: ['shifts'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  async function openReport(shiftId: string): Promise<void> {
    try {
      const snap = await apiFetch<ShiftReportSnapshot>(`/shifts/${shiftId}/report`);
      setReportModal(snap);
    } catch (e) {
      setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed to load report' });
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-base font-bold text-slate-900">Cash Register & Shift Reconciliation</h1>
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      {shiftsQuery.isPending ? (
        <p className="text-xs text-slate-500">Loading register shifts…</p>
      ) : !openShift ? (
        <Card>
          <CardHeader>
            <CardTitle>Open Cash Register Shift</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                openMutation.mutate();
              }}
              className="flex flex-wrap items-end gap-3"
            >
              <div className="w-56">
                <Label htmlFor="float" required>
                  Opening Cash Float ({currency})
                </Label>
                <Input
                  id="float"
                  value={openingFloat}
                  onChange={(e) => setOpeningFloat(e.target.value)}
                  required
                />
              </div>
              <Button type="submit" disabled={openMutation.isPending}>
                Open Register Shift
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Active Shift — {openShift.terminal.name}</CardTitle>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => void openReport(openShift.id)}>
                <FileText className="h-3.5 w-3.5" />
                Live X-Report
              </Button>
              <Badge tone="success">OPEN</Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded border p-3">
                <div className="text-slate-500">Opening Float</div>
                <div className="text-base font-bold tabular-nums">
                  {formatCurrencyMinor(openShift.openingFloatMinor, currency)}
                </div>
              </div>
              <div className="rounded border p-3">
                <div className="text-slate-500">Expected Cash in Drawer</div>
                <div className="text-base font-bold tabular-nums">
                  {formatCurrencyMinor(openShift.expectedCashMinor, currency)}
                </div>
              </div>
              <div className="rounded border p-3">
                <div className="text-slate-500">Opened By</div>
                <div className="text-sm font-semibold">{openShift.openedBy.fullName}</div>
                <div className="text-[11px] text-slate-500">
                  {formatSriLankaDateTime(openShift.openedAt)}
                </div>
              </div>
            </div>

            {/* Mid-Shift Cash Movement Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                cashMoveMutation.mutate();
              }}
              className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end border-t pt-3"
            >
              <div>
                <Label htmlFor="moveType">Cash Movement Type</Label>
                <select
                  id="moveType"
                  className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
                  value={moveType}
                  onChange={(e) => setMoveType(e.target.value as typeof moveType)}
                >
                  <option value="CASH_DROP">Cash Drop (Safe)</option>
                  <option value="PETTY_EXPENSE">Petty Cash Expense</option>
                  <option value="CASH_OUT">Cash Out</option>
                  <option value="CASH_IN">Cash In (Top-up)</option>
                </select>
              </div>
              <div>
                <Label htmlFor="moveAmt" required>
                  Amount ({currency})
                </Label>
                <Input
                  id="moveAmt"
                  value={moveAmount}
                  onChange={(e) => setMoveAmount(e.target.value)}
                  placeholder="2500.00"
                  required
                />
              </div>
              <div>
                <Label htmlFor="moveReason" required>
                  Reason
                </Label>
                <Input
                  id="moveReason"
                  value={moveReason}
                  onChange={(e) => setMoveReason(e.target.value)}
                  placeholder="Mid-day safe drop / gas bill"
                  required
                />
              </div>
              <Button type="submit" variant="outline" disabled={cashMoveMutation.isPending}>
                Record Cash Move
              </Button>
            </form>

            {/* Immutable Close Shift Z-Report Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                closeMutation.mutate();
              }}
              className="flex flex-wrap items-end gap-3 border-t pt-3"
            >
              <div className="w-60">
                <Label htmlFor="actualCash" required>
                  Counted Actual Cash ({currency})
                </Label>
                <Input
                  id="actualCash"
                  value={closingCash}
                  onChange={(e) => setClosingCash(e.target.value)}
                  placeholder="Enter counted drawer total"
                  required
                />
              </div>
              <div className="w-60">
                <Label htmlFor="closeReason">Reason if cash differs</Label>
                <Input
                  id="closeReason"
                  value={closing.reason}
                  onChange={(e) => setClosing((c) => ({ ...c, reason: e.target.value }))}
                />
              </div>
              {needsManager ? (
                <>
                  <div className="w-60">
                    <Label htmlFor="closeManager">Approving manager email</Label>
                    <Input
                      id="closeManager"
                      type="email"
                      autoComplete="off"
                      value={closing.managerEmail}
                      onChange={(e) => setClosing((c) => ({ ...c, managerEmail: e.target.value }))}
                    />
                  </div>
                  <div className="w-44">
                    <Label htmlFor="closeSecret">Manager password or PIN</Label>
                    <Input
                      id="closeSecret"
                      type="password"
                      autoComplete="new-password"
                      value={closing.managerSecret}
                      onChange={(e) => setClosing((c) => ({ ...c, managerSecret: e.target.value }))}
                    />
                  </div>
                </>
              ) : null}
              <Button type="submit" variant="danger" disabled={closeMutation.isPending}>
                Close Shift & Lock Z-Report
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Historical Shifts & Z-Reports</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Terminal</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Opened</th>
                <th className="px-3 py-2 text-right">Expected</th>
                <th className="px-3 py-2 text-right">Actual</th>
                <th className="px-3 py-2 text-right">Variance</th>
                <th className="px-3 py-2 text-right">Report</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(shiftsQuery.data ?? []).map((s) => (
                <tr key={s.id}>
                  <td className="px-3 py-2 font-medium">{s.terminal.code}</td>
                  <td className="px-3 py-2">
                    <Badge tone={s.status === 'OPEN' ? 'success' : 'neutral'}>{s.status}</Badge>
                  </td>
                  <td className="px-3 py-2">{formatSriLankaDateTime(s.openedAt)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCurrencyMinor(s.expectedCashMinor, currency)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {s.actualCashMinor !== null && s.actualCashMinor !== undefined
                      ? formatCurrencyMinor(s.actualCashMinor, currency)
                      : '—'}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {s.varianceMinor !== null && s.varianceMinor !== undefined
                      ? formatCurrencyMinor(s.varianceMinor, currency)
                      : '—'}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Button size="sm" variant="ghost" onClick={() => void openReport(s.id)}>
                      {s.status === 'CLOSED' ? 'Z-Report' : 'X-Report'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>

      <Modal
        open={Boolean(reportModal)}
        title={
          reportModal?.reportType === 'Z_REPORT_IMMUTABLE'
            ? 'Immutable Shift Z-Report'
            : 'Live Shift X-Report'
        }
        onClose={() => setReportModal(null)}
        maxWidthClass="max-w-xl"
      >
        {reportModal ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded border p-2">
                <div className="text-slate-500">Invoices</div>
                <div className="text-base font-bold tabular-nums">{reportModal.salesCount}</div>
              </div>
              <div className="rounded border p-2">
                <div className="text-slate-500">Gross Sales</div>
                <div className="text-base font-bold tabular-nums">
                  {formatCurrencyMinor(reportModal.grossSalesMinor, currency)}
                </div>
              </div>
              <div className="rounded border p-2">
                <div className="text-slate-500">Tax Collected</div>
                <div className="text-base font-bold tabular-nums">
                  {formatCurrencyMinor(reportModal.taxTotalMinor, currency)}
                </div>
              </div>
            </div>

            <div>
              <div className="font-semibold mb-1">Payments Breakdown</div>
              <DataTable>
                <thead className="bg-slate-50 border-b text-xs">
                  <tr>
                    <th className="px-2 py-1.5">Method</th>
                    <th className="px-2 py-1.5 text-right">Count</th>
                    <th className="px-2 py-1.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y text-xs">
                  {reportModal.paymentsByMethod.map((p) => (
                    <tr key={p.method}>
                      <td className="px-2 py-1.5">{p.method}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{p.count}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">
                        {formatCurrencyMinor(p.totalMinor, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </div>

            <div>
              <div className="font-semibold mb-1">Drawer Ledger Entries</div>
              <div className="max-h-40 overflow-y-auto border rounded divide-y">
                {reportModal.shift.entries.map((entry) => (
                  <div key={entry.id} className="px-2.5 py-1.5 flex justify-between">
                    <span>
                      <strong>{entry.type}</strong> {entry.reason ? `— ${entry.reason}` : ''}
                    </span>
                    <span className="tabular-nums font-medium">
                      {formatCurrencyMinor(entry.amountMinor, currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
