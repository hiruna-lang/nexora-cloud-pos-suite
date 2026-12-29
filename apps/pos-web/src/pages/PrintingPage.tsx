import { DevicePairing } from './DevicePairing';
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
import { Plus, Printer, RefreshCw } from 'lucide-react';
import { useSession } from '../context/SessionContext';
import { apiFetch } from '../lib/api';

interface PrinterProfile {
  id: string;
  name: string;
  role: 'RECEIPT' | 'KITCHEN' | 'BAR' | 'DESSERT' | 'A4_INVOICE';
  station?: string | null;
  paperWidth: '58mm' | '80mm' | 'A4';
  connectionType: 'BROWSER' | 'LOCAL_BRIDGE_ESCPOS' | 'LOCAL_BRIDGE_RASTER';
  bridgeUrl: string;
  deviceTarget?: string | null;
  copies: number;
  openCashDrawer: boolean;
}

interface PrintJobRow {
  id: string;
  jobType: string;
  printerProfile: string;
  status: 'QUEUED' | 'PRINTED' | 'FAILED';
  attempts: number;
  lastError?: string | null;
  createdAt: string;
}

export function PrintingPage(): React.JSX.Element {
  const { activeBranch, session } = useSession();
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = React.useState(false);
  const [form, setForm] = React.useState({
    name: '',
    role: 'KITCHEN' as PrinterProfile['role'],
    station: 'KITCHEN' as 'KITCHEN' | 'BAR' | 'DESSERT' | 'COLD_PREP',
    paperWidth: '80mm' as '58mm' | '80mm' | 'A4',
    connectionType: 'BROWSER' as PrinterProfile['connectionType'],
    bridgeUrl: 'http://127.0.0.1:9100',
    deviceTarget: '',
    copies: 1,
    openCashDrawer: false,
  });
  const [testPreviewHtml, setTestPreviewHtml] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );

  const profilesQuery = useQuery({
    queryKey: ['printer-profiles', activeBranch?.id],
    queryFn: () =>
      apiFetch<PrinterProfile[]>(`/printing/profiles?branchId=${activeBranch?.id ?? ''}`),
    enabled: Boolean(activeBranch?.id),
  });

  const jobsQuery = useQuery({
    queryKey: ['print-jobs'],
    queryFn: () => apiFetch<PrintJobRow[]>('/printing/jobs'),
  });

  const createProfileMutation = useMutation({
    mutationFn: () =>
      apiFetch('/printing/profiles', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranch?.id,
          name: form.name.trim(),
          role: form.role,
          station: ['KITCHEN', 'BAR', 'DESSERT'].includes(form.role) ? form.station : undefined,
          paperWidth: form.paperWidth,
          connectionType: form.connectionType,
          bridgeUrl: form.bridgeUrl.trim(),
          deviceTarget: form.deviceTarget.trim() || undefined,
          copies: form.copies,
          openCashDrawer: form.openCashDrawer,
        }),
      }),
    onSuccess: async () => {
      setModalOpen(false);
      setForm((f) => ({ ...f, name: '', deviceTarget: '' }));
      setFeedback({ tone: 'success', text: 'Printer profile saved.' });
      await qc.invalidateQueries({ queryKey: ['printer-profiles'] });
    },
    onError: (e) => setFeedback({ tone: 'danger', text: e instanceof Error ? e.message : 'Failed' }),
  });

  const retryMutation = useMutation({
    mutationFn: (jobId: string) => apiFetch(`/printing/jobs/${jobId}/retry`, { method: 'POST' }),
    onSuccess: async () => {
      setFeedback({ tone: 'success', text: 'Print job safely re-queued (no duplicate sale/KOT).' });
      await qc.invalidateQueries({ queryKey: ['print-jobs'] });
    },
  });

  async function runTestPrint(profile?: PrinterProfile): Promise<void> {
    setFeedback(null);
    try {
      const res = await apiFetch<{

        bridgeUrl: string;
        connectionType: string;
        bridgePayload: { jobId: string };
        html: string;
      }>('/printing/test', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranch?.id,
          profileId: profile?.id,
          previewOnly: true,
        }),
      });

      if (res.connectionType !== 'BROWSER') {
        try {
          const bridge = new URL(res.bridgeUrl);
          if (!['127.0.0.1', 'localhost'].includes(bridge.hostname) || bridge.protocol !== 'http:' || bridge.username || bridge.password) {
            throw new Error('Expected a loopback HTTP bridge');
          }
          const bridgeRes = await fetch(`${bridge.origin}/print`, {
            method: 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(5000),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...(res.bridgePayload as Record<string, unknown>), dryRun: true }),
          });
          if (!bridgeRes.ok) throw new Error(`Bridge HTTP ${bridgeRes.status}`);
          const result = await bridgeRes.json();
          if (result.ok !== true || result.jobId !== res.bridgePayload.jobId ||
              result.dispatchedToHardware !== false || !Number.isSafeInteger(result.bytesEncoded) || result.bytesEncoded <= 0) {
            throw new Error('Unexpected bridge response');
          }
          setFeedback({tone:'success', text:'Bridge encoded the sample. No hardware dispatch was requested.'});
        } catch {
          setFeedback({tone:'danger', text:'Bridge diagnostic failed. Check the local bridge and profile settings.'});
        }
      }
      setTestPreviewHtml(res.html);
      await qc.invalidateQueries({ queryKey: ['print-jobs'] });
    } catch (err) {
      setFeedback({ tone: 'danger', text: err instanceof Error ? err.message : 'Test print failed' });
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-bold text-slate-900">
            Thermal & Kitchen Printer Profiles / Print Queue
          </h1>
          <p className="text-xs text-slate-500">
            Configure 58mm/80mm Receipt, Kitchen (KOT), and Bar (BOT) printers. Local ESC/POS bridge
            runs strictly on 127.0.0.1.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => void runTestPrint()}>
            <Printer className="h-4 w-4" />
            Browser Preview
          </Button>
          <Button variant="secondary" onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Printer Profile
          </Button>
        </div>
      </div>

      {activeBranch && <DevicePairing key={activeBranch.id} branch={activeBranch} printers={profilesQuery.data??[]} manage={session?.user.permissions.includes('printer.manage')??false}/>}
      {feedback ? <Alert tone={feedback.tone}>{feedback.text}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>Configured Branch Printer Profiles</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Profile Name</th>
                <th className="px-3 py-2">Role / Station</th>
                <th className="px-3 py-2">Paper</th>
                <th className="px-3 py-2">Mode</th>
                <th className="px-3 py-2">Target</th>
                <th className="px-3 py-2 text-right">Test</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(profilesQuery.data ?? []).map((p) => (
                <tr key={p.id}>
                  <td className="px-3 py-2 font-semibold">{p.name}</td>
                  <td className="px-3 py-2">
                    <Badge>{p.role}</Badge> {p.station ? `(${p.station})` : ''}
                  </td>
                  <td className="px-3 py-2">{p.paperWidth}</td>
                  <td className="px-3 py-2">{p.connectionType}</td>
                  <td className="px-3 py-2 font-mono text-[11px]">
                    {p.deviceTarget ?? p.bridgeUrl}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Button size="sm" variant="outline" onClick={() => void runTestPrint(p)}>
                      Test Preview
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Print Queue & Failure Retry Monitor</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable className="border-0 rounded-none">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Created</th>
                <th className="px-3 py-2">Job Type</th>
                <th className="px-3 py-2">Printer Profile</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Attempts</th>
                <th className="px-3 py-2">Last Error</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {(jobsQuery.data ?? []).map((j) => (
                <tr key={j.id}>
                  <td className="px-3 py-2">{formatSriLankaDateTime(j.createdAt)}</td>
                  <td className="px-3 py-2 font-mono">{j.jobType}</td>
                  <td className="px-3 py-2">{j.printerProfile}</td>
                  <td className="px-3 py-2">
                    <Badge
                      tone={
                        j.status === 'PRINTED'
                          ? 'success'
                          : j.status === 'FAILED'
                            ? 'danger'
                            : 'warning'
                      }
                    >
                      {j.status}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{j.attempts}</td>
                  <td className="px-3 py-2 text-red-700 max-w-xs truncate">{j.lastError ?? '—'}</td>
                  <td className="px-3 py-2 text-right">
                    {j.status === 'FAILED' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => retryMutation.mutate(j.id)}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Retry
                      </Button>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </CardContent>
      </Card>

      <Modal
        open={modalOpen}
        title="Add Branch Printer Profile"
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={!form.name.trim() || createProfileMutation.isPending}
              onClick={() => createProfileMutation.mutate()}
            >
              Save Printer Profile
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="sm:col-span-2">
            <Label required>Profile Name</Label>
            <Input
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Hot Kitchen KOT Thermal 80mm"
            />
          </div>
          <div>
            <Label required>Role</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={form.role}
              onChange={(e) =>
                setForm((f) => ({ ...f, role: e.target.value as PrinterProfile['role'] }))
              }
            >
              <option value="RECEIPT">RECEIPT (Counter)</option>
              <option value="KITCHEN">KITCHEN (KOT)</option>
              <option value="BAR">BAR (BOT)</option>
              <option value="DESSERT">DESSERT</option>
              <option value="A4_INVOICE">A4 INVOICE</option>
            </select>
          </div>
          <div>
            <Label required>Paper Width</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={form.paperWidth}
              onChange={(e) =>
                setForm((f) => ({ ...f, paperWidth: e.target.value as '58mm' | '80mm' | 'A4' }))
              }
            >
              <option value="80mm">80mm Thermal</option>
              <option value="58mm">58mm Thermal</option>
              <option value="A4">A4 Sheet</option>
            </select>
          </div>
          <div>
            <Label required>Connection Mode</Label>
            <select
              className="h-9 w-full rounded border border-slate-300 px-2 text-sm bg-white"
              value={form.connectionType}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  connectionType: e.target.value as PrinterProfile['connectionType'],
                }))
              }
            >
              <option value="BROWSER">Browser Print Dialog</option>
              <option value="LOCAL_BRIDGE_ESCPOS">Local ESC/POS Bridge (127.0.0.1)</option>
              <option value="LOCAL_BRIDGE_RASTER">Local Bridge Raster (Sinhala/Tamil)</option>
            </select>
          </div>
          <div>
            <Label>Local Bridge URL</Label>
            <Input
              value={form.bridgeUrl}
              onChange={(e) => setForm((f) => ({ ...f, bridgeUrl: e.target.value }))}
            />
          </div>
          <div>
            <Label>LAN Printer IP:Port (Optional)</Label>
            <Input
              value={form.deviceTarget}
              onChange={(e) => setForm((f) => ({ ...f, deviceTarget: e.target.value }))}
              placeholder="192.168.1.50:9100"
            />
          </div>
          <label className="flex items-center gap-2 pt-4">
            <input
              type="checkbox"
              checked={form.openCashDrawer}
              onChange={(e) => setForm((f) => ({ ...f, openCashDrawer: e.target.checked }))}
            />
            Kick Cash Drawer on Receipt Print
          </label>
        </div>
      </Modal>

      <Modal
        open={Boolean(testPreviewHtml)}
        title="Thermal Test Print Output"
        onClose={() => setTestPreviewHtml(null)}
      >
        {testPreviewHtml ? (
          <iframe
            title="Test Print Preview"
            srcDoc={testPreviewHtml}
            className="w-[320px] h-[420px] mx-auto border rounded bg-white"
          />
        ) : null}
      </Modal>
    </div>
  );
}
