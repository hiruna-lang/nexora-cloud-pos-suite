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
  Input,
  Label,
  Modal,
} from '@nexora/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../context/SessionContext';
import { apiFetch } from '../../lib/api';

export function SalonAppointmentsPage(): React.JSX.Element {
  const { session, activeBranch } = useSession();
  const qc = useQueryClient();
  const currency = session?.tenant.currencyCode ?? 'LKR';
  const [resModal, setResModal] = React.useState(false);
  const [apptModal, setApptModal] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );
  const [resForm, setResForm] = React.useState({
    code: 'CHR-01',
    name: 'Styling Chair 01',
    resourceType: 'CHAIR',
  });
  const [apptForm, setApptForm] = React.useState({
    customerId: '',
    resourceId: '',
    serviceVariantId: '',
    depositMajor: '1000.00',
    notes: 'Haircut & conditioning treatment',
  });

  const resourcesQuery = useQuery({
    queryKey: ['salon-resources', activeBranch?.id],
    queryFn: () =>
      apiFetch<Array<{ id: string; code: string; name: string; resourceType: string }>>(
        `/salon/resources?branchId=${activeBranch?.id ?? ''}`,
      ),
    enabled: Boolean(activeBranch?.id),
  });

  const apptsQuery = useQuery({
    queryKey: ['salon-appointments', activeBranch?.id],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          appointmentNumber: string;
          customerName: string;
          startsAt: string;
          endsAt: string;
          status: string;
          depositMinor: number;
          isWalkIn: boolean;
        }>
      >(`/salon/appointments?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const analyticsQuery = useQuery({
    queryKey: ['salon-analytics', activeBranch?.id],
    queryFn: () =>
      apiFetch<{
        totalAppointments: number;
        upcomingBooked: number;
        completedAppointments: number;
        totalTipsMinor: number;
      }>(`/salon/reports/analytics?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const servicesQuery = useQuery({
    queryKey: ['salon-services'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          variantName: string;
          durationMinutes: number;
          defaultCommissionBps: number;
          basePriceMinor: number;
        }>
      >('/salon/services'),
  });

  const packagesQuery = useQuery({
    queryKey: ['salon-packages'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          code: string;
          name: string;
          usedSessions: number;
          totalSessions: number;
          status: string;
        }>
      >('/salon/packages'),
  });

  const commissionsQuery = useQuery({
    queryKey: ['salon-commissions'],
    queryFn: () =>
      apiFetch<
        Array<{
          staffUserId: string;
          staffName: string;
          earnedMinor: number;
          reversedMinor: number;
          netCommissionMinor: number;
        }>
      >('/salon/reports/commissions'),
  });

  const customersQuery = useQuery({
    queryKey: ['salon-customers'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; name: string }> }>('/customers?pageSize=100'),
    enabled: apptModal,
  });

  const productsQuery = useQuery({
    queryKey: ['salon-variants'],
    queryFn: () =>
      apiFetch<{ items: Array<{ variants: Array<{ id: string; sku: string; name: string }> }> }>(
        '/products?pageSize=100',
      ),
    enabled: apptModal,
  });

  const createResourceMutation = useMutation({
    mutationFn: () =>
      apiFetch('/salon/resources', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranch?.id,
          code: resForm.code.trim(),
          name: resForm.name.trim(),
          resourceType: resForm.resourceType,
        }),
      }),
    onSuccess: async () => {
      setResModal(false);
      setFeedback({ tone: 'success', text: 'Chair / room resource registered.' });
      await qc.invalidateQueries({ queryKey: ['salon-resources'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const bookApptMutation = useMutation({
    mutationFn: () => {
      const start = new Date(Date.now() + 2 * 3600_000);
      const end = new Date(start.getTime() + 45 * 60_000);
      return apiFetch('/salon/appointments', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranch?.id,
          customerId: apptForm.customerId || customersQuery.data?.items[0]?.id,
          resourceId: apptForm.resourceId || resourcesQuery.data?.[0]?.id || undefined,
          staffUserIds: [session!.user.id],
          serviceVariantIds: [
            apptForm.serviceVariantId || productsQuery.data?.items[0]?.variants[0]?.id,
          ],
          startsAt: start.toISOString(),
          endsAt: end.toISOString(),
          depositMinor: parseMajorToMinor(apptForm.depositMajor),
          notes: apptForm.notes.trim() || undefined,
        }),
      });
    },
    onSuccess: async () => {
      setApptModal(false);
      setFeedback({
        tone: 'success',
        text: 'Appointment booked with transactional double-booking protection.',
      });
      await qc.invalidateQueries({ queryKey: ['salon-appointments'] });
      await qc.invalidateQueries({ queryKey: ['salon-analytics'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const variants = (productsQuery.data?.items ?? []).flatMap((p) => p.variants);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            Salon Appointments, Chairs/Rooms &amp; Service Billing
          </h1>
          <p className="text-xs text-slate-600">
            Concurrency-protected chair/room &amp; stylist scheduling. Service-only sales never deduct ordinary retail stock unless a consumable rule is configured.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => setResModal(true)}>
            Add Chair / Room
          </Button>
          <Button size="sm" onClick={() => setApptModal(true)}>
            Book Appointment
          </Button>
        </div>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-3">
            <div className="text-[11px] text-slate-500 uppercase">Upcoming Booked</div>
            <div className="text-lg font-bold tabular-nums">{analyticsQuery.data?.upcomingBooked ?? 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="text-[11px] text-slate-500 uppercase">Completed</div>
            <div className="text-lg font-bold tabular-nums text-emerald-700">
              {analyticsQuery.data?.completedAppointments ?? 0}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="text-[11px] text-slate-500 uppercase">Active Chairs / Rooms</div>
            <div className="text-lg font-bold tabular-nums">{resourcesQuery.data?.length ?? 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="text-[11px] text-slate-500 uppercase">Recorded Staff Tips</div>
            <div className="text-lg font-bold tabular-nums">
              {formatCurrencyMinor(analyticsQuery.data?.totalTipsMinor ?? 0, currency)}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Appointment Schedule &amp; Walk-In Queue ({apptsQuery.data?.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2 text-left">Appt #</th>
                <th className="px-3 py-2 text-left">Client</th>
                <th className="px-3 py-2 text-left">Time Slot</th>
                <th className="px-3 py-2 text-right">Deposit</th>
                <th className="px-3 py-2 text-left">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(apptsQuery.data ?? []).map((a) => (
                <tr key={a.id}>
                  <td className="px-3 py-2 font-mono">{a.appointmentNumber}</td>
                  <td className="px-3 py-2 font-medium">{a.customerName}</td>
                  <td className="px-3 py-2 tabular-nums">
                    {formatSriLankaDateTime(a.startsAt)} — {formatSriLankaDateTime(a.endsAt)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCurrencyMinor(a.depositMinor, currency)}
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={a.status === 'COMPLETED' ? 'success' : 'warning'}>{a.status}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>SAL-02 — Service Catalogue &amp; Active Packages ({servicesQuery.data?.length ?? 0} / {packagesQuery.data?.length ?? 0})</CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left">Service / Package</th>
                  <th className="px-3 py-2 text-right">Duration / Sessions</th>
                  <th className="px-3 py-2 text-right">Base Price / Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {(servicesQuery.data ?? []).map((sv) => (
                  <tr key={sv.id}>
                    <td className="px-3 py-2 font-medium">{sv.variantName}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{sv.durationMinutes} min</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(sv.basePriceMinor, currency)}
                    </td>
                  </tr>
                ))}
                {(packagesQuery.data ?? []).map((pk) => (
                  <tr key={pk.id}>
                    <td className="px-3 py-2 font-medium">
                      {pk.name} <span className="font-mono text-slate-400">({pk.code})</span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {pk.usedSessions} / {pk.totalSessions}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <Badge tone={pk.status === 'ACTIVE' ? 'success' : 'neutral'}>
                        {pk.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>SAL-03 — Staff Commission Statements (Reversal-Aware)</CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left">Staff</th>
                  <th className="px-3 py-2 text-right">Earned</th>
                  <th className="px-3 py-2 text-right">Reversed</th>
                  <th className="px-3 py-2 text-right">Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {(commissionsQuery.data ?? []).map((c) => (
                  <tr key={c.staffUserId}>
                    <td className="px-3 py-2 font-medium">{c.staffName}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrencyMinor(c.earnedMinor, currency)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-red-700">
                      {formatCurrencyMinor(c.reversedMinor, currency)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums font-semibold">
                      {formatCurrencyMinor(c.netCommissionMinor, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </div>

      <Modal open={resModal} onClose={() => setResModal(false)} title="Add Salon Chair / Treatment Room">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Code</Label>
              <Input value={resForm.code} onChange={(e) => setResForm({ ...resForm, code: e.target.value })} />
            </div>
            <div>
              <Label>Type</Label>
              <select
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                value={resForm.resourceType}
                onChange={(e) => setResForm({ ...resForm, resourceType: e.target.value })}
              >
                <option value="CHAIR">CHAIR</option>
                <option value="ROOM">ROOM</option>
                <option value="STATION">STATION</option>
              </select>
            </div>
          </div>
          <div>
            <Label>Resource Name</Label>
            <Input value={resForm.name} onChange={(e) => setResForm({ ...resForm, name: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setResModal(false)}>
              Cancel
            </Button>
            <Button size="sm" disabled={createResourceMutation.isPending} onClick={() => createResourceMutation.mutate()}>
              Save Resource
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={apptModal} onClose={() => setApptModal(false)} title="Book Salon Appointment">
        <div className="space-y-3">
          <div>
            <Label>Client</Label>
            <select
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              value={apptForm.customerId}
              onChange={(e) => setApptForm({ ...apptForm, customerId: e.target.value })}
            >
              <option value="">Select client...</option>
              {(customersQuery.data?.items ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label>Service</Label>
            <select
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              value={apptForm.serviceVariantId}
              onChange={(e) => setApptForm({ ...apptForm, serviceVariantId: e.target.value })}
            >
              <option value="">Select service...</option>
              {variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.sku})
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label>Deposit ({currency})</Label>
            <Input
              value={apptForm.depositMajor}
              onChange={(e) => setApptForm({ ...apptForm, depositMajor: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setApptModal(false)}>
              Cancel
            </Button>
            <Button size="sm" disabled={bookApptMutation.isPending} onClick={() => bookApptMutation.mutate()}>
              Confirm Booking
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
