import * as React from 'react';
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
import { CalendarClock, Plus } from 'lucide-react';
import { useSession } from '../../context/SessionContext';
import { apiFetch } from '../../lib/api';

interface ReservationRow {
  id: string;
  guestName: string;
  guestPhone: string;
  partySize: number;
  reservedFrom: string;
  reservedTo: string;
  status: 'CONFIRMED' | 'SEATED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';
  isWaitlisted?: boolean;
  notes?: string | null;
  table: { id: string; code: string; name: string; capacity: number };
}

interface AreaWithTables {
  id: string;
  name: string;
  tables: Array<{ id: string; code: string; name: string; capacity: number }>;
}

export function ReservationsPage(): React.JSX.Element {
  const { activeBranch } = useSession();
  const qc = useQueryClient();
  const todayStr = new Date().toISOString().slice(0, 10);

  const [selectedDate, setSelectedDate] = React.useState(todayStr);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [tableId, setTableId] = React.useState('');
  const [guestName, setGuestName] = React.useState('');
  const [guestPhone, setGuestPhone] = React.useState('');
  const [partySize, setPartySize] = React.useState(2);
  const [startTime, setStartTime] = React.useState('19:00');
  const [durationMinutes, setDurationMinutes] = React.useState(90);
  const [allowWaitlist, setAllowWaitlist] = React.useState(false);
  const [notes, setNotes] = React.useState('');
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const floorQuery = useQuery({
    queryKey: ['restaurant-floor-res', activeBranch?.id],
    queryFn: () =>
      apiFetch<AreaWithTables[]>(`/restaurant/floor-plan?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const allTables = React.useMemo(
    () => (floorQuery.data ?? []).flatMap((a) => a.tables),
    [floorQuery.data],
  );

  const reservationsQuery = useQuery({
    queryKey: ['restaurant-reservations', activeBranch?.id, selectedDate],
    queryFn: () =>
      apiFetch<ReservationRow[]>(
        `/restaurant/reservations?branchId=${activeBranch?.id ?? ''}&date=${selectedDate}`,
      ),
    enabled: Boolean(activeBranch?.id),
  });

  const channelsQuery = useQuery({
    queryKey: ['restaurant-channels', activeBranch?.id],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          orderNumber: string;
          orderType: string;
          status: string;
          fulfillmentStatus?: string | null;
          deliveryAddress?: string | null;
          openedAt: string;
        }>
      >(`/restaurant/orders/channels?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const fulfillmentMutation = useMutation({
    mutationFn: (payload: {
      orderId: string;
      fulfillmentStatus: 'RECEIVED' | 'PACKING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'PICKED_UP';
    }) =>
      apiFetch(`/restaurant/orders/${payload.orderId}/fulfillment`, {
        method: 'PATCH',
        body: JSON.stringify({ fulfillmentStatus: payload.fulfillmentStatus }),
      }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Takeaway/delivery fulfillment state updated.' });
      await qc.invalidateQueries({ queryKey: ['restaurant-channels'] });
    },
  });

  const createMutation = useMutation({
    mutationFn: () => {
      const from = new Date(`${selectedDate}T${startTime}:00.000Z`);
      const to = new Date(from.getTime() + durationMinutes * 60_000);
      return apiFetch('/restaurant/reservations', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranch?.id,
          tableId: tableId || allTables[0]?.id,
          guestName: guestName.trim(),
          guestPhone: guestPhone.trim(),
          partySize,
          reservedFrom: from.toISOString(),
          reservedTo: to.toISOString(),
          allowWaitlist,
          notes: notes.trim() || undefined,
        }),
      });
    },
    onSuccess: async () => {
      setModalOpen(false);
      setGuestName('');
      setGuestPhone('');
      setNotes('');
      setFeedback({ tone: 'success', text: 'Reservation confirmed with conflict protection.' });
      await qc.invalidateQueries({ queryKey: ['restaurant-reservations'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: ReservationRow['status'] }) =>
      apiFetch(`/restaurant/reservations/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['restaurant-reservations'] });
      await qc.invalidateQueries({ queryKey: ['restaurant-floor'] });
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
            <CalendarClock className="h-4 w-4" />
            Table Reservations & Calendar
          </h1>
          <p className="text-xs text-slate-500">
            Double-booking conflicts and capacity limits are enforced transactionally on PostgreSQL.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Input
            type="date"
            className="w-40"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
          />
          <Button
            variant="secondary"
            onClick={() => {
              setTableId(allTables[0]?.id ?? '');
              setModalOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            New Reservation
          </Button>
        </div>
      </div>

      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>Reservations for {selectedDate}</CardTitle>
          <span className="text-xs text-slate-500">
            {(reservationsQuery.data ?? []).length} booking(s)
          </span>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Table</th>
                <th className="px-3 py-2">Guest</th>
                <th className="px-3 py-2">Phone</th>
                <th className="px-3 py-2">Party</th>
                <th className="px-3 py-2">Window (Colombo)</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(reservationsQuery.data ?? []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-slate-500">
                    No reservations booked for {selectedDate}.
                  </td>
                </tr>
              ) : (
                (reservationsQuery.data ?? []).map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-semibold">
                      {r.table.code} ({r.table.capacity} seats)
                    </td>
                    <td className="px-3 py-2 font-medium">{r.guestName}</td>
                    <td className="px-3 py-2">{r.guestPhone}</td>
                    <td className="px-3 py-2 tabular-nums">{r.partySize}</td>
                    <td className="px-3 py-2">
                      {formatSriLankaDateTime(r.reservedFrom)} →{' '}
                      {formatSriLankaDateTime(r.reservedTo)}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1">
                        <Badge
                          tone={
                            r.status === 'CONFIRMED'
                              ? 'info'
                              : r.status === 'SEATED'
                                ? 'success'
                                : r.status === 'CANCELLED' || r.status === 'NO_SHOW'
                                  ? 'danger'
                                  : 'neutral'
                          }
                        >
                          {r.status}
                        </Badge>
                        {r.isWaitlisted ? <Badge tone="warning">WAITLIST</Badge> : null}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right space-x-1">
                      {r.status === 'CONFIRMED' ? (
                        <>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => statusMutation.mutate({ id: r.id, status: 'SEATED' })}
                          >
                            Seat
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => statusMutation.mutate({ id: r.id, status: 'CANCELLED' })}
                          >
                            Cancel
                          </Button>
                        </>
                      ) : null}
                      {r.status === 'SEATED' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => statusMutation.mutate({ id: r.id, status: 'COMPLETED' })}
                        >
                          Complete
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            REST-05 — Takeaway &amp; Delivery Channel Fulfillment ({(channelsQuery.data ?? []).length})
          </CardTitle>
          <span className="text-xs text-slate-500">
            Track packing, dispatch, pickup, and delivery transitions with audit history
          </span>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Order #</th>
                <th className="px-3 py-2">Channel</th>
                <th className="px-3 py-2">Delivery Address</th>
                <th className="px-3 py-2">Fulfillment</th>
                <th className="px-3 py-2 text-right">Advance State</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(channelsQuery.data ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                    No active takeaway or delivery orders for this branch.
                  </td>
                </tr>
              ) : (
                (channelsQuery.data ?? []).map((ord) => (
                  <tr key={ord.id}>
                    <td className="px-3 py-2 font-mono font-medium">{ord.orderNumber}</td>
                    <td className="px-3 py-2">
                      <Badge tone={ord.orderType === 'DELIVERY' ? 'info' : 'neutral'}>
                        {ord.orderType}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-slate-600">{ord.deliveryAddress ?? 'Counter Pickup'}</td>
                    <td className="px-3 py-2">
                      <Badge tone={ord.fulfillmentStatus === 'DELIVERED' || ord.fulfillmentStatus === 'PICKED_UP' ? 'success' : 'warning'}>
                        {ord.fulfillmentStatus ?? 'RECEIVED'}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-right space-x-1">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={fulfillmentMutation.isPending}
                        onClick={() =>
                          fulfillmentMutation.mutate({
                            orderId: ord.id,
                            fulfillmentStatus: 'PACKING',
                          })
                        }
                      >
                        Packing
                      </Button>
                      {ord.orderType === 'DELIVERY' ? (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={fulfillmentMutation.isPending}
                            onClick={() =>
                              fulfillmentMutation.mutate({
                                orderId: ord.id,
                                fulfillmentStatus: 'OUT_FOR_DELIVERY',
                              })
                            }
                          >
                            Dispatch
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={fulfillmentMutation.isPending}
                            onClick={() =>
                              fulfillmentMutation.mutate({
                                orderId: ord.id,
                                fulfillmentStatus: 'DELIVERED',
                              })
                            }
                          >
                            Delivered
                          </Button>
                        </>
                      ) : (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={fulfillmentMutation.isPending}
                          onClick={() =>
                            fulfillmentMutation.mutate({
                              orderId: ord.id,
                              fulfillmentStatus: 'PICKED_UP',
                            })
                          }
                        >
                          Picked Up
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>

      <Modal
        open={modalOpen}
        title={`Book Table Reservation (${selectedDate})`}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={!guestName.trim() || !guestPhone.trim() || createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              Confirm Booking
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <Label required>Table</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={tableId}
              onChange={(e) => setTableId(e.target.value)}
            >
              {allTables.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code} — {t.name} (Max {t.capacity})
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label required>Party Size</Label>
            <Input
              type="number"
              min={1}
              max={20}
              value={partySize}
              onChange={(e) => setPartySize(Number(e.target.value) || 1)}
            />
          </div>
          <div>
            <Label required>Guest Name</Label>
            <Input value={guestName} onChange={(e) => setGuestName(e.target.value)} />
          </div>
          <div>
            <Label required>Sri Lanka Phone</Label>
            <Input
              value={guestPhone}
              onChange={(e) => setGuestPhone(e.target.value)}
              placeholder="0771234567"
            />
          </div>
          <div>
            <Label required>Start Time (UTC slot)</Label>
            <Input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
            />
          </div>
          <div>
            <Label required>Duration (Minutes)</Label>
            <Input
              type="number"
              min={30}
              max={240}
              step={15}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value) || 90)}
            />
          </div>
          <div className="sm:col-span-2">
            <Label>Special Requests / Notes</Label>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <label className="sm:col-span-2 flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={allowWaitlist}
              onChange={(e) => setAllowWaitlist(e.target.checked)}
            />
            Add to Waitlist (REST-04) if selected table slot already has a confirmed booking
          </label>
        </div>
      </Modal>
    </div>
  );
}
