import * as React from 'react';
import { PERMISSIONS } from '@nexora/permissions';
import { Alert, Card, CardContent, CardHeader, CardTitle, DataTable } from '@nexora/ui';
import { useQuery } from '@tanstack/react-query';
import { QuickForm } from '../../components/QuickForm';
import { useSession } from '../../context/SessionContext';
import { apiFetch } from '../../lib/api';

const list = (text: string) =>
  text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

/** Preferences a customer agreed to share (COS-03). */
export function BeautyProfiles(): React.JSX.Element {
  const { session } = useSession();
  const canWrite = session?.user.permissions.includes(PERMISSIONS.CUSTOMER_WRITE) ?? false;
  const profiles = useQuery({
    queryKey: ['beauty-profiles'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          customerName: string;
          skinType: string | null;
          preferredShades: string[];
          preferredBrands: string[];
          allergiesOrSensitivities: string | null;
        }>
      >('/cosmetics/beauty-profiles'),
  });
  const customers = useQuery({
    queryKey: ['beauty-customers'],
    queryFn: () =>
      apiFetch<{ items: Array<{ id: string; name: string; code: string }> }>(
        '/customers?pageSize=100',
      ),
    enabled: canWrite,
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Customer Beauty Profiles</CardTitle>
        {canWrite ? (
          <QuickForm
            label="Add or Update Profile"
            path="/cosmetics/beauty-profiles"
            refreshKeys={['beauty-profiles']}
            fields={[
              {
                name: 'customerId',
                label: 'Customer',
                required: true,
                options: (customers.data?.items ?? []).map((c) => ({
                  value: c.id,
                  label: `${c.code} — ${c.name}`,
                })),
              },
              {
                name: 'consent',
                label: 'Did the customer agree to store these details?',
                required: true,
                options: [{ value: 'yes', label: 'Yes, the customer agreed' }],
              },
              { name: 'skinType', label: 'Skin type' },
              { name: 'shades', label: 'Preferred shades, separated by commas' },
              { name: 'brands', label: 'Preferred brands, separated by commas' },
              { name: 'allergies', label: 'Allergies or sensitivities' },
            ]}
            toBody={(v) => ({
              customerId: v['customerId'],
              consentConfirmed: v['consent'] === 'yes',
              skinType: v['skinType'] || undefined,
              preferredShades: list(v['shades'] ?? ''),
              preferredBrands: list(v['brands'] ?? ''),
              allergiesOrSensitivities: v['allergies'] || undefined,
            })}
          />
        ) : null}
      </CardHeader>
      <CardContent className="p-0">
        {profiles.isError ? <Alert tone="danger">{profiles.error.message}</Alert> : null}
        <DataTable className="border-0 rounded-none">
          <thead className="border-b bg-slate-50 text-xs text-slate-600">
            <tr>
              <th className="px-3 py-2">Customer</th>
              <th className="px-3 py-2">Skin type</th>
              <th className="px-3 py-2">Shades</th>
              <th className="px-3 py-2">Brands</th>
              <th className="px-3 py-2">Sensitivities</th>
            </tr>
          </thead>
          <tbody className="divide-y text-xs">
            {(profiles.data ?? []).map((p) => (
              <tr key={p.id}>
                <td className="px-3 py-2 font-medium">{p.customerName}</td>
                <td className="px-3 py-2">{p.skinType}</td>
                <td className="px-3 py-2">{p.preferredShades.join(', ')}</td>
                <td className="px-3 py-2">{p.preferredBrands.join(', ')}</td>
                <td className="px-3 py-2">{p.allergiesOrSensitivities}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      </CardContent>
    </Card>
  );
}
